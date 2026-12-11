import "server-only";
import type { AiPlatform, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { LlmTaskError, llmEndpoint, llmResponseLive, type LlmPlatform } from "@/lib/providers/dataforseo-llm";
import type { ClientOpts, Creds } from "@/lib/providers/dataforseo-serp";
import { normalizeDomain } from "@/lib/serp/core";
import { analyzeMentions, mentionRows, type Subject } from "@/lib/ai/mentions";
import { capRemaining, callEstimate, estimateRun, lostPrompts, MANUAL_MAX_CALLS, modelFor, PLATFORM_LABEL, recoveredPrompts, round6, type AnswerLite } from "@/lib/ai/core";
import { AI_ALERT_PREFIX } from "./checks";
import { RunRefused } from "./serp";
import { reserveBudget, withReservation } from "./budget";
import { EndpointDisabled, dataForSeoClient } from "./dataforseo-client";

/**
 * AI görünürlüğü testi (DataForSEO LLM Responses, canlı). next/* içe aktarmaz: worker ve web ortak kullanır.
 *
 * Akış: startAiRun → yanıt satırları (PENDING) → ai.run işi → processRun (en fazla ~12 dk; kalan varsa iş kendini yeniden kuyruğa bırakır).
 * Çift ödeme koruması: her çağrıdan önce `postedAt` yazılır; dolu satır yeniden sorulmaz. Yanıtı kaydedilemeden kopan
 * satır 15 dk sonra FAILED olur (canlı uçta sonucu sonradan almak mümkün değil).
 * Harcama tavanı: her çağrıdan önce bu ayın AI harcaması + çağrı tahmini aylık tavanla karşılaştırılır.
 */

export const AI_ENDPOINT_PREFIX = "ai_optimization/";
const CONCURRENCY = 4;
const BUDGET_MS = 12 * 60_000;
const ORPHAN_MS = 15 * 60_000;
/** Çalıştırma bu süreden uzun açık kalırsa kapatılır. */
const RUN_STALE_MS = 6 * 3600_000;
export const ALERT_LOST = `${AI_ALERT_PREFIX}mention_lost`;

type AiClient = { creds: Creds; opts: ClientOpts };
/** Testler için: kimlik ve fetch yerine geçen istemci (yalnız betiklerden verilir). */
export type AiDeps = { client?: AiClient };

async function client(projectId: string, deps?: AiDeps): Promise<AiClient> {
  if (deps?.client) return deps.client;
  return dataForSeoClient(projectId, { needs: ["ai_optimization.llm_responses"] });
}

/** İstanbul takvimine göre bu ayın başı (UTC anı). */
export function monthStartIstanbul(now = new Date()) {
  const local = new Date(now.getTime() + 3 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 3 * 3600_000);
}

/** Bu ay AI testlerine harcanan (gerçek, api_usage). */
export async function aiSpentThisMonth(projectId: string, now = new Date()) {
  const r = await prisma.apiUsage.aggregate({ where: { projectId, provider: "DATAFORSEO", endpoint: { startsWith: AI_ENDPOINT_PREFIX }, createdAt: { gte: monthStartIstanbul(now) } }, _sum: { costUsd: true } });
  return round6(Number(r._sum.costUsd ?? 0));
}

/** Platform başına son 30 başarılı yanıtın ortalama ücreti (tahmin için). */
export async function avgCostByPlatform(projectId: string): Promise<Partial<Record<LlmPlatform, number>>> {
  const out: Partial<Record<LlmPlatform, number>> = {};
  for (const p of ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"] as const) {
    const rows = await prisma.aiAnswer.findMany({ where: { projectId, platform: p, status: "DONE" }, orderBy: { answeredAt: "desc" }, take: 30, select: { costUsd: true } });
    if (rows.length) out[p] = round6(rows.reduce((a, r) => a + Number(r.costUsd), 0) / rows.length);
  }
  return out;
}

/** Tahmin ekranı: aktif soru sayısı, platformlar, tahmini maliyet, bu ayki harcama ve tavan. */
export async function aiEstimate(projectId: string, promptIds?: string[] | null) {
  const [settings, prompts, avg, spent] = await Promise.all([
    getSetting(projectId, "ai"),
    prisma.aiPrompt.count({ where: { projectId, active: true, ...(promptIds ? { id: { in: promptIds } } : {}) } }),
    avgCostByPlatform(projectId),
    aiSpentThisMonth(projectId),
  ]);
  const platforms = settings.platforms as LlmPlatform[];
  return {
    prompts,
    platforms,
    calls: prompts * platforms.length,
    estimatedUsd: estimateRun(prompts, platforms, avg),
    measured: platforms.filter((p) => avg[p] !== undefined),
    avg,
    spentUsd: spent,
    capUsd: settings.monthlyCapUsd,
    remainingUsd: capRemaining(spent, settings.monthlyCapUsd),
  };
}

export async function closeStaleAiRuns(projectId: string, now = new Date()) {
  const stale = await prisma.aiRun.findMany({ where: { projectId, status: "RUNNING", startedAt: { lt: new Date(now.getTime() - RUN_STALE_MS) } }, select: { id: true } });
  for (const r of stale) {
    await prisma.aiAnswer.updateMany({ where: { runId: r.id, status: "PENDING" }, data: { status: "TIMEOUT", error: "Test işi zamanında bitmedi." } });
    await finalizeRun(r.id);
  }
  return stale.length;
}

/**
 * Çalıştırmayı oluşturur (yanıt satırları PENDING). Ağ çağrısı yapmaz.
 * Reddeder: kimlik yok, aktif soru yok, elle çalıştırmada çağrı sınırı aşılıyor, tahmin aylık tavanı aşıyor, açık çalıştırma var.
 */
export async function startAiRun(projectId: string, input: { trigger: "SCHEDULED" | "MANUAL"; promptIds?: string[] | null; jobId?: string | null; createdById?: string | null; allowFull?: boolean }, deps?: AiDeps) {
  await client(projectId, deps);
  const settings = await getSetting(projectId, "ai");
  const prompts = await prisma.aiPrompt.findMany({
    where: { projectId, active: true, ...(input.promptIds ? { id: { in: input.promptIds } } : {}) },
    orderBy: { createdAt: "asc" },
    select: { id: true, text: true },
  });
  if (!prompts.length) throw new RunRefused(input.promptIds ? "Seçili sorular arasında aktif soru yok." : "Aktif soru yok. Önce AI Görünürlüğü › Sorular'dan soru ekleyin.");
  const platforms = settings.platforms as LlmPlatform[];
  const calls = prompts.length * platforms.length;
  // Genel analiz onaylı tahminle tüm seti sorar (allowFull); "Şimdi çalıştır" sınırlıdır.
  if (input.trigger === "MANUAL" && !input.allowFull && calls > MANUAL_MAX_CALLS) throw new RunRefused(`"Şimdi çalıştır" tek seferde en fazla ${MANUAL_MAX_CALLS} soru × platform sorar (seçim: ${calls}). Daha az soru seçin.`);

  const [avg, spent] = await Promise.all([avgCostByPlatform(projectId), aiSpentThisMonth(projectId)]);
  const estimatedUsd = estimateRun(prompts.length, platforms, avg);
  const remaining = capRemaining(spent, settings.monthlyCapUsd);
  if (estimatedUsd > remaining) {
    throw new RunRefused(`Tahmini maliyet (${estimatedUsd.toFixed(4)} USD) bu ayın kalan AI tavanını (${remaining.toFixed(4)} USD / ${settings.monthlyCapUsd} USD) aşıyor. Soru sayısını azaltın ya da tavanı AI Görünürlüğü › Ayarlar'dan yükseltin.`);
  }
  await closeStaleAiRuns(projectId);
  if (await prisma.aiRun.findFirst({ where: { projectId, status: "RUNNING" }, select: { id: true } })) throw new RunRefused("Süren bir AI testi var. Bitince yeniden deneyin.");

  const resv = await reserveBudget(projectId, {
    family: "ai_optimization",
    label: `AI görünürlüğü (${prompts.length} soru × ${platforms.length} model)`,
    estimatedUsd,
    trigger: input.trigger,
    createdById: input.createdById,
    query: { kind: "llm_responses", inputs: { prompts: prompts.map((p) => p.id), platforms, models: platforms.map((pl) => modelFor(settings, pl)) } },
  });
  return withReservation(resv, "ai", () => prisma.aiRun.create({
    data: {
      projectId,
      jobId: input.jobId ?? null,
      trigger: input.trigger,
      estimatedUsd,
      taskCount: calls,
      createdById: input.createdById ?? null,
      answers: {
        create: prompts.flatMap((p) => platforms.map((platform) => ({ projectId, promptId: p.id, platform, modelName: modelFor(settings, platform), promptText: p.text }))),
      },
    },
  }));
}

/** Yanıtta aranacak siteler: Bifire (marka yazımları + proje adı) ve aktif rakipler (görünen ad). */
export async function aiSubjects(projectId: string): Promise<Subject[]> {
  const [project, settings, competitors] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true, name: true } }),
    getSetting(projectId, "ai"),
    prisma.competitor.findMany({ where: { projectId, active: true }, select: { id: true, domain: true, name: true } }),
  ]);
  const self: Subject = { competitorId: null, domain: normalizeDomain(project.siteUrl) ?? project.siteUrl, terms: [...settings.brandTerms, project.name] };
  return [self, ...competitors.map((c) => ({ competitorId: c.id, domain: c.domain, terms: c.name && c.name !== c.domain ? [c.name] : [] }))];
}

async function logUsage(projectId: string, jobId: string | null, platform: LlmPlatform, costUsd: number, ok: boolean) {
  await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint: llmEndpoint(platform), costUsd: round6(costUsd), units: 1, ok } });
}

type Pending = { id: string; platform: AiPlatform; modelName: string; promptText: string };

async function askOne(
  ctx: { projectId: string; runId: string; jobId: string | null; creds: Creds; opts: ClientOpts; country: string; city: string; subjects: Subject[] },
  a: Pending,
) {
  // Sahiplen: yalnız postedAt boşsa (başka worker ya da önceki deneme sormadıysa).
  const claimed = await prisma.aiAnswer.updateMany({ where: { id: a.id, postedAt: null, status: "PENDING" }, data: { postedAt: new Date() } });
  if (!claimed.count) return;
  const platform = a.platform as LlmPlatform;
  try {
    const r = await llmResponseLive(ctx.creds, platform, { tag: a.id, prompt: a.promptText, model: a.modelName, countryIso: ctx.country, city: ctx.city || undefined }, ctx.opts);
    const cost = round6(r.costUsd);
    await logUsage(ctx.projectId, ctx.jobId, platform, cost, true);
    const mentions = mentionRows(analyzeMentions(r, ctx.subjects));
    await prisma.$transaction([
      prisma.aiAnswer.update({
        where: { id: a.id },
        data: {
          status: "DONE",
          text: r.text,
          modelVersion: r.modelVersion,
          citations: r.citations as Prisma.InputJsonValue,
          searchResults: r.searchResults as Prisma.InputJsonValue,
          fanOut: r.fanOut,
          webSearch: r.webSearch,
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          costUsd: cost,
          providerTaskId: r.providerTaskId,
          raw: r.raw as Prisma.InputJsonValue,
          answeredAt: new Date(),
          error: r.text ? null : "Model boş yanıt döndürdü.",
        },
      }),
      prisma.aiMention.createMany({ data: mentions.map((m) => ({ answerId: a.id, competitorId: m.competitorId, domain: m.domain, mentioned: m.mentioned, cited: m.cited, position: m.position, citedUrls: m.citedUrls })), skipDuplicates: true }),
      prisma.aiRun.update({ where: { id: ctx.runId }, data: { doneCount: { increment: 1 }, actualUsd: { increment: cost } } }),
    ]);
  } catch (e) {
    const cost = e instanceof LlmTaskError ? round6(e.costUsd) : 0;
    const message = e instanceof DataForSeoError || e instanceof EndpointDisabled ? e.message : "Beklenmeyen hata.";
    if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled)) console.error("[ai] soru", e instanceof Error ? e.message : e);
    if (!(e instanceof EndpointDisabled)) await logUsage(ctx.projectId, ctx.jobId, platform, cost, false);
    await prisma.$transaction([
      prisma.aiAnswer.update({ where: { id: a.id }, data: { status: "FAILED", error: `${PLATFORM_LABEL[platform]}: ${message}`.slice(0, 300), costUsd: cost } }),
      prisma.aiRun.update({ where: { id: ctx.runId }, data: { failedCount: { increment: 1 }, actualUsd: { increment: cost } } }),
    ]);
  }
}

/** Bekleyen soruları sorar (zaman bütçesi içinde). `finished` false ise iş yeniden kuyruğa bırakılmalıdır. */
export async function processRun(runId: string, jobId: string | null = null, budgetMs = BUDGET_MS, deps?: AiDeps) {
  const started = Date.now();
  const run = await prisma.aiRun.findUniqueOrThrow({ where: { id: runId }, select: { id: true, projectId: true, status: true } });
  if (run.status !== "RUNNING") return { runId, finished: true, asked: 0 };
  const projectId = run.projectId;

  // Önceki denemede sorulup kaydı yarım kalan satırlar.
  const orphans = await prisma.aiAnswer.updateMany({
    where: { runId, status: "PENDING", postedAt: { lt: new Date(Date.now() - ORPHAN_MS) } },
    data: { status: "FAILED", error: "Yanıt kaydedilemedi (iş yarıda kesildi). Ücret alınmış olabilir; yeniden sorulmadı." },
  });
  if (orphans.count) await prisma.aiRun.update({ where: { id: runId }, data: { failedCount: { increment: orphans.count } } });

  const [{ creds, opts }, settings, subjects, avg] = await Promise.all([client(projectId, deps), getSetting(projectId, "ai"), aiSubjects(projectId), avgCostByPlatform(projectId)]);
  const ctx = { projectId, runId, jobId, creds, opts, country: settings.countryIso, city: settings.city, subjects };
  let asked = 0;
  let capHit = false;

  for (;;) {
    if (Date.now() - started > budgetMs) break;
    const batch = await prisma.aiAnswer.findMany({ where: { runId, status: "PENDING", postedAt: null }, orderBy: [{ promptId: "asc" }, { platform: "asc" }], take: CONCURRENCY, select: { id: true, platform: true, modelName: true, promptText: true } });
    if (!batch.length) break;
    const spent = await aiSpentThisMonth(projectId);
    const need = batch.reduce((s, a) => s + callEstimate(avg, a.platform as LlmPlatform), 0);
    if (spent + need > settings.monthlyCapUsd) {
      capHit = true;
      break;
    }
    await Promise.all(batch.map((a) => askOne(ctx, a)));
    asked += batch.length;
  }

  if (capHit) {
    const n = await prisma.aiAnswer.updateMany({ where: { runId, status: "PENDING", postedAt: null }, data: { status: "FAILED", error: `Aylık AI tavanına (${settings.monthlyCapUsd} USD) ulaşıldı; sorulmadı.` } });
    await prisma.aiRun.update({ where: { id: runId }, data: { failedCount: { increment: n.count }, error: `Aylık AI tavanına ulaşıldı; ${n.count} soru sorulmadı.` } });
  }
  const left = await prisma.aiAnswer.count({ where: { runId, status: "PENDING" } });
  if (left > 0) return { runId, finished: false, asked, left };
  const final = await finalizeRun(runId);
  return { runId, finished: true, asked, status: final.status, actualUsd: Number(final.actualUsd), alerts: final.alerts };
}

/** Çalıştırmayı kapatır ve anılma kaybı uyarılarını eşitler. */
export async function finalizeRun(runId: string) {
  const counts = await prisma.aiAnswer.groupBy({ by: ["status"], where: { runId }, _count: true });
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const done = n("DONE");
  const bad = n("FAILED") + n("TIMEOUT");
  const status = done === 0 ? "FAILED" : bad > 0 ? "PARTIAL" : "DONE";
  const run = await prisma.aiRun.update({ where: { id: runId }, data: { status, doneCount: done, failedCount: bad, finishedAt: new Date() } });
  const alerts = done ? await reconcileAiAlerts(run.projectId, runId) : { opened: 0, resolved: 0 };
  return { ...run, alerts };
}

export async function loadAnswers(runId: string): Promise<AnswerLite[]> {
  const rows = await prisma.aiAnswer.findMany({ where: { runId }, select: { promptId: true, platform: true, status: true, mentions: { select: { competitorId: true, domain: true, mentioned: true, cited: true, position: true } } } });
  return rows.map((r) => ({ ...r, platform: r.platform as LlmPlatform }));
}

/** Anılma kaybı uyarıları: önceki tamamlanmış çalıştırmayla karşılaştırılır (uyarı e-postası günlük kontrolle gider). */
export async function reconcileAiAlerts(projectId: string, runId: string) {
  const prevRun = await prisma.aiRun.findFirst({ where: { projectId, id: { not: runId }, status: { in: ["DONE", "PARTIAL"] }, startedAt: { lt: (await prisma.aiRun.findUniqueOrThrow({ where: { id: runId }, select: { startedAt: true } })).startedAt } }, orderBy: { startedAt: "desc" }, select: { id: true } });
  const cur = await loadAnswers(runId);
  const open = await prisma.alert.findMany({ where: { projectId, type: ALERT_LOST, resolvedAt: null }, select: { id: true, key: true } });
  const now = new Date();
  const recovered = new Set(recoveredPrompts(cur, open.map((a) => a.key)));
  const toResolve = open.filter((a) => recovered.has(a.key));
  if (toResolve.length) await prisma.alert.updateMany({ where: { id: { in: toResolve.map((a) => a.id) } }, data: { resolvedAt: now } });

  let opened = 0;
  if (prevRun) {
    const lost = lostPrompts(await loadAnswers(prevRun.id), cur);
    const openKeys = new Set(open.map((a) => a.key));
    const prompts = await prisma.aiPrompt.findMany({ where: { id: { in: lost } }, select: { id: true, text: true } });
    for (const p of prompts) {
      if (openKeys.has(p.id)) {
        await prisma.alert.updateMany({ where: { projectId, type: ALERT_LOST, key: p.id, resolvedAt: null }, data: { lastSeenAt: now } });
        continue;
      }
      await prisma.alert.create({
        data: { projectId, type: ALERT_LOST, key: p.id, severity: "MEDIUM", title: `AI yanıtlarında artık anılmıyor: "${p.text.slice(0, 80)}"`, detail: { promptId: p.id, runId, prevRunId: prevRun.id } as Prisma.InputJsonValue, openedAt: now, lastSeenAt: now },
      });
      opened++;
    }
  }
  return { opened, resolved: toResolve.length };
}

/** Zamanlı haftalık test. İş tekrar deneniyorsa aynı işin açtığı çalıştırma sürdürülür. */
export async function runScheduledAi(projectId: string, jobId: string) {
  const existing = await prisma.aiRun.findFirst({ where: { projectId, jobId, status: "RUNNING" }, select: { id: true } });
  const run = existing ?? (await startAiRun(projectId, { trigger: "SCHEDULED", jobId }));
  const r = await processRun(run.id, jobId);
  if (!r.finished) await continueRun(projectId, run.id);
  return r;
}

export async function continueRun(projectId: string, runId: string) {
  await enqueue({ type: "ai.run", projectId, payload: { runId }, paid: true, maxAttempts: 3 });
}

/** Elle "şimdi çalıştır": çalıştırmayı açar ve worker'a iş bırakır. */
export async function requestAiRunNow(projectId: string, promptIds: string[] | null, actorId: string) {
  const [bal, settings] = await Promise.all([latestBalance(), getSetting(projectId, "balance")]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, settings.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
  const run = await startAiRun(projectId, { trigger: "MANUAL", promptIds, createdById: actorId });
  await enqueue({ type: "ai.run", projectId, payload: { runId: run.id }, paid: true, maxAttempts: 3, createdById: actorId });
  return run;
}

export function aiRunIdFrom(payload: Prisma.JsonValue): string | null {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).runId : null;
  return typeof id === "string" ? id : null;
}

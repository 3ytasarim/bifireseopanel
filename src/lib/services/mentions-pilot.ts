import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { analyzeMentions } from "@/lib/ai/mentions";
import { normalizeKeyword } from "@/lib/serp/core";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import type { ClientOpts, Creds } from "@/lib/providers/dataforseo-serp";
import { estimateMentions, MENTIONS_ENDPOINT, MentionsTaskError, mentionsCoverage, searchMentions, type Coverage, type MentionTarget } from "@/lib/providers/dataforseo-mentions";
import { latestBalance } from "./dataforseo-account";
import { aiSubjects } from "./ai";
import { RunRefused } from "./serp";
import { reserveBudget, withReservation } from "./budget";
import { EndpointDisabled, dataForSeoClient } from "./dataforseo-client";

/**
 * Faz 4 Adım 3 — LLM Mentions pilotu (tek seferlik, onaylı). Google AI Overview yanıtlarında:
 *  - KEYWORD: soruda hedef kelime geçen yanıtlar (Bifire/rakip anılıyor mu, kaynak mı),
 *  - BRAND: yanıtında marka adı geçenler,
 *  - DOMAIN: kaynaklarında bifiresomine.com gösterilenler.
 * Zamanlanmış iş yoktur. Sorgu gönderilmeden önce `postedAt` yazılır; tekrar denemede aynı sorgu ikinci kez ödenmez.
 */
export const PILOT_MAX_KEYWORDS = 10;
export const PILOT_ROW_LIMIT = 20;
const ANSWER_MAX = 6000;
const STALE_MS = 2 * 3600_000;

type Client = { creds: Creds; opts: ClientOpts };
export type PilotDeps = { client?: Client };

async function client(projectId: string, deps?: PilotDeps): Promise<Client> {
  if (deps?.client) return deps.client;
  return dataForSeoClient(projectId, { needs: ["ai_optimization.llm_mentions"] });
}

/** Pilot formunun önerileri: en yüksek hacimli 10 aktif kelime, marka yazımı ve alan adı. */
export async function pilotDefaults(projectId: string) {
  const [project, ai, m, keywords] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true, name: true } }),
    getSetting(projectId, "ai"),
    getSetting(projectId, "measurement"),
    prisma.keyword.findMany({ where: { projectId, active: true }, select: { text: true, volumes: { orderBy: { month: "desc" }, take: 1, select: { volume: true } } } }),
  ]);
  const ranked = keywords.map((k) => ({ text: k.text, volume: k.volumes[0]?.volume ?? null })).sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || a.text.localeCompare(b.text, "tr"));
  return {
    keywords: ranked.slice(0, PILOT_MAX_KEYWORDS).map((k) => k.text),
    allKeywords: ranked,
    brand: ai.brandTerms[0] ?? project.name,
    domain: new URL(project.siteUrl).hostname.replace(/^www\./, ""),
    locationCode: m.locationCode,
    languageCode: m.languageCode,
  };
}

/** Ücretsiz kapsam kontrolü (ölçüm ayarlarındaki konum/dil için). */
export async function checkCoverage(projectId: string, deps?: PilotDeps): Promise<Coverage & { locationCode: number; languageCode: string }> {
  const c = await client(projectId, deps);
  const m = await getSetting(projectId, "measurement");
  const cov = await mentionsCoverage(c.creds, m.locationCode, m.languageCode, c.opts);
  return { ...cov, locationCode: m.locationCode, languageCode: m.languageCode };
}

export function pilotTargets(input: { keywords: string[]; brand: string; domain: string | null }): MentionTarget[] {
  const seen = new Set<string>();
  const kws: MentionTarget[] = [];
  for (const raw of input.keywords) {
    const k = raw.trim().replace(/\s+/g, " ");
    const key = normalizeKeyword(k);
    if (k.length < 2 || seen.has(key)) continue;
    seen.add(key);
    kws.push({ kind: "KEYWORD", keyword: k.slice(0, 250) });
  }
  const brand = input.brand.trim();
  return [...kws.slice(0, PILOT_MAX_KEYWORDS), ...(brand.length >= 2 ? [{ kind: "BRAND" as const, keyword: brand.slice(0, 250) }] : []), ...(input.domain ? [{ kind: "DOMAIN" as const, domain: input.domain }] : [])];
}

export async function pilotEstimate(queryCount: number) {
  return estimateMentions(queryCount, PILOT_ROW_LIMIT);
}

/**
 * Onaylanan pilotu başlatır: bakiye eşiği, tek çalıştırma üst sınırı, süren pilot ve (ücretsiz) kapsam kontrolü.
 * Türkiye/Türkçe AI Overview verisi yoksa hiç ücretli istek atılmaz.
 */
export async function requestPilot(projectId: string, actorId: string | null, input: { keywords: string[]; brand: string; includeDomain: boolean }, deps?: PilotDeps) {
  await client(projectId, deps);
  const [bal, balance, d] = await Promise.all([latestBalance(), getSetting(projectId, "balance"), pilotDefaults(projectId)]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, balance.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
  const targets = pilotTargets({ keywords: input.keywords, brand: input.brand, domain: input.includeDomain ? d.domain : null });
  if (!targets.some((t) => t.kind === "KEYWORD")) throw new RunRefused("En az bir hedef kelime seçin.");
  const estimatedUsd = await pilotEstimate(targets.length);
  if (estimatedUsd > balance.maxCostPerRunUsd) throw new RunRefused(`Tahmini maliyet (${estimatedUsd.toFixed(2)} USD) tek çalıştırma üst sınırını (${balance.maxCostPerRunUsd} USD) aşıyor.`);
  const stale = await prisma.llmMentionPilot.findMany({ where: { projectId, status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_MS) } }, select: { id: true } });
  for (const r of stale) await finalize(r.id, "Çalıştırma zamanında bitmedi.");
  if (await prisma.llmMentionPilot.findFirst({ where: { projectId, status: "RUNNING" }, select: { id: true } })) throw new RunRefused("Süren bir pilot var. Bitince yeniden deneyin.");

  const cov = await checkCoverage(projectId, deps);
  if (!cov.supported) {
    throw new RunRefused(
      cov.locationName
        ? `LLM Mentions'ta ${cov.locationName} için "${cov.languageCode}" dilinde Google AI Overview verisi yok (diller: ${cov.languages.join(", ") || "—"}). Ücretli istek atılmadı.`
        : `LLM Mentions konum listesinde ${cov.locationCode} kodlu konum yok. Ücretli istek atılmadı.`,
    );
  }
  const resv = await reserveBudget(projectId, { family: "ai_optimization", label: `LLM Mentions pilotu (${targets.length} sorgu)`, estimatedUsd, trigger: "MANUAL", createdById: actorId });
  const pilot = await withReservation(resv, "mentions", () => prisma.llmMentionPilot.create({
    data: {
      projectId,
      locationCode: cov.locationCode,
      languageCode: cov.languageCode,
      rowLimit: PILOT_ROW_LIMIT,
      coverage: { supported: cov.supported, responsesCount: cov.responsesCount, platforms: cov.platforms, locationName: cov.locationName } as Prisma.InputJsonValue,
      estimatedUsd,
      createdById: actorId,
      queries: { create: targets.map((t, i) => ({ order: i, kind: t.kind, target: t.kind === "DOMAIN" ? t.domain : t.keyword })) },
    },
  }));
  const job = await enqueue({ type: "mentions.pilot", projectId, payload: { pilotId: pilot.id }, paid: true, maxAttempts: 2, createdById: actorId });
  await prisma.llmMentionPilot.update({ where: { id: pilot.id }, data: { jobId: job.id } });
  return { pilot, estimatedUsd, coverage: cov, queries: targets.length };
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Pilotun sorgularını sırayla çalıştırır. Yarıda kalmış (gönderilmiş ama sonucu yazılmamış) sorgu tekrar sorulmaz. */
export async function runPilot(pilotId: string, jobId: string | null = null, deps?: PilotDeps) {
  const pilot = await prisma.llmMentionPilot.findUniqueOrThrow({ where: { id: pilotId }, include: { queries: { orderBy: { order: "asc" } } } });
  if (pilot.status !== "RUNNING") return { pilotId, skipped: true };
  const c = await client(pilot.projectId, deps);
  const subjects = await aiSubjects(pilot.projectId);
  for (const q of pilot.queries) {
    if (q.status !== "PENDING") continue;
    const claimed = await prisma.llmMentionQuery.updateMany({ where: { id: q.id, postedAt: null, status: "PENDING" }, data: { postedAt: new Date() } });
    if (!claimed.count) {
      await prisma.llmMentionQuery.update({ where: { id: q.id }, data: { status: "FAILED", error: "Önceki deneme yarıda kaldı; ikinci kez ödememek için yeniden sorulmadı." } });
      continue;
    }
    const target: MentionTarget = q.kind === "DOMAIN" ? { kind: "DOMAIN", domain: q.target } : { kind: q.kind === "BRAND" ? "BRAND" : "KEYWORD", keyword: q.target };
    try {
      const r = await searchMentions(c.creds, target, { locationCode: pilot.locationCode, languageCode: pilot.languageCode, limit: pilot.rowLimit, tag: q.id }, c.opts);
      const cost = round6(r.costUsd);
      const rows = r.items.map((it) => {
        const res = analyzeMentions({ text: `${it.question}\n${it.answer}`, citations: it.sources, searchResults: [] }, subjects);
        const self = res.find((x) => x.competitorId === null);
        return {
          queryId: q.id,
          question: it.question,
          answer: it.answer.slice(0, ANSWER_MAX),
          aiSearchVolume: it.aiSearchVolume,
          lastResponseAt: it.lastResponseAt,
          sources: it.sources.slice(0, 30) as Prisma.InputJsonValue,
          selfMentioned: Boolean(self?.mentioned),
          selfCited: Boolean(self?.cited),
          competitors: res.filter((x) => x.competitorId !== null && (x.mentioned || x.cited)).map((x) => x.domain),
        };
      });
      await prisma.$transaction([
        prisma.apiUsage.create({ data: { projectId: pilot.projectId, jobId, provider: "DATAFORSEO", endpoint: MENTIONS_ENDPOINT, costUsd: cost, units: rows.length, ok: true } }),
        prisma.llmMentionItem.createMany({ data: rows }),
        prisma.llmMentionQuery.update({ where: { id: q.id }, data: { status: "DONE", totalCount: r.total, costUsd: cost } }),
        prisma.llmMentionPilot.update({ where: { id: pilotId }, data: { actualUsd: { increment: cost } } }),
      ]);
    } catch (e) {
      const cost = e instanceof MentionsTaskError ? round6(e.costUsd) : 0;
      const message = e instanceof DataForSeoError || e instanceof EndpointDisabled ? e.message : "Beklenmeyen hata.";
      if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled)) console.error("[mentions]", e instanceof Error ? e.message : e);
      await prisma.$transaction([
        ...(e instanceof EndpointDisabled ? [] : [prisma.apiUsage.create({ data: { projectId: pilot.projectId, jobId, provider: "DATAFORSEO", endpoint: MENTIONS_ENDPOINT, costUsd: cost, units: 0, ok: false } })]),
        prisma.llmMentionQuery.update({ where: { id: q.id }, data: { status: "FAILED", costUsd: cost, error: message.slice(0, 300) } }),
        prisma.llmMentionPilot.update({ where: { id: pilotId }, data: { actualUsd: { increment: cost } } }),
      ]);
      // Kimlik/bakiye hatasında kalan sorguları boşuna denemeyelim.
      if (e instanceof DataForSeoError && (e.code === 40100 || e.code === 40200 || e.code === 40210)) {
        await prisma.llmMentionQuery.updateMany({ where: { pilotId, status: "PENDING", postedAt: null }, data: { status: "FAILED", error: "Önceki hata nedeniyle sorulmadı." } });
        break;
      }
    }
  }
  return finalize(pilotId);
}

async function finalize(pilotId: string, error?: string) {
  const qs = await prisma.llmMentionQuery.findMany({ where: { pilotId }, select: { status: true } });
  const done = qs.filter((q) => q.status === "DONE").length;
  const status = done === 0 ? "FAILED" : done < qs.length ? "PARTIAL" : "DONE";
  const p = await prisma.llmMentionPilot.update({ where: { id: pilotId }, data: { status, finishedAt: new Date(), ...(error ? { error } : {}) } });
  return { pilotId, status, actualUsd: Number(p.actualUsd), queries: qs.length, done };
}

export function pilotIdFrom(payload: Prisma.JsonValue): string | null {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).pilotId : null;
  return typeof id === "string" ? id : null;
}

/** Ekran: son pilot, sorgu özetleri ve öğeler. */
export async function pilotView(projectId: string) {
  const pilot = await prisma.llmMentionPilot.findFirst({
    where: { projectId },
    orderBy: { startedAt: "desc" },
    include: { queries: { orderBy: { order: "asc" }, include: { items: { orderBy: [{ aiSearchVolume: { sort: "desc", nulls: "last" } }] } } } },
  });
  if (!pilot) return null;
  const items = pilot.queries.flatMap((q) => q.items);
  const compCount = new Map<string, number>();
  for (const it of items) for (const d of it.competitors) compCount.set(d, (compCount.get(d) ?? 0) + 1);
  const kw = pilot.queries.filter((q) => q.kind === "KEYWORD");
  const kwItems = kw.flatMap((q) => q.items);
  return {
    pilot,
    summary: {
      queries: pilot.queries.length,
      done: pilot.queries.filter((q) => q.status === "DONE").length,
      items: items.length,
      keywordItems: kwItems.length,
      keywordSelfMentioned: kwItems.filter((i) => i.selfMentioned).length,
      keywordSelfCited: kwItems.filter((i) => i.selfCited).length,
      brandItems: pilot.queries.find((q) => q.kind === "BRAND")?.items.length ?? null,
      domainItems: pilot.queries.find((q) => q.kind === "DOMAIN")?.items.length ?? null,
      competitors: [...compCount.entries()].map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count),
    },
  };
}

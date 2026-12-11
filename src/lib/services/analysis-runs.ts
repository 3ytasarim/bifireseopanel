import "server-only";
import type { AnalysisKind, Prisma, RunTrigger } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import {
  ANALYSIS_ENDPOINT,
  ANALYSIS_LIMITS,
  ANALYSIS_NEEDS,
  AnalysisTaskError,
  competitorRows,
  estimateAnalysis,
  intersectionBody,
  intersectionRows,
  liveItems,
  mentionRows,
  mentionsBody,
  serpCompetitorsBody,
} from "@/lib/providers/dataforseo-analysis";
import { normalizeDomain } from "@/lib/serp/core";
import { latestBalance } from "./dataforseo-account";
import { reserveBudget, withReservation } from "./budget";
import { EndpointDisabled, RunRefused, dataForSeoClient } from "./dataforseo-client";

/**
 * Faz 5 Adım 5 — tek istekli ücretli analizler (AnalysisRun):
 *  SERP_COMPETITORS (Labs, aktif kelimeler), DOMAIN_INTERSECTION (Labs, Bifire × rakip), CONTENT_MENTIONS (Content Analysis).
 * Çift ödeme koruması: istekten hemen önce `params.sentAt` yazılır; bu işaretle yeniden çalıştırılan iş isteği tekrar
 * göndermez, çalıştırmayı "yarıda kaldı" diye kapatır.
 */

export const ANALYSIS_LABEL: Record<AnalysisKind, string> = {
  SERP_COMPETITORS: "Organik rakip keşfi",
  DOMAIN_INTERSECTION: "Ortak kelimeler",
  CONTENT_MENTIONS: "Web'de marka anılmaları",
};
const FAMILY: Record<AnalysisKind, "labs" | "content_analysis"> = { SERP_COMPETITORS: "labs", DOMAIN_INTERSECTION: "labs", CONTENT_MENTIONS: "content_analysis" };
const STALE_MS = 2 * 3600_000;

export type AnalysisParams = { keywords?: number; competitor?: string; competitorId?: string; term?: string; sentAt?: string };

async function selfDomain(projectId: string) {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } });
  return normalizeDomain(p.siteUrl) ?? p.siteUrl;
}

/** Aranacak marka: AI ayarlarındaki ilk marka yazımı. */
export async function brandTerm(projectId: string) {
  const ai = await getSetting(projectId, "ai");
  return ai.brandTerms[0] ?? "Bifire";
}

/** Analizi açar (ağ çağrısı yok). Reddeder: uç pasif, bakiye eşiği, tek çalıştırma sınırı, aynı türde süren analiz, bütçe. */
export async function startAnalysis(
  projectId: string,
  kind: AnalysisKind,
  input: { trigger: RunTrigger; competitorId?: string; createdById?: string | null; jobId?: string | null },
) {
  await dataForSeoClient(projectId, { needs: [ANALYSIS_NEEDS[kind]] });
  const [bal, balance] = await Promise.all([latestBalance(), getSetting(projectId, "balance")]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, balance.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
  const estimatedUsd = estimateAnalysis(kind);
  if (estimatedUsd > balance.maxCostPerRunUsd) throw new RunRefused(`Tahmini maliyet (${estimatedUsd.toFixed(4)} USD) tek çalıştırma üst sınırını aşıyor.`);

  const params: AnalysisParams = {};
  if (kind === "SERP_COMPETITORS") {
    const count = await prisma.keyword.count({ where: { projectId, active: true } });
    if (!count) throw new RunRefused("Aktif kelime yok. Önce Anahtar Kelimeler'den kelime ekleyin.");
    params.keywords = Math.min(count, ANALYSIS_LIMITS.competitorsKeywords);
  } else if (kind === "DOMAIN_INTERSECTION") {
    const c = input.competitorId ? await prisma.competitor.findFirst({ where: { id: input.competitorId, projectId }, select: { id: true, domain: true } }) : null;
    if (!c) throw new RunRefused("Rakip seçin.");
    params.competitor = c.domain;
    params.competitorId = c.id;
  } else {
    params.term = await brandTerm(projectId);
  }

  const stale = await prisma.analysisRun.findMany({ where: { projectId, kind, status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_MS) } }, select: { id: true } });
  for (const r of stale) await prisma.analysisRun.update({ where: { id: r.id }, data: { status: "FAILED", finishedAt: new Date(), error: "Analiz zamanında bitmedi." } });
  if (await prisma.analysisRun.findFirst({ where: { projectId, kind, status: "RUNNING" }, select: { id: true } })) throw new RunRefused(`Süren bir "${ANALYSIS_LABEL[kind]}" analizi var. Bitince yeniden deneyin.`);

  const resv = await reserveBudget(projectId, {
    family: FAMILY[kind],
    label: `${ANALYSIS_LABEL[kind]}${params.competitor ? ` (${params.competitor})` : ""}`,
    estimatedUsd,
    trigger: input.trigger,
    createdById: input.createdById,
    query: { kind: `analysis:${kind}`, inputs: { competitor: params.competitor ?? null, term: params.term ?? null, keywords: params.keywords ?? null } },
  });
  return withReservation(resv, "analysis", () =>
    prisma.analysisRun.create({
      data: { projectId, kind, trigger: input.trigger, params: params as Prisma.InputJsonValue, estimatedUsd, jobId: input.jobId ?? null, createdById: input.createdById ?? null },
      select: { id: true, estimatedUsd: true },
    }),
  );
}

/** Elle başlatma: açar ve worker'a iş bırakır. */
export async function requestAnalysis(projectId: string, kind: AnalysisKind, actorId: string, competitorId?: string) {
  const run = await startAnalysis(projectId, kind, { trigger: "MANUAL", createdById: actorId, competitorId });
  await enqueue({ type: "analysis.run", projectId, payload: { runId: run.id }, paid: true, maxAttempts: 1, createdById: actorId });
  return run;
}

async function close(runId: string, data: Prisma.AnalysisRunUpdateInput) {
  return prisma.analysisRun.update({ where: { id: runId }, data: { ...data, finishedAt: new Date() } });
}

/** Analizi çalıştırır (tek istek). */
export async function runAnalysis(runId: string, jobId: string | null = null) {
  const run = await prisma.analysisRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== "RUNNING") return { runId, skipped: true };
  const params = (run.params ?? {}) as AnalysisParams;
  if (params.sentAt) {
    await close(runId, { status: "FAILED", error: "Önceki deneme yarıda kaldı; ücret alınmış olabilir, istek yeniden gönderilmedi." });
    return { runId, status: "FAILED" };
  }
  const projectId = run.projectId;
  const endpoint = ANALYSIS_ENDPOINT[run.kind];
  let sent = false;
  try {
    const c = await dataForSeoClient(projectId, { needs: [ANALYSIS_NEEDS[run.kind]] });
    const [m, self] = await Promise.all([getSetting(projectId, "measurement"), selfDomain(projectId)]);
    const loc = { locationCode: m.locationCode, languageCode: m.languageCode };
    let body: Record<string, unknown>;
    if (run.kind === "SERP_COMPETITORS") {
      const kws = await prisma.keyword.findMany({ where: { projectId, active: true }, select: { text: true, volumes: { orderBy: { month: "desc" }, take: 1, select: { volume: true } } } });
      kws.sort((a, b) => (b.volumes[0]?.volume ?? -1) - (a.volumes[0]?.volume ?? -1));
      body = serpCompetitorsBody(kws.map((k) => k.text), loc);
    } else if (run.kind === "DOMAIN_INTERSECTION") {
      body = intersectionBody(self, params.competitor!, loc);
    } else {
      body = mentionsBody(params.term ?? (await brandTerm(projectId)));
    }
    await prisma.analysisRun.update({ where: { id: runId }, data: { params: { ...params, sentAt: new Date().toISOString() } as Prisma.InputJsonValue, jobId } });
    sent = true;
    const r = await liveItems(c.creds, run.kind, body, c.opts);
    const cost = Math.round(r.costUsd * 1e6) / 1e6;
    const rows = run.kind === "SERP_COMPETITORS" ? competitorRows(r.items) : run.kind === "DOMAIN_INTERSECTION" ? intersectionRows(r.items) : mentionRows(r.items, self);
    await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint, costUsd: cost, units: rows.length, ok: true } });
    await close(runId, { status: "DONE", actualUsd: cost, rowCount: rows.length, result: { rows, total: r.total, self } as unknown as Prisma.InputJsonValue });
    return { runId, status: "DONE", rows: rows.length, actualUsd: cost };
  } catch (e) {
    const cost = e instanceof AnalysisTaskError ? Math.round(e.costUsd * 1e6) / 1e6 : 0;
    const message = e instanceof DataForSeoError || e instanceof EndpointDisabled || e instanceof RunRefused ? e.message : "Beklenmeyen hata.";
    if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled || e instanceof RunRefused)) console.error("[analysis]", run.kind, e instanceof Error ? e.message : e);
    if (sent && !(e instanceof EndpointDisabled)) {
      await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint, costUsd: cost, units: 0, ok: false } });
    }
    // Belirsiz sonuçta (yanıt yok) ücret alınmış olabilir: maliyet bilinmiyor, çalıştırma yine kapanır.
    await close(runId, { status: "FAILED", actualUsd: cost, error: (e instanceof DataForSeoError && e.uncertain ? `${message} Ücret alınmış olabilir.` : message).slice(0, 300) });
    return { runId, status: "FAILED", error: message };
  }
}

/** Zamanlı aylık marka anılması: uç pasifse ücret almadan atlanır (SkipJob üst katmanda). */
export async function runScheduledMentions(projectId: string, jobId: string) {
  const existing = await prisma.analysisRun.findFirst({ where: { projectId, jobId, kind: "CONTENT_MENTIONS", status: "RUNNING" }, select: { id: true } });
  const run = existing ?? (await startAnalysis(projectId, "CONTENT_MENTIONS", { trigger: "SCHEDULED", jobId }));
  return runAnalysis(run.id, jobId);
}

export function analysisRunIdFrom(payload: Prisma.JsonValue): string | null {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).runId : null;
  return typeof id === "string" ? id : null;
}

/** Ekran: türün son tamamlanmış analizi (DOMAIN_INTERSECTION için rakip bazında) ve son çalıştırmalar. */
export async function latestAnalysis(projectId: string, kind: AnalysisKind, competitorId?: string) {
  const runs = await prisma.analysisRun.findMany({ where: { projectId, kind }, orderBy: { startedAt: "desc" }, take: 20 });
  const matches = (r: (typeof runs)[number]) => !competitorId || (r.params as AnalysisParams).competitorId === competitorId;
  const done = runs.find((r) => r.status === "DONE" && matches(r)) ?? null;
  const running = runs.find((r) => r.status === "RUNNING") ?? null;
  return { done, running, recent: runs.slice(0, 5) };
}

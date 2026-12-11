import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { LABS_ENDPOINT, LabsTaskError, rankedKeywords, type RankedKeyword } from "@/lib/providers/dataforseo-labs";
import type { ClientOpts, Creds } from "@/lib/providers/dataforseo-serp";
import { normalizeDomain } from "@/lib/serp/core";
import { COMP_LIMIT, COMP_MAX_RANK, estimateLabs, findOpportunities, SELF_LIMIT, SELF_MAX_RANK, type CompRanked } from "@/lib/labs/core";
import { assertActiveCapacity, insertKeywords } from "./keywords";
import { trackedFor } from "./backlinks";
import { RunRefused } from "./serp";
import { reserveBudget, withReservation } from "./budget";
import { EndpointDisabled, dataForSeoClient } from "./dataforseo-client";

/**
 * Aylık kelime fırsatları (DataForSEO Labs, canlı). Bifire'ın ilk 100 + takip edilen rakiplerin (en fazla 5) ilk 20 kelimesi;
 * fırsatlar yerelde hesaplanır. Tek iş içinde biter (~2 sn/istek). Tekrar deneme ödeme yapmaz.
 */
const STALE_MS = 2 * 3600_000;

type LabsClient = { creds: Creds; opts: ClientOpts };
export type LabsDeps = { client?: LabsClient };

async function client(projectId: string, deps?: LabsDeps): Promise<LabsClient> {
  if (deps?.client) return deps.client;
  return dataForSeoClient(projectId, { needs: ["labs.ranked_keywords"] });
}

export async function labsEstimate(projectId: string) {
  const tracked = await trackedFor(projectId);
  return { tracked, estimatedUsd: estimateLabs(tracked.length) };
}

export async function startLabsRun(projectId: string, input: { trigger: "SCHEDULED" | "MANUAL"; jobId?: string | null; createdById?: string | null }, deps?: LabsDeps) {
  await client(projectId, deps);
  const [{ tracked, estimatedUsd }, balance] = await Promise.all([labsEstimate(projectId), getSetting(projectId, "balance")]);
  if (tracked.length < 1) throw new RunRefused("Kelime fırsatı için en az 1 aktif rakip gerekir (pazar yerleri sayılmaz).");
  if (estimatedUsd > balance.maxCostPerRunUsd) throw new RunRefused(`Tahmini maliyet (${estimatedUsd.toFixed(4)} USD) tek çalıştırma üst sınırını (${balance.maxCostPerRunUsd} USD) aşıyor.`);
  const stale = await prisma.labsRun.findMany({ where: { projectId, status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_MS) } }, select: { id: true } });
  for (const r of stale) await prisma.labsRun.update({ where: { id: r.id }, data: { status: "FAILED", finishedAt: new Date(), error: "Çalıştırma zamanında bitmedi." } });
  if (await prisma.labsRun.findFirst({ where: { projectId, status: "RUNNING" }, select: { id: true } })) throw new RunRefused("Süren bir kelime fırsatı hesabı var. Bitince yeniden deneyin.");
  const resv = await reserveBudget(projectId, {
    family: "labs",
    label: `Kelime fırsatları (${tracked.length} rakip)`,
    estimatedUsd,
    trigger: input.trigger,
    createdById: input.createdById,
    query: { kind: "ranked_keywords", inputs: { tracked: tracked.map((t) => JSON.stringify(t)) } },
  });
  return withReservation(resv, "labs", () => prisma.labsRun.create({ data: { projectId, trigger: input.trigger, jobId: input.jobId ?? null, createdById: input.createdById ?? null, estimatedUsd } }));
}

type Ctx = { projectId: string; runId: string; jobId: string | null; c: LabsClient };

async function fetchRanked(ctx: Ctx, target: string, maxRank: number, limit: number): Promise<RankedKeyword[] | null> {
  const m = await getSetting(ctx.projectId, "measurement");
  try {
    const r = await rankedKeywords(ctx.c.creds, target, { maxRank, limit, locationCode: m.locationCode, languageCode: m.languageCode }, ctx.c.opts);
    const cost = Math.round(r.costUsd * 1e6) / 1e6;
    await prisma.$transaction([
      prisma.apiUsage.create({ data: { projectId: ctx.projectId, jobId: ctx.jobId, provider: "DATAFORSEO", endpoint: LABS_ENDPOINT, costUsd: cost, units: r.rows.length, ok: true } }),
      prisma.labsRun.update({ where: { id: ctx.runId }, data: { requestCount: { increment: 1 }, actualUsd: { increment: cost } } }),
    ]);
    return r.rows;
  } catch (e) {
    const cost = e instanceof LabsTaskError ? Math.round(e.costUsd * 1e6) / 1e6 : 0;
    const message = e instanceof DataForSeoError || e instanceof EndpointDisabled ? e.message : "Beklenmeyen hata.";
    if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled)) console.error("[labs]", target, e instanceof Error ? e.message : e);
    await prisma.$transaction([
      ...(e instanceof EndpointDisabled ? [] : [prisma.apiUsage.create({ data: { projectId: ctx.projectId, jobId: ctx.jobId, provider: "DATAFORSEO", endpoint: LABS_ENDPOINT, costUsd: cost, units: 0, ok: false } })]),
      prisma.labsRun.update({ where: { id: ctx.runId }, data: { requestCount: { increment: 1 }, failedCount: { increment: 1 }, actualUsd: { increment: cost }, error: `${target}: ${message}`.slice(0, 300) } }),
    ]);
    return null;
  }
}

export async function runLabs(runId: string, jobId: string | null = null, deps?: LabsDeps) {
  const run = await prisma.labsRun.findUniqueOrThrow({ where: { id: runId }, select: { projectId: true, status: true, requestCount: true } });
  if (run.status !== "RUNNING") return { runId, skipped: true };
  if (run.requestCount > 0) return finalize(runId);
  const projectId = run.projectId;
  const [c, project, tracked] = await Promise.all([client(projectId, deps), prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } }), trackedFor(projectId)]);
  const ctx: Ctx = { projectId, runId, jobId, c };
  const self = await fetchRanked(ctx, normalizeDomain(project.siteUrl) ?? project.siteUrl, SELF_MAX_RANK, SELF_LIMIT);
  if (!self) {
    await prisma.labsRun.update({ where: { id: runId }, data: { error: "Bifire'ın kelimeleri alınamadı; fırsat hesaplanmadı." } });
    return finalize(runId);
  }
  await prisma.labsRun.update({ where: { id: runId }, data: { selfRanked: self.length } });
  const comps: CompRanked[] = [];
  for (const t of tracked) {
    const rows = await fetchRanked(ctx, t.domain, COMP_MAX_RANK, COMP_LIMIT);
    if (rows) comps.push({ id: t.id, domain: t.domain, rows });
  }
  const opps = findOpportunities(self, comps);
  if (opps.length) {
    await prisma.keywordOpportunity.createMany({
      data: opps.map((o) => ({ runId, keyword: o.keyword, normalized: o.normalized, searchVolume: o.searchVolume, difficulty: o.difficulty, cpc: o.cpc, competitorIds: o.competitorIds, ranks: o.ranks as Prisma.InputJsonValue, bestRank: o.bestRank })),
      skipDuplicates: true,
    });
  }
  return finalize(runId);
}

async function finalize(runId: string) {
  const r = await prisma.labsRun.findUniqueOrThrow({ where: { id: runId }, select: { requestCount: true, failedCount: true } });
  const status = r.requestCount === 0 || r.failedCount >= r.requestCount ? "FAILED" : r.failedCount > 0 ? "PARTIAL" : "DONE";
  const run = await prisma.labsRun.update({ where: { id: runId }, data: { status, finishedAt: new Date() }, include: { _count: { select: { opportunities: true } } } });
  return { runId, status, actualUsd: Number(run.actualUsd), requests: run.requestCount, failed: run.failedCount, opportunities: run._count.opportunities };
}

export async function runScheduledLabs(projectId: string, jobId: string) {
  const existing = await prisma.labsRun.findFirst({ where: { projectId, jobId, status: "RUNNING" }, select: { id: true } });
  const run = existing ?? (await startLabsRun(projectId, { trigger: "SCHEDULED", jobId }));
  return runLabs(run.id, jobId);
}

export async function requestLabsNow(projectId: string, actorId: string) {
  const [bal, settings] = await Promise.all([latestBalance(), getSetting(projectId, "balance")]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, settings.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
  const run = await startLabsRun(projectId, { trigger: "MANUAL", createdById: actorId });
  await enqueue({ type: "labs.opportunities", projectId, payload: { runId: run.id }, paid: true, maxAttempts: 1, createdById: actorId });
  return run;
}

export function labsRunIdFrom(payload: Prisma.JsonValue): string | null {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).runId : null;
  return typeof id === "string" ? id : null;
}

async function opportunity(projectId: string, id: string) {
  const o = await prisma.keywordOpportunity.findFirst({ where: { id, run: { projectId } } });
  if (!o) throw new RuleError("Fırsat bulunamadı.");
  return o;
}

/** Fırsatı takip edilen kelimelere ekler (kaynak LABS). Varsa dokunmaz. */
export async function addOpportunityKeyword(projectId: string, id: string, actorId: string) {
  const o = await opportunity(projectId, id);
  const exists = await prisma.keyword.findUnique({ where: { projectId_normalized: { projectId, normalized: o.normalized } }, select: { id: true } });
  if (!exists) await assertActiveCapacity(projectId, 1);
  const r = await insertKeywords(projectId, [{ text: o.keyword, normalized: o.normalized }], { groupId: null, source: "LABS", createdById: actorId });
  await prisma.keywordOpportunity.update({ where: { id: o.id }, data: { addedKeywordAt: new Date() } });
  return { keyword: o.keyword, added: r.added > 0 };
}

/** Fırsatı içerik takvimine yeni satır olarak ekler (numara = en büyük + 1). Aynı hedef kelimeli satır varsa eklemez. */
export async function addOpportunityPlan(projectId: string, id: string) {
  const o = await opportunity(projectId, id);
  const existing = await prisma.contentPlanItem.findFirst({ where: { projectId, targetKeyword: { equals: o.keyword, mode: "insensitive" } }, select: { no: true } });
  if (existing) {
    await prisma.keywordOpportunity.update({ where: { id: o.id }, data: { addedPlanAt: new Date() } });
    return { no: existing.no, added: false };
  }
  const max = await prisma.contentPlanItem.aggregate({ where: { projectId }, _max: { no: true } });
  const no = (max._max.no ?? 0) + 1;
  await prisma.contentPlanItem.create({
    data: { projectId, no, title: o.keyword, targetKeyword: o.keyword, notes: `Kelime fırsatından eklendi (aylık hacim ${o.searchVolume ?? "?"}, zorluk ${o.difficulty ?? "?"}, en iyi rakip sırası ${o.bestRank}).` },
  });
  await prisma.keywordOpportunity.update({ where: { id: o.id }, data: { addedPlanAt: new Date() } });
  return { no, added: true };
}

/** Ekran: son tamamlanmış hesaplama, fırsatlar, rakip adları ve zaten takip edilen kelimeler. */
export async function labsOverview(projectId: string, opts: { minVolume?: number; maxDifficulty?: number } = {}) {
  const run = await prisma.labsRun.findFirst({ where: { projectId, status: { in: ["DONE", "PARTIAL"] } }, orderBy: { startedAt: "desc" } });
  if (!run) return null;
  const where: Prisma.KeywordOpportunityWhereInput = { runId: run.id };
  if (opts.minVolume) where.searchVolume = { gte: opts.minVolume };
  if (opts.maxDifficulty != null) where.OR = [{ difficulty: { lte: opts.maxDifficulty } }, { difficulty: null }];
  const [opps, total] = await Promise.all([prisma.keywordOpportunity.findMany({ where, take: OPP_PAGE }), prisma.keywordOpportunity.count({ where: { runId: run.id } })]);
  opps.sort((a, b) => b.competitorIds.length - a.competitorIds.length || (b.searchVolume ?? -1) - (a.searchVolume ?? -1) || a.bestRank - b.bestRank);
  const ids = [...new Set(opps.flatMap((o) => o.competitorIds))];
  const [comps, tracked] = await Promise.all([
    prisma.competitor.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    prisma.keyword.findMany({ where: { projectId, normalized: { in: opps.map((o) => o.normalized) } }, select: { normalized: true } }),
  ]);
  return { run, opps, total, names: new Map(comps.map((c) => [c.id, c.name])), tracked: new Set(tracked.map((k) => k.normalized)) };
}
const OPP_PAGE = 300;

import "server-only";
import type { BacklinkRunKind, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { BacklinkTaskError, blAnchors, blDomains, blEndpoint, blSeries, blSummary, type BlEndpoint } from "@/lib/providers/dataforseo-backlinks";
import type { ClientOpts, Creds } from "@/lib/providers/dataforseo-serp";
import { normalizeDomain } from "@/lib/serp/core";
import {
  ANCHOR_LIMIT,
  anchorRows,
  domainRow,
  estimateGap,
  estimateWeekly,
  GAP_LIMIT,
  gapDomains,
  importantLost,
  NEWLOST_LIMIT,
  round6,
  SERIES_WEEKS,
  seriesRows,
  since,
  TOP_LIMIT,
  trackedCompetitors,
  ymd,
} from "@/lib/backlinks/core";
import { BACKLINK_ALERT_PREFIX } from "./checks";
import { RunRefused } from "./serp";
import { reserveBudget, withReservation } from "./budget";
import { EndpointDisabled, dataForSeoClient } from "./dataforseo-client";

/**
 * Backlink verisi (DataForSEO Backlinks, canlı). next/* içe aktarmaz: worker ve web ortak kullanır.
 *  - Haftalık (WEEKLY): Bifire özet + 12 haftalık yeni/kayıp serisi + ilk 100 referans alan adı + son 7 günün yeni ve
 *    kaybedilen alan adları + ilk 20 anchor; takip edilen rakipler (en fazla 5) için özet + seri.
 *  - Aylık fırsat (GAP): Bifire ve rakiplerin ilk 1000 referans alan adı; en az 2 rakibe bağlanıp Bifire'a bağlanmayanlar.
 * Uçlar ~2 sn'de döner; çalıştırma tek iş içinde biter. Her çağrının gerçek ücreti api_usage'a yazılır.
 * Tekrar deneme ödeme yapmaz: aynı işin açtığı çalıştırma varsa yalnız kapatılır.
 */

export const ALERT_BACKLINK_LOST = `${BACKLINK_ALERT_PREFIX}lost`;
const STALE_MS = 2 * 3600_000;
const DAY = 86_400_000;

type BlClient = { creds: Creds; opts: ClientOpts };
export type BlDeps = { client?: BlClient; now?: Date };

async function client(projectId: string, deps?: BlDeps): Promise<BlClient> {
  if (deps?.client) return deps.client;
  return dataForSeoClient(projectId, { needs: ["backlinks.summary", "backlinks.referring_domains", "backlinks.anchors", "backlinks.new_lost"] });
}

export async function trackedFor(projectId: string) {
  const all = await prisma.competitor.findMany({ where: { projectId }, select: { id: true, domain: true, name: true, active: true, isMarketplace: true, createdAt: true } });
  return trackedCompetitors(all);
}

export async function backlinkEstimate(projectId: string, kind: BacklinkRunKind) {
  const tracked = await trackedFor(projectId);
  return { tracked, estimatedUsd: kind === "WEEKLY" ? estimateWeekly(tracked.length) : estimateGap(tracked.length) };
}

async function closeStale(projectId: string) {
  const stale = await prisma.backlinkRun.findMany({ where: { projectId, status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_MS) } }, select: { id: true } });
  for (const r of stale) await prisma.backlinkRun.update({ where: { id: r.id }, data: { status: "FAILED", finishedAt: new Date(), error: "Çalıştırma zamanında bitmedi." } });
}

/** Çalıştırmayı açar (ağ çağrısı yok). Reddeder: kimlik yok, fırsat için 2'den az rakip, tek çalıştırma üst sınırı, açık çalıştırma. */
export async function startBacklinkRun(projectId: string, input: { kind: BacklinkRunKind; trigger: "SCHEDULED" | "MANUAL"; jobId?: string | null; createdById?: string | null }, deps?: BlDeps) {
  await client(projectId, deps);
  const [{ tracked, estimatedUsd }, balance] = await Promise.all([backlinkEstimate(projectId, input.kind), getSetting(projectId, "balance")]);
  if (input.kind === "GAP" && tracked.length < 2) throw new RunRefused("Bağlantı fırsatı için en az 2 aktif rakip gerekir (pazar yerleri sayılmaz).");
  if (estimatedUsd > balance.maxCostPerRunUsd) throw new RunRefused(`Tahmini maliyet (${estimatedUsd.toFixed(4)} USD) tek çalıştırma üst sınırını (${balance.maxCostPerRunUsd} USD) aşıyor.`);
  await closeStale(projectId);
  if (await prisma.backlinkRun.findFirst({ where: { projectId, kind: input.kind, status: "RUNNING" }, select: { id: true } })) throw new RunRefused("Süren bir backlink çekimi var. Bitince yeniden deneyin.");
  const resv = await reserveBudget(projectId, {
    family: "backlinks",
    label: input.kind === "GAP" ? `Bağlantı fırsatları (${tracked.length} rakip)` : `Backlink verisi (${tracked.length + 1} alan adı)`,
    estimatedUsd,
    trigger: input.trigger,
    createdById: input.createdById,
    query: { kind: input.kind, inputs: { tracked: tracked.map((t) => JSON.stringify(t)) } },
  });
  return withReservation(resv, "backlinks", () => prisma.backlinkRun.create({ data: { projectId, kind: input.kind, trigger: input.trigger, jobId: input.jobId ?? null, createdById: input.createdById ?? null, estimatedUsd } }));
}

type Ctx = { projectId: string; runId: string; jobId: string | null; c: BlClient };

/** Tek çağrı: ücreti ve sonucu kaydeder; hata çalıştırmayı durdurmaz (null döner). */
async function step<T>(ctx: Ctx, endpoint: BlEndpoint, fn: () => Promise<{ data: T; costUsd: number }>, rows: (d: T) => number): Promise<T | null> {
  try {
    const r = await fn();
    const cost = round6(r.costUsd);
    await prisma.$transaction([
      prisma.apiUsage.create({ data: { projectId: ctx.projectId, jobId: ctx.jobId, provider: "DATAFORSEO", endpoint: blEndpoint(endpoint), costUsd: cost, units: rows(r.data), ok: true } }),
      prisma.backlinkRun.update({ where: { id: ctx.runId }, data: { requestCount: { increment: 1 }, actualUsd: { increment: cost } } }),
    ]);
    return r.data;
  } catch (e) {
    const cost = e instanceof BacklinkTaskError ? round6(e.costUsd) : 0;
    const message = e instanceof DataForSeoError || e instanceof EndpointDisabled ? e.message : "Beklenmeyen hata.";
    if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled)) console.error("[backlinks]", endpoint, e instanceof Error ? e.message : e);
    await prisma.$transaction([
      ...(e instanceof EndpointDisabled ? [] : [prisma.apiUsage.create({ data: { projectId: ctx.projectId, jobId: ctx.jobId, provider: "DATAFORSEO", endpoint: blEndpoint(endpoint), costUsd: cost, units: 0, ok: false } })]),
      prisma.backlinkRun.update({ where: { id: ctx.runId }, data: { requestCount: { increment: 1 }, failedCount: { increment: 1 }, actualUsd: { increment: cost }, error: `${endpoint}: ${message}`.slice(0, 300) } }),
    ]);
    return null;
  }
}

const count = (d: { items?: unknown[] | null }) => d.items?.length ?? 0;

async function snapshot(ctx: Ctx, target: string, competitorId: string | null, now: Date) {
  const from = ymd(new Date(now.getTime() - SERIES_WEEKS * 7 * DAY));
  const sum = await step(ctx, "summary", () => blSummary(ctx.c.creds, target, ctx.c.opts), () => 1);
  const ser = await step(ctx, "timeseries_new_lost_summary", () => blSeries(ctx.c.creds, target, from, ymd(now), ctx.c.opts), count);
  if (!sum && !ser) return;
  await prisma.backlinkSnapshot.create({
    data: {
      runId: ctx.runId,
      competitorId,
      domain: target,
      measuredAt: now,
      rank: sum?.rank ?? null,
      backlinks: sum?.backlinks ?? null,
      referringDomains: sum?.referring_domains ?? null,
      referringNofollow: sum?.referring_domains_nofollow ?? null,
      referringMain: sum?.referring_main_domains ?? null,
      brokenBacklinks: sum?.broken_backlinks ?? null,
      spamScore: sum?.backlinks_spam_score ?? null,
      weekly: (ser ? seriesRows(ser.items ?? []) : []) as Prisma.InputJsonValue,
    },
  });
}

export async function runWeekly(runId: string, jobId: string | null = null, deps?: BlDeps) {
  const run = await prisma.backlinkRun.findUniqueOrThrow({ where: { id: runId }, select: { projectId: true, status: true, requestCount: true } });
  if (run.status !== "RUNNING") return { runId, skipped: true };
  // Tekrar deneme: daha önce istek atıldıysa yeniden ödeme yapılmaz, çalıştırma olduğu gibi kapatılır.
  if (run.requestCount > 0) return finalize(runId);
  const now = deps?.now ?? new Date();
  const projectId = run.projectId;
  const [c, project, tracked] = await Promise.all([client(projectId, deps), prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } }), trackedFor(projectId)]);
  const self = normalizeDomain(project.siteUrl) ?? project.siteUrl;
  const ctx: Ctx = { projectId, runId, jobId, c };
  const weekAgo = new Date(now.getTime() - 7 * DAY);

  await snapshot(ctx, self, null, now);
  const top = await step(ctx, "referring_domains", () => blDomains(c.creds, self, { status: "live", orderBy: "rank,desc", limit: TOP_LIMIT }, c.opts), count);
  const fresh = await step(ctx, "referring_domains", () => blDomains(c.creds, self, { status: "live", orderBy: "first_seen,desc", limit: NEWLOST_LIMIT }, c.opts), count);
  const lost = await step(ctx, "referring_domains", () => blDomains(c.creds, self, { status: "lost", orderBy: "lost_date,desc", limit: NEWLOST_LIMIT }, c.opts), count);
  const anchors = await step(ctx, "anchors", () => blAnchors(c.creds, self, ANCHOR_LIMIT, c.opts), count);

  const rows: Prisma.BacklinkDomainCreateManyInput[] = [];
  const dedupe = <T extends { domain: string }>(xs: T[]) => [...new Map(xs.map((x) => [x.domain, x])).values()];
  if (top) rows.push(...dedupe((top.items ?? []).map(domainRow)).map((r) => ({ ...r, runId, kind: "TOP" as const })));
  if (fresh) rows.push(...since((fresh.items ?? []).map(domainRow), (r) => r.firstSeen, weekAgo).map((r) => ({ ...r, runId, kind: "NEW" as const })));
  if (lost) rows.push(...since((lost.items ?? []).map(domainRow), (r) => r.lostDate, weekAgo).map((r) => ({ ...r, runId, kind: "LOST" as const })));
  if (rows.length) await prisma.backlinkDomain.createMany({ data: rows, skipDuplicates: true });
  if (anchors) {
    const a = anchorRows(anchors.items ?? []);
    if (a.length) await prisma.backlinkAnchor.createMany({ data: a.map((x) => ({ ...x, runId })), skipDuplicates: true });
  }
  for (const comp of tracked) await snapshot(ctx, comp.domain, comp.id, now);
  return finalize(runId, lost ? rows.filter((r) => r.kind === "LOST").map((r) => ({ domain: r.domain, rank: r.rank ?? null, spamScore: r.spamScore ?? null })) : null);
}

export async function runGap(runId: string, jobId: string | null = null, deps?: BlDeps) {
  const run = await prisma.backlinkRun.findUniqueOrThrow({ where: { id: runId }, select: { projectId: true, status: true, requestCount: true } });
  if (run.status !== "RUNNING") return { runId, skipped: true };
  if (run.requestCount > 0) return finalize(runId);
  const projectId = run.projectId;
  const [c, project, tracked] = await Promise.all([client(projectId, deps), prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } }), trackedFor(projectId)]);
  const selfDomain = normalizeDomain(project.siteUrl) ?? project.siteUrl;
  const ctx: Ctx = { projectId, runId, jobId, c };
  const list = (target: string) => step(ctx, "referring_domains", () => blDomains(c.creds, target, { status: "live", orderBy: "rank,desc", limit: GAP_LIMIT }, c.opts), count);

  const self = await list(selfDomain);
  if (!self) {
    await prisma.backlinkRun.update({ where: { id: runId }, data: { error: "Bifire'ın referans alan adları alınamadı; fırsat hesaplanmadı." } });
    return finalize(runId);
  }
  const comps: { id: string; domain: string; items: { domain: string; rank: number | null; backlinks: number | null }[] }[] = [];
  for (const t of tracked) {
    const r = await list(t.domain);
    if (r) comps.push({ id: t.id, domain: t.domain, items: (r.items ?? []).map(domainRow) });
  }
  const gaps = gapDomains({ domain: selfDomain, linking: new Set((self.items ?? []).map((i) => domainRow(i).domain)) }, comps);
  if (gaps.length) await prisma.backlinkGap.createMany({ data: gaps.map((g) => ({ runId, domain: g.domain, rank: g.rank, competitorIds: g.competitorIds, perCompetitor: g.perCompetitor })), skipDuplicates: true });
  return finalize(runId);
}

async function finalize(runId: string, lostRows: { domain: string; rank: number | null; spamScore: number | null }[] | null = null) {
  const r = await prisma.backlinkRun.findUniqueOrThrow({ where: { id: runId }, select: { projectId: true, kind: true, requestCount: true, failedCount: true } });
  const status = r.requestCount === 0 || r.failedCount >= r.requestCount ? "FAILED" : r.failedCount > 0 ? "PARTIAL" : "DONE";
  const run = await prisma.backlinkRun.update({ where: { id: runId }, data: { status, finishedAt: new Date() } });
  const alerts = r.kind === "WEEKLY" && lostRows ? await reconcileLostAlerts(r.projectId, runId, lostRows) : null;
  return { runId, status, actualUsd: Number(run.actualUsd), requests: run.requestCount, failed: run.failedCount, alerts };
}

/** Önemli kayıp uyarıları: bu haftanın önemli kayıpları açılır, önceki haftanınkiler kapanır (bilgi amaçlı, bir hafta açık kalır). */
async function reconcileLostAlerts(projectId: string, runId: string, lost: { domain: string; rank: number | null; spamScore: number | null }[]) {
  const now = new Date();
  const important = importantLost(lost);
  const open = await prisma.alert.findMany({ where: { projectId, type: ALERT_BACKLINK_LOST, resolvedAt: null }, select: { id: true, key: true } });
  const keys = new Set(important.map((l) => l.domain));
  const toResolve = open.filter((a) => !keys.has(a.key));
  if (toResolve.length) await prisma.alert.updateMany({ where: { id: { in: toResolve.map((a) => a.id) } }, data: { resolvedAt: now } });
  const openKeys = new Set(open.map((a) => a.key));
  let opened = 0;
  for (const l of important) {
    if (openKeys.has(l.domain)) continue;
    await prisma.alert.create({ data: { projectId, type: ALERT_BACKLINK_LOST, key: l.domain, severity: "MEDIUM", title: `Önemli bağlantı kaybedildi: ${l.domain} (rank ${l.rank})`, detail: { runId, rank: l.rank } as Prisma.InputJsonValue, openedAt: now, lastSeenAt: now } });
    opened++;
  }
  return { opened, resolved: toResolve.length };
}

/** Zamanlı çekim. İş tekrar deneniyorsa aynı işin açtığı çalıştırma kapatılır (yeniden ödeme yok). */
export async function runScheduledBacklinks(projectId: string, jobId: string, kind: BacklinkRunKind) {
  const existing = await prisma.backlinkRun.findFirst({ where: { projectId, jobId, status: "RUNNING" }, select: { id: true } });
  const run = existing ?? (await startBacklinkRun(projectId, { kind, trigger: "SCHEDULED", jobId }));
  return kind === "WEEKLY" ? runWeekly(run.id, jobId) : runGap(run.id, jobId);
}

export async function requestBacklinksNow(projectId: string, kind: BacklinkRunKind, actorId: string) {
  const [bal, settings] = await Promise.all([latestBalance(), getSetting(projectId, "balance")]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, settings.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
  const run = await startBacklinkRun(projectId, { kind, trigger: "MANUAL", createdById: actorId });
  await enqueue({ type: kind === "WEEKLY" ? "backlinks.weekly" : "backlinks.gap", projectId, payload: { runId: run.id }, paid: true, maxAttempts: 1, createdById: actorId });
  return run;
}

export function blRunIdFrom(payload: Prisma.JsonValue): string | null {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).runId : null;
  return typeof id === "string" ? id : null;
}

import "server-only";
import type { GeneralAnalysis, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { localProfilesBlock } from "./gbp-view";
import { leadsBlock } from "./crm-view";
import { paidAllowed } from "@/lib/balance";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { PLATFORM_LABEL } from "@/lib/ai/core";
import { ISSUE_RULES } from "@/lib/site/issues";
import {
  assess,
  COLLECT_LABEL,
  faz3Actions,
  GENERAL_REPORT_VERSION,
  planCollection,
  planTotal,
  rankBuckets,
  type CollectKey,
  type CostLine,
  type GeneralReport,
  type PlanItem,
} from "@/lib/reports/general";
import { competitorTable, groupTop10, significantMoves } from "@/lib/reports/rankings";
import { addDays, buildActions, dayDate, totals, typeGroup, TYPE_GROUPS, ymd, type ActionSignals } from "@/lib/reports/weekly";
import { aiEstimate, finalizeRun, processRun, startAiRun, type AiDeps } from "./ai";
import { runOverview } from "./ai-view";
import { backlinkEstimate, runWeekly, startBacklinkRun, type BlDeps } from "./backlinks";
import { gapOverview, weeklyOverview } from "./backlinks-view";
import { alertRecipients } from "./checks";
import { citationOverview } from "./citations";
import { latestBalance } from "./dataforseo-account";
import { labsEstimate, labsOverview, runLabs, startLabsRun, type LabsDeps } from "./labs";
import { healthSignals } from "./report-monthly";
import { rankingPairs } from "./report-data";
import { ctrSignals, integrationConnected, psiSection } from "./report-weekly";
import { dataForSeoConfigured, RunRefused } from "./serp";
import { deliverReport } from "./reports";

/**
 * Genel analiz (Faz 3 Adım 4): tahmin → onay → arka planda taze veri → dondurulmuş rapor (+ isteğe bağlı e-posta).
 * Ücretli çalıştırmalar onay anında açılır (ret hemen görünür); iş yalnız onları yürütür ve raporu kurar.
 */

/** Betik/test için: sahte istemciler; `configured` ve `balanceUsd` kimlik ve bakiye okumasının yerine geçer. */
export type GeneralDeps = { bl?: BlDeps; labs?: LabsDeps; ai?: AiDeps; now?: Date; aiBudgetMs?: number; configured?: boolean; balanceUsd?: number | null };

/** AI testi bu süreden uzun sürerse eldeki yanıtlarla rapor kurulur. */
export const GENERAL_MAX_WAIT_MS = 6 * 3600_000;

const istanbulToday = (now: Date) => ymd(new Date(now.getTime() + 3 * 3_600_000));

/** Ekran ve onay için kalem kalem tahmin. */
export async function generalEstimate(projectId: string, now = new Date(), deps: Pick<GeneralDeps, "configured" | "balanceUsd"> = {}) {
  const [configured, bl, labs, ai, blLast, labsLast, aiLast, balance, settings] = await Promise.all([
    deps.configured ?? dataForSeoConfigured(projectId),
    backlinkEstimate(projectId, "WEEKLY"),
    labsEstimate(projectId),
    aiEstimate(projectId),
    prisma.backlinkRun.findFirst({ where: { projectId, kind: "WEEKLY", status: { in: ["DONE", "PARTIAL"] } }, orderBy: { startedAt: "desc" }, select: { startedAt: true } }),
    prisma.labsRun.findFirst({ where: { projectId, status: { in: ["DONE", "PARTIAL"] } }, orderBy: { startedAt: "desc" }, select: { startedAt: true } }),
    prisma.aiRun.findFirst({ where: { projectId, doneCount: { gt: 0 } }, orderBy: { startedAt: "desc" }, select: { startedAt: true } }),
    latestBalance(),
    getSetting(projectId, "balance"),
  ]);
  const items = planCollection({
    now,
    configured,
    backlinks: { lastAt: blLast?.startedAt ?? null, estimatedUsd: bl.estimatedUsd, tracked: bl.tracked.length },
    labs: { lastAt: labsLast?.startedAt ?? null, estimatedUsd: labs.estimatedUsd, tracked: labs.tracked.length },
    ai: { lastAt: aiLast?.startedAt ?? null, estimatedUsd: ai.estimatedUsd, prompts: ai.prompts, remainingUsd: ai.remainingUsd },
  });
  const balanceUsd = deps.balanceUsd !== undefined ? deps.balanceUsd : balance ? Number(balance.balanceUsd) : null;
  return { items, totalUsd: planTotal(items), balanceUsd, balanceAt: balance?.takenAt ?? null, paidAllowed: paidAllowed(balanceUsd, settings.pausePaidBelowUsd), pauseBelowUsd: settings.pausePaidBelowUsd, aiCalls: ai.calls };
}

async function abortRuns(ids: { bl?: string; labs?: string; ai?: string }, reason: string) {
  const data = { status: "FAILED" as const, finishedAt: new Date(), error: reason };
  if (ids.bl) await prisma.backlinkRun.update({ where: { id: ids.bl }, data });
  if (ids.labs) await prisma.labsRun.update({ where: { id: ids.labs }, data });
  if (ids.ai) {
    await prisma.aiAnswer.updateMany({ where: { runId: ids.ai, status: "PENDING" }, data: { status: "FAILED", error: reason } });
    await prisma.aiRun.update({ where: { id: ids.ai }, data });
  }
}

/**
 * Onay: seçilen kalemlerin çalıştırmalarını açar (ağ çağrısı yok), analizi kaydeder ve işi kuyruğa bırakır.
 * Bir çalıştırma reddedilirse öncekiler ücretsiz kapatılır ve ret mesajı döner.
 */
export async function requestGeneral(projectId: string, input: { keys: CollectKey[]; sendEmail: boolean; actorId: string | null }, deps: GeneralDeps = {}) {
  const now = deps.now ?? new Date();
  if (await activeAnalysis(projectId, now)) throw new RunRefused("Süren bir genel analiz var. Bitince yenisini başlatın.");

  const est = await generalEstimate(projectId, now, deps);
  const wanted = new Set(input.keys);
  const items: PlanItem[] = est.items.map((i) => ({ ...i, refresh: i.available && wanted.has(i.key) }));
  const selected = items.filter((i) => i.refresh);
  if (selected.length && !est.paidAllowed) {
    throw new RunRefused(est.balanceUsd === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${est.balanceUsd.toFixed(2)} USD) duraklatma eşiğinin altında. Yeniden ölçmeden (mevcut veriyle) üretebilirsiniz.`);
  }

  const ids: { bl?: string; labs?: string; ai?: string } = {};
  const base = { trigger: "MANUAL" as const, createdById: input.actorId };
  try {
    if (wanted.has("backlinks") && items[0].refresh) ids.bl = (await startBacklinkRun(projectId, { ...base, kind: "WEEKLY" }, deps.bl)).id;
    if (wanted.has("labs") && items[1].refresh) ids.labs = (await startLabsRun(projectId, base, deps.labs)).id;
    if (wanted.has("ai") && items[2].refresh) ids.ai = (await startAiRun(projectId, { ...base, allowFull: true }, deps.ai)).id;
  } catch (e) {
    await abortRuns(ids, "Genel analiz başlatılamadı; bu çalıştırma iptal edildi (ücret yok).");
    throw e;
  }

  const analysis = await prisma.generalAnalysis.create({
    data: {
      projectId,
      items: items as unknown as Prisma.InputJsonValue,
      estimatedUsd: planTotal(items),
      blRunId: ids.bl ?? null,
      labsRunId: ids.labs ?? null,
      aiRunId: ids.ai ?? null,
      sendEmail: input.sendEmail,
      createdById: input.actorId,
    },
  });
  await enqueue({ type: "report.general", projectId, payload: { analysisId: analysis.id }, paid: false, maxAttempts: 3, createdById: input.actorId });
  return analysis;
}

export function analysisIdFrom(payload: Prisma.JsonValue): string | null {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).analysisId : null;
  return typeof id === "string" ? id : null;
}

async function safely(label: string, fail: (msg: string) => Promise<unknown>, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 280) : "Beklenmeyen hata.";
    console.error("[general]", label, msg);
    await fail(msg);
  }
}

/**
 * İş: açık çalıştırmaları yürütür; AI testi bitmediyse kendini yeniden kuyruğa bırakır.
 * Hepsi bitince raporu kurar. Rapor zaten varsa hiçbir şey yapmaz (tekrar deneme güvenli).
 */
export async function runGeneral(analysisId: string, jobId: string | null, deps: GeneralDeps = {}) {
  const a = await prisma.generalAnalysis.findUniqueOrThrow({ where: { id: analysisId } });
  if (a.reportId || a.status !== "COLLECTING") return { analysisId, skipped: true };
  const now = deps.now ?? new Date();

  if (a.blRunId) {
    const id = a.blRunId;
    const run = await prisma.backlinkRun.findUnique({ where: { id }, select: { status: true } });
    if (run?.status === "RUNNING") await safely("backlinks", (error) => prisma.backlinkRun.update({ where: { id }, data: { status: "FAILED", finishedAt: new Date(), error } }), () => runWeekly(id, jobId, deps.bl));
  }
  if (a.labsRunId) {
    const id = a.labsRunId;
    const run = await prisma.labsRun.findUnique({ where: { id }, select: { status: true } });
    if (run?.status === "RUNNING") await safely("labs", (error) => prisma.labsRun.update({ where: { id }, data: { status: "FAILED", finishedAt: new Date(), error } }), () => runLabs(id, jobId, deps.labs));
  }
  if (a.aiRunId) {
    const id = a.aiRunId;
    const run = await prisma.aiRun.findUnique({ where: { id }, select: { status: true } });
    if (run?.status === "RUNNING") {
      const expired = now.getTime() - a.createdAt.getTime() > GENERAL_MAX_WAIT_MS;
      if (expired) {
        await prisma.aiAnswer.updateMany({ where: { runId: id, status: "PENDING" }, data: { status: "TIMEOUT", error: "Genel analiz için beklenen sürede yanıtlanmadı." } });
        await finalizeRun(id);
      } else {
        let finished = true;
        await safely("ai", (error) => abortRuns({ ai: id }, error), async () => {
          finished = (await processRun(id, jobId, deps.aiBudgetMs, deps.ai)).finished;
        });
        if (!finished) {
          await enqueue({ type: "report.general", projectId: a.projectId, payload: { analysisId }, paid: false, maxAttempts: 3, createdById: a.createdById });
          return { analysisId, waiting: true };
        }
      }
    }
  }
  return completeGeneral(a, now);
}

async function completeGeneral(a: GeneralAnalysis, now: Date) {
  const data = await buildGeneralReport(a.projectId, a, now);
  const report = await prisma.$transaction(async (tx) => {
    const r = await tx.report.create({
      data: { projectId: a.projectId, kind: "GENERAL", trigger: "MANUAL", periodStart: dayDate(data.period.start), periodEnd: dayDate(data.period.end), data: data as unknown as Prisma.InputJsonValue, createdById: a.createdById },
    });
    await tx.generalAnalysis.update({ where: { id: a.id }, data: { status: "DONE", reportId: r.id, actualUsd: data.cost.actualUsd, finishedAt: new Date(), error: null } });
    return r;
  });
  let mail: unknown = null;
  if (a.sendEmail) {
    const user = a.createdById ? await prisma.user.findUnique({ where: { id: a.createdById }, select: { email: true } }) : null;
    const to = user ? [user.email] : await alertRecipients(a.projectId);
    mail = await deliverReport(report.id, to).catch((e: Error) => ({ sent: false, reason: e.message }));
  }
  return { analysisId: a.id, reportId: report.id, actualUsd: data.cost.actualUsd, mail };
}

/** Son deneme de başarısız olduysa analiz kapatılır (panelde hata görünür). */
export async function failGeneral(analysisId: string, message: string) {
  await prisma.generalAnalysis.updateMany({ where: { id: analysisId, status: "COLLECTING" }, data: { status: "FAILED", error: message.slice(0, 300), finishedAt: new Date() } });
}

// ───────────────────────────── Rapor verisi ─────────────────────────────

type Ids = Pick<GeneralAnalysis, "items" | "estimatedUsd" | "blRunId" | "labsRunId" | "aiRunId">;

async function costLines(a: Ids, have: Record<CollectKey, string | null>) {
  const planned = (Array.isArray(a.items) ? (a.items as unknown as PlanItem[]) : []).filter((i) => i && typeof i.key === "string");
  const [bl, labs, ai] = await Promise.all([
    a.blRunId ? prisma.backlinkRun.findUnique({ where: { id: a.blRunId }, select: { actualUsd: true, status: true, startedAt: true } }) : null,
    a.labsRunId ? prisma.labsRun.findUnique({ where: { id: a.labsRunId }, select: { actualUsd: true, status: true, startedAt: true } }) : null,
    a.aiRunId ? prisma.aiRun.findUnique({ where: { id: a.aiRunId }, select: { actualUsd: true, status: true, startedAt: true } }) : null,
  ]);
  const runs: Record<CollectKey, { actualUsd: Prisma.Decimal; status: string; startedAt: Date } | null> = { backlinks: bl, labs, ai };
  const STATUS: Record<string, string> = { DONE: "tamam", PARTIAL: "kısmen", FAILED: "başarısız", RUNNING: "sürüyor" };
  return (["backlinks", "labs", "ai"] as CollectKey[]).map((key): CostLine => {
    const run = runs[key];
    const est = planned.find((p) => p.key === key);
    if (run) return { key, label: COLLECT_LABEL[key], mode: "fresh", estimatedUsd: est?.estimatedUsd ?? 0, actualUsd: Number(run.actualUsd), at: run.startedAt.toISOString(), status: STATUS[run.status] ?? run.status };
    return { key, label: COLLECT_LABEL[key], mode: have[key] ? "reused" : "none", estimatedUsd: 0, actualUsd: 0, at: have[key] };
  });
}

async function healthBlock(projectId: string, now: Date, signals: ActionSignals): Promise<GeneralReport["health"]> {
  const [pages, issues, alerts, inspections, crawl, bingIssues, bingIntegration, psi] = await Promise.all([
    prisma.page.findMany({ where: { projectId, status: { in: ["PUBLISHED", "DRAFT"] } }, select: { url: true, status: true, type: true } }),
    prisma.crawlIssue.findMany({ where: { projectId, resolvedAt: null }, select: { type: true, severity: true } }),
    prisma.alert.count({ where: { projectId, resolvedAt: null } }),
    prisma.urlInspection.findMany({ where: { projectId }, select: { url: true, verdict: true } }),
    prisma.crawlRun.findFirst({ where: { projectId, status: "DONE" }, orderBy: { startedAt: "desc" }, select: { finishedAt: true, startedAt: true } }),
    prisma.bingCrawlIssue.count({ where: { projectId } }),
    prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "BING" } }, select: { status: true } }),
    psiSection(projectId, now, signals),
    healthSignals(projectId, signals),
  ]);
  const published = pages.filter((p) => p.status === "PUBLISHED");
  const byType = new Map<string, number>();
  for (const p of published) byType.set(typeGroup(p.type), (byType.get(typeGroup(p.type)) ?? 0) + 1);
  const open = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  const byIssue = new Map<string, { label: string; severity: (typeof issues)[number]["severity"]; count: number }>();
  for (const i of issues) {
    open[i.severity]++;
    const r = byIssue.get(i.type) ?? { label: ISSUE_RULES[i.type]?.label ?? i.type, severity: i.severity, count: 0 };
    r.count++;
    byIssue.set(i.type, r);
  }
  const rank = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  const live = new Set(published.map((p) => p.url));
  const inspected = inspections.filter((i) => live.has(i.url) && i.verdict);
  const mobile = psi.state === "ok" ? psi.rows.filter((r) => r.strategy === "mobile" && r.performance !== null) : [];
  return {
    pages: { published: published.length, drafts: pages.length - published.length, byType: TYPE_GROUPS.filter((g) => byType.has(g)).map((g) => ({ group: g, count: byType.get(g)! })) },
    issues: { open, top: [...byIssue.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count).slice(0, 8), lastCrawl: crawl ? (crawl.finishedAt ?? crawl.startedAt).toISOString() : null },
    alerts,
    index: inspected.length ? { inspected: inspected.length, indexed: inspected.filter((i) => i.verdict === "PASS").length } : null,
    psi: psi.state === "ok" ? { measured: mobile.length, avgMobile: mobile.length ? Math.round(mobile.reduce((s, r) => s + (r.performance ?? 0), 0) / mobile.length) : null, slow: signals.slowMobile.length } : null,
    bingIssues: bingIntegration && bingIntegration.status !== "NOT_CONFIGURED" ? bingIssues : null,
  };
}

async function searchBlock(projectId: string, signals: ActionSignals): Promise<GeneralReport["search"]> {
  const window = <T extends { date: Date }>(rows: T[], last: Date) => {
    const curFrom = addDays(last, -27);
    const prevFrom = addDays(last, -55);
    return { curFrom, cur: rows.filter((r) => r.date >= curFrom), prev: rows.filter((r) => r.date >= prevFrom && r.date < curFrom) };
  };
  let gsc: GeneralReport["search"]["gsc"];
  if (!(await integrationConnected(projectId, "GSC"))) gsc = { state: "not_connected" };
  else {
    const lastRow = await prisma.gscSiteDay.findFirst({ where: { projectId, device: "ALL" }, orderBy: { date: "desc" }, select: { date: true } });
    if (!lastRow) gsc = { state: "no_data", note: "Search Console verisi yok." };
    else {
      const rows = await prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: { gte: addDays(lastRow.date, -55), lte: lastRow.date } }, select: { date: true, clicks: true, impressions: true, position: true } });
      const w = window(rows, lastRow.date);
      await ctrSignals(projectId, lastRow.date, signals);
      gsc = { state: "ok", range: { start: ymd(w.curFrom), end: ymd(lastRow.date) }, cur: totals(w.cur), prev: totals(w.prev) };
    }
  }
  let bing: GeneralReport["search"]["bing"];
  const bi = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "BING" } }, select: { status: true } });
  if (!bi || bi.status === "NOT_CONFIGURED") bing = { state: "not_connected" };
  else {
    const lastRow = await prisma.bingTrafficDay.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });
    if (!lastRow) bing = { state: "no_data", note: "Bing verisi yok." };
    else {
      const rows = await prisma.bingTrafficDay.findMany({ where: { projectId, date: { gte: addDays(lastRow.date, -55), lte: lastRow.date } }, select: { date: true, clicks: true, impressions: true } });
      const w = window(rows, lastRow.date);
      const sum = (xs: typeof rows, k: "clicks" | "impressions") => xs.reduce((s, r) => s + r[k], 0);
      bing = { state: "ok", range: { start: ymd(w.curFrom), end: ymd(lastRow.date) }, clicks: sum(w.cur, "clicks"), impressions: sum(w.cur, "impressions"), prevClicks: sum(w.prev, "clicks"), prevImpressions: sum(w.prev, "impressions") };
    }
  }
  return { gsc, bing };
}

async function rankingsBlock(projectId: string, now: Date, signals: ActionSignals): Promise<GeneralReport["rankings"]> {
  const { pairs, names, lastAt, any } = await rankingPairs(projectId, { at: now, prev: "previous" });
  if (!pairs.length || !lastAt) return { state: "not_measured", note: any ? "Son 120 günde sıralama ölçümü yok." : "Henüz sıralama ölçümü yapılmadı (DataForSEO)." };
  signals.lostTop10 = significantMoves(pairs, 50)
    .filter((m) => m.kind === "exit10")
    .map((m) => ({ keyword: m.keyword, cur: m.cur }));
  return { state: "ok", lastAt: lastAt.toISOString(), measured: pairs.length, buckets: rankBuckets(pairs.map((p) => p.cur.self)), competitors: competitorTable(pairs, names), groups: groupTop10(pairs, names) };
}

export async function buildGeneralReport(projectId: string, a: Ids, now = new Date()): Promise<GeneralReport> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, siteUrl: true } });
  const signals: ActionSignals = { openAlerts: [], seriousIssues: [], lowCtr: [], striking: [], overdue: [], notIndexed: [], slowMobile: [], orphans: [] };
  const today = istanbulToday(now);

  const [health, search, rankings, labs, bl, gap, ai, cit] = await Promise.all([
    healthBlock(projectId, now, signals),
    searchBlock(projectId, signals),
    rankingsBlock(projectId, now, signals),
    labsOverview(projectId),
    weeklyOverview(projectId),
    gapOverview(projectId),
    runOverview(projectId),
    citationOverview(projectId, now),
  ]);

  const opportunities: GeneralReport["opportunities"] = labs
    ? {
        state: "ok",
        at: labs.run.startedAt.toISOString(),
        total: labs.total,
        rows: labs.opps.slice(0, 15).map((o) => ({ keyword: o.keyword, volume: o.searchVolume, difficulty: o.difficulty, competitors: o.competitorIds.length, bestRank: o.bestRank })),
      }
    : { state: "none", note: "Kelime fırsatı hesaplanmadı (DataForSEO Labs, en az 1 rakip)." };

  const backlinks: GeneralReport["backlinks"] = bl
    ? {
        state: "ok",
        at: bl.run.startedAt.toISOString(),
        rows: bl.rows.map((r) => ({ name: r.name ?? project.name, self: r.competitorId === null, rank: r.rank, referringDomains: r.referringDomains, backlinks: r.backlinks, dofollowShare: r.dofollowShare, net12: r.net12 })),
        gaps: (gap?.gaps ?? []).slice(0, 10).map((g) => ({ domain: g.domain, rank: g.rank, competitors: g.competitorIds.length })),
        gapTotal: gap?.gaps.length ?? 0,
        gapAt: gap ? gap.run.startedAt.toISOString() : null,
      }
    : { state: "none", note: "Backlink verisi yok (DataForSEO Backlinks)." };

  const aiBlock: GeneralReport["ai"] = ai
    ? {
        state: "ok",
        at: ai.run.startedAt.toISOString(),
        prompts: ai.prompts.length,
        platforms: ai.stats.map((s) => ({ platform: PLATFORM_LABEL[s.platform], answered: s.answered, mentioned: s.mentioned, cited: s.cited })),
        share: ai.share.slice(0, 10).map((s) => ({ name: s.competitorId ? (ai.names.get(s.competitorId) ?? s.domain) : project.name, self: s.competitorId === null, total: s.total, cited: s.cited })),
      }
    : { state: "none", note: "AI görünürlüğü testi yapılmadı." };

  const aiCitations = cit.weeks.length
    ? { citations: cit.weeks.slice(0, 4).reduce((s, w) => s + w.citations, 0), prev: cit.weeks.slice(4, 8).reduce((s, w) => s + w.citations, 0), lastDay: cit.series[cit.series.length - 1].date }
    : null;

  const items = await costLines(a, {
    backlinks: bl ? bl.run.startedAt.toISOString() : null,
    labs: labs ? labs.run.startedAt.toISOString() : null,
    ai: ai ? ai.run.startedAt.toISOString() : null,
  });
  const actualUsd = Math.round(items.reduce((s, i) => s + i.actualUsd, 0) * 1e6) / 1e6;

  const base: Omit<GeneralReport, "assessment" | "actions"> = {
    kind: "general",
    version: GENERAL_REPORT_VERSION,
    project,
    period: { start: today, end: today },
    generatedAt: now.toISOString(),
    cost: { estimatedUsd: Number(a.estimatedUsd), actualUsd, items },
    health,
    search,
    rankings,
    opportunities,
    backlinks,
    ai: aiBlock,
    aiCitations,
    local: await localProfilesBlock(projectId, new Date(now.getTime() - 30 * 86_400_000), now),
    leads: await leadsBlock(projectId, new Date(now.getTime() - 30 * 86_400_000), now, { topPages: 15 }),
  };
  const rules = buildActions(signals, 3);
  const extra = faz3Actions(base);
  return { ...base, assessment: assess(base), actions: [...rules, ...extra].slice(0, 6) };
}

/** Süren (zaman aşımına uğramamış) analiz; panel yeni istek formunu bunun yerine not gösterir. */
export async function activeAnalysis(projectId: string, now = new Date()) {
  return prisma.generalAnalysis.findFirst({ where: { projectId, status: "COLLECTING", createdAt: { gt: new Date(now.getTime() - GENERAL_MAX_WAIT_MS - 3600_000) } }, select: { id: true, createdAt: true } });
}

/** Panel listesi: son analizler, raporlarıyla. */
export async function listAnalyses(projectId: string, take = 20) {
  return prisma.generalAnalysis.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take });
}

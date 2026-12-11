import { verifiedConversions } from "./conversions";
import type { Prisma, Severity } from "@prisma/client";
import { prisma } from "@/lib/db";
import { localProfilesBlock } from "./gbp-view";
import { ISSUE_RULES, SEVERITY_ORDER } from "@/lib/site/issues";
import { pathOf } from "@/lib/site/url";
import { STAGE_LABEL } from "./content-plan";
import { aiWeek, backlinkWeek } from "./report-faz3";
import { balanceLine, rankingPairs, taskSummary } from "./report-data";
import { dataStatus, integrationErrored } from "./report-data-status";
import { countTop, overtakes, significantMoves } from "@/lib/reports/rankings";
import {
  addDays,
  buildActions,
  dayDate,
  LOW_CTR,
  lastCompletedWeek,
  movers,
  PENDING_SECTIONS,
  perWeek,
  STRIKING,
  totals,
  TYPE_GROUPS,
  typeGroup,
  WEEKLY_REPORT_VERSION,
  ymd,
  type ActionSignals,
  type RankingsBlock,
  type TypeGroup,
  type Unavailable,
  type WeeklyReport,
} from "@/lib/reports/weekly";

/**
 * Haftalık raporun verisini toplar (salt okuma). Sonuç JSON olarak dondurulur; sonradan yeniden hesaplanmaz.
 * Bağlanmamış kaynaklar için rakam üretilmez: bölüm "bağlı değil" / "veri yok" olarak işaretlenir.
 */

type Sum = { clicks: number; impressions: number };
const SERIOUS: Severity[] = ["CRITICAL", "HIGH"];

export async function integrationConnected(projectId: string, kind: "GSC" | "GA4" | "PAGESPEED") {
  const i = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind } }, select: { status: true } });
  return Boolean(i && i.status !== "NOT_CONFIGURED");
}

/** Veri yokken: entegrasyon hata durumundaysa "API hatası", değilse "veri yok". */
export async function noData(projectId: string, kind: "GSC" | "GA4" | "PAGESPEED", note: string): Promise<Unavailable> {
  return { state: (await integrationErrored(projectId, kind)) ? "error" : "no_data", note };
}

export async function pageSums(projectId: string, gte: Date, lte: Date) {
  const rows = await prisma.gscPageDay.groupBy({ by: ["url"], where: { projectId, date: { gte, lte } }, _sum: { clicks: true, impressions: true } });
  return new Map<string, Sum>(rows.map((r) => [r.url, { clicks: r._sum.clicks ?? 0, impressions: r._sum.impressions ?? 0 }]));
}

async function querySums(projectId: string, weekStart: Date) {
  const rows = await prisma.gscQueryWeek.groupBy({ by: ["query"], where: { projectId, weekStart }, _sum: { clicks: true, impressions: true } });
  return new Map<string, Sum>(rows.map((r) => [r.query, { clicks: r._sum.clicks ?? 0, impressions: r._sum.impressions ?? 0 }]));
}

const range = (start: Date, end: Date) => ({ start: ymd(start), end: ymd(end) });
const withPath = <T extends { key: string }>(xs: T[]) => xs.map((x) => ({ ...x, key: pathOf(x.key) }));

/** Düşük CTR ve "eşikte" sayfa sinyalleri: `last` dahil son 28 gün, sayfa bazında. */
export async function ctrSignals(projectId: string, last: Date, signals: ActionSignals) {
  const page28 = await prisma.gscPageDay.findMany({ where: { projectId, date: { gte: addDays(last, -27), lte: last } }, select: { url: true, clicks: true, impressions: true, position: true } });
  const agg = new Map<string, { clicks: number; impressions: number; w: number }>();
  for (const r of page28) {
    const a = agg.get(r.url) ?? { clicks: 0, impressions: 0, w: 0 };
    a.clicks += r.clicks;
    a.impressions += r.impressions;
    a.w += r.position * r.impressions;
    agg.set(r.url, a);
  }
  const perPage = [...agg].filter(([, a]) => a.impressions).map(([url, a]) => ({ path: pathOf(url), impressions: a.impressions, ctr: a.clicks / a.impressions, position: a.w / a.impressions }));
  signals.lowCtr = perPage
    .filter((p) => p.impressions >= LOW_CTR.minImpressions && p.position <= LOW_CTR.maxPosition && p.ctr < LOW_CTR.maxCtr)
    .sort((a, b) => b.impressions - a.impressions);
  const lowCtrPaths = new Set(signals.lowCtr.map((p) => p.path));
  signals.striking = perPage
    .filter((p) => p.impressions >= STRIKING.minImpressions && p.position >= STRIKING.minPosition && p.position <= STRIKING.maxPosition && !lowCtrPaths.has(p.path))
    .sort((a, b) => b.impressions - a.impressions);
}

/** Sayfa türü katkısı: dönem tıklaması, önceki dönem ve pay. */
export async function typeContribution(projectId: string, curPages: Map<string, Sum>, prevPages: Map<string, Sum>, totalClicks: number) {
  const urls = [...new Set([...curPages.keys(), ...prevPages.keys()])];
  const types = new Map((await prisma.page.findMany({ where: { projectId, url: { in: urls } }, select: { url: true, type: true } })).map((p) => [p.url, p.type]));
  const groups = new Map<TypeGroup, { clicks: number; prevClicks: number; impressions: number }>(TYPE_GROUPS.map((g) => [g, { clicks: 0, prevClicks: 0, impressions: 0 }]));
  for (const [url, s] of curPages) {
    const g = groups.get(typeGroup(types.get(url)))!;
    g.clicks += s.clicks;
    g.impressions += s.impressions;
  }
  for (const [url, s] of prevPages) groups.get(typeGroup(types.get(url)))!.prevClicks += s.clicks;
  return TYPE_GROUPS.map((group) => {
    const g = groups.get(group)!;
    return { group, ...g, share: totalClicks ? g.clicks / totalClicks : null };
  }).filter((r) => r.clicks || r.prevClicks || r.impressions);
}

async function gscSection(projectId: string, signals: ActionSignals): Promise<WeeklyReport["gsc"]> {
  if (!(await integrationConnected(projectId, "GSC"))) return { state: "not_connected" };
  const lastRow = await prisma.gscSiteDay.findFirst({ where: { projectId, device: "ALL" }, orderBy: { date: "desc" }, select: { date: true } });
  if (!lastRow) return noData(projectId, "GSC", "İlk senkron henüz tamamlanmadı.");
  const last = lastRow.date;
  const cur = { gte: addDays(last, -6), lte: last };
  const prev = { gte: addDays(last, -13), lte: addDays(last, -7) };
  const base = { gte: addDays(last, -34), lte: addDays(last, -7) }; // önceki 4 hafta

  const [curDays, prevDays, baseDays, curPages, prevPages] = await Promise.all([
    prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: cur } }),
    prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: prev } }),
    prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: base } }),
    pageSums(projectId, cur.gte, cur.lte),
    pageSums(projectId, prev.gte, prev.lte),
  ]);
  await ctrSignals(projectId, last, signals);
  const pages = movers(curPages, prevPages);

  // Sorgular haftalık tutulur: son iki tamamlanmış hafta.
  const lastWeek = await prisma.gscQueryWeek.findFirst({ where: { projectId }, orderBy: { weekStart: "desc" }, select: { weekStart: true } });
  let queries: Extract<WeeklyReport["gsc"], { state: "ok" }>["queries"] = null;
  if (lastWeek) {
    const [qc, qp] = await Promise.all([querySums(projectId, lastWeek.weekStart), querySums(projectId, addDays(lastWeek.weekStart, -7))]);
    const m = movers(qc, qp);
    queries = { range: range(lastWeek.weekStart, addDays(lastWeek.weekStart, 6)), winners: m.winners, losers: m.losers };
  }

  const curTotal = totals(curDays);
  const byType = await typeContribution(projectId, curPages, prevPages, curTotal.clicks);

  return {
    state: "ok",
    range: range(cur.gte, cur.lte),
    prevRange: range(prev.gte, prev.lte),
    cur: curTotal,
    prev: totals(prevDays),
    avg4: perWeek(totals(baseDays), 4),
    pageWinners: withPath(pages.winners),
    pageLosers: withPath(pages.losers),
    queries,
    byType,
  };
}

async function ga4Section(projectId: string, week: { start: Date; end: Date }): Promise<WeeklyReport["ga4"]> {
  if (!(await integrationConnected(projectId, "GA4"))) return { state: "not_connected" };
  const last = await prisma.ga4LandingDay.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });
  if (!last) return noData(projectId, "GA4", "İlk senkron henüz tamamlanmadı.");
  // Rapor haftası; GA4 verisi hafta sonuna yetişmediyse son 7 veri günü kullanılır (raporda tarih yazılı).
  const end = last.date < week.end ? last.date : week.end;
  const cur = { gte: addDays(end, -6), lte: end };
  const prev = { gte: addDays(end, -13), lte: addDays(end, -7) };
  const [c, p, ev, verified] = await Promise.all([
    prisma.ga4LandingDay.aggregate({ where: { projectId, date: cur }, _sum: { sessions: true, engagedSessions: true, keyEvents: true } }),
    prisma.ga4LandingDay.aggregate({ where: { projectId, date: prev }, _sum: { sessions: true, keyEvents: true } }),
    prisma.ga4EventDay.groupBy({ by: ["eventName"], where: { projectId, date: cur, count: { gt: 0 } }, _sum: { count: true }, orderBy: { _sum: { count: "desc" } } }),
    verifiedConversions(projectId, cur, prev),
  ]);
  return {
    state: "ok",
    range: range(cur.gte, cur.lte),
    sessions: c._sum.sessions ?? 0,
    engaged: c._sum.engagedSessions ?? 0,
    keyEvents: c._sum.keyEvents ?? 0,
    prevSessions: p._sum.sessions ?? 0,
    prevKeyEvents: p._sum.keyEvents ?? 0,
    events: ev.map((e) => ({ name: e.eventName, count: e._sum.count ?? 0 })),
    verified,
  };
}

export async function psiSection(projectId: string, now: Date, signals: ActionSignals): Promise<WeeklyReport["psi"]> {
  if (!(await integrationConnected(projectId, "PAGESPEED"))) return { state: "not_connected" };
  const rows = await prisma.psiResult.findMany({ where: { projectId, error: null, measuredAt: { gte: addDays(now, -14) } }, orderBy: { measuredAt: "desc" } });
  if (!rows.length) return noData(projectId, "PAGESPEED", "Son 14 günde ölçüm yok.");
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(`${r.url}|${r.strategy}`)) latest.set(`${r.url}|${r.strategy}`, r);
  const out = [...latest.values()]
    .sort((a, b) => a.url.localeCompare(b.url) || b.strategy.localeCompare(a.strategy))
    .map((r) => ({ path: pathOf(r.url), strategy: r.strategy, performance: r.performance, fieldCategory: r.fieldCategory, fieldLcpMs: r.fieldLcpMs, fieldInpMs: r.fieldInpMs, fieldCls: r.fieldCls, measuredAt: r.measuredAt.toISOString() }));
  signals.slowMobile = out.filter((r) => r.strategy === "mobile" && ((r.performance !== null && r.performance < 50) || r.fieldCategory === "SLOW"));
  return { state: "ok", rows: out };
}

/** Haftanın sıralama özeti: hafta içinde ölçülen kelimeler, her biri kendi önceki ölçümüyle karşılaştırılır. */
async function rankingsSection(projectId: string, week: { from: Date; to: Date }, signals: ActionSignals): Promise<RankingsBlock> {
  const { pairs, names, lastAt, any } = await rankingPairs(projectId, { at: new Date(week.to.getTime() - 1), curFrom: week.from, prev: "previous" });
  if (!pairs.length || !lastAt)
    return { state: "not_measured", note: any ? "Bu hafta sıralama ölçümü yapılmadı." : "Henüz sıralama ölçümü yapılmadı (DataForSEO)." };
  const compared = pairs.filter((p) => p.prev);
  const cur = countTop(pairs.map((p) => p.cur));
  const prev = countTop(compared.map((p) => p.prev));
  const moves = significantMoves(pairs);
  signals.lostTop10 = moves.filter((m) => m.kind === "exit10").map((m) => ({ keyword: m.keyword, cur: m.cur }));
  // Önceki ölçümü olmayan kelimeler ilk-3/10 farkına katılmaz: karşılaştırma yalnız iki ölçümü olanlarda.
  const curCompared = countTop(compared.map((p) => p.cur));
  return {
    state: "ok",
    lastAt: lastAt.toISOString(),
    measured: cur.measured,
    top3: cur.top3,
    top10: cur.top10,
    prevTop3: prev.top3 + (cur.top3 - curCompared.top3),
    prevTop10: prev.top10 + (cur.top10 - curCompared.top10),
    compared: compared.length,
    moves,
    overtakes: overtakes(pairs, names),
  };
}

export async function buildWeeklyReport(projectId: string, now = new Date()): Promise<WeeklyReport> {
  const week = lastCompletedWeek(now);
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, siteUrl: true } });
  const signals: ActionSignals = { openAlerts: [], seriousIssues: [], lowCtr: [], striking: [], overdue: [], notIndexed: [], slowMobile: [], orphans: [] };

  const today = dayDate(ymd(new Date(now.getTime() + 3 * 3_600_000)));
  const [gsc, ga4, psi, rankings, tasks, balance, backlinks, ai, local, sources] = await Promise.all([
    gscSection(projectId, signals),
    ga4Section(projectId, week),
    psiSection(projectId, now, signals),
    rankingsSection(projectId, week, signals),
    taskSummary(projectId, week.from, week.to, today),
    balanceLine(projectId, week.from, week.to),
    backlinkWeek(projectId, week.to),
    aiWeek(projectId, week.to),
    localProfilesBlock(projectId, week.from, week.to),
    dataStatus(projectId, week),
  ]);
  signals.overdueTasks = tasks.overdue.map((t) => ({ title: t.title }));

  // İçerik: hafta içinde yayına girenler ve takvimde gecikenler.
  const publishedWhere: Prisma.PageWhereInput = { projectId, status: "PUBLISHED", publishedAt: { gte: week.from, lt: week.to } };
  const overdueWhere: Prisma.ContentPlanItemWhereInput = { projectId, stage: { in: ["PLANNED", "WRITTEN"] }, plannedDate: { lt: today } };
  const [published, publishedTotal, overdue, overdueTotal] = await Promise.all([
    prisma.page.findMany({ where: publishedWhere, orderBy: { publishedAt: "asc" }, take: 30, select: { path: true, title: true, type: true, guideNo: true } }),
    prisma.page.count({ where: publishedWhere }),
    prisma.contentPlanItem.findMany({ where: overdueWhere, orderBy: [{ plannedDate: "asc" }, { no: "asc" }], take: 30, select: { no: true, title: true, plannedDate: true, stage: true } }),
    prisma.contentPlanItem.count({ where: overdueWhere }),
  ]);
  signals.overdue = overdue;

  // Teknik sorunlar.
  const [opened, resolved, openIssues, lastCrawl] = await Promise.all([
    prisma.crawlIssue.groupBy({ by: ["type", "severity"], where: { projectId, firstSeenAt: { gte: week.from, lt: week.to } }, _count: true }),
    prisma.crawlIssue.groupBy({ by: ["type", "severity"], where: { projectId, resolvedAt: { gte: week.from, lt: week.to } }, _count: true }),
    prisma.crawlIssue.findMany({ where: { projectId, resolvedAt: null }, select: { type: true, severity: true, url: true }, orderBy: { firstSeenAt: "asc" } }),
    prisma.crawlRun.findFirst({ where: { projectId, status: "DONE" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  const issueRows = (g: typeof opened) =>
    g
      .map((r) => ({ type: r.type, label: ISSUE_RULES[r.type]?.label ?? r.type, severity: r.severity, count: r._count }))
      .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || b.count - a.count);
  const open = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0])) as Record<Severity, number>;
  const serious = new Map<string, string[]>();
  for (const i of openIssues) {
    open[i.severity]++;
    if (SERIOUS.includes(i.severity)) serious.set(i.type, [...(serious.get(i.type) ?? []), pathOf(i.url)]);
    if (i.type === "orphan") signals.orphans.push(pathOf(i.url));
  }
  signals.seriousIssues = [...serious].map(([type, paths]) => ({ label: ISSUE_RULES[type]?.label ?? type, paths }));

  // Uyarılar ve indeks durumu.
  const [alerts, inspections, publishedPages] = await Promise.all([
    prisma.alert.findMany({ where: { projectId, resolvedAt: null }, orderBy: [{ severity: "asc" }, { openedAt: "asc" }], select: { title: true, severity: true, openedAt: true } }),
    prisma.urlInspection.findMany({ where: { projectId }, select: { url: true, verdict: true } }),
    prisma.page.findMany({ where: { projectId, status: "PUBLISHED" }, select: { url: true } }),
  ]);
  signals.openAlerts = alerts;
  const live = new Set(publishedPages.map((p) => p.url));
  const liveInspections = inspections.filter((i) => live.has(i.url) && i.verdict);
  const notIndexed = liveInspections.filter((i) => i.verdict !== "PASS");
  signals.notIndexed = notIndexed.map((i) => pathOf(i.url));

  return {
    version: WEEKLY_REPORT_VERSION,
    project,
    period: range(week.start, week.end),
    generatedAt: now.toISOString(),
    gsc,
    ga4,
    index: liveInspections.length ? { inspected: liveInspections.length, indexed: liveInspections.length - notIndexed.length, notIndexed: notIndexed.length, published: live.size } : null,
    content: {
      published,
      publishedTotal,
      overdue: overdue.map((o) => ({ no: o.no, title: o.title, plannedDate: o.plannedDate ? ymd(o.plannedDate) : null, stage: STAGE_LABEL[o.stage] })),
      overdueTotal,
    },
    issues: { opened: issueRows(opened), resolved: issueRows(resolved), open, lastCrawl: lastCrawl?.finishedAt?.toISOString() ?? null },
    alerts: alerts.map((a) => ({ title: a.title, severity: a.severity, openedAt: a.openedAt.toISOString() })),
    psi,
    rankings,
    tasks,
    balance,
    backlinks,
    ai,
    local,
    sources,
    actions: buildActions(signals),
    pending: PENDING_SECTIONS,
  };
}

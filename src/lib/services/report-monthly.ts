import type { PlanStage, Severity } from "@prisma/client";
import { prisma } from "@/lib/db";
import { localProfilesBlock } from "./gbp-view";
import { leadsBlock } from "./crm-view";
import { ISSUE_RULES } from "@/lib/site/issues";
import { pathOf } from "@/lib/site/url";
import {
  lastCompletedMonth,
  monthBounds,
  monthKey,
  MONTHLY_PENDING,
  MONTHLY_REPORT_VERSION,
  shiftMonth,
  type MonthlyRankings,
  type MonthlyReport,
  type MonthRow,
} from "@/lib/reports/monthly";
import { biggestMovers, competitorTable, countTop, groupTop10, overtakes, significantMoves } from "@/lib/reports/rankings";
import { buildActions, dayDate, totals, ymd, type ActionSignals, type ReportAction } from "@/lib/reports/weekly";
import { STAGE_LABEL } from "./content-plan";
import { balanceLine, rankingPairs, taskSummary } from "./report-data";
import { aiMonth, backlinkMonths } from "./report-faz3";
import { ctrSignals, integrationConnected, pageSums, psiSection, typeContribution } from "./report-weekly";

/**
 * Aylık raporun verisini toplar (salt okuma). Ay: İstanbul takvimine göre son tamamlanmış takvim ayı.
 * Sonuç JSON olarak dondurulur. Bağlı olmayan kaynak için rakam üretilmez.
 */

const SERIOUS: Severity[] = ["CRITICAL", "HIGH"];
const PUBLISHED_UP: PlanStage[] = ["PUBLISHED", "INDEXED", "TRAFFIC"];
const INDEXED_UP: PlanStage[] = ["INDEXED", "TRAFFIC"];
const range = (start: Date, end: Date) => ({ start: ymd(start), end: ymd(end) });

type Month = ReturnType<typeof monthBounds>;

async function gscSection(projectId: string, months: Month[], signals: ActionSignals): Promise<MonthlyReport["gsc"]> {
  if (!(await integrationConnected(projectId, "GSC"))) return { state: "not_connected" };
  const cur = months[months.length - 1];
  const prev = months[months.length - 2];
  const days = await prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: { gte: months[0].start, lte: cur.end } }, select: { date: true, clicks: true, impressions: true, position: true } });
  if (!days.length) return { state: "no_data", note: "Bu üç ay için Search Console verisi yok." };
  const rows: MonthRow[] = months.map((m) => {
    const inMonth = days.filter((d) => d.date >= m.start && d.date <= m.end);
    return { month: monthKey(m.start), range: range(m.start, m.end), totals: totals(inMonth), days: inMonth.length, daysInMonth: m.daysInMonth };
  });
  const last = days.reduce((a, d) => (d.date > a ? d.date : a), days[0].date);
  const [curPages, prevPages] = await Promise.all([pageSums(projectId, cur.start, cur.end), pageSums(projectId, prev.start, prev.end), ctrSignals(projectId, last, signals)]);
  const byType = await typeContribution(projectId, curPages, prevPages, rows[rows.length - 1].totals.clicks);
  return { state: "ok", months: rows, byType };
}

async function ga4Section(projectId: string, cur: Month, prev: Month): Promise<MonthlyReport["ga4"]> {
  if (!(await integrationConnected(projectId, "GA4"))) return { state: "not_connected" };
  const [c, p] = await Promise.all([
    prisma.ga4LandingDay.aggregate({ where: { projectId, date: { gte: cur.start, lte: cur.end } }, _sum: { sessions: true, keyEvents: true }, _count: true }),
    prisma.ga4LandingDay.aggregate({ where: { projectId, date: { gte: prev.start, lte: prev.end } }, _sum: { sessions: true, keyEvents: true } }),
  ]);
  if (!c._count) return { state: "no_data", note: "Bu ay için GA4 verisi yok." };
  return {
    state: "ok",
    range: range(cur.start, cur.end),
    sessions: c._sum.sessions ?? 0,
    keyEvents: c._sum.keyEvents ?? 0,
    prevSessions: p._sum.sessions ?? 0,
    prevKeyEvents: p._sum.keyEvents ?? 0,
  };
}

/** Ay sonu sıralaması, önceki ay sonundaki son ölçümle karşılaştırılır. Ay içinde ölçüm yoksa "ölçüm yok". */
async function rankingsSection(projectId: string, cur: Month, prev: Month, signals: ActionSignals): Promise<MonthlyRankings> {
  const { pairs, names, lastAt, any } = await rankingPairs(projectId, { at: new Date(cur.to.getTime() - 1), curFrom: cur.from, prev: new Date(prev.to.getTime() - 1) });
  if (!pairs.length || !lastAt) return { state: "not_measured", note: any ? "Bu ay sıralama ölçümü yapılmadı." : "Henüz sıralama ölçümü yapılmadı (DataForSEO)." };
  const compared = pairs.filter((p) => p.prev);
  const now = countTop(pairs.map((p) => p.cur));
  const before = countTop(compared.map((p) => p.prev));
  const nowCompared = countTop(compared.map((p) => p.cur));
  signals.lostTop10 = significantMoves(pairs, 50)
    .filter((m) => m.kind === "exit10")
    .map((m) => ({ keyword: m.keyword, cur: m.cur }));
  const prevAt = compared.reduce<string | null>((a, p) => (!a || p.prev!.at > a ? p.prev!.at : a), null);
  const movers = biggestMovers(pairs, 5);
  return {
    state: "ok",
    lastAt: lastAt.toISOString(),
    prevAt,
    measured: now.measured,
    compared: compared.length,
    top3: now.top3,
    top10: now.top10,
    // Fark yalnız iki ölçümü olan kelimelerde: yeni eklenen kelimeler artış gibi görünmesin.
    prevTop3: before.top3 + (now.top3 - nowCompared.top3),
    prevTop10: before.top10 + (now.top10 - nowCompared.top10),
    up: movers.up,
    down: movers.down,
    competitors: competitorTable(pairs, names),
    groups: groupTop10(pairs, names),
    overtakes: overtakes(pairs, names),
  };
}

export async function healthSignals(projectId: string, signals: ActionSignals) {
  const [openIssues, alerts, inspections, published] = await Promise.all([
    prisma.crawlIssue.findMany({ where: { projectId, resolvedAt: null }, select: { type: true, severity: true, url: true }, orderBy: { firstSeenAt: "asc" } }),
    prisma.alert.findMany({ where: { projectId, resolvedAt: null }, orderBy: [{ severity: "asc" }, { openedAt: "asc" }], select: { title: true, severity: true } }),
    prisma.urlInspection.findMany({ where: { projectId }, select: { url: true, verdict: true } }),
    prisma.page.findMany({ where: { projectId, status: "PUBLISHED" }, select: { url: true } }),
  ]);
  const serious = new Map<string, string[]>();
  for (const i of openIssues) {
    if (SERIOUS.includes(i.severity)) serious.set(i.type, [...(serious.get(i.type) ?? []), pathOf(i.url)]);
    if (i.type === "orphan") signals.orphans.push(pathOf(i.url));
  }
  signals.seriousIssues = [...serious].map(([type, paths]) => ({ label: ISSUE_RULES[type]?.label ?? type, paths }));
  signals.openAlerts = alerts;
  const live = new Set(published.map((p) => p.url));
  signals.notIndexed = inspections.filter((i) => live.has(i.url) && i.verdict && i.verdict !== "PASS").map((i) => pathOf(i.url));
}

/** Gelecek ay öncelikleri: açık yüksek öncelikli görevler + kural tabanlı öneriler, toplam en fazla 5. */
async function priorities(projectId: string, signals: ActionSignals): Promise<ReportAction[]> {
  const high = await prisma.task.findMany({ where: { projectId, status: "OPEN", priority: "HIGH" }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], take: 5, select: { title: true } });
  // Geciken görevler zaten "yüksek öncelikli görevler" maddesinde görünüyorsa ikinci kez önerilmez.
  const highTitles = new Set(high.map((t) => t.title));
  if (signals.overdueTasks) signals.overdueTasks = signals.overdueTasks.filter((t) => !highTitles.has(t.title));
  const rules = buildActions(signals, high.length ? 4 : 5);
  if (!high.length) return rules;
  const task: ReportAction = { title: `Açık ${high.length === 5 ? "en az 5" : high.length} yüksek öncelikli görevi kapatın`, why: "Bu işler daha önce görev olarak açıldı ve yüksek öncelikli. Yeni işe başlamadan önce bitirilmeli.", items: high.map((t) => t.title) };
  // Kritik uyarı her zaman ilk sırada kalır.
  const urgentFirst = rules[0]?.title.includes("kritik uyarı") ? 1 : 0;
  return [...rules.slice(0, urgentFirst), task, ...rules.slice(urgentFirst)].slice(0, 5);
}

export async function buildMonthlyReport(projectId: string, now = new Date()): Promise<MonthlyReport> {
  const month = lastCompletedMonth(now);
  const months = [shiftMonth(month.start, -2), shiftMonth(month.start, -1), month.start].map(monthBounds);
  const prev = months[1];
  const today = dayDate(ymd(new Date(now.getTime() + 3 * 3_600_000)));
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, siteUrl: true } });
  const signals: ActionSignals = { openAlerts: [], seriousIssues: [], lowCtr: [], striking: [], overdue: [], notIndexed: [], slowMobile: [], orphans: [] };

  const overdueWhere = { projectId, stage: { in: ["PLANNED", "WRITTEN"] as PlanStage[] }, plannedDate: { lt: today } };
  const [gsc, ga4, rankings, tasks, balance, stages, overdue, overdueTotal, backlinks, ai, local, leads] = await Promise.all([
    gscSection(projectId, months, signals),
    ga4Section(projectId, month, prev),
    rankingsSection(projectId, month, prev, signals),
    taskSummary(projectId, month.from, month.to, today),
    balanceLine(projectId, month.from, month.to),
    prisma.contentPlanItem.groupBy({ by: ["stage"], where: { projectId, plannedDate: { gte: month.start, lte: month.end } }, _count: true }),
    prisma.contentPlanItem.findMany({ where: overdueWhere, orderBy: [{ plannedDate: "asc" }, { no: "asc" }], take: 15, select: { no: true, title: true, plannedDate: true, stage: true } }),
    prisma.contentPlanItem.count({ where: overdueWhere }),
    backlinkMonths(projectId, monthKey(month.start), month.to),
    aiMonth(projectId, month.from, month.to),
    localProfilesBlock(projectId, month.from, month.to),
    leadsBlock(projectId, month.from, month.to),
    psiSection(projectId, now, signals),
    healthSignals(projectId, signals),
  ]);
  signals.overdue = overdue;
  signals.overdueTasks = tasks.overdue.map((t) => ({ title: t.title }));
  const stageCount = (xs: PlanStage[]) => stages.filter((s) => xs.includes(s.stage)).reduce((a, s) => a + s._count, 0);

  return {
    kind: "monthly",
    version: MONTHLY_REPORT_VERSION,
    project,
    period: range(month.start, month.end),
    generatedAt: now.toISOString(),
    gsc,
    ga4,
    content: {
      planned: stages.reduce((a, s) => a + s._count, 0),
      published: stageCount(PUBLISHED_UP),
      indexed: stageCount(INDEXED_UP),
      traffic: stageCount(["TRAFFIC"]),
      overdue: overdue.map((o) => ({ no: o.no, title: o.title, plannedDate: o.plannedDate ? ymd(o.plannedDate) : null, stage: STAGE_LABEL[o.stage] })),
      overdueTotal,
    },
    rankings,
    tasks,
    balance,
    priorities: await priorities(projectId, signals),
    backlinks,
    ai,
    local,
    leads,
    pending: MONTHLY_PENDING,
  };
}

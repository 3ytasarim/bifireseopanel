import "server-only";
import { prisma } from "@/lib/db";

/** Bing ekranı için özetler (salt okuma). Aralıklar Bing'in son veri gününe göre hesaplanır. */
const DAY = 86_400_000;
const WINDOW = 28;

type StatRow = { key: string; clicks: number; impressions: number; avgImpressionPosition: number | null };

/** Satırları anahtara göre toplar; konum gösterim ağırlıklı ortalamadır. */
export function aggregateStats(rows: StatRow[], take = 100) {
  const m = new Map<string, { key: string; clicks: number; impressions: number; posW: number; posImp: number }>();
  for (const r of rows) {
    const a = m.get(r.key) ?? { key: r.key, clicks: 0, impressions: 0, posW: 0, posImp: 0 };
    a.clicks += r.clicks;
    a.impressions += r.impressions;
    if (r.avgImpressionPosition != null && r.impressions > 0) {
      a.posW += r.avgImpressionPosition * r.impressions;
      a.posImp += r.impressions;
    }
    m.set(r.key, a);
  }
  return [...m.values()]
    .map((a) => ({ key: a.key, clicks: a.clicks, impressions: a.impressions, ctr: a.impressions ? a.clicks / a.impressions : null, position: a.posImp ? a.posW / a.posImp : null }))
    .sort((x, y) => y.clicks - x.clicks || y.impressions - x.impressions)
    .slice(0, take);
}

export type LinkSummary = { measuredAt: string; pagesRead: number; totalPages: number; urls: number; links: number; top: { url: string; count: number }[] };

export async function bingOverview(projectId: string) {
  const integration = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "BING" } } });
  const cfg = (integration?.config ?? {}) as Record<string, unknown>;
  const lastDay = await prisma.bingTrafficDay.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });
  const lastStat = await prisma.bingQueryStat.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });
  const lastPage = await prisma.bingPageStat.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });

  const end = lastDay?.date ?? null;
  const [cur, prev, daily] = end
    ? await Promise.all([
        prisma.bingTrafficDay.aggregate({ where: { projectId, date: { gt: new Date(end.getTime() - WINDOW * DAY), lte: end } }, _sum: { clicks: true, impressions: true } }),
        prisma.bingTrafficDay.aggregate({ where: { projectId, date: { gt: new Date(end.getTime() - 2 * WINDOW * DAY), lte: new Date(end.getTime() - WINDOW * DAY) } }, _sum: { clicks: true, impressions: true } }),
        prisma.bingTrafficDay.findMany({ where: { projectId, date: { gt: new Date(end.getTime() - 91 * DAY) } }, orderBy: { date: "asc" } }),
      ])
    : [null, null, []];

  const statWindow = (d: Date | null | undefined) => (d ? { gt: new Date(d.getTime() - WINDOW * DAY), lte: d } : undefined);
  const [queryRows, pageRows, issues] = await Promise.all([
    lastStat ? prisma.bingQueryStat.findMany({ where: { projectId, date: statWindow(lastStat.date) } }) : [],
    lastPage ? prisma.bingPageStat.findMany({ where: { projectId, date: statWindow(lastPage.date) } }) : [],
    prisma.bingCrawlIssue.findMany({ where: { projectId }, orderBy: [{ inLinks: { sort: "desc", nulls: "last" } }, { url: "asc" }], take: 200 }),
  ]);

  // Haftalık seri (pazartesi başlangıçlı), en yeni önce.
  const weeks = new Map<string, { weekStart: string; clicks: number; impressions: number; days: number }>();
  for (const d of daily) {
    const monday = new Date(d.date.getTime() - ((d.date.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
    const w = weeks.get(monday) ?? { weekStart: monday, clicks: 0, impressions: 0, days: 0 };
    w.clicks += d.clicks;
    w.impressions += d.impressions;
    w.days++;
    weeks.set(monday, w);
  }

  return {
    integration,
    siteUrl: typeof cfg.siteUrl === "string" ? cfg.siteUrl : null,
    links: (cfg.linkSummary ?? null) as LinkSummary | null,
    end,
    totals: cur ? { clicks: cur._sum.clicks ?? 0, impressions: cur._sum.impressions ?? 0 } : null,
    previous: prev && (prev._sum.impressions ?? 0) > 0 ? { clicks: prev._sum.clicks ?? 0, impressions: prev._sum.impressions ?? 0 } : null,
    weeks: [...weeks.values()].sort((a, b) => b.weekStart.localeCompare(a.weekStart)),
    queries: aggregateStats(queryRows.map((r) => ({ ...r, key: r.query }))),
    queriesTo: lastStat?.date ?? null,
    pages: aggregateStats(pageRows.map((r) => ({ ...r, key: r.url }))),
    pagesTo: lastPage?.date ?? null,
    issues,
  };
}

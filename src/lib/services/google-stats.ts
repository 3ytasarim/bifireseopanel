import { prisma } from "@/lib/db";

/** Ekranlar için Google verisi özetleri (salt okuma). Tarih aralıkları son kesinleşmiş GSC gününe göre hesaplanır. */
const DAY = 86_400_000;

export type Totals = { clicks: number; impressions: number; ctr: number | null; position: number | null };

export function totals(rows: { clicks: number; impressions: number; position: number }[]): Totals {
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const impressions = rows.reduce((a, r) => a + r.impressions, 0);
  const posWeighted = rows.reduce((a, r) => a + r.position * r.impressions, 0);
  return { clicks, impressions, ctr: impressions ? clicks / impressions : null, position: impressions ? posWeighted / impressions : null };
}

/** Değişim yüzdesi; önceki dönem 0 ise null. */
export const change = (now: number, prev: number) => (prev ? (now - prev) / prev : null);

/** En son GSC verisi olan gün (yoksa null). */
export async function lastGscDate(projectId: string): Promise<Date | null> {
  const r = await prisma.gscSiteDay.findFirst({ where: { projectId, device: "ALL" }, orderBy: { date: "desc" }, select: { date: true } });
  return r?.date ?? null;
}

/** Son `days` gün ve önceki eşit dönem (son veri gününe göre). */
export function periods(last: Date, days: number) {
  const end = last;
  const start = new Date(end.getTime() - (days - 1) * DAY);
  const prevEnd = new Date(start.getTime() - DAY);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * DAY);
  return { cur: { gte: start, lte: end }, prev: { gte: prevStart, lte: prevEnd } };
}

export async function siteSummary(projectId: string, days: number) {
  const last = await lastGscDate(projectId);
  if (!last) return null;
  const p = periods(last, days);
  const [cur, prev, byDevice] = await Promise.all([
    prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: p.cur } }),
    prisma.gscSiteDay.findMany({ where: { projectId, device: "ALL", date: p.prev } }),
    prisma.gscSiteDay.groupBy({ by: ["device"], where: { projectId, device: { not: "ALL" }, date: p.cur }, _sum: { clicks: true, impressions: true } }),
  ]);
  return { last, cur: totals(cur), prev: totals(prev), byDevice: byDevice.map((d) => ({ device: d.device, clicks: d._sum.clicks ?? 0, impressions: d._sum.impressions ?? 0 })) };
}

export async function pageSummary(projectId: string, url: string, days = 28) {
  const last = await lastGscDate(projectId);
  if (!last) return null;
  const p = periods(last, days);
  const since16w = new Date(last.getTime() - 16 * 7 * DAY);
  const [cur, prev, daily, queries] = await Promise.all([
    prisma.gscPageDay.findMany({ where: { projectId, url, date: p.cur } }),
    prisma.gscPageDay.findMany({ where: { projectId, url, date: p.prev } }),
    prisma.gscPageDay.findMany({ where: { projectId, url, date: { gt: since16w } }, select: { date: true, clicks: true, impressions: true } }),
    prisma.gscQueryWeek.groupBy({
      by: ["query"],
      where: { projectId, url, weekStart: { gte: new Date(last.getTime() - 5 * 7 * DAY) } },
      _sum: { clicks: true, impressions: true },
      _avg: { position: true },
      orderBy: { _sum: { impressions: "desc" } },
      take: 15,
    }),
  ]);
  // Haftalık tıklama dizisi (16 hafta, en eski önce).
  const weeks = Array.from({ length: 16 }, (_, i) => ({ start: new Date(last.getTime() - (16 - i) * 7 * DAY + DAY), clicks: 0, impressions: 0 }));
  for (const d of daily) {
    const idx = Math.floor((d.date.getTime() - weeks[0].start.getTime()) / (7 * DAY));
    if (idx >= 0 && idx < 16) {
      weeks[idx].clicks += d.clicks;
      weeks[idx].impressions += d.impressions;
    }
  }
  return {
    last,
    cur: totals(cur),
    prev: totals(prev),
    weeks,
    queries: queries.map((q) => ({ query: q.query, clicks: q._sum.clicks ?? 0, impressions: q._sum.impressions ?? 0, position: q._avg.position })),
  };
}

/** Sayfa listesi için: URL başına son 28 gün tıklama/gösterim. */
export async function pageClicks(projectId: string, urls: string[]) {
  if (!urls.length) return null;
  const last = await lastGscDate(projectId);
  if (!last) return null;
  const rows = await prisma.gscPageDay.groupBy({ by: ["url"], where: { projectId, url: { in: urls }, date: periods(last, 28).cur }, _sum: { clicks: true, impressions: true } });
  return new Map(rows.map((r) => [r.url, { clicks: r._sum.clicks ?? 0, impressions: r._sum.impressions ?? 0 }]));
}

/** Son 4 tamamlanmış hafta, sorgu bazında toplam (site geneli). */
export async function topQueries(projectId: string, opts: { q?: string; take?: number } = {}) {
  const lastWeek = await prisma.gscQueryWeek.findFirst({ where: { projectId }, orderBy: { weekStart: "desc" }, select: { weekStart: true } });
  if (!lastWeek) return null;
  const from = new Date(lastWeek.weekStart.getTime() - 3 * 7 * DAY);
  const where = { projectId, weekStart: { gte: from }, ...(opts.q ? { query: { contains: opts.q, mode: "insensitive" as const } } : {}) };
  const rows = await prisma.gscQueryWeek.groupBy({
    by: ["query"],
    where,
    _sum: { clicks: true, impressions: true },
    orderBy: { _sum: { clicks: "desc" } },
    take: opts.take ?? 100,
  });
  // Konum: gösterim ağırlıklı; en çok gösterim alan sayfa.
  const detail = await prisma.gscQueryWeek.findMany({ where: { ...where, query: { in: rows.map((r) => r.query) } }, select: { query: true, url: true, impressions: true, position: true } });
  const pos = new Map<string, { w: number; imp: number; top: { url: string; imp: number } }>();
  for (const d of detail) {
    const cur = pos.get(d.query) ?? { w: 0, imp: 0, top: { url: d.url, imp: -1 } };
    cur.w += d.position * d.impressions;
    cur.imp += d.impressions;
    if (d.impressions > cur.top.imp) cur.top = { url: d.url, imp: d.impressions };
    pos.set(d.query, cur);
  }
  return {
    from,
    to: new Date(lastWeek.weekStart.getTime() + 6 * DAY),
    rows: rows.map((r) => {
      const p = pos.get(r.query);
      const clicks = r._sum.clicks ?? 0;
      const impressions = r._sum.impressions ?? 0;
      return { query: r.query, clicks, impressions, ctr: impressions ? clicks / impressions : null, position: p?.imp ? p.w / p.imp : null, topUrl: p?.top.url ?? null };
    }),
  };
}

export async function organicSummary(projectId: string, days = 28) {
  const last = await prisma.ga4LandingDay.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });
  if (!last) return null;
  const p = periods(last.date, days);
  const [cur, prev, events] = await Promise.all([
    prisma.ga4LandingDay.aggregate({ where: { projectId, date: p.cur }, _sum: { sessions: true, engagedSessions: true, keyEvents: true } }),
    prisma.ga4LandingDay.aggregate({ where: { projectId, date: p.prev }, _sum: { sessions: true, keyEvents: true } }),
    prisma.ga4EventDay.groupBy({ by: ["eventName"], where: { projectId, date: p.cur, count: { gt: 0 } }, _sum: { count: true }, orderBy: { _sum: { count: "desc" } } }),
  ]);
  return {
    range: p,
    last: last.date,
    sessions: cur._sum.sessions ?? 0,
    engaged: cur._sum.engagedSessions ?? 0,
    keyEvents: cur._sum.keyEvents ?? 0,
    prevSessions: prev._sum.sessions ?? 0,
    prevKeyEvents: prev._sum.keyEvents ?? 0,
    events: events.map((e) => ({ name: e.eventName, count: e._sum.count ?? 0 })),
  };
}

export const fmtPct = (v: number | null, digits = 1) => (v === null ? "—" : `%${(v * 100).toLocaleString("tr-TR", { maximumFractionDigits: digits, minimumFractionDigits: digits })}`);
export const fmtPos = (v: number | null) => (v === null ? "—" : v.toLocaleString("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
export const fmtChange = (v: number | null) => (v === null ? null : `${v >= 0 ? "+" : "−"}%${Math.abs(Math.round(v * 100))}`);

/** URL Denetimi durumunun Türkçe karşılığı. */
export function inspectionLabel(i: { verdict: string | null; coverageState: string | null; error?: string | null } | null): [string, "success" | "warning" | "danger" | "neutral"] {
  if (!i) return ["Denetlenmedi", "neutral"];
  if (i.error && !i.verdict) return ["Denetlenemedi", "neutral"];
  if (i.verdict === "PASS") return ["İndekste", "success"];
  if (i.verdict === "FAIL") return ["Hata", "danger"];
  return ["İndekste değil", "warning"];
}

/** GA4 organik, açılış sayfası yolu için son 28 gün. */
export async function pageOrganic(projectId: string, path: string) {
  // Genel bakışla aynı pencere: son GA4 veri günü dahil 28 gün.
  const last = await prisma.ga4LandingDay.findFirst({ where: { projectId }, orderBy: { date: "desc" }, select: { date: true } });
  if (!last) return null;
  const r = await prisma.ga4LandingDay.aggregate({ where: { projectId, landingPage: path, date: periods(last.date, 28).cur }, _sum: { sessions: true, keyEvents: true }, _count: true });
  return r._count ? { sessions: r._sum.sessions ?? 0, keyEvents: r._sum.keyEvents ?? 0 } : null;
}

/** Son 60 günün PageSpeed ölçümleri (en yeni önce). */
export function recentPsi(projectId: string) {
  return prisma.psiResult.findMany({ where: { projectId, measuredAt: { gte: new Date(Date.now() - 60 * DAY) } }, orderBy: { measuredAt: "desc" } });
}

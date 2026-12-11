import "server-only";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { conversionKpi } from "@/lib/reports/conversion";
import { organicSummary, siteSummary } from "./google-stats";
import { seenEvents, verifiedConversions } from "./conversions";

/** Veri Kaynakları ekranları (salt okuma, yalnız çekilmiş veriden). */

const DAY = 86_400_000;

/** GSC ülke kodu (ISO 3166 alfa-3, küçük harf) → Türkçe ad. Listede olmayan kod büyük harfle gösterilir. */
const A3_TO_A2: Record<string, string> = {
  tur: "TR", deu: "DE", nld: "NL", gbr: "GB", usa: "US", fra: "FR", aze: "AZ", cyp: "CY", aut: "AT", bel: "BE", che: "CH", bgr: "BG", grc: "GR",
  rus: "RU", ukr: "UA", irn: "IR", irq: "IQ", sau: "SA", are: "AE", qat: "QA", kwt: "KW", geo: "GE", kaz: "KZ", uzb: "UZ", tkm: "TM", ita: "IT",
  esp: "ES", swe: "SE", nor: "NO", dnk: "DK", pol: "PL", rou: "RO", can: "CA", aus: "AU", isr: "IL", egy: "EG", lby: "LY", syr: "SY", lbn: "LB",
  jor: "JO", mkd: "MK", bih: "BA", alb: "AL", srb: "RS", xkk: "XK", hun: "HU", cze: "CZ", irl: "IE", prt: "PT", fin: "FI", ind: "IN", pak: "PK",
};
const dn = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["tr"], { type: "region" }) : null;
export function countryName(a3: string) {
  if (a3 === "zzz" || !a3) return "Bilinmiyor";
  const a2 = A3_TO_A2[a3.toLowerCase()];
  return (a2 && dn?.of(a2)) || a3.toUpperCase();
}

export const DEVICE_LABEL: Record<string, string> = { MOBILE: "Mobil", DESKTOP: "Masaüstü", TABLET: "Tablet" };

type Agg = { key: string; clicks: number; impressions: number; posW: number };
function add(m: Map<string, Agg>, key: string, r: { clicks: number; impressions: number; position: number }) {
  const a = m.get(key) ?? { key, clicks: 0, impressions: 0, posW: 0 };
  a.clicks += r.clicks;
  a.impressions += r.impressions;
  a.posW += r.position * r.impressions;
  m.set(key, a);
}
const finish = (a: Agg) => ({ key: a.key, clicks: a.clicks, impressions: a.impressions, ctr: a.impressions ? a.clicks / a.impressions : null, position: a.impressions ? a.posW / a.impressions : null });

export async function gscSourceView(projectId: string, weeks = 4) {
  const [integration, site28, lastWeek] = await Promise.all([
    prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "GSC" } } }),
    siteSummary(projectId, 28),
    prisma.gscSegmentWeek.findFirst({ where: { projectId }, orderBy: { weekStart: "desc" }, select: { weekStart: true } }),
  ]);
  if (!lastWeek) return { integration, site28, segments: null };
  const from = new Date(lastWeek.weekStart.getTime() - (weeks - 1) * 7 * DAY);
  const rows = await prisma.gscSegmentWeek.findMany({ where: { projectId, weekStart: { gte: from, lte: lastWeek.weekStart } } });
  const page = rows.filter((r) => r.kind === "page");
  const query = rows.filter((r) => r.kind === "query");
  const byDevice = new Map<string, Agg>();
  const byCountry = new Map<string, Agg>();
  for (const r of page) {
    add(byDevice, r.device, r);
    add(byCountry, r.country, r);
  }
  // Sorgu/sayfa başına cihaz kırılımı: toplam + mobil + masaüstü tıklama.
  const split = (list: typeof rows, take: number) => {
    const m = new Map<string, { key: string; total: Agg; mobile: number; desktop: number; countries: Set<string> }>();
    for (const r of list) {
      const e = m.get(r.key) ?? { key: r.key, total: { key: r.key, clicks: 0, impressions: 0, posW: 0 }, mobile: 0, desktop: 0, countries: new Set<string>() };
      e.total.clicks += r.clicks;
      e.total.impressions += r.impressions;
      e.total.posW += r.position * r.impressions;
      if (r.device === "MOBILE") e.mobile += r.clicks;
      if (r.device === "DESKTOP") e.desktop += r.clicks;
      if (r.clicks > 0 && r.country !== "tur") e.countries.add(r.country);
      m.set(r.key, e);
    }
    return [...m.values()]
      .sort((a, b) => b.total.clicks - a.total.clicks || b.total.impressions - a.total.impressions)
      .slice(0, take)
      .map((e) => ({ ...finish(e.total), mobile: e.mobile, desktop: e.desktop, abroad: [...e.countries].slice(0, 3) }));
  };
  return {
    integration,
    site28,
    segments: {
      from: new Date(Math.min(...rows.map((r) => r.weekStart.getTime()))),
      to: new Date(lastWeek.weekStart.getTime() + 6 * DAY),
      weeks: new Set(rows.map((r) => r.weekStart.getTime())).size,
      devices: [...byDevice.values()].map(finish).sort((a, b) => b.clicks - a.clicks),
      countries: [...byCountry.values()].map(finish).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 15),
      queries: split(query, 30),
      pages: split(page, 30),
    },
  };
}

export async function ga4SourceView(projectId: string) {
  const [integration, summary, events, settings] = await Promise.all([
    prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "GA4" } } }),
    organicSummary(projectId, 28),
    seenEvents(projectId),
    getSetting(projectId, "conversions"),
  ]);
  const verified = summary ? await verifiedConversions(projectId, summary.range.cur, summary.range.prev) : null;
  const landing = summary
    ? await prisma.ga4LandingDay.groupBy({
        by: ["landingPage"],
        where: { projectId, date: summary.range.cur },
        _sum: { sessions: true, engagedSessions: true, keyEvents: true },
        orderBy: { _sum: { sessions: "desc" } },
        take: 25,
      })
    : [];
  return {
    integration,
    summary,
    conversion: summary ? conversionKpi({ ...summary, verified }) : null,
    events,
    selected: settings.events,
    landing: landing.map((l) => ({ path: l.landingPage, sessions: l._sum.sessions ?? 0, engaged: l._sum.engagedSessions ?? 0, keyEvents: l._sum.keyEvents ?? 0 })),
  };
}

export async function psiSourceView(projectId: string) {
  const [integration, rows] = await Promise.all([
    prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "PAGESPEED" } } }),
    prisma.psiResult.findMany({ where: { projectId, measuredAt: { gte: new Date(Date.now() - 60 * DAY) } }, orderBy: { measuredAt: "desc" } }),
  ]);
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(`${r.url}|${r.strategy}`)) latest.set(`${r.url}|${r.strategy}`, r);
  return { integration, latest: [...latest.values()].sort((a, b) => a.url.localeCompare(b.url) || a.strategy.localeCompare(b.strategy)), lastAt: rows[0]?.measuredAt ?? null };
}

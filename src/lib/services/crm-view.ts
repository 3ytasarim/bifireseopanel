import "server-only";
import type { PageType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { bySource, istanbulDay, isWebsiteSource } from "@/lib/crm/core";
import type { LeadsBlock } from "@/lib/reports/crm-sections";
import { PAGE_TYPE_LABEL } from "@/lib/site/url";

const DAY = 86_400_000;
const WEBSITE = { startsWith: "WEBSITE_" } as const;

/** Son `days` tamamlanmış gün (dün dahil, İstanbul) ve öncesindeki eşit dönem; CrmDay.date UTC gece yarısıdır. */
export function crmPeriods(now: Date, days: number) {
  const end = new Date(`${istanbulDay(new Date(now.getTime() - DAY))}T00:00:00Z`);
  const start = new Date(end.getTime() - (days - 1) * DAY);
  const prevEnd = new Date(start.getTime() - DAY);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * DAY);
  return { cur: { gte: start, lte: end }, prev: { gte: prevStart, lte: prevEnd } };
}

async function crmIntegration(projectId: string) {
  return prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "CRM" } }, select: { status: true, lastSyncAt: true, lastError: true } });
}

/** Genel Bakış: son 28 gün talepleri (siteden / tüm kanallar) ve kaynak dağılımı. CRM hiç çekilmediyse null. */
export async function crmOverview(projectId: string, now = new Date(), days = 28) {
  const integ = await crmIntegration(projectId);
  if (!integ?.lastSyncAt) return null;
  const p = crmPeriods(now, days);
  const [cur, prevWeb, prevAll] = await Promise.all([
    prisma.crmDay.groupBy({ by: ["source"], where: { projectId, date: p.cur }, _sum: { count: true } }),
    prisma.crmDay.aggregate({ where: { projectId, date: p.prev, source: WEBSITE }, _sum: { count: true } }),
    prisma.crmDay.aggregate({ where: { projectId, date: p.prev }, _sum: { count: true } }),
  ]);
  const sources = bySource(cur.map((r) => ({ source: r.source, count: r._sum.count ?? 0 })));
  return {
    from: p.cur.gte,
    to: p.cur.lte,
    lastSyncAt: integ.lastSyncAt,
    status: integ.status,
    website: sources.filter((s) => s.website).reduce((a, s) => a + s.count, 0),
    websitePrev: prevWeb._sum.count ?? 0,
    all: sources.reduce((a, s) => a + s.count, 0),
    allPrev: prevAll._sum.count ?? 0,
    sources,
  };
}

/** Sayfa listesi: yol başına son 28 gün siteden gelen talep. CRM hiç çekilmediyse null. */
export async function pageLeads(projectId: string, paths: string[], now = new Date()) {
  if (!paths.length) return null;
  const integ = await crmIntegration(projectId);
  if (!integ?.lastSyncAt) return null;
  const rows = await prisma.crmDay.groupBy({ by: ["path"], where: { projectId, path: { in: paths }, date: crmPeriods(now, 28).cur, source: WEBSITE }, _sum: { count: true } });
  return new Map(rows.map((r) => [r.path, r._sum.count ?? 0]));
}

const FORM_LABEL: Record<string, string> = { contact: "İletişim", quote: "Teklif", showroom: "Showroom randevusu", design: "Tasarım" };
export const formLabel = (f: string) => FORM_LABEL[f] ?? (f || "Belirtilmemiş");

/** Sayfa detayı: bu sayfadan gelen talepler (28 gün + önceki 28, form türü, 12 haftalık seri). */
export async function pageLeadDetail(projectId: string, path: string, now = new Date()) {
  const integ = await crmIntegration(projectId);
  if (!integ?.lastSyncAt) return null;
  const p = crmPeriods(now, 28);
  const weeksStart = new Date(p.cur.lte.getTime() - (12 * 7 - 1) * DAY);
  const base = { projectId, path, source: WEBSITE };
  const [byForm, prev, series] = await Promise.all([
    prisma.crmDay.groupBy({ by: ["formType"], where: { ...base, date: p.cur }, _sum: { count: true } }),
    prisma.crmDay.aggregate({ where: { ...base, date: p.prev }, _sum: { count: true } }),
    prisma.crmDay.findMany({ where: { ...base, date: { gte: weeksStart, lte: p.cur.lte } }, select: { date: true, count: true } }),
  ]);
  const weeks = Array.from({ length: 12 }, (_, i) => ({ start: new Date(weeksStart.getTime() + i * 7 * DAY), count: 0 }));
  for (const r of series) {
    const i = Math.floor((r.date.getTime() - weeksStart.getTime()) / (7 * DAY));
    if (weeks[i]) weeks[i].count += r.count;
  }
  const forms = byForm.map((r) => ({ formType: r.formType, label: formLabel(r.formType), count: r._sum.count ?? 0 })).sort((a, b) => b.count - a.count);
  return { lastSyncAt: integ.lastSyncAt, cur: forms.reduce((a, f) => a + f.count, 0), prev: prev._sum.count ?? 0, forms, weeks };
}

/**
 * Raporlar: dönemdeki talepler, sayfa türüne göre siteden gelenler ve 100 organik tıklama başına talep.
 * `to` hariç sınırdır (rapor dönemleriyle aynı). Oran yaklaşıktır: talep tüm trafik kanallarından gelir.
 */
export async function leadsBlock(projectId: string, from: Date, to: Date, opts: { topPages?: number } = {}): Promise<LeadsBlock> {
  const integ = await crmIntegration(projectId);
  if (!integ?.lastSyncAt) return { state: "none", note: "CRM bağlantısı kurulmadı (Ayarlar › Entegrasyonlar › Bifire CRM); sayfa başına talep ölçülmüyor." };
  const date = { gte: from, lt: to };
  const [bySrc, byPath, pages, clicks] = await Promise.all([
    prisma.crmDay.groupBy({ by: ["source"], where: { projectId, date }, _sum: { count: true } }),
    prisma.crmDay.groupBy({ by: ["path"], where: { projectId, date, source: WEBSITE }, _sum: { count: true } }),
    prisma.page.findMany({ where: { projectId, status: { not: "REMOVED" } }, select: { path: true, url: true, type: true, title: true } }),
    prisma.gscPageDay.groupBy({ by: ["url"], where: { projectId, date }, _sum: { clicks: true } }),
  ]);
  const sources = bySource(bySrc.map((r) => ({ source: r.source, count: r._sum.count ?? 0 })));
  const all = sources.reduce((a, s) => a + s.count, 0);
  const website = sources.filter((s) => isWebsiteSource(s.source)).reduce((a, s) => a + s.count, 0);
  const pageByPath = new Map(pages.map((p) => [p.path, p]));
  const typeOfUrl = new Map(pages.map((p) => [p.url, p.type]));
  const types = new Map<PageType | "UNKNOWN", { leads: number; clicks: number }>();
  const bump = (t: PageType | "UNKNOWN", k: "leads" | "clicks", n: number) => {
    const cur = types.get(t) ?? { leads: 0, clicks: 0 };
    cur[k] += n;
    types.set(t, cur);
  };
  for (const r of byPath) bump(pageByPath.get(r.path)?.type ?? "UNKNOWN", "leads", r._sum.count ?? 0);
  for (const c of clicks) {
    const t = typeOfUrl.get(c.url);
    if (t) bump(t, "clicks", c._sum.clicks ?? 0);
  }
  const byType = [...types.entries()]
    .filter(([, v]) => v.leads > 0)
    .map(([t, v]) => ({ type: t === "UNKNOWN" ? "Sayfa bilinmiyor" : PAGE_TYPE_LABEL[t], leads: v.leads, clicks: t === "UNKNOWN" ? null : v.clicks }))
    .sort((a, b) => b.leads - a.leads);
  const top = byPath
    .filter((r) => r.path)
    .map((r) => ({ path: r.path, title: pageByPath.get(r.path)?.title ?? null, type: pageByPath.get(r.path) ? PAGE_TYPE_LABEL[pageByPath.get(r.path)!.type] : null, leads: r._sum.count ?? 0 }))
    .sort((a, b) => b.leads - a.leads || a.path.localeCompare(b.path))
    .slice(0, opts.topPages ?? 10);
  return {
    state: "ok",
    syncedAt: integ.lastSyncAt.toISOString(),
    all,
    website,
    sources: sources.map((s) => ({ label: s.label, website: s.website, count: s.count })),
    byType,
    topPages: top,
  };
}

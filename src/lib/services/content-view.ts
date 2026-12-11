import "server-only";
import type { ConsumerApproach, PageType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { linksComplete, opportunityReasons, productGroup, updatedAt, PRODUCT_GROUP_ORDER, type OpportunityReason, type ProductGroup } from "@/lib/content/core";
import { lastGscDate, periods } from "./google-stats";

/** İçerik & Bağlantılar ekranları (salt okuma). GSC değerleri son kesinleşmiş GSC gününe göre 28 gündür. */

type Gsc = { clicks: number; impressions: number; position: number | null };

/** URL başına 28 günlük GSC toplamı (+ önceki 28 gün gösterimi). GSC verisi yoksa null. */
async function gscByUrl(projectId: string, urls?: string[]) {
  const last = await lastGscDate(projectId);
  if (!last) return null;
  const p = periods(last, 28);
  const where = urls ? { url: { in: urls } } : {};
  const [cur, prev, pos] = await Promise.all([
    prisma.gscPageDay.groupBy({ by: ["url"], where: { projectId, date: p.cur, ...where }, _sum: { clicks: true, impressions: true } }),
    prisma.gscPageDay.groupBy({ by: ["url"], where: { projectId, date: p.prev, ...where }, _sum: { impressions: true } }),
    // Gösterim ağırlıklı konum: SQL'de toplanır (gün satırları çok).
    prisma.$queryRaw<{ url: string; w: number; imp: number }[]>`
      SELECT url, SUM(position * impressions)::float AS w, SUM(impressions)::float AS imp
      FROM gsc_page_days WHERE "projectId" = ${projectId}::uuid AND date >= ${p.cur.gte} AND date <= ${p.cur.lte}
      GROUP BY url`,
  ]);
  const prevBy = new Map(prev.map((r) => [r.url, r._sum.impressions ?? 0]));
  const posBy = new Map(pos.map((r) => [r.url, r.imp ? r.w / r.imp : null]));
  const map = new Map<string, Gsc & { prevImpressions: number }>();
  for (const r of cur) map.set(r.url, { clicks: r._sum.clicks ?? 0, impressions: r._sum.impressions ?? 0, position: posBy.get(r.url) ?? null, prevImpressions: prevBy.get(r.url) ?? 0 });
  for (const [url, imp] of prevBy) if (!map.has(url)) map.set(url, { clicks: 0, impressions: 0, position: null, prevImpressions: imp });
  return { last, map };
}

const zero = { clicks: 0, impressions: 0, position: null, prevImpressions: 0 };

// ───────────── Rehberler ─────────────

export async function guidesView(projectId: string, f: { category?: string | null; approach?: ConsumerApproach | "NONE" | null }) {
  const pages = await prisma.page.findMany({
    where: { projectId, type: "GUIDE", status: { not: "REMOVED" } },
    select: { id: true, url: true, path: true, title: true, guideNo: true, category: true, approach: true, publishedAt: true, siteUpdatedAt: true, firstSeenAt: true, _count: { select: { externalLinks: { where: { status: "FOUND" } } } } },
    orderBy: [{ guideNo: { sort: "asc", nulls: "last" } }, { path: "asc" }],
  });
  const [gsc, insp] = await Promise.all([
    gscByUrl(projectId, pages.map((p) => p.url)),
    prisma.urlInspection.findMany({ where: { projectId, url: { in: pages.map((p) => p.url) } }, select: { url: true, verdict: true } }),
  ]);
  const indexed = new Map(insp.map((i) => [i.url, i.verdict]));
  const categories = [...new Set(pages.map((p) => p.category).filter((c): c is string => Boolean(c)))].sort((a, b) => a.localeCompare(b, "tr"));
  const byApproach = new Map<ConsumerApproach | "NONE", number>();
  for (const p of pages) byApproach.set(p.approach ?? "NONE", (byApproach.get(p.approach ?? "NONE") ?? 0) + 1);
  const rows = pages
    .filter((p) => (!f.category || p.category === f.category) && (!f.approach || (f.approach === "NONE" ? !p.approach : p.approach === f.approach)))
    .map((p) => ({
      ...p,
      updated: updatedAt(p),
      verdict: indexed.get(p.url) ?? null,
      gsc: gsc ? (gsc.map.get(p.url) ?? zero) : null,
      extLinks: p._count.externalLinks,
    }));
  return { total: pages.length, rows, categories, byApproach, gscLast: gsc?.last ?? null };
}

// ───────────── Takvim (ayrı durum işaretleri) ─────────────

export function planFlags(it: { plannedLinks: { appliedAt: Date | null }[]; page: { publishedAt: Date | null; siteUpdatedAt: Date | null; firstSeenAt: Date } | null }) {
  return { updated: it.page ? updatedAt(it.page) : null, linksDone: linksComplete(it.plannedLinks) };
}

// ───────────── Ürün grupları ─────────────

const PRODUCT_TYPES: PageType[] = ["CATEGORY", "PRODUCT", "MODEL"];

export async function productGroupsView(projectId: string) {
  const pages = await prisma.page.findMany({ where: { projectId, type: { in: PRODUCT_TYPES }, status: "PUBLISHED" }, select: { id: true, url: true, path: true, title: true, type: true, category: true }, orderBy: { path: "asc" } });
  const gsc = await gscByUrl(projectId, pages.map((p) => p.url));
  type Row = (typeof pages)[number] & { group: ProductGroup; gsc: (Gsc & { prevImpressions: number }) | null };
  const rows: Row[] = pages.map((p) => ({ ...p, group: productGroup(p.path, p.category), gsc: gsc ? (gsc.map.get(p.url) ?? zero) : null }));
  const groups = PRODUCT_GROUP_ORDER.map((g) => {
    const list = rows.filter((r) => r.group === g);
    const subs = new Map<string, { name: string; pages: number; clicks: number; impressions: number }>();
    for (const r of list) {
      const name = r.category ?? "Kategorisiz";
      const s = subs.get(name) ?? { name, pages: 0, clicks: 0, impressions: 0 };
      s.pages++;
      s.clicks += r.gsc?.clicks ?? 0;
      s.impressions += r.gsc?.impressions ?? 0;
      subs.set(name, s);
    }
    return {
      group: g,
      pages: list.length,
      clicks: list.reduce((a, r) => a + (r.gsc?.clicks ?? 0), 0),
      impressions: list.reduce((a, r) => a + (r.gsc?.impressions ?? 0), 0),
      subs: [...subs.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.name.localeCompare(b.name, "tr")),
      top: [...list].sort((a, b) => (b.gsc?.clicks ?? 0) - (a.gsc?.clicks ?? 0) || (b.gsc?.impressions ?? 0) - (a.gsc?.impressions ?? 0)).slice(0, 10),
    };
  }).filter((g) => g.pages > 0);
  return { groups, hasGsc: Boolean(gsc), gscLast: gsc?.last ?? null };
}

// ───────────── Yerel sayfalar ─────────────

const LOCAL_TYPES: PageType[] = ["PROVINCE", "DISTRICT", "SERVICE"];
export const LOCAL_LABEL: Partial<Record<PageType, string>> = { PROVINCE: "İl", DISTRICT: "İlçe", SERVICE: "Hizmet" };

export async function localView(projectId: string, type: PageType | null) {
  const pages = await prisma.page.findMany({ where: { projectId, type: { in: LOCAL_TYPES }, status: "PUBLISHED" }, select: { id: true, url: true, path: true, title: true, type: true } });
  const gsc = await gscByUrl(projectId, pages.map((p) => p.url));
  const rows = pages.map((p) => ({ ...p, gsc: gsc ? (gsc.map.get(p.url) ?? zero) : null }));
  const summary = LOCAL_TYPES.map((t) => {
    const list = rows.filter((r) => r.type === t);
    return {
      type: t,
      pages: list.length,
      clicks: list.reduce((a, r) => a + (r.gsc?.clicks ?? 0), 0),
      impressions: list.reduce((a, r) => a + (r.gsc?.impressions ?? 0), 0),
      noImpressions: gsc ? list.filter((r) => !r.gsc?.impressions).length : null,
    };
  });
  const list = rows
    .filter((r) => !type || r.type === type)
    .sort((a, b) => (b.gsc?.clicks ?? 0) - (a.gsc?.clicks ?? 0) || (b.gsc?.impressions ?? 0) - (a.gsc?.impressions ?? 0) || a.path.localeCompare(b.path, "tr"))
    .slice(0, 50);
  return { summary, list, hasGsc: Boolean(gsc), gscLast: gsc?.last ?? null };
}

// ───────────── Fırsatlar ─────────────

const OPP_TYPES: PageType[] = ["GUIDE", "CATEGORY", "PRODUCT", "MODEL", "PROVINCE", "DISTRICT", "SERVICE"];

export async function opportunitiesView(projectId: string, reason: OpportunityReason | null, now = new Date()) {
  const pages = await prisma.page.findMany({ where: { projectId, type: { in: OPP_TYPES }, status: "PUBLISHED" }, select: { id: true, url: true, path: true, title: true, type: true, guideNo: true, approach: true, publishedAt: true, siteUpdatedAt: true } });
  const gsc = await gscByUrl(projectId);
  const all = pages
    .map((p) => {
      const g = gsc?.map.get(p.url) ?? null;
      const reasons = opportunityReasons(
        { isGuide: p.type === "GUIDE", impressions: gsc ? (g?.impressions ?? 0) : null, prevImpressions: gsc ? (g?.prevImpressions ?? 0) : null, position: g?.position ?? null, lastUpdate: p.siteUpdatedAt ?? p.publishedAt },
        now,
      );
      return { ...p, gsc: g, reasons };
    })
    .filter((p) => p.reasons.length);
  const counts = { DROP: 0, NEAR_FIRST_PAGE: 0, STALE: 0 } as Record<OpportunityReason, number>;
  for (const p of all) for (const r of p.reasons) counts[r]++;
  const rows = all
    .filter((p) => !reason || p.reasons.includes(reason))
    .sort((a, b) => b.reasons.length - a.reasons.length || (b.gsc?.impressions ?? 0) - (a.gsc?.impressions ?? 0) || a.path.localeCompare(b.path, "tr"))
    .slice(0, 200);
  return { rows, counts, hasGsc: Boolean(gsc), gscLast: gsc?.last ?? null };
}

// ───────────── Dış yayınlar ─────────────

export async function externalView(projectId: string) {
  const pubs = await prisma.externalPublication.findMany({
    where: { projectId },
    include: { links: { orderBy: [{ expected: "desc" }, { targetUrl: "asc" }], include: { page: { select: { id: true, path: true, type: true } } } } },
    orderBy: [{ publishedOn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
  });
  const links = pubs.flatMap((p) => p.links);
  return {
    pubs,
    stats: {
      publications: pubs.length,
      unreachable: pubs.filter((p) => p.reachable === false).length,
      found: links.filter((l) => l.status === "FOUND").length,
      missing: links.filter((l) => l.expected && l.status === "MISSING").length,
      nofollow: links.filter((l) => l.status === "FOUND" && l.rel).length,
      noindex: pubs.filter((p) => p.noindex).length,
    },
  };
}

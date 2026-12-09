import { dfsDate, type BlAnchorItem, type BlDomainItem } from "@/lib/providers/dataforseo-backlinks";
import { normalizeDomain } from "@/lib/serp/core";

/** Backlink modülünün saf çekirdeği: plan, maliyet tahmini, dönüşümler, fırsat hesabı, önemli kayıp kuralı. */

export const REQUEST_USD = 0.024;
export const ROW_USD = 0.000036;
/** Haftalık çekimde izlenen en fazla rakip. */
export const COMPETITOR_MAX = 5;
export const TOP_LIMIT = 100;
export const NEWLOST_LIMIT = 100;
export const ANCHOR_LIMIT = 20;
/** Fırsat hesabında site başına okunan referans alan adı (rank sırasıyla). */
export const GAP_LIMIT = 1000;
export const SERIES_WEEKS = 12;
/** Bu rank ve üstündeki (0–1000 ölçeği) referans alan adının kaybı uyarı açar. */
export const IMPORTANT_RANK = 200;

const rowsCost = (rows: number) => rows * ROW_USD;

/** Haftalık çekim tahmini: Bifire 6 istek (özet, seri, ilk 100, yeni, kayıp, anchor) + rakip başına 2 istek (özet, seri). */
export function estimateWeekly(competitors: number) {
  const self = 6 * REQUEST_USD + rowsCost(1 + SERIES_WEEKS + TOP_LIMIT + NEWLOST_LIMIT * 2 + ANCHOR_LIMIT);
  const comp = competitors * (2 * REQUEST_USD + rowsCost(1 + SERIES_WEEKS));
  return round6(self + comp);
}

/** Aylık fırsat hesabı: Bifire + rakipler, her biri en fazla 1000 referans alan adı. */
export function estimateGap(competitors: number) {
  return round6((competitors + 1) * (REQUEST_USD + rowsCost(GAP_LIMIT)));
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Seri satırı (haftanın son günü). */
export type SeriesRow = { date: string; newBacklinks: number; lostBacklinks: number; newDomains: number; lostDomains: number };

export function seriesRows(items: { date?: string | null; new_backlinks?: number | null; lost_backlinks?: number | null; new_referring_domains?: number | null; lost_referring_domains?: number | null }[]): SeriesRow[] {
  return items
    .map((i) => ({ d: dfsDate(i.date), i }))
    .filter((x): x is { d: Date; i: (typeof items)[number] } => x.d !== null)
    .sort((a, b) => a.d.getTime() - b.d.getTime())
    .map(({ d, i }) => ({ date: ymd(d), newBacklinks: i.new_backlinks ?? 0, lostBacklinks: i.lost_backlinks ?? 0, newDomains: i.new_referring_domains ?? 0, lostDomains: i.lost_referring_domains ?? 0 }));
}

export function domainRow(i: BlDomainItem) {
  const nofollow = i.referring_links_attributes?.nofollow ?? null;
  return {
    domain: normalizeDomain(i.domain) ?? i.domain.toLowerCase(),
    rank: i.rank ?? null,
    backlinks: i.backlinks ?? null,
    referringPages: i.referring_pages ?? null,
    spamScore: i.backlinks_spam_score ?? null,
    nofollowOnly: nofollow !== null && i.backlinks ? nofollow >= i.backlinks : null,
    firstSeen: dfsDate(i.first_seen),
    lostDate: dfsDate(i.lost_date),
  };
}

/** Son N günde ilk görülen (yeni) ya da kaybedilen alan adları; tekrarlar elenir. */
export function since<T extends { domain: string }>(rows: T[], pick: (r: T) => Date | null, from: Date): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const d = pick(r);
    if (!d || d < from || seen.has(r.domain)) return false;
    seen.add(r.domain);
    return true;
  });
}

export function anchorRows(items: BlAnchorItem[]) {
  const seen = new Set<string>();
  const out: { anchor: string; backlinks: number | null; referringDomains: number | null; firstSeen: Date | null }[] = [];
  for (const i of items) {
    const anchor = (i.anchor ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    const key = anchor || "(boş anchor)";
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ anchor: key, backlinks: i.backlinks ?? null, referringDomains: i.referring_domains ?? null, firstSeen: dfsDate(i.first_seen) });
  }
  return out;
}

/**
 * Bağlantı fırsatı: en az `minCompetitors` rakibe bağlanan, Bifire'a bağlanmayan alan adları.
 * Rakiplerin ve Bifire'ın kendi alan adı (ve alt alan adları) ile listede Bifire'a zaten bağlananlar elenir.
 */
export function gapDomains(self: { domain: string; linking: Set<string> }, competitors: { id: string; domain: string; items: { domain: string; rank: number | null; backlinks: number | null }[] }[], minCompetitors = 2, limit = 100) {
  const own = [self.domain, ...competitors.map((c) => c.domain)];
  const isOwn = (d: string) => own.some((o) => d === o || d.endsWith(`.${o}`));
  const map = new Map<string, { domain: string; rank: number | null; competitorIds: string[]; perCompetitor: Record<string, number> }>();
  for (const c of competitors) {
    for (const i of c.items) {
      if (isOwn(i.domain) || self.linking.has(i.domain)) continue;
      const r = map.get(i.domain) ?? { domain: i.domain, rank: i.rank, competitorIds: [], perCompetitor: {} };
      if (!r.competitorIds.includes(c.id)) r.competitorIds.push(c.id);
      r.perCompetitor[c.id] = i.backlinks ?? 0;
      if (i.rank !== null && (r.rank === null || i.rank > r.rank)) r.rank = i.rank;
      map.set(i.domain, r);
    }
  }
  return [...map.values()]
    .filter((r) => r.competitorIds.length >= minCompetitors)
    .sort((a, b) => b.competitorIds.length - a.competitorIds.length || (b.rank ?? 0) - (a.rank ?? 0) || a.domain.localeCompare(b.domain))
    .slice(0, limit);
}

/** Uyarı açan kayıplar: rank eşiğin üstünde ve spam skoru yüksek olmayan (≤ 30) alan adları. */
export function importantLost(rows: { domain: string; rank: number | null; spamScore: number | null }[], minRank = IMPORTANT_RANK) {
  return rows.filter((r) => (r.rank ?? 0) >= minRank && (r.spamScore ?? 0) <= 30);
}

/** Takip edilen rakipler: aktif, pazar yeri olmayan, eklenme sırasıyla ilk 5. */
export function trackedCompetitors<T extends { active: boolean; isMarketplace: boolean; createdAt: Date }>(xs: T[], max = COMPETITOR_MAX): T[] {
  return xs
    .filter((c) => c.active && !c.isMarketplace)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, max);
}

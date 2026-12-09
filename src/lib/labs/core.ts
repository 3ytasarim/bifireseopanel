import { normalizeKeyword } from "@/lib/serp/core";
import { fold } from "@/lib/ai/citations-csv";
import type { RankedKeyword } from "@/lib/providers/dataforseo-labs";

/**
 * Kelime fırsatları (saf). Fırsat: en az bir takip edilen rakibin ilk 20'de olduğu, Bifire'ın Labs verisinde ilk 100'de
 * görünmediği kelime. Rakibin kendi marka adını içeren kelimeler elenir.
 */
export const LABS_TASK_USD = 0.012;
export const LABS_ITEM_USD = 0.00012;
export const COMP_MAX_RANK = 20;
export const COMP_LIMIT = 500;
export const SELF_MAX_RANK = 100;
export const SELF_LIMIT = 1000;
export const OPPORTUNITY_MAX = 300;

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Üst sınır tahmini (her istek tam dolarsa). 5 rakiple ≈ 0,49 USD. */
export const estimateLabs = (competitors: number) => round6(competitors * (LABS_TASK_USD + COMP_LIMIT * LABS_ITEM_USD) + LABS_TASK_USD + SELF_LIMIT * LABS_ITEM_USD);

/** Alan adından marka parçası: "rakip-somine.com.tr" → "rakipsomine". 4 karakterden kısaysa null. */
export function brandToken(domain: string): string | null {
  const label = domain.toLowerCase().replace(/^www\./, "").split(".")[0] ?? "";
  const t = fold(label).replace(/\s+/g, "");
  return t.length >= 4 ? t : null;
}

const squash = (kw: string) => fold(kw).replace(/\s+/g, "");

export type CompRanked = { id: string; domain: string; rows: RankedKeyword[] };
export type Opportunity = {
  keyword: string;
  normalized: string;
  searchVolume: number | null;
  difficulty: number | null;
  cpc: number | null;
  competitorIds: string[];
  ranks: Record<string, { rank: number; url: string | null }>;
  bestRank: number;
};

export function findOpportunities(self: RankedKeyword[], comps: CompRanked[], max = OPPORTUNITY_MAX): Opportunity[] {
  const own = new Set(self.map((r) => normalizeKeyword(r.keyword)));
  const brands = comps.map((c) => brandToken(c.domain)).filter((b): b is string => b !== null);
  const map = new Map<string, Opportunity>();
  for (const c of comps) {
    for (const r of c.rows) {
      if (r.rank > COMP_MAX_RANK) continue;
      const normalized = normalizeKeyword(r.keyword);
      if (!normalized || own.has(normalized)) continue;
      const sq = squash(r.keyword);
      if (brands.some((b) => sq.includes(b))) continue;
      const o = map.get(normalized) ?? { keyword: r.keyword, normalized, searchVolume: r.searchVolume, difficulty: r.difficulty, cpc: r.cpc, competitorIds: [], ranks: {}, bestRank: r.rank };
      if (!o.ranks[c.id]) {
        o.competitorIds.push(c.id);
        o.ranks[c.id] = { rank: r.rank, url: r.url };
      } else if (r.rank < o.ranks[c.id].rank) o.ranks[c.id] = { rank: r.rank, url: r.url };
      o.bestRank = Math.min(o.bestRank, r.rank);
      o.searchVolume ??= r.searchVolume;
      o.difficulty ??= r.difficulty;
      o.cpc ??= r.cpc;
      map.set(normalized, o);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.competitorIds.length - a.competitorIds.length || (b.searchVolume ?? -1) - (a.searchVolume ?? -1) || a.bestRank - b.bestRank)
    .slice(0, max);
}

import { z } from "@/lib/zod";
import { DataForSeoError, explainCode } from "./dataforseo";
import { call, type ClientOpts, type Creds } from "./dataforseo-serp";
import { normalizeDomain } from "@/lib/serp/core";

/**
 * Tek istekli ücretli analizler (saf modül):
 *  - Labs › SERP Competitors: verilen kelimelerde organik rakipler.
 *  - Labs › Domain Intersection: iki alan adının da sıralandığı kelimeler.
 *  - Content Analysis › Search: web'de markanın anıldığı içerikler.
 * Ücret her zaman görevin `cost` alanından kaydedilir; buradaki fiyatlar yalnız onay ekranı tahminidir (Aralık 2026,
 * Content Analysis için Temmuz 2026 zammı dahil temkinli değer).
 */

export const ANALYSIS_ENDPOINT = {
  SERP_COMPETITORS: "dataforseo_labs/google/serp_competitors/live",
  DOMAIN_INTERSECTION: "dataforseo_labs/google/domain_intersection/live",
  CONTENT_MENTIONS: "content_analysis/search/live",
} as const;
export type AnalysisKindKey = keyof typeof ANALYSIS_ENDPOINT;

/** Panel uç kimlikleri (DataForSEO menüsünde açılır/kapanır). */
export const ANALYSIS_NEEDS: Record<AnalysisKindKey, string> = {
  SERP_COMPETITORS: "labs.serp_competitors",
  DOMAIN_INTERSECTION: "labs.domain_intersection",
  CONTENT_MENTIONS: "content_analysis.search",
};

export const ANALYSIS_LIMITS = { competitorsKeywords: 200, competitorsRows: 50, intersectionRows: 100, mentionsRows: 100 } as const;

const PRICE = {
  SERP_COMPETITORS: { task: 0.012, item: 0.00012, rows: ANALYSIS_LIMITS.competitorsRows },
  DOMAIN_INTERSECTION: { task: 0.012, item: 0.00012, rows: ANALYSIS_LIMITS.intersectionRows },
  CONTENT_MENTIONS: { task: 0.024, item: 0.00024, rows: ANALYSIS_LIMITS.mentionsRows },
} as const;

export const estimateAnalysis = (kind: AnalysisKindKey) => Math.round((PRICE[kind].task + PRICE[kind].rows * PRICE[kind].item) * 1e6) / 1e6;

export class AnalysisTaskError extends DataForSeoError {
  constructor(
    message: string,
    code: number | null,
    public readonly costUsd: number,
  ) {
    super(message, code);
    this.name = "AnalysisTaskError";
  }
}

const n = z.number().nullable().optional();
const s = z.string().nullable().optional();

// ───────────── SERP Competitors ─────────────

const compItem = z.object({ domain: z.string(), avg_position: n, median_position: n, rating: n, etv: n, keywords_count: n, visibility: n }).passthrough();
export type SerpCompetitor = { domain: string; avgPosition: number | null; medianPosition: number | null; keywords: number; etv: number | null; visibility: number | null };

export function competitorRows(items: unknown[]): SerpCompetitor[] {
  const out: SerpCompetitor[] = [];
  for (const raw of items) {
    const p = compItem.safeParse(raw);
    if (!p.success) continue;
    const d = normalizeDomain(p.data.domain) ?? p.data.domain.toLowerCase();
    out.push({
      domain: d,
      avgPosition: p.data.avg_position ?? null,
      medianPosition: p.data.median_position ?? null,
      keywords: Math.round(p.data.keywords_count ?? 0),
      etv: p.data.etv ?? null,
      visibility: p.data.visibility ?? null,
    });
  }
  // Bifire satırı listede kalır (ekranda işaretlenir). Kesişen kelime sayısına göre sıralı.
  return out.sort((a, b) => b.keywords - a.keywords || (a.avgPosition ?? 999) - (b.avgPosition ?? 999));
}

export function serpCompetitorsBody(keywords: string[], loc: { locationCode: number; languageCode: string }) {
  return { keywords: keywords.slice(0, ANALYSIS_LIMITS.competitorsKeywords), location_code: loc.locationCode, language_code: loc.languageCode, item_types: ["organic"], include_subdomains: true, limit: ANALYSIS_LIMITS.competitorsRows };
}

// ───────────── Domain Intersection ─────────────

const serpEl = z.object({ rank_group: n, url: s }).passthrough().nullable().optional();
const interItem = z
  .object({
    keyword_data: z.object({ keyword: z.string(), keyword_info: z.object({ search_volume: n }).passthrough().nullable().optional() }).passthrough(),
    first_domain_serp_element: serpEl,
    second_domain_serp_element: serpEl,
  })
  .passthrough();
export type IntersectionRow = { keyword: string; volume: number | null; selfRank: number | null; selfUrl: string | null; compRank: number | null; compUrl: string | null };

export function intersectionRows(items: unknown[]): IntersectionRow[] {
  const out: IntersectionRow[] = [];
  for (const raw of items) {
    const p = interItem.safeParse(raw);
    if (!p.success) continue;
    const kw = p.data.keyword_data.keyword.trim();
    if (!kw) continue;
    out.push({
      keyword: kw,
      volume: p.data.keyword_data.keyword_info?.search_volume ?? null,
      selfRank: p.data.first_domain_serp_element?.rank_group ?? null,
      selfUrl: p.data.first_domain_serp_element?.url ?? null,
      compRank: p.data.second_domain_serp_element?.rank_group ?? null,
      compUrl: p.data.second_domain_serp_element?.url ?? null,
    });
  }
  return out;
}

export function intersectionBody(self: string, competitor: string, loc: { locationCode: number; languageCode: string }) {
  return {
    target1: self,
    target2: competitor,
    location_code: loc.locationCode,
    language_code: loc.languageCode,
    intersections: true,
    item_types: ["organic"],
    limit: ANALYSIS_LIMITS.intersectionRows,
    order_by: ["keyword_data.keyword_info.search_volume,desc"],
  };
}

// ───────────── Content Analysis Search ─────────────

const connotations = z.object({ positive: n, negative: n, neutral: n }).passthrough().nullable().optional();
const mentionItem = z
  .object({
    url: s,
    domain: s,
    main_domain: s,
    content_info: z
      .object({ title: s, main_title: s, snippet: s, date_published: s, content_type: s, connotation_types: connotations })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();
export type Mention = { url: string; domain: string; title: string | null; snippet: string | null; published: string | null; sentiment: "positive" | "negative" | "neutral" | null };

/** Bifire'ın kendi alan adındaki sonuçlar ve aynı URL tekrarları çıkarılır. */
export function mentionRows(items: unknown[], selfDomain: string): Mention[] {
  const out: Mention[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const p = mentionItem.safeParse(raw);
    if (!p.success || !p.data.url) continue;
    const domain = normalizeDomain(p.data.main_domain ?? p.data.domain ?? p.data.url) ?? "";
    if (!domain || domain === selfDomain || domain.endsWith(`.${selfDomain}`) || seen.has(p.data.url)) continue;
    seen.add(p.data.url);
    const c = p.data.content_info;
    const ct = c?.connotation_types;
    const scores = ct ? (["positive", "negative", "neutral"] as const).map((k) => [k, ct[k] ?? 0] as const).sort((a, b) => b[1] - a[1]) : [];
    out.push({
      url: p.data.url,
      domain,
      title: (c?.main_title || c?.title)?.trim().slice(0, 300) || null,
      snippet: c?.snippet?.trim().slice(0, 400) || null,
      published: c?.date_published ?? null,
      sentiment: scores.length && scores[0][1] > 0 ? scores[0][0] : null,
    });
  }
  return out;
}

export function mentionsBody(term: string) {
  return { keyword: term, search_mode: "as_is", limit: ANALYSIS_LIMITS.mentionsRows, order_by: ["content_info.date_published,desc"] };
}

// ───────────── Çağrı ─────────────

/** Tek görevli canlı çağrı: `items` ve gerçek maliyet. */
export async function liveItems(creds: Creds, kind: AnalysisKindKey, body: Record<string, unknown>, opts: ClientOpts = {}): Promise<{ items: unknown[]; total: number | null; costUsd: number }> {
  const env = await call(creds, "POST", `/v3/${ANALYSIS_ENDPOINT[kind]}`, [body], { timeoutMs: 90_000, ...opts });
  const task = env.tasks?.[0];
  if (!task) throw new DataForSeoError("DataForSEO görev döndürmedi.", null);
  const cost = task.cost ?? 0;
  if (task.status_code !== 20000) throw new AnalysisTaskError(explainCode(task.status_code, task.status_message ?? `Kod ${task.status_code}`), task.status_code, cost);
  const r = (task.result?.[0] ?? null) as { items?: unknown[] | null; total_count?: number | null } | null;
  return { items: Array.isArray(r?.items) ? r.items : [], total: r?.total_count ?? null, costUsd: cost };
}

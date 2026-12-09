import { z } from "@/lib/zod";
import { DataForSeoError, explainCode } from "./dataforseo";
import { call, type ClientOpts, type Creds } from "./dataforseo-serp";

/**
 * DataForSEO Labs › Google › Ranked Keywords (canlı). Saf modül.
 * Ücret: görev başına 0,012 USD + satır başına 0,00012 USD (Aralık 2026 fiyat sayfası). Görevin `cost` alanı gerçek harcamadır.
 * Sıralama ve hacim Labs'ın kendi veritabanından gelir (tahmini; canlı SERP değildir).
 */
export const LABS_ENDPOINT = "dataforseo_labs/google/ranked_keywords/live";

export class LabsTaskError extends DataForSeoError {
  constructor(
    message: string,
    code: number | null,
    public readonly costUsd: number,
  ) {
    super(message, code);
    this.name = "LabsTaskError";
  }
}

const n = z.number().nullable().optional();
const item = z
  .object({
    keyword_data: z
      .object({
        keyword: z.string(),
        keyword_info: z.object({ search_volume: n, cpc: n, competition: n }).passthrough().nullable().optional(),
        keyword_properties: z.object({ keyword_difficulty: n }).passthrough().nullable().optional(),
      })
      .passthrough(),
    ranked_serp_element: z
      .object({ serp_item: z.object({ rank_group: n, rank_absolute: n, url: z.string().nullable().optional(), type: z.string().nullable().optional() }).passthrough().nullable().optional() })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();
const result = z.object({ total_count: n, items_count: n, items: z.array(item).nullable().optional() }).passthrough();

export type RankedKeyword = { keyword: string; searchVolume: number | null; difficulty: number | null; cpc: number | null; rank: number; url: string | null };

export function rankedRows(items: z.infer<typeof item>[]): RankedKeyword[] {
  const out: RankedKeyword[] = [];
  for (const i of items) {
    const rank = i.ranked_serp_element?.serp_item?.rank_group;
    const kw = i.keyword_data.keyword?.trim();
    if (!kw || rank == null || rank <= 0) continue;
    out.push({
      keyword: kw,
      searchVolume: i.keyword_data.keyword_info?.search_volume ?? null,
      difficulty: i.keyword_data.keyword_properties?.keyword_difficulty ?? null,
      cpc: i.keyword_data.keyword_info?.cpc ?? null,
      rank: Math.round(rank),
      url: i.ranked_serp_element?.serp_item?.url ?? null,
    });
  }
  return out;
}

/** Alan adının organik sıralandığı kelimeler (ilk `maxRank`, hacme göre azalan). */
export async function rankedKeywords(
  creds: Creds,
  target: string,
  input: { maxRank: number; limit: number; locationCode: number; languageCode: string },
  opts: ClientOpts = {},
): Promise<{ rows: RankedKeyword[]; total: number | null; costUsd: number }> {
  const body = {
    target,
    location_code: input.locationCode,
    language_code: input.languageCode,
    item_types: ["organic"],
    limit: input.limit,
    filters: [["ranked_serp_element.serp_item.rank_group", "<=", input.maxRank]],
    order_by: ["keyword_data.keyword_info.search_volume,desc"],
  };
  const env = await call(creds, "POST", `/v3/${LABS_ENDPOINT}`, [body], { timeoutMs: 60_000, ...opts });
  const task = env.tasks?.[0];
  if (!task) throw new DataForSeoError("DataForSEO görev döndürmedi.", null);
  const cost = task.cost ?? 0;
  if (task.status_code !== 20000) throw new LabsTaskError(explainCode(task.status_code, task.status_message ?? `Kod ${task.status_code}`), task.status_code, cost);
  const p = result.nullable().safeParse(task.result?.[0] ?? null);
  if (!p.success) throw new LabsTaskError("DataForSEO Labs yanıtı beklenen biçimde değil.", null, cost);
  return { rows: rankedRows(p.data?.items ?? []), total: p.data?.total_count ?? null, costUsd: cost };
}

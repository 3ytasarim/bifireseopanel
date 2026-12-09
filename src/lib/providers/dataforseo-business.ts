import { DataForSeoError, explainCode } from "./dataforseo";
import { call, type ClientOpts, type Creds } from "./dataforseo-serp";

/**
 * DataForSEO Business Data (Google) istemcisi. Saf modül.
 *  - İşletme bilgisi: my_business_info/live (tek çağrı, anında).
 *  - Yorumlar: reviews/task_post → reviews/task_get/{id} (canlı uç yok). Ücret task_post'ta, 10 yorumluk bloklarla.
 */

const NOT_READY = new Set([40601, 40602]);

export type BusinessInfo = {
  title: string | null;
  address: string | null;
  cid: string | null;
  placeId: string | null;
  category: string | null;
  additionalCategories: string[];
  phone: string | null;
  domain: string | null;
  rating: number | null;
  votes: number | null;
  distribution: Record<string, number> | null;
  totalPhotos: number | null;
  isClaimed: boolean | null;
  workStatus: string | null;
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function readBusinessItem(raw: unknown): BusinessInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const it = raw as Record<string, unknown>;
  const rating = (it.rating ?? {}) as Record<string, unknown>;
  const dist = it.rating_distribution && typeof it.rating_distribution === "object" ? (it.rating_distribution as Record<string, unknown>) : null;
  const work = ((it.work_time as Record<string, unknown> | null)?.work_hours ?? null) as Record<string, unknown> | null;
  const cid = it.cid === undefined || it.cid === null ? null : String(it.cid);
  return {
    title: str(it.title),
    address: str(it.address),
    cid,
    placeId: str(it.place_id),
    category: str(it.category),
    additionalCategories: Array.isArray(it.additional_categories) ? (it.additional_categories as unknown[]).filter((c): c is string => typeof c === "string").slice(0, 20) : [],
    phone: str(it.phone),
    domain: str(it.domain),
    rating: num(rating.value),
    votes: num(rating.votes_count),
    distribution: dist ? Object.fromEntries(Object.entries(dist).filter(([, n]) => typeof n === "number")) as Record<string, number> : null,
    totalPhotos: num(it.total_photos),
    isClaimed: typeof it.is_claimed === "boolean" ? it.is_claimed : null,
    workStatus: str(work?.current_status),
  };
}

export type Location = { locationCode: number; languageCode: string };

/** İşletme bilgisi (canlı). Bulunamazsa `info: null`. */
export async function businessInfoLive(creds: Creds, keyword: string, loc: Location, opts: ClientOpts = {}): Promise<{ info: BusinessInfo | null; costUsd: number }> {
  const env = await call(creds, "POST", "/v3/business_data/google/my_business_info/live", [{ keyword, location_code: loc.locationCode, language_code: loc.languageCode }], opts);
  const t = env.tasks?.[0];
  if (!t) throw new DataForSeoError("DataForSEO boş yanıt döndürdü.", null);
  const costUsd = t.cost ?? env.cost ?? 0;
  if (t.status_code !== 20000) {
    // 40102: sonuç yok — işletme bulunamadı (ücret alınmışsa yine bildirilir).
    if (t.status_code === 40102) return { info: null, costUsd };
    throw Object.assign(new DataForSeoError(explainCode(t.status_code, t.status_message ?? `Kod ${t.status_code}`), t.status_code), { costUsd });
  }
  const result = (t.result?.[0] ?? null) as { items?: unknown[] | null } | null;
  return { info: readBusinessItem(result?.items?.[0]), costUsd };
}

export type ReviewTaskInput = { tag: string; keyword: string; depth: number } & Location;

/** Yorum görevi gönderir (en yeniden eskiye). */
export async function postReviewTask(creds: Creds, t: ReviewTaskInput, opts: ClientOpts = {}): Promise<{ providerTaskId: string; costUsd: number }> {
  const target = t.keyword.startsWith("cid:") ? { cid: t.keyword.slice(4) } : t.keyword.startsWith("place_id:") ? { place_id: t.keyword.slice(9) } : { keyword: t.keyword };
  const env = await call(creds, "POST", "/v3/business_data/google/reviews/task_post", [{ ...target, location_code: t.locationCode, language_code: t.languageCode, depth: t.depth, sort_by: "newest", tag: t.tag }], opts);
  const r = env.tasks?.[0];
  if (!r) throw new DataForSeoError("DataForSEO bu görev için yanıt döndürmedi.", null);
  if ((r.status_code !== 20100 && r.status_code !== 20000) || !r.id) throw new DataForSeoError(explainCode(r.status_code, r.status_message ?? `Kod ${r.status_code}`), r.status_code);
  return { providerTaskId: r.id, costUsd: r.cost ?? 0 };
}

export type ReviewTaskGet = { state: "ready"; items: unknown[]; reviewsCount: number | null } | { state: "pending" } | { state: "failed"; error: string };

export async function getReviewTask(creds: Creds, providerTaskId: string, opts: ClientOpts = {}): Promise<ReviewTaskGet> {
  const env = await call(creds, "GET", `/v3/business_data/google/reviews/task_get/${encodeURIComponent(providerTaskId)}`, undefined, opts);
  const t = env.tasks?.[0];
  if (!t) return { state: "failed", error: "DataForSEO boş yanıt döndürdü." };
  if (NOT_READY.has(t.status_code)) return { state: "pending" };
  if (t.status_code !== 20000) return { state: "failed", error: explainCode(t.status_code, t.status_message ?? `Kod ${t.status_code}`) };
  const r = (t.result?.[0] ?? null) as { items?: unknown[] | null; reviews_count?: number | null } | null;
  return { state: "ready", items: r?.items ?? [], reviewsCount: typeof r?.reviews_count === "number" ? r.reviews_count : null };
}

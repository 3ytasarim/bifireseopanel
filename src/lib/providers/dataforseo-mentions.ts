import { z } from "@/lib/zod";
import { DataForSeoError, explainCode } from "./dataforseo";
import { call, type ClientOpts, type Creds } from "./dataforseo-serp";

/**
 * DataForSEO AI Optimization › LLM Mentions (canlı). Saf modül.
 *
 * - Kapsam: GET /v3/ai_optimization/llm_mentions/locations_and_languages — ücretsiz.
 * - Arama: POST /v3/ai_optimization/llm_mentions/search_mentions/live (eski `search/live` "legacy").
 * Ücret: görev başına 0,1 USD + satır başına 0,001 USD (Aralık 2026 fiyat sayfası); görevin `cost` alanı gerçek harcamadır.
 * ChatGPT verisi yalnız ABD/İngilizce; Türkiye için yalnız `google` (AI Overview) anlamlıdır.
 * Belgelerde alan adları sürümler arasında değişmiş (position→rank, current_offset→offset); ayrıştırma ikisini de kabul eder.
 */
export const MENTIONS_ENDPOINT = "ai_optimization/llm_mentions/search_mentions/live";
export const MENTIONS_LOCATIONS = "ai_optimization/llm_mentions/locations_and_languages";
export const MENTIONS_TASK_USD = 0.1;
export const MENTIONS_ROW_USD = 0.001;

export class MentionsTaskError extends DataForSeoError {
  constructor(
    message: string,
    code: number | null,
    public readonly costUsd: number,
  ) {
    super(message, code);
    this.name = "MentionsTaskError";
  }
}

// ---- Kapsam (ücretsiz) ----

const lang = z.object({ language_code: z.string().nullable().optional(), language_name: z.string().nullable().optional(), responses_count: z.number().nullable().optional(), available_platforms: z.array(z.string()).nullable().optional() }).passthrough();
const loc = z.object({ location_code: z.number(), location_name: z.string().nullable().optional(), available_languages: z.array(lang).nullable().optional() }).passthrough();

export type Coverage = { supported: boolean; locationName: string | null; responsesCount: number | null; platforms: string[]; languages: string[] };

/** Listeden istenen konum/dil kapsamını çıkarır (saf; test edilir). */
export function coverageFrom(rows: unknown[], locationCode: number, languageCode: string): Coverage {
  const parsed = rows.map((r) => loc.safeParse(r)).filter((r) => r.success).map((r) => r.data);
  const l = parsed.find((x) => x.location_code === locationCode);
  if (!l) return { supported: false, locationName: null, responsesCount: null, platforms: [], languages: [] };
  const langs = l.available_languages ?? [];
  const hit = langs.find((x) => (x.language_code ?? "").toLowerCase() === languageCode.toLowerCase());
  const platforms = hit?.available_platforms ?? [];
  return {
    supported: Boolean(hit) && platforms.includes("google"),
    locationName: l.location_name ?? null,
    responsesCount: hit?.responses_count ?? null,
    platforms,
    languages: langs.map((x) => x.language_code ?? "").filter(Boolean),
  };
}

export async function mentionsCoverage(creds: Creds, locationCode: number, languageCode: string, opts: ClientOpts = {}): Promise<Coverage> {
  const env = await call(creds, "GET", `/v3/${MENTIONS_LOCATIONS}`, undefined, { timeoutMs: 30_000, ...opts });
  const task = env.tasks?.[0];
  if (!task) throw new DataForSeoError("DataForSEO görev döndürmedi.", null);
  if (task.status_code !== 20000) throw new DataForSeoError(explainCode(task.status_code, task.status_message ?? `Kod ${task.status_code}`), task.status_code);
  return coverageFrom(task.result ?? [], locationCode, languageCode);
}

// ---- Arama ----

export type MentionTarget = { kind: "KEYWORD"; keyword: string } | { kind: "BRAND"; keyword: string } | { kind: "DOMAIN"; domain: string };

/** İstek gövdesi (saf; test edilir). KEYWORD: soruda geçen; BRAND: yanıtta geçen; DOMAIN: kaynaklarda gösterilen. */
export function mentionsBody(t: MentionTarget, input: { locationCode: number; languageCode: string; limit: number; tag: string }) {
  const target =
    t.kind === "DOMAIN"
      ? { domain: t.domain.replace(/^https?:\/\//, "").replace(/^www\./, "").slice(0, 63), search_scope: ["sources"], include_subdomains: true }
      : { keyword: t.keyword.slice(0, 250), search_scope: [t.kind === "KEYWORD" ? "question" : "answer"], match_type: "word_match" };
  return {
    target: [target],
    platform: "google",
    location_code: input.locationCode,
    language_code: input.languageCode,
    order_by: ["ai_search_volume,desc"],
    limit: input.limit,
    tag: input.tag,
  };
}

const n = z.number().nullable().optional();
const s = z.string().nullable().optional();
const source = z.object({ title: s, domain: s, url: s, source_name: s }).passthrough();
const item = z
  .object({
    platform: s,
    model_name: s,
    question: s,
    answer: s,
    ai_search_volume: n,
    last_response_at: s,
    sources: z.array(source).nullable().optional(),
  })
  .passthrough();
const result = z.object({ total_count: n, items_count: n, items: z.array(z.unknown()).nullable().optional() }).passthrough();

export type MentionItem = { question: string; answer: string; aiSearchVolume: number | null; lastResponseAt: Date | null; sources: { domain: string | null; url: string; title: string | null }[] };

/** "2026-11-30 10:11:12 +00:00" → Date. */
function ts(v: string | null | undefined) {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-]\d{2}:\d{2})$/.exec(v.trim());
  const d = m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}${m[5]}`) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Yanıt öğelerini ayıklar; bozuk öğe atlanır (saf; test edilir). */
export function mentionItems(items: unknown[]): MentionItem[] {
  const out: MentionItem[] = [];
  for (const raw of items) {
    const p = item.safeParse(raw);
    if (!p.success) continue;
    const q = (p.data.question ?? "").trim();
    const a = (p.data.answer ?? "").trim();
    if (!q && !a) continue;
    out.push({
      question: q.slice(0, 500),
      answer: a,
      aiSearchVolume: p.data.ai_search_volume ?? null,
      lastResponseAt: ts(p.data.last_response_at),
      sources: (p.data.sources ?? []).filter((x) => x.url).map((x) => ({ domain: x.domain ?? null, url: x.url!, title: x.title ?? x.source_name ?? null })),
    });
  }
  return out;
}

export async function searchMentions(
  creds: Creds,
  t: MentionTarget,
  input: { locationCode: number; languageCode: string; limit: number; tag: string },
  opts: ClientOpts = {},
): Promise<{ items: MentionItem[]; total: number | null; costUsd: number }> {
  const env = await call(creds, "POST", `/v3/${MENTIONS_ENDPOINT}`, [mentionsBody(t, input)], { timeoutMs: 125_000, ...opts });
  const task = env.tasks?.[0];
  if (!task) throw new DataForSeoError("DataForSEO görev döndürmedi.", null);
  const cost = task.cost ?? 0;
  // 40102: sonuç yok — hata değil, boş liste.
  if (task.status_code === 40102) return { items: [], total: 0, costUsd: cost };
  if (task.status_code !== 20000) throw new MentionsTaskError(explainCode(task.status_code, task.status_message ?? `Kod ${task.status_code}`), task.status_code, cost);
  const p = result.nullable().safeParse(task.result?.[0] ?? null);
  if (!p.success) throw new MentionsTaskError("LLM Mentions yanıtı beklenen biçimde değil.", null, cost);
  return { items: mentionItems(p.data?.items ?? []), total: p.data?.total_count ?? null, costUsd: cost };
}

/** Üst sınır tahmini: her sorgu tam `limit` satır döndürürse. */
export function estimateMentions(queries: number, limit: number) {
  return Math.round(queries * (MENTIONS_TASK_USD + limit * MENTIONS_ROW_USD) * 1e6) / 1e6;
}

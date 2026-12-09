import { z } from "@/lib/zod";
import { DataForSeoError, explainCode } from "./dataforseo";
import { call, type ClientOpts, type Creds } from "./dataforseo-serp";

/**
 * DataForSEO Backlinks API (yalnız canlı uç). Saf modül: kimlik bilgisi ve fetch parametre olarak gelir.
 * Ücret: istek başına 0,024 USD + satır başına 0,000036 USD (Aralık 2026). Her görevin `cost` alanı gerçek harcamadır.
 * Tarih biçimi: "yyyy-mm-dd hh:mm:ss +00:00" (UTC).
 */

export type BlEndpoint = "summary" | "timeseries_new_lost_summary" | "referring_domains" | "anchors";
export const blEndpoint = (e: BlEndpoint) => `backlinks/${e}/live`;

export class BacklinkTaskError extends DataForSeoError {
  constructor(
    message: string,
    code: number | null,
    public readonly costUsd: number,
  ) {
    super(message, code);
    this.name = "BacklinkTaskError";
  }
}

/** DataForSEO tarihini Date'e çevirir; geçersizse null. */
export function dfsDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const s = v.trim().replace(/^(\d{4}-\d{2}-\d{2})[ T](\d{2})[:-](\d{2})[:-](\d{2})\s*\+00:00$/, "$1T$2:$3:$4Z");
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const int = z.number().nullable().optional();
const attrs = z.record(z.string(), z.number().nullable()).nullable().optional();

const summarySchema = z
  .object({
    target: z.string().nullable().optional(),
    rank: int,
    backlinks: int,
    backlinks_spam_score: int,
    referring_domains: int,
    referring_domains_nofollow: int,
    referring_main_domains: int,
    broken_backlinks: int,
  })
  .passthrough();
export type BlSummary = z.infer<typeof summarySchema>;

const seriesItem = z
  .object({ date: z.string().nullable().optional(), new_backlinks: int, lost_backlinks: int, new_referring_domains: int, lost_referring_domains: int })
  .passthrough();

const domainItem = z
  .object({
    domain: z.string(),
    rank: int,
    backlinks: int,
    referring_pages: int,
    backlinks_spam_score: int,
    first_seen: z.string().nullable().optional(),
    lost_date: z.string().nullable().optional(),
    referring_links_attributes: attrs,
  })
  .passthrough();
export type BlDomainItem = z.infer<typeof domainItem>;

const anchorItem = z.object({ anchor: z.string().nullable().optional(), backlinks: int, referring_domains: int, first_seen: z.string().nullable().optional() }).passthrough();
export type BlAnchorItem = z.infer<typeof anchorItem>;

const listResult = <T extends z.ZodTypeAny>(item: T) => z.object({ total_count: int, items: z.array(item).nullable().optional() }).passthrough();

type Result<T> = { data: T; costUsd: number };

async function one<T>(creds: Creds, endpoint: BlEndpoint, body: Record<string, unknown>, schema: z.ZodType<T>, opts: ClientOpts): Promise<Result<T>> {
  const env = await call(creds, "POST", `/v3/${blEndpoint(endpoint)}`, [body], { timeoutMs: 60_000, ...opts });
  const task = env.tasks?.[0];
  if (!task) throw new DataForSeoError("DataForSEO görev döndürmedi.", null);
  const cost = task.cost ?? 0;
  if (task.status_code !== 20000) throw new BacklinkTaskError(explainCode(task.status_code, task.status_message ?? `Kod ${task.status_code}`), task.status_code, cost);
  const p = schema.safeParse(task.result?.[0] ?? null);
  if (!p.success) throw new BacklinkTaskError("DataForSEO backlink yanıtı beklenen biçimde değil.", null, cost);
  return { data: p.data, costUsd: cost };
}

const common = { include_subdomains: true, exclude_internal_backlinks: true, rank_scale: "one_thousand" };

export function blSummary(creds: Creds, target: string, opts: ClientOpts = {}) {
  return one(creds, "summary", { target, ...common, internal_list_limit: 1, backlinks_status_type: "live" }, summarySchema, opts);
}

export function blSeries(creds: Creds, target: string, dateFrom: string, dateTo: string, opts: ClientOpts = {}) {
  return one(creds, "timeseries_new_lost_summary", { target, date_from: dateFrom, date_to: dateTo, group_range: "week", include_subdomains: true }, listResult(seriesItem), opts);
}

/** Referans alan adları. `status`: live (güncel) ya da lost (kaybedilen). Sıralama "alan,yön" biçiminde. */
export function blDomains(creds: Creds, target: string, input: { status: "live" | "lost"; orderBy: string; limit: number }, opts: ClientOpts = {}) {
  return one(creds, "referring_domains", { target, ...common, internal_list_limit: 1, backlinks_status_type: input.status, order_by: [input.orderBy], limit: input.limit }, listResult(domainItem), opts);
}

export function blAnchors(creds: Creds, target: string, limit: number, opts: ClientOpts = {}) {
  return one(creds, "anchors", { target, ...common, internal_list_limit: 1, backlinks_status_type: "live", order_by: ["referring_domains,desc"], limit }, listResult(anchorItem), opts);
}

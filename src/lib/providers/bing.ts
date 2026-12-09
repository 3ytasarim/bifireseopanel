import { z } from "@/lib/zod";

/**
 * Bing Webmaster Tools API (JSON uç). Saf modül: anahtar ve fetch parametre olarak gelir.
 *  - Biçim: GET https://ssl.bing.com/webmaster/api.svc/json/METOT?apikey=…&siteUrl=…
 *  - Yanıt "d" alanına sarılıdır; tarihler "/Date(1316156400000-0700)/" biçimindedir.
 *  - Sorgu ve sayfa istatistikleri haftalık, site toplamı günlük güncellenir (Microsoft belgesi).
 * Anahtar adreste taşındığı için adres asla loglanmaz ve hata mesajına konmaz.
 */

export const BING_API_URL = "https://ssl.bing.com/webmaster/api.svc/json";
export type BingOpts = { fetchImpl?: typeof fetch; baseUrl?: string; timeoutMs?: number };

export class BingError extends Error {
  constructor(
    message: string,
    public readonly code: number | null,
  ) {
    super(message);
    this.name = "BingError";
  }
}

const ERROR_TEXT: Record<number, string> = {
  3: "API anahtarı geçersiz. Bing Webmaster Tools › Ayarlar › API Erişimi'nden yeni anahtar alın.",
  4: "Bing istek sınırı aşıldı. Bir süre sonra tekrar denenecek.",
  5: "Bing bu site için istek sınırına ulaştı. Bir süre sonra tekrar denenecek.",
  6: "Bing hesabı engellenmiş görünüyor.",
  7: "Site adresi Bing'de tanınmadı.",
  13: "Bu işlem Bing tarafından izin verilmiyor.",
  14: "Bu site, anahtarın ait olduğu Bing hesabında doğrulanmamış.",
  16: "Bing bu metodu kullanımdan kaldırmış.",
};

export const explainBing = (code: number | null, message: string) => (code != null && ERROR_TEXT[code]) || `Bing hatası: ${message}`;

/** "/Date(1316156400000-0700)/" → o saat dilimindeki takvim günü (UTC gece yarısı). Geçersizse null. */
export function bingDate(v: unknown): Date | null {
  if (typeof v !== "string") return null;
  const m = /^\/Date\((-?\d+)([+-]\d{4})?\)\/$/.exec(v.trim());
  if (!m) return null;
  let ms = Number(m[1]);
  if (m[2]) {
    const sign = m[2][0] === "-" ? -1 : 1;
    ms += sign * (Number(m[2].slice(1, 3)) * 60 + Number(m[2].slice(3, 5))) * 60_000;
  }
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const num = z.number().nullable().optional();

const statRow = z
  .object({ Query: z.string().nullable().optional(), Date: z.string().nullable().optional(), Clicks: num, Impressions: num, AvgClickPosition: num, AvgImpressionPosition: num })
  .passthrough();
const trafficRow = z.object({ Date: z.string().nullable().optional(), Clicks: num, Impressions: num }).passthrough();
const issueRow = z
  .object({ Url: z.string().nullable().optional(), HttpCode: num, Issues: z.union([z.number(), z.string()]).nullable().optional(), InLinks: num })
  .passthrough();
const siteRow = z.object({ Url: z.string().nullable().optional(), IsVerified: z.boolean().nullable().optional() }).passthrough();
const linkCounts = z
  .object({ Links: z.array(z.object({ Url: z.string().nullable().optional(), Count: num }).passthrough()).nullable().optional(), TotalPages: num })
  .passthrough();

export type BingStat = { key: string; date: Date; clicks: number; impressions: number; avgClickPosition: number | null; avgImpressionPosition: number | null };
export type BingTraffic = { date: Date; clicks: number; impressions: number };
export type BingIssue = { url: string; httpCode: number | null; issues: string; inLinks: number | null };

/** Bing konumu: 0 veya negatif "yok" demektir. */
const pos = (v: number | null | undefined) => (v != null && v > 0 ? v : null);
const int = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

async function get(apiKey: string, method: string, params: Record<string, string>, opts: BingOpts): Promise<unknown> {
  const url = new URL(`${opts.baseUrl ?? BING_API_URL}/${method}`);
  url.searchParams.set("apikey", apiKey);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const f = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await f(url.toString(), { method: "GET", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000) });
  } catch (e) {
    throw new BingError(`Bing'e ulaşılamadı (${method}): ${e instanceof Error ? e.name : "ağ hatası"}.`, null);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const code = typeof err.ErrorCode === "number" ? err.ErrorCode : null;
    const msg = typeof err.Message === "string" ? err.Message : `HTTP ${res.status}`;
    throw new BingError(explainBing(code, msg), code);
  }
  if (!body || typeof body !== "object" || !("d" in body)) throw new BingError(`Bing yanıtı beklenen biçimde değil (${method}).`, null);
  return (body as { d: unknown }).d;
}

const list = <T extends z.ZodTypeAny>(schema: T, d: unknown, method: string): z.infer<T>[] => {
  const r = z.array(schema).nullable().safeParse(d);
  if (!r.success) throw new BingError(`Bing yanıtı beklenen biçimde değil (${method}).`, null);
  return r.data ?? [];
};

function stats(rows: z.infer<typeof statRow>[]): BingStat[] {
  const out: BingStat[] = [];
  for (const r of rows) {
    const date = bingDate(r.Date);
    const key = r.Query?.trim();
    if (!date || !key) continue;
    out.push({ key, date, clicks: int(r.Clicks), impressions: int(r.Impressions), avgClickPosition: pos(r.AvgClickPosition), avgImpressionPosition: pos(r.AvgImpressionPosition) });
  }
  return out;
}

export async function bingUserSites(apiKey: string, opts: BingOpts = {}) {
  const rows = list(siteRow, await get(apiKey, "GetUserSites", {}, opts), "GetUserSites");
  return rows.filter((r) => r.Url).map((r) => ({ url: r.Url as string, verified: r.IsVerified !== false }));
}

export async function bingQueryStats(apiKey: string, siteUrl: string, opts: BingOpts = {}) {
  return stats(list(statRow, await get(apiKey, "GetQueryStats", { siteUrl }, opts), "GetQueryStats"));
}

export async function bingPageStats(apiKey: string, siteUrl: string, opts: BingOpts = {}) {
  return stats(list(statRow, await get(apiKey, "GetPageStats", { siteUrl }, opts), "GetPageStats"));
}

export async function bingTraffic(apiKey: string, siteUrl: string, opts: BingOpts = {}): Promise<BingTraffic[]> {
  const rows = list(trafficRow, await get(apiKey, "GetRankAndTrafficStats", { siteUrl }, opts), "GetRankAndTrafficStats");
  const out: BingTraffic[] = [];
  for (const r of rows) {
    const date = bingDate(r.Date);
    if (date) out.push({ date, clicks: int(r.Clicks), impressions: int(r.Impressions) });
  }
  return out;
}

export async function bingCrawlIssues(apiKey: string, siteUrl: string, opts: BingOpts = {}): Promise<BingIssue[]> {
  const rows = list(issueRow, await get(apiKey, "GetCrawlIssues", { siteUrl }, opts), "GetCrawlIssues");
  return rows
    .filter((r) => r.Url)
    .map((r) => ({ url: (r.Url as string).trim(), httpCode: r.HttpCode != null && r.HttpCode > 0 ? Math.round(r.HttpCode) : null, issues: r.Issues == null ? "" : String(r.Issues), inLinks: r.InLinks ?? null }));
}

/** Gelen bağlantı sayıları (sayfalı). `maxPages` kadar sayfa okunur. */
export async function bingLinkCounts(apiKey: string, siteUrl: string, maxPages: number, opts: BingOpts = {}) {
  const links: { url: string; count: number }[] = [];
  let totalPages = 1;
  for (let page = 0; page < Math.min(totalPages, maxPages); page++) {
    const r = linkCounts.safeParse(await get(apiKey, "GetLinkCounts", { siteUrl, page: String(page) }, opts));
    if (!r.success) throw new BingError("Bing yanıtı beklenen biçimde değil (GetLinkCounts).", null);
    totalPages = int(r.data.TotalPages) || 1;
    for (const l of r.data.Links ?? []) if (l.Url) links.push({ url: l.Url, count: int(l.Count) });
  }
  return { links, totalPages };
}

/** Bing'deki doğrulanmış siteler arasından projenin sitesini bulur (www ve sondaki / önemsiz). */
export function matchBingSite(sites: { url: string; verified: boolean }[], siteUrl: string): string | null {
  const host = (u: string) => {
    try {
      return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      return null;
    }
  };
  const want = host(siteUrl);
  const same = sites.filter((s) => s.verified && host(s.url) === want);
  const exact = same.find((s) => s.url.replace(/\/$/, "") === siteUrl.replace(/\/$/, ""));
  return (exact ?? same[0])?.url ?? null;
}

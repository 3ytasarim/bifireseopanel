import { createPrivateKey, createSign } from "node:crypto";
import { z } from "@/lib/zod";

/**
 * Google API istemcisi (saf modül, next/* yok — worker'da çalışır). Ek kütüphane yok.
 *
 * Kimlik: hizmet hesabı (service account) JSON anahtarı. RS256 imzalı JWT ile OAuth2 erişim belirteci alınır
 * (https://developers.google.com/identity/protocols/oauth2/service-account#httprest). Belirteç 1 saat geçerlidir,
 * süreç içinde önbelleğe alınır.
 *
 *  - Search Console: searchAnalytics.query + URL Inspection (kapsam webmasters.readonly)
 *  - GA4 Data API: runReport (kapsam analytics.readonly), Admin API: keyEvents listesi
 *  - PageSpeed Insights: API anahtarıyla (hizmet hesabı gerekmez)
 */
export const SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/analytics.readonly"];
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export type FetchOpts = { fetchImpl?: typeof fetch };

export class GoogleError extends Error {
  constructor(
    message: string,
    /** auth: anahtar/izin; permission: mülk erişimi yok; quota: kota; http: diğer; invalid: yanıt anlaşılamadı */
    public code: "auth" | "permission" | "quota" | "http" | "invalid" | "network",
    public status?: number,
  ) {
    super(message);
    this.name = "GoogleError";
  }
}

export const serviceAccountSchema = z.object({
  type: z.literal("service_account", { error: "Bu bir hizmet hesabı anahtarı değil (type: service_account olmalı)." }),
  client_email: z.string().email(),
  private_key: z.string().includes("PRIVATE KEY", { error: "private_key alanı geçersiz." }),
  private_key_id: z.string().optional(),
  project_id: z.string().optional(),
  token_uri: z.string().url().optional(),
});
export type ServiceAccount = z.infer<typeof serviceAccountSchema>;

/** JSON metnini doğrular; özel anahtarın gerçekten okunabildiğini de dener. */
export function parseServiceAccount(text: string): ServiceAccount {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new GoogleError("Dosya geçerli bir JSON değil. Google Cloud'dan indirilen .json anahtar dosyasını yükleyin.", "invalid");
  }
  const parsed = serviceAccountSchema.safeParse(raw);
  if (!parsed.success) throw new GoogleError(parsed.error.issues[0]?.message ?? "Anahtar dosyası eksik alan içeriyor.", "invalid");
  try {
    createPrivateKey(parsed.data.private_key);
  } catch {
    throw new GoogleError("Anahtar dosyasındaki özel anahtar okunamadı.", "invalid");
  }
  return parsed.data;
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

export function signJwt(sa: ServiceAccount, scopes: string[], nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: scopes.join(" "), aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(sa.private_key).toString("base64url")}`;
}

const tokenCache = new Map<string, { token: string; exp: number }>();

export async function getAccessToken(sa: ServiceAccount, opts: FetchOpts = {}): Promise<string> {
  const key = `${sa.client_email}|${sa.private_key_id ?? ""}`;
  const hit = tokenCache.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const fetchImpl = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signJwt(sa, SCOPES) }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new GoogleError("Google'a bağlanılamadı.", "network");
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    // invalid_grant: anahtar silinmiş/iptal edilmiş veya sunucu saati kaymış.
    throw new GoogleError(`Google kimlik doğrulaması başarısız: ${body.error_description ?? body.error ?? `HTTP ${res.status}`}. Anahtar silinmiş veya devre dışı olabilir.`, "auth", res.status);
  }
  tokenCache.set(key, { token: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

/** Google JSON API çağrısı; hata yanıtını Türkçe ve sınıflandırılmış hataya çevirir. */
async function call<T>(sa: ServiceAccount, url: string, init: { method?: string; body?: unknown }, opts: FetchOpts, what: string): Promise<T> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const token = await getAccessToken(sa, opts);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new GoogleError(`${what}: Google'a bağlanılamadı.`, "network");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; status?: string } }) | null;
  if (!res.ok) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    if (res.status === 403 || res.status === 404) {
      throw new GoogleError(`${what}: erişim yok (${msg}). Hizmet hesabının e-postası bu mülke kullanıcı olarak eklenmeli.`, "permission", res.status);
    }
    if (res.status === 429) throw new GoogleError(`${what}: Google kotası doldu (${msg}). Yarın tekrar denenir.`, "quota", res.status);
    if (res.status === 401) throw new GoogleError(`${what}: kimlik doğrulanamadı (${msg}).`, "auth", res.status);
    throw new GoogleError(`${what}: ${msg}`, "http", res.status);
  }
  if (!body) throw new GoogleError(`${what}: yanıt anlaşılamadı.`, "invalid");
  return body;
}

// ───────────────────────────── Search Console ─────────────────────────────

export type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };

/** Erişilebilir mülkler (bağlantı testi ve mülk seçimi için). */
export async function listGscSites(sa: ServiceAccount, opts: FetchOpts = {}) {
  const r = await call<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(sa, "https://www.googleapis.com/webmasters/v3/sites", {}, opts, "Search Console");
  return r.siteEntry ?? [];
}

/** searchAnalytics.query, tüm sayfalar (25.000 satırlık sayfalama). Tarihler YYYY-MM-DD. */
export async function gscQuery(
  sa: ServiceAccount,
  property: string,
  q: { startDate: string; endDate: string; dimensions: ("date" | "page" | "query" | "device" | "country")[]; dataState?: "final" | "all" },
  opts: FetchOpts = {},
): Promise<GscRow[]> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`;
  const out: GscRow[] = [];
  const ROW_LIMIT = 25_000;
  for (let startRow = 0; startRow < 1_000_000; startRow += ROW_LIMIT) {
    const r = await call<{ rows?: GscRow[] }>(sa, url, { body: { ...q, type: "web", dataState: q.dataState ?? "final", rowLimit: ROW_LIMIT, startRow } }, opts, "Search Console");
    const rows = r.rows ?? [];
    out.push(...rows);
    if (rows.length < ROW_LIMIT) break;
  }
  return out;
}

export type InspectionResult = {
  verdict: string | null;
  coverageState: string | null;
  indexingState: string | null;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  lastCrawlTime: Date | null;
};

export async function inspectUrl(sa: ServiceAccount, property: string, inspectionUrl: string, opts: FetchOpts = {}): Promise<InspectionResult> {
  const r = await call<{ inspectionResult?: { indexStatusResult?: Record<string, string | undefined> } }>(
    sa,
    "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
    { body: { inspectionUrl, siteUrl: property, languageCode: "tr-TR" } },
    opts,
    "URL Denetimi",
  );
  const s = r.inspectionResult?.indexStatusResult ?? {};
  const v = (k: string) => s[k] ?? null;
  const crawl = v("lastCrawlTime");
  return {
    verdict: v("verdict"),
    coverageState: v("coverageState"),
    indexingState: v("indexingState"),
    robotsTxtState: v("robotsTxtState"),
    pageFetchState: v("pageFetchState"),
    googleCanonical: v("googleCanonical"),
    userCanonical: v("userCanonical"),
    lastCrawlTime: crawl ? new Date(crawl) : null,
  };
}

// ───────────────────────────── GA4 ─────────────────────────────

type Ga4Report = { rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[]; rowCount?: number };

/** Organik arama kanalıyla sınırlı runReport (sayfalamalı). Dönüş: [boyut değerleri, metrik değerleri]. */
export async function ga4OrganicReport(
  sa: ServiceAccount,
  propertyId: string,
  q: { startDate: string; endDate: string; dimensions: string[]; metrics: string[] },
  opts: FetchOpts = {},
): Promise<{ dims: string[]; values: number[] }[]> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  const out: { dims: string[]; values: number[] }[] = [];
  const LIMIT = 100_000;
  for (let offset = 0; offset < 2_000_000; offset += LIMIT) {
    const r = await call<Ga4Report>(
      sa,
      url,
      {
        body: {
          dateRanges: [{ startDate: q.startDate, endDate: q.endDate }],
          dimensions: q.dimensions.map((name) => ({ name })),
          metrics: q.metrics.map((name) => ({ name })),
          dimensionFilter: { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: "Organic Search" } } },
          limit: LIMIT,
          offset,
          keepEmptyRows: false,
        },
      },
      opts,
      "Google Analytics",
    );
    for (const row of r.rows ?? []) out.push({ dims: row.dimensionValues.map((d) => d.value), values: row.metricValues.map((m) => Number(m.value) || 0) });
    if ((r.rows?.length ?? 0) < LIMIT) break;
  }
  return out;
}

/** GA4'te "temel etkinlik" (key event) olarak işaretli etkinlik adları. */
export async function listGa4KeyEvents(sa: ServiceAccount, propertyId: string, opts: FetchOpts = {}): Promise<string[]> {
  const r = await call<{ keyEvents?: { eventName: string }[] }>(sa, `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}/keyEvents?pageSize=200`, {}, opts, "Google Analytics");
  return (r.keyEvents ?? []).map((k) => k.eventName);
}

/** GA4 "20240131" → Date (UTC gece yarısı). */
export function ga4Date(v: string): Date | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

// ───────────────────────────── PageSpeed Insights ─────────────────────────────

export type PsiMeasurement = {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
  labLcpMs: number | null;
  labTbtMs: number | null;
  labCls: number | null;
  fieldLcpMs: number | null;
  fieldInpMs: number | null;
  fieldCls: number | null;
  fieldCategory: string | null;
  fieldScope: "url" | "origin" | null;
};

type PsiBody = {
  lighthouseResult?: { categories?: Record<string, { score: number | null } | undefined>; audits?: Record<string, { numericValue?: number } | undefined> };
  loadingExperience?: PsiField;
  originLoadingExperience?: PsiField;
  error?: { message?: string };
};
type PsiField = { id?: string; overall_category?: string; metrics?: Record<string, { percentile?: number } | undefined> };

/** PSI yanıtını sadeleştirir (saf; test edilir). URL'ye ait saha verisi yoksa site (origin) verisine düşer. */
export function parsePsi(body: PsiBody): PsiMeasurement {
  const cat = (k: string) => {
    const s = body.lighthouseResult?.categories?.[k]?.score;
    return typeof s === "number" ? Math.round(s * 100) : null;
  };
  const audit = (k: string) => body.lighthouseResult?.audits?.[k]?.numericValue ?? null;
  const hasMetrics = (f?: PsiField) => Boolean(f?.metrics && Object.keys(f.metrics).length);
  const field = hasMetrics(body.loadingExperience) ? body.loadingExperience : hasMetrics(body.originLoadingExperience) ? body.originLoadingExperience : undefined;
  const p = (k: string) => field?.metrics?.[k]?.percentile ?? null;
  const cls = p("CUMULATIVE_LAYOUT_SHIFT_SCORE");
  const lcp = audit("largest-contentful-paint");
  const tbt = audit("total-blocking-time");
  const labCls = audit("cumulative-layout-shift");
  return {
    performance: cat("performance"),
    accessibility: cat("accessibility"),
    bestPractices: cat("best-practices"),
    seo: cat("seo"),
    labLcpMs: lcp === null ? null : Math.round(lcp),
    labTbtMs: tbt === null ? null : Math.round(tbt),
    labCls: labCls === null ? null : Math.round(labCls * 1000) / 1000,
    fieldLcpMs: p("LARGEST_CONTENTFUL_PAINT_MS"),
    fieldInpMs: p("INTERACTION_TO_NEXT_PAINT"),
    fieldCls: cls === null ? null : cls / 100,
    fieldCategory: field?.overall_category ?? null,
    fieldScope: field ? (field === body.loadingExperience ? "url" : "origin") : null,
  };
}

export async function runPagespeed(url: string, strategy: "mobile" | "desktop", apiKey: string | null, opts: FetchOpts = {}): Promise<PsiMeasurement> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const qs = new URLSearchParams({ url, strategy, locale: "tr" });
  for (const c of ["performance", "accessibility", "best-practices", "seo"]) qs.append("category", c);
  if (apiKey) qs.set("key", apiKey);
  let res: Response;
  try {
    res = await fetchImpl(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${qs}`, { signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new GoogleError("PageSpeed: Google'a bağlanılamadı veya ölçüm 2 dakikada bitmedi.", "network");
  }
  const body = (await res.json().catch(() => null)) as PsiBody | null;
  if (!res.ok || !body) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    if (res.status === 429) throw new GoogleError(`PageSpeed kotası doldu (${msg}). API anahtarı girilirse kota yükselir.`, "quota", res.status);
    if (res.status === 400 && /API key/i.test(msg)) throw new GoogleError(`PageSpeed API anahtarı geçersiz (${msg}).`, "auth", res.status);
    throw new GoogleError(`PageSpeed: ${msg}`, "http", res.status);
  }
  return parsePsi(body);
}

import { createHmac, randomBytes } from "node:crypto";
import { z } from "@/lib/zod";

/**
 * Bifire sitesi istemcisi (saf modül, next/* yok — worker'da çalışır).
 *
 * 1) İmzalı dışa aktarım ucu: GET /api/v1/seo/export/pages
 *    X-Bifire-Signature = "v1=" + hex(HMAC-SHA256(sır, `${timestamp}.${nonce}.GET ${yol+sorgu}`))  (site: lib/crm/export-auth.ts)
 * 2) Yedek: /sitemap.xml (uç canlıda değilken; tür ve rehber no olmadan).
 */
export const EXPORT_PATH = "/api/v1/seo/export/pages";
const TIMEOUT_MS = 60_000;
export const USER_AGENT = "BifireSEOGEO/1.0 (+https://seo.bifiresomine.com)";

export class SiteError extends Error {
  constructor(
    message: string,
    readonly code: "auth" | "disabled" | "network" | "http" | "invalid",
  ) {
    super(message);
    this.name = "SiteError";
  }
}

export function signRequest(secret: string, pathAndQuery: string, nowSec = Math.floor(Date.now() / 1000), nonce = randomBytes(18).toString("base64url")) {
  const timestamp = String(nowSec);
  const signature = "v1=" + createHmac("sha256", secret).update(`${timestamp}.${nonce}.GET ${pathAndQuery}`).digest("hex");
  return { "X-Bifire-Timestamp": timestamp, "X-Bifire-Nonce": nonce, "X-Bifire-Signature": signature };
}

const isoOrNull = z.string().datetime({ offset: true }).nullable();

const pageTypeEnum = z.enum(["HOME", "CATEGORY", "PRODUCT", "MODEL", "GUIDE", "GUIDE_HUB", "TAG", "PROVINCE", "DISTRICT", "SERVICE", "STATIC", "OTHER"]);

export const exportSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string(),
  pages: z.array(
    z.object({
      url: z.string().url(),
      type: pageTypeEnum.catch("OTHER"),
      title: z.string().nullable(),
      guideNo: z.number().int().nullable(),
      category: z.string().nullable(),
      publishedAt: isoOrNull,
      updatedAt: isoOrNull,
      canonical: z.string().nullable(),
      noindex: z.boolean(),
    }),
  ),
  drafts: z.array(
    z.object({
      url: z.string().url(),
      title: z.string(),
      guideNo: z.number().int().nullable(),
      category: z.string().nullable(),
      scheduledAt: isoOrNull,
      updatedAt: isoOrNull,
    }),
  ),
});
export type SiteExport = z.infer<typeof exportSchema>;

type FetchOpts = { fetchImpl?: typeof fetch };

async function get(url: string, headers: Record<string, string>, fetchImpl: typeof fetch) {
  try {
    return await fetchImpl(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow", cache: "no-store" });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new SiteError(timeout ? "Siteye ulaşılamadı: zaman aşımı." : "Siteye ulaşılamadı (ağ hatası).", "network");
  }
}

export async function fetchSiteExport(baseUrl: string, secret: string, opts: FetchOpts = {}): Promise<SiteExport> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const res = await get(new URL(EXPORT_PATH, baseUrl).toString(), signRequest(secret, EXPORT_PATH), fetchImpl);
  if (res.status === 404) throw new SiteError("Sitedeki dışa aktarım ucu kapalı veya henüz canlıda değil (404). Sitede SEO_EXPORT_ENABLED=true ve sır tanımlı olmalı.", "disabled");
  if (res.status === 401) {
    const code = await res.json().then((b: { error?: { code?: string } }) => b?.error?.code).catch(() => undefined);
    throw new SiteError(
      code === "stale_timestamp" ? "İmza reddedildi: sunucu saatleri arasında 5 dakikadan fazla fark var." : "İmza reddedildi: paneldeki sır ile sitedeki SEO_EXPORT_HMAC_SECRET aynı değil.",
      "auth",
    );
  }
  if (!res.ok) throw new SiteError(`Site beklenmeyen yanıt verdi (HTTP ${res.status}).`, "http");
  const body = await res.json().catch(() => null);
  const parsed = exportSchema.safeParse(body);
  if (!parsed.success) throw new SiteError("Siteden gelen envanter beklenen biçimde değil.", "invalid");
  return parsed.data;
}

/**
 * Site haritasını okur; site haritası dizini (sitemapindex) varsa alt haritaları da (en fazla 20) okur.
 * Döner: <loc> URL'leri ve varsa <lastmod>.
 */
export async function fetchSitemap(siteUrl: string, opts: FetchOpts = {}): Promise<{ url: string; lastmod: string | null }[]> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const out: { url: string; lastmod: string | null }[] = [];
  const queue = [new URL("/sitemap.xml", siteUrl).toString()];
  const seen = new Set<string>();
  while (queue.length && seen.size < 21) {
    const target = queue.shift()!;
    if (seen.has(target)) continue;
    seen.add(target);
    const res = await get(target, {}, fetchImpl);
    if (!res.ok) throw new SiteError(`Site haritası okunamadı (HTTP ${res.status}).`, "http");
    const xml = await res.text();
    if (/<sitemapindex[\s>]/i.test(xml)) {
      for (const m of xml.matchAll(/<sitemap>[\s\S]*?<loc>\s*([^<\s]+)\s*<\/loc>/gi)) queue.push(decodeXml(m[1]));
      continue;
    }
    for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
      const loc = m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1];
      if (!loc) continue;
      out.push({ url: decodeXml(loc), lastmod: m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i)?.[1] ?? null });
    }
  }
  if (!out.length) throw new SiteError("Site haritasında URL bulunamadı.", "invalid");
  return out;
}

function decodeXml(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

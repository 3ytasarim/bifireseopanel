import type { ConsumerApproach, ExternalPlatform } from "@prisma/client";
import { parse } from "node-html-parser";

/**
 * İçerik & Bağlantılar modülünün saf kuralları (worker, sunucu ve testler ortak; next/* ve prisma yok).
 */

const DAY = 86_400_000;

// ───────────── Tüketici yaklaşımları ─────────────

export const APPROACHES: { id: ConsumerApproach; label: string; short: string }[] = [
  { id: "TRUST", label: "Firma ve güvenilirlik arayan", short: "Güvenilirlik" },
  { id: "PRICE", label: "Fiyat ve bütçe araştıran", short: "Fiyat ve bütçe" },
  { id: "FIT", label: "Evine uygunluğu değerlendiren", short: "Evime uygunluk" },
  { id: "SAFETY", label: "Güvenlik, kullanım ve teknik endişesi olan", short: "Güvenlik ve teknik" },
  { id: "COMPARE", label: "Tavsiye ve karşılaştırma isteyen", short: "Tavsiye ve karşılaştırma" },
];
export const APPROACH_SHORT = Object.fromEntries(APPROACHES.map((a) => [a.id, a.short])) as Record<ConsumerApproach, string>;
export const APPROACH_IDS = APPROACHES.map((a) => a.id);

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

/** CSV / form değeri → yaklaşım. Kod (TRUST), 1–5 sırası ya da Türkçe adın başı kabul edilir. Boş → null, tanınmayan → undefined. */
export function parseApproach(input: string | null | undefined): ConsumerApproach | null | undefined {
  const v = fold(input ?? "");
  if (!v) return null;
  const byCode = APPROACHES.find((a) => a.id.toLowerCase() === v);
  if (byCode) return byCode.id;
  if (/^[1-5]$/.test(v)) return APPROACHES[Number(v) - 1].id;
  const hit = APPROACHES.find((a) => fold(a.short).startsWith(v) || fold(a.label).startsWith(v) || v.startsWith(fold(a.short).split(" ")[0]));
  return hit?.id;
}

// ───────────── Ürün grupları ─────────────

export type ProductGroup = "ODUNLU" | "ELEKTRIKLI" | "DIGER" | "GENEL";
export const PRODUCT_GROUP_LABEL: Record<ProductGroup, string> = { ODUNLU: "Odunlu şömineler", ELEKTRIKLI: "Elektrikli şömineler", DIGER: "Diğer ürünler", GENEL: "Genel katalog sayfaları" };
export const PRODUCT_GROUP_ORDER: ProductGroup[] = ["ODUNLU", "ELEKTRIKLI", "DIGER", "GENEL"];

/** Kategori / ürün / model sayfasının grubu, sitedeki yol ve kategoriden. */
export function productGroup(path: string, category: string | null): ProductGroup {
  const p = path.toLowerCase();
  const c = fold(category ?? "");
  if (p === "/somine-modelleri" || p === "/urunler") return "GENEL";
  if (p.startsWith("/elektrikli-somineler") || p.startsWith("/urun/elektrikli-somine") || c.includes("elektrikli")) return "ELEKTRIKLI";
  // "odunluk" (odun sepeti, aksesuar) odunlu şömine değildir: kelime sınırıyla aranır.
  const odunlu = /odunlu(?![a-zçğıöşü])/;
  if (odunlu.test(p) || odunlu.test(c)) return "ODUNLU";
  return "DIGER";
}

// ───────────── Ayrı durum işaretleri ─────────────

/**
 * "Güncellendi" tarihi: site güncelleme zamanı yayından en az 1 gün sonra ve panelin sayfayı ilk görmesinden sonra.
 * İlk envanterden önceki toplu güncellemeler bu yüzden sayılmaz.
 */
export function updatedAt(p: { publishedAt: Date | null; siteUpdatedAt: Date | null; firstSeenAt: Date }): Date | null {
  if (!p.siteUpdatedAt) return null;
  if (p.publishedAt && p.siteUpdatedAt.getTime() - p.publishedAt.getTime() < DAY) return null;
  return p.siteUpdatedAt > p.firstSeenAt ? p.siteUpdatedAt : null;
}

/** Planlı iç bağlantıların hepsi canlıda görüldü mü (planlı bağlantı yoksa null). */
export function linksComplete(links: { appliedAt: Date | null }[]): boolean | null {
  if (!links.length) return null;
  return links.every((l) => l.appliedAt !== null);
}

// ───────────── İçerik fırsatları ─────────────

export type OpportunityReason = "DROP" | "NEAR_FIRST_PAGE" | "STALE";
export const OPPORTUNITY_LABEL: Record<OpportunityReason, string> = { DROP: "Gösterimi düşüyor", NEAR_FIRST_PAGE: "İlk sayfaya yakın (11–20)", STALE: "12 aydan eski" };
export const OPP = { dropPercent: 0.3, dropMinPrev: 100, nearMinImpressions: 50, staleDays: 365 };

export type OpportunityInput = {
  isGuide: boolean;
  impressions: number | null;
  prevImpressions: number | null;
  position: number | null;
  lastUpdate: Date | null;
};

export function opportunityReasons(i: OpportunityInput, now: Date): OpportunityReason[] {
  const out: OpportunityReason[] = [];
  if (i.impressions !== null && i.prevImpressions !== null && i.prevImpressions >= OPP.dropMinPrev && i.impressions <= i.prevImpressions * (1 - OPP.dropPercent)) out.push("DROP");
  if (i.position !== null && i.impressions !== null && i.impressions >= OPP.nearMinImpressions && i.position >= 10.5 && i.position < 20.5) out.push("NEAR_FIRST_PAGE");
  if (i.isGuide && i.lastUpdate && now.getTime() - i.lastUpdate.getTime() > OPP.staleDays * DAY) out.push("STALE");
  return out;
}

// ───────────── Dış yayınlar ─────────────

export const PLATFORM_LABEL: Record<ExternalPlatform, string> = { BLOGGER: "Blogger", WORDPRESS: "WordPress", MEDIUM: "Medium", TUMBLR: "Tumblr", SUBSTACK: "Substack", OTHER: "Diğer" };

/** Adresten platform tahmini (form varsayılanı için). */
export function guessPlatform(url: string): ExternalPlatform {
  const h = (() => {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();
  if (h.endsWith("blogspot.com") || h.endsWith("blogger.com")) return "BLOGGER";
  if (h.endsWith("wordpress.com")) return "WORDPRESS";
  if (h === "medium.com" || h.endsWith(".medium.com")) return "MEDIUM";
  if (h.endsWith("tumblr.com")) return "TUMBLR";
  if (h.endsWith("substack.com")) return "SUBSTACK";
  return "OTHER";
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

/**
 * Bir bağlantıyı sitenin kanonik adresine çevirir (site dışıysa null):
 * www ve şema farkı, parça, sondaki eğik çizgi ve utm_* / fbclid / gclid parametreleri yok sayılır.
 */
export function toSiteUrl(href: string, base: string, siteUrl: string): string | null {
  let u: URL;
  let site: URL;
  try {
    u = new URL(href.trim(), base);
    site = new URL(siteUrl);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (bareHost(u.hostname) !== bareHost(site.hostname)) return null;
  for (const k of [...u.searchParams.keys()]) if (/^utm_|^(fbclid|gclid|mc_cid|mc_eid|ref)$/i.test(k)) u.searchParams.delete(k);
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "";
  const search = u.searchParams.toString();
  return `${site.protocol}//${site.host.toLowerCase()}${path}${search ? `?${search}` : ""}`;
}

export type FoundLink = { anchor: string | null; rel: string | null };
export type ParsedExternal = { noindex: boolean; canonical: string | null; links: Map<string, FoundLink> };

const clean = (s: string | null | undefined) => {
  const v = (s ?? "").replace(/\s+/g, " ").trim();
  return v || null;
};

/** Dış yazının HTML'inden siteye verilen bağlantıları, noindex ve canonical'ı çıkarır. */
export function parseExternalPage(html: string, pageUrl: string, siteUrl: string, robotsHeader: string | null = null): ParsedExternal {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  const robots = root
    .querySelectorAll("meta")
    .filter((m) => /^(robots|googlebot)$/i.test(m.getAttribute("name") ?? ""))
    .map((m) => m.getAttribute("content") ?? "")
    .join(",");
  const noindex = /\bnoindex\b|\bnone\b/i.test(robots) || /\bnoindex\b|\bnone\b/i.test(robotsHeader ?? "");
  const canonicalHref = root.querySelectorAll("link").find((l) => /(^|\s)canonical(\s|$)/i.test(l.getAttribute("rel") ?? ""))?.getAttribute("href");
  let canonical: string | null = null;
  try {
    canonical = canonicalHref ? new URL(canonicalHref, pageUrl).toString() : null;
  } catch {
    canonical = null;
  }
  const links = new Map<string, FoundLink>();
  for (const a of root.querySelectorAll("a[href]")) {
    const target = toSiteUrl(a.getAttribute("href") ?? "", pageUrl, siteUrl);
    if (!target) continue;
    const anchor = (clean(a.textContent) ?? clean(a.querySelector("img")?.getAttribute("alt")) ?? clean(a.getAttribute("aria-label")))?.slice(0, 160) ?? null;
    const relWords = (a.getAttribute("rel") ?? "").toLowerCase().split(/\s+/).filter((w) => ["nofollow", "ugc", "sponsored"].includes(w));
    const rel = relWords.length ? [...new Set(relWords)].join(" ") : null;
    const prev = links.get(target);
    // Aynı hedefe birden çok bağlantı: takip edilen (rel'siz) bağlantı önceliklidir, sonra ilk anlamlı metin.
    if (!prev || (prev.rel && !rel)) links.set(target, { anchor: anchor ?? prev?.anchor ?? null, rel });
    else if (!prev.anchor && anchor) prev.anchor = anchor;
  }
  return { noindex, canonical, links };
}

/** Özel / yerel adres mi (SSRF koruması). IPv4 ve IPv6 metin biçimi. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (v.includes(":")) return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  return true;
}

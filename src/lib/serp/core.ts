import type { SerpItem, SerpResult } from "@/lib/providers/dataforseo-serp";

/**
 * Sıralama ölçümünün saf çekirdeği: kelime normalleştirme, toplu ekleme ayrıştırma, alan adı eşleştirme,
 * SERP sonucundan sıra çıkarma ve maliyet tahmini. Veritabanı ve ağ kullanmaz; testler buradan yazılır.
 */

// ───────────── Kelimeler ─────────────

export const KEYWORD_MIN = 2;
export const KEYWORD_MAX = 100;
export const BULK_MAX_LINES = 500;

/** Türkçe küçük harf, tek boşluk, baştaki/sondaki boşluk ve tırnaklar atılır. */
export function normalizeKeyword(raw: string): string {
  return raw
    .replace(/[​-‍﻿]/g, "")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("tr-TR");
}

export function keywordError(normalized: string): string | null {
  if (normalized.length < KEYWORD_MIN) return `En az ${KEYWORD_MIN} karakter olmalı.`;
  if (normalized.length > KEYWORD_MAX) return `En fazla ${KEYWORD_MAX} karakter olabilir.`;
  if (/[<>{}]/.test(normalized)) return "Geçersiz karakter içeriyor.";
  return null;
}

export type BulkParse = { valid: { text: string; normalized: string }[]; invalid: { line: string; error: string }[]; duplicatesInInput: number; tooMany: boolean };

/** Toplu yapıştırma: her satır bir kelime. Virgül/noktalı virgül ayıracı da kabul edilir (Excel'den kopyalama). */
export function parseBulkKeywords(input: string): BulkParse {
  const lines = input
    .split(/\r?\n|;|\t/)
    .map((l) => l.trim())
    .filter(Boolean);
  const tooMany = lines.length > BULK_MAX_LINES;
  const seen = new Set<string>();
  const valid: BulkParse["valid"] = [];
  const invalid: BulkParse["invalid"] = [];
  let duplicatesInInput = 0;
  for (const line of lines.slice(0, BULK_MAX_LINES)) {
    const text = line.replace(/\s+/g, " ").replace(/^["'“”]+|["'“”]+$/g, "").trim();
    const normalized = normalizeKeyword(text);
    const err = keywordError(normalized);
    if (err) {
      invalid.push({ line: line.slice(0, 120), error: err });
      continue;
    }
    if (seen.has(normalized)) {
      duplicatesInInput++;
      continue;
    }
    seen.add(normalized);
    valid.push({ text, normalized });
  }
  return { valid, invalid, duplicatesInInput, tooMany };
}

// ───────────── Alan adları ─────────────

/** "https://www.Ornek.com/yol" ya da "www.ornek.com" → "ornek.com". Geçersizse null. */
export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z]+:\/\//.test(s)) s = `http://${s}`;
  let host: string;
  try {
    host = new URL(s).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, "").replace(/^www\d?\./, "");
  // Noktasız ad (ör. "geçersiz" → punycode "xn--…") alan adı değildir.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z0-9-]{2,}$/.test(host)) return null;
  return host;
}

/** Sonuçtaki alan adı hedefle aynı mı ya da onun alt alan adı mı? */
export function domainMatches(itemDomain: string | null | undefined, target: string): boolean {
  const d = normalizeDomain(itemDomain);
  if (!d) return false;
  return d === target || d.endsWith(`.${target}`);
}

/** İşletme adı karşılaştırması için sade biçim. */
export function normalizeName(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Pazar yerleri ve genel platformlar: rakip önerisinde ayrıca işaretlenir. */
export const MARKETPLACES = [
  "trendyol.com",
  "hepsiburada.com",
  "n11.com",
  "amazon.com.tr",
  "ciceksepeti.com",
  "pazarama.com",
  "koctas.com.tr",
  "bauhaus.com.tr",
  "ikea.com.tr",
  "akakce.com",
  "cimri.com",
  "epey.com",
  "sahibinden.com",
  "letgo.com",
  "youtube.com",
  "instagram.com",
  "facebook.com",
  "pinterest.com",
  "wikipedia.org",
  "tr.wikipedia.org",
  "reddit.com",
  "eksisozluk.com",
  "armut.com",
];
export const isMarketplace = (domain: string) => MARKETPLACES.some((m) => domain === m || domain.endsWith(`.${m}`));

// ───────────── SERP ayrıştırma ─────────────

export type Subject = { competitorId: string | null; domain: string; mapsName?: string | null };
export type Hit = { competitorId: string | null; position: number | null; absPosition: number | null; url: string | null; title: string | null };
export type SummaryItem = { t: string; p: number | null; a: number | null; d: string | null; u: string | null; ti: string | null };
export type ParsedSerp = {
  /** Bifire: her zaman bir satır (sonuçta yoksa position boş). */
  self: Hit;
  /** Yalnız sonuçta bulunan rakipler. */
  competitors: Hit[];
  /** İlk 20 sıralı sonuç + sayfadaki diğer öğeler (özet). */
  items: SummaryItem[];
  features: string[];
  itemsCount: number | null;
  checkUrl: string | null;
  /** İlk 10'daki alan adları (rakip önerisi için). */
  topDomains: string[];
};

const RANKED = { organic: "organic", maps: "maps_search" } as const;

/** Sayfa özelliklerinin Türkçe adları (ekranda rozet). Bilinmeyen tür olduğu gibi gösterilir. */
export const FEATURE_LABELS: Record<string, string> = {
  local_pack: "Yerel paket",
  map: "Harita",
  people_also_ask: "Diğer sorular",
  people_also_search: "İlgili aramalar",
  related_searches: "İlgili aramalar",
  featured_snippet: "Öne çıkan snippet",
  ai_overview: "AI Genel Bakış",
  images: "Görseller",
  video: "Video",
  short_videos: "Kısa videolar",
  shopping: "Alışveriş",
  popular_products: "Popüler ürünler",
  paid: "Reklam",
  knowledge_graph: "Bilgi paneli",
  top_stories: "Haberler",
  discussions_and_forums: "Forumlar",
  perspectives: "Perspektifler",
  carousel: "Kaydırmalı liste",
  answer_box: "Yanıt kutusu",
};

export function parseSerp(kind: "organic" | "maps", result: SerpResult, opts: { siteDomain: string; siteName?: string | null; competitors: Subject[] }): ParsedSerp {
  const all = [...(result.items ?? [])].sort((a, b) => (a.rank_absolute ?? 1e9) - (b.rank_absolute ?? 1e9));
  const rankedType = RANKED[kind];
  const ranked = all.filter((i) => i.type === rankedType);

  const matches = (item: SerpItem, s: { domain: string; mapsName?: string | null }) => {
    if (domainMatches(item.domain ?? hostOf(item.url), s.domain)) return true;
    if (kind === "maps" && s.mapsName) {
      const want = normalizeName(s.mapsName);
      const got = normalizeName(item.title);
      return want.length >= 3 && got.length > 0 && (got === want || got.includes(want));
    }
    return false;
  };

  const hit = (competitorId: string | null, item: SerpItem | undefined): Hit => ({
    competitorId,
    position: item?.rank_group ?? null,
    absPosition: item?.rank_absolute ?? null,
    url: item?.url ?? null,
    title: item?.title ?? null,
  });

  const selfItem = ranked.find((i) => matches(i, { domain: opts.siteDomain, mapsName: opts.siteName }));
  const competitors: Hit[] = [];
  for (const c of opts.competitors) {
    // Bifire'nin kendisi rakip olarak girilmişse sayılmaz.
    if (c.domain === opts.siteDomain) continue;
    const item = ranked.find((i) => matches(i, c));
    if (item) competitors.push(hit(c.competitorId, item));
  }

  const features = [...new Set(all.map((i) => i.type).filter((t) => t !== rankedType))];
  const summary = (i: SerpItem): SummaryItem => ({
    t: i.type,
    p: i.rank_group ?? null,
    a: i.rank_absolute ?? null,
    d: normalizeDomain(i.domain ?? hostOf(i.url)),
    u: i.url ?? null,
    ti: i.title ? i.title.slice(0, 160) : null,
  });
  const items = ranked.slice(0, 20).map(summary);
  const topDomains = [...new Set(ranked.slice(0, 10).map((i) => normalizeDomain(i.domain ?? hostOf(i.url))).filter((d): d is string => Boolean(d)))];

  return {
    self: hit(null, selfItem),
    competitors,
    items,
    features,
    itemsCount: result.items_count ?? null,
    checkUrl: result.check_url ?? null,
    topDomains,
  };
}

function hostOf(url: string | null | undefined) {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

// ───────────── Maliyet ─────────────

/** DataForSEO fiyatları (USD, Aralık 2026). Yalnız onay ekranındaki tahmin içindir; kayıt her zaman yanıttaki `cost`. */
export const PRICES = {
  standard: { organicFirst: 0.0006, organicExtra100: 0.00045, maps100: 0.0006 },
  live: { organicFirst: 0.002, organicExtra100: 0.0015, maps100: 0.002 },
} as const;

export const ORGANIC_DEPTH = 100;
export const MAPS_DEPTH = 100;

export function organicTaskCost(depth: number, live = false) {
  const p = live ? PRICES.live : PRICES.standard;
  const extraBatches = Math.max(0, Math.ceil((depth - 10) / 100));
  return p.organicFirst + extraBatches * p.organicExtra100;
}

/** Masaüstü Maps: her 100 sonuç bir birim. (Mobil 20 sonuçta bir faturalandığı için kullanılmıyor.) */
export function mapsTaskCost(depth: number, live = false) {
  const p = live ? PRICES.live : PRICES.standard;
  return Math.max(1, Math.ceil(depth / 100)) * p.maps100;
}

export type RunShape = {
  keywords: number;
  organicDevices: number;
  maps: boolean;
  live?: boolean;
  /** Ek konumlar: her biri kendi organik/harita seçimiyle ana konumun üstüne eklenir. */
  extras?: { organic: boolean; maps: boolean }[];
};

/** Tek konumun kelime başı maliyeti. */
export function perKeywordCost(organicDevices: number, maps: boolean, live = false) {
  return organicDevices * organicTaskCost(ORGANIC_DEPTH, live) + (maps ? mapsTaskCost(MAPS_DEPTH, live) : 0);
}

/** Bir ölçüm çalıştırmasının tahmini maliyeti (USD). Maliyet konum sayısıyla çarpılır. */
export function estimateRunCost(s: RunShape) {
  let perKeyword = perKeywordCost(s.organicDevices, s.maps, s.live);
  for (const x of s.extras ?? []) perKeyword += perKeywordCost(x.organic ? s.organicDevices : 0, x.maps && s.maps, s.live);
  return round6(s.keywords * perKeyword);
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Maps konum parametresi: "41.0082,28.9784,11z". */
export const mapsCoordinate = (lat: number, lng: number, zoom: number) => `${lat.toFixed(7).replace(/0+$/, "").replace(/\.$/, "")},${lng.toFixed(7).replace(/0+$/, "").replace(/\.$/, "")},${zoom}z`;

// ───────────── Sıra bantları ─────────────

export type RankBand = "top3" | "top10" | "top20" | "top100" | "none";
export function rankBand(position: number | null | undefined): RankBand {
  if (position == null) return "none";
  if (position <= 3) return "top3";
  if (position <= 10) return "top10";
  if (position <= 20) return "top20";
  return "top100";
}

/** Sıra değişimi: pozitif = yükseldi (ör. 12 → 8 = +4). Biri yoksa null; yeni girdi/çıktı ayrı işaretlenir. */
export function rankDelta(prev: number | null | undefined, cur: number | null | undefined): { kind: "up" | "down" | "same" | "new" | "lost" | "none"; by: number } {
  if (prev == null && cur == null) return { kind: "none", by: 0 };
  if (prev == null) return { kind: "new", by: 0 };
  if (cur == null) return { kind: "lost", by: 0 };
  const by = prev - cur;
  return { kind: by > 0 ? "up" : by < 0 ? "down" : "same", by: Math.abs(by) };
}

import type { PageType, Severity } from "@prisma/client";
import type { Tone } from "@/components/ui/primitives";
import { DUPLICATE_MIN_WORDS, SIMILAR_MIN_WORDS, similarPairs } from "./fingerprint";

/**
 * Tarama sorun kuralları (saf modül). Girdi: bir taramanın ölçümleri + envanter; çıktı: (tür, URL) başına sorun listesi.
 * Bir sorun ancak ilgili URL bu taramada başarıyla ölçüldüyse "çözüldü" sayılabilir (çağıran taraf karar verir).
 */
export const ISSUE_RULES: Record<string, { label: string; severity: Severity; help: string }> = {
  http_5xx: { label: "Sunucu hatası (5xx) veya ulaşılamıyor", severity: "CRITICAL", help: "Sayfa açılmıyor; ziyaretçi ve Google hata görüyor." },
  http_4xx: { label: "Sayfa bulunamadı (4xx)", severity: "HIGH", help: "Site haritasında veya iç bağlantılarda olan adres hata veriyor." },
  redirected: { label: "Site haritasındaki adres yönlendiriyor", severity: "MEDIUM", help: "Site haritası ve iç bağlantılar son adresi göstermeli." },
  redirect_chain: { label: "Yönlendirme zinciri (2+ adım)", severity: "MEDIUM", help: "Tek adımlı yönlendirmeye indirilmeli." },
  canonical_other: { label: "Canonical başka adresi gösteriyor", severity: "HIGH", help: "Site haritasındaki sayfa kendini değil başka bir adresi canonical gösteriyor." },
  noindex_listed: { label: "Site haritasında ama noindex", severity: "HIGH", help: "Ya site haritasından çıkarılmalı ya noindex kaldırılmalı." },
  title_missing: { label: "Title eksik", severity: "HIGH", help: "Arama sonucunda başlık olarak görünen etiket yok." },
  title_long: { label: "Title çok uzun (65+ karakter)", severity: "LOW", help: "Arama sonucunda kesilebilir." },
  title_duplicate: { label: "Title başka sayfayla aynı", severity: "MEDIUM", help: "Her sayfanın başlığı ayırt edici olmalı." },
  content_duplicate: { label: "Ana metin başka sayfayla birebir aynı", severity: "MEDIUM", help: "Google yalnız birini gösterir; diğerleri kopya sayılır. Metni farklılaştırın ya da canonical verin." },
  content_similar: { label: "Ana metin başka sayfaya çok benzer", severity: "LOW", help: "Yalnız yer/ürün adı değişen şablon metinler ince içerik sayılabilir. Sayfaya özgü bilgi ekleyin." },
  meta_missing: { label: "Meta description eksik", severity: "MEDIUM", help: "Google kendi özetini seçer; tıklama oranı düşebilir." },
  meta_duplicate: { label: "Meta description başka sayfayla aynı", severity: "LOW", help: "Açıklamalar sayfaya özgü olmalı." },
  h1_missing: { label: "H1 yok", severity: "MEDIUM", help: "Sayfanın ana başlığı yok." },
  h1_multiple: { label: "Birden fazla H1", severity: "LOW", help: "Tek ana başlık önerilir." },
  orphan: { label: "Yetim sayfa (iç bağlantı almıyor)", severity: "MEDIUM", help: "Sitede hiçbir sayfa buraya bağlantı vermiyor; yalnız site haritasından bulunabiliyor." },
  broken_links: { label: "Kırık iç bağlantı veriyor", severity: "HIGH", help: "Bu sayfadaki bağlantılardan biri veya birkaçı hata veren adrese gidiyor." },
  img_alt_missing: { label: "Alt metni eksik görsel", severity: "LOW", help: "Erişilebilirlik ve görsel arama için alt metin yazılmalı." },
  slow_response: { label: "Yavaş yanıt (2 sn üstü)", severity: "LOW", help: "Sunucu yanıt süresi yüksek." },
};

export const SEVERITY_VIEW: Record<Severity, [string, Tone]> = {
  CRITICAL: ["Kritik", "danger"],
  HIGH: ["Yüksek", "warning"],
  MEDIUM: ["Orta", "info"],
  LOW: ["Düşük", "neutral"],
};

export const SEVERITY_ORDER: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export type MeasuredPage = {
  url: string;
  statusCode: number;
  error: string | null;
  redirects: { url: string; status: number }[];
  finalUrl: string | null;
  responseMs: number | null;
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  robots: string | null;
  h1Count: number;
  imagesMissingAlt: number;
  links: string[];
  isHtml: boolean;
  /** Ana metin özetleri (kopya/benzer içerik). Eski ölçümlerde yok. */
  wordCount?: number;
  textHash?: string | null;
  simhash?: string | null;
};

export type FoundIssue = { type: string; severity: Severity; url: string; detail: Record<string, unknown> };

export const SLOW_MS = 2000;
export const TITLE_MAX = 65;

/**
 * @param measured  Bu taramada ölçülen tüm URL'ler (envanter + keşfedilen iç hedefler)
 * @param listed    Envanterde yayında olan (site haritasındaki) URL'ler ve türleri
 */
export function evaluateIssues(measured: Map<string, MeasuredPage>, listed: Map<string, PageType>): FoundIssue[] {
  const out: FoundIssue[] = [];
  const add = (type: string, url: string, detail: Record<string, unknown> = {}) => out.push({ type, severity: ISSUE_RULES[type].severity, url, detail });

  // Gelen bağlantı sayıları (yalnız başarıyla ölçülen HTML sayfalardan).
  const inbound = new Map<string, number>();
  for (const m of measured.values()) {
    if (!m.isHtml || m.statusCode >= 400 || m.statusCode === 0) continue;
    for (const to of m.links) inbound.set(to, (inbound.get(to) ?? 0) + 1);
  }

  const titles = new Map<string, string[]>();
  const metas = new Map<string, string[]>();
  const texts = new Map<string, string[]>();
  const sims: { key: string; simhash: string }[] = [];

  for (const [url, m] of measured) {
    const isListed = listed.has(url);
    if (m.statusCode === 0 || m.statusCode >= 500) {
      add("http_5xx", url, { status: m.statusCode, error: m.error });
      continue;
    }
    if (m.statusCode >= 400) {
      // Keşfedilen (envanterde olmayan) kırık hedefler ayrıca broken_links ile kaynağında raporlanır.
      if (isListed) add("http_4xx", url, { status: m.statusCode });
      continue;
    }
    if (isListed && m.redirects.length > 0) add("redirected", url, { to: m.finalUrl, hops: m.redirects.length });
    if (m.redirects.length > 1) add("redirect_chain", url, { chain: m.redirects.map((r) => r.url), to: m.finalUrl });
    if (!m.isHtml || m.redirects.length > 0) continue;

    const noindex = /\bnoindex\b/i.test(m.robots ?? "");
    if (isListed && noindex) add("noindex_listed", url, { robots: m.robots });
    if (isListed && m.canonical && m.canonical !== url) add("canonical_other", url, { canonical: m.canonical });
    if (!isListed) continue; // içerik kuralları yalnız yayındaki envanter sayfaları için

    if (!m.title) add("title_missing", url);
    else {
      if (m.title.length > TITLE_MAX) add("title_long", url, { length: m.title.length });
      titles.set(m.title, [...(titles.get(m.title) ?? []), url]);
    }
    if (!m.metaDescription) add("meta_missing", url);
    else metas.set(m.metaDescription, [...(metas.get(m.metaDescription) ?? []), url]);
    // Kopya/benzer içerik: yalnız indekslenmesi istenen (noindex yok, canonical kendisi) sayfalar.
    if (!noindex && (!m.canonical || m.canonical === url)) {
      const words = m.wordCount ?? 0;
      if (m.textHash && words >= DUPLICATE_MIN_WORDS) texts.set(m.textHash, [...(texts.get(m.textHash) ?? []), url]);
      if (m.simhash && words >= SIMILAR_MIN_WORDS) sims.push({ key: url, simhash: m.simhash });
    }
    if (m.h1Count === 0) add("h1_missing", url);
    if (m.h1Count > 1) add("h1_multiple", url, { count: m.h1Count });
    if (m.imagesMissingAlt > 0) add("img_alt_missing", url, { count: m.imagesMissingAlt });
    if (m.responseMs !== null && m.responseMs > SLOW_MS) add("slow_response", url, { ms: m.responseMs });
    if (listed.get(url) !== "HOME" && !inbound.get(url)) add("orphan", url);

    const broken = m.links.filter((to) => {
      const t = measured.get(to);
      return t && (t.statusCode >= 400 || t.statusCode === 0);
    });
    if (broken.length) add("broken_links", url, { targets: broken.slice(0, 20), count: broken.length });
  }

  for (const [title, urls] of titles) if (urls.length > 1) for (const u of urls) add("title_duplicate", u, { title, others: urls.filter((x) => x !== u).slice(0, 5), count: urls.length });
  for (const [, urls] of metas) if (urls.length > 1) for (const u of urls) add("meta_duplicate", u, { others: urls.filter((x) => x !== u).slice(0, 5), count: urls.length });
  const exact = new Set<string>();
  for (const [, urls] of texts) {
    if (urls.length < 2) continue;
    for (const u of urls) {
      exact.add(u);
      add("content_duplicate", u, { others: urls.filter((x) => x !== u).slice(0, 5), count: urls.length });
    }
  }
  for (const [u, list] of similarPairs(sims)) {
    const others = list.filter((o) => !(exact.has(u) && exact.has(o.key))).sort((a, b) => a.distance - b.distance);
    if (others.length) add("content_similar", u, { others: others.slice(0, 5).map((o) => o.key), count: others.length + 1, distance: others[0].distance });
  }

  return out;
}

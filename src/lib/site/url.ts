import type { PageType } from "@prisma/client";

/**
 * URL normalleştirme ve sayfa türü tahmini (saf modül; worker, sunucu ve testler ortak kullanır).
 * Envanter, tarama ve iç bağlantılar aynı anahtarla eşleşsin diye her URL buradan geçer:
 *  - şema + host küçük harf, varsayılan port yok
 *  - parça (#…) atılır; sorgu dizesi korunur (sayfalama/filtre ayrı URL'dir)
 *  - sondaki eğik çizgi atılır; kök adres "https://alan.adi" biçimindedir (yol "/")
 */
export function normalizeUrl(input: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim(), base);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  u.hash = "";
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "";
  return `${u.protocol}//${u.host.toLowerCase()}${path}${u.search}`;
}

export function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return (u.pathname || "/") + u.search;
  } catch {
    return url;
  }
}

/** İki URL aynı siteye mi ait (www farkı dahil değil — site tek host kullanır). */
export function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).host.toLowerCase() === new URL(b).host.toLowerCase();
  } catch {
    return false;
  }
}

/** Bifire'ın il sayfası olan slug'ları (hizmet bölgeleri). İstanbul ilçeleri de /hizmet-bolgeleri/{x}-somine kalıbını kullanır. */
const PROVINCE_SLUGS = new Set([
  "istanbul", "kocaeli", "sakarya", "yalova", "bursa", "balikesir", "canakkale", "tekirdag", "edirne",
  "kirklareli", "ankara", "izmir", "mugla", "bolu", "duzce", "aydin", "antalya",
]);

/**
 * Site haritası yedeğinde (dışa aktarım ucu yokken) türü yoldan tahmin eder.
 * Kurallar Bifire'ın adres yapısına göredir (site reposu src/lib/catalog.ts `routes`).
 */
export function guessPageType(path: string): PageType {
  const p = path.split("?")[0].replace(/\/+$/, "") || "/";
  const seg = p.split("/").filter(Boolean);
  if (p === "/") return "HOME";
  const [a, b, c] = seg;
  switch (a) {
    case "somine-rehberi":
      if (!b || b === "kategori") return "GUIDE_HUB";
      if (b === "etiket") return "TAG";
      return "GUIDE";
    case "urun":
      return seg.length >= 3 ? "MODEL" : "PRODUCT";
    case "somine-modelleri":
    case "urunler":
      return "CATEGORY";
    case "elektrikli-somineler":
      return seg.length >= 3 ? "PRODUCT" : "CATEGORY";
    case "barbeku-modelleri":
      return seg.length >= 2 ? "PRODUCT" : "CATEGORY";
    case "hizmetler":
    case "mekaniniza-ozel-tasarim":
      return "SERVICE";
    case "hizmet-bolgeleri": {
      if (!b || b === "bolge") return "PROVINCE";
      if (c) return "DISTRICT";
      const slug = b.replace(/-somine$/, "");
      return PROVINCE_SLUGS.has(slug) ? "PROVINCE" : "DISTRICT";
    }
    case "kurumsal":
    case "iletisim":
    case "teklif-al":
    case "fabrika-showroom":
    case "kvkk":
    case "gizlilik-politikasi":
    case "cerez-politikasi":
    case "projeler":
      return "STATIC";
    default:
      return "OTHER";
  }
}

export const PAGE_TYPE_LABEL: Record<PageType, string> = {
  HOME: "Ana sayfa",
  CATEGORY: "Kategori",
  PRODUCT: "Ürün",
  MODEL: "Model",
  GUIDE: "Rehber",
  GUIDE_HUB: "Rehber merkezi",
  TAG: "Etiket",
  PROVINCE: "İl / bölge",
  DISTRICT: "İlçe",
  SERVICE: "Hizmet",
  STATIC: "Kurumsal",
  OTHER: "Diğer",
};

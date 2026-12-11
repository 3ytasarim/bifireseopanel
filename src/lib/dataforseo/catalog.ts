/**
 * DataForSEO API kataloğu: 12 aile → uçlar (saf modül; DB ve ağ yok).
 *
 * - Aile listesi müşterinin kapsam metnindeki sırayla tutulur. DataForSEO'nun kendi menüsünde "Reviews" ayrı bir API değildir;
 *   yorum uçları `business_data/...` yolundadır. Müşterinin ayrımı korunur, yollar sağlayıcıdakiyle aynıdır.
 * - `wired`: panelde bu ucu çağıran kod var. Yalnız bunlar etkin/pasif yapılabilir; diğerleri bilgi amaçlıdır ve
 *   ilgili modül yazılana kadar hiçbir yol onları çağıramaz (kapı bilinmeyen ücretli yolu da reddeder).
 * - Yol desenlerinde `*` tek bir yol parçasıdır. Yollar `/v3/` öneki olmadan yazılır (ApiUsage.endpoint ile aynı biçim).
 * - Fiyatlar burada tutulmaz: sağlayıcıda değişir. Gerçek tutar her yanıttaki `cost` alanından ApiUsage'a yazılır.
 */

export type Priority = "P1" | "P2" | "P3";

export type FamilyId =
  | "serp"
  | "on_page"
  | "backlinks"
  | "labs"
  | "keywords_data"
  | "ai_optimization"
  | "business_data"
  | "reviews"
  | "content_analysis"
  | "domain_analytics"
  | "merchant"
  | "app_data";

export type Family = {
  id: FamilyId;
  label: string;
  priority: Priority;
  /** Kısa açıklama: panelde ne işe yarar. */
  description: string;
  /** Müşteri kararı: aile başlangıçta pasif (ör. Merchant, App Data). */
  passiveByDefault?: boolean;
  /** Sağlayıcının hesap bilgisinde (appendix/user_data) bu ailenin anahtarı. */
  accountKey: string;
  /** Önerilen çalışma sıklığı (müşteri metni §2.3). */
  cadence: string;
};

export type Endpoint = {
  /** Kalıcı kimlik (DB'de etkin/pasif durumu bu anahtarla tutulur). */
  id: string;
  family: FamilyId;
  label: string;
  description: string;
  paths: string[];
  /** Paneldeki kullanım: modül adı ve sayfa. Yoksa uç yalnız katalogdadır. */
  wired?: { module: string; href: string };
};

export const FAMILIES: Family[] = [
  { id: "serp", label: "SERP API", priority: "P1", accountKey: "serp", cadence: "Haftalık (kelime + harita)", description: "Google organik ve harita sıralaması; Bing, YouTube, görsel/haber ve AI Mode sonuçları." },
  { id: "on_page", label: "On-Page API", priority: "P1", accountKey: "on_page", cadence: "Haftalık veya ihtiyaç halinde", description: "Sağlayıcı tarafında site taraması. Panelin kendi tarayıcısı ücretsiz olarak çoğunu karşılar; ek kontroller için." },
  { id: "backlinks", label: "Backlinks API", priority: "P1", accountKey: "backlinks", cadence: "Haftalık", description: "Referans alan adları, anchor'lar, yeni/kayıp bağlantılar, rakip karşılaştırması." },
  { id: "labs", label: "DataForSEO Labs API", priority: "P1", accountKey: "dataforseo_labs", cadence: "Aylık", description: "Sıralanan kelimeler, kelime fırsatları, organik rakipler, kesişimler, arama niyeti." },
  { id: "keywords_data", label: "Keywords Data API", priority: "P1", accountKey: "keywords_data", cadence: "Aylık", description: "Arama hacmi (Google Ads), Google Trends ve diğer kelime verileri." },
  { id: "ai_optimization", label: "AI Optimization API", priority: "P1", accountKey: "ai_optimization", cadence: "Kontrollü (aylık tavanlı)", description: "AI modellerinin gerçek yanıtları, marka anılmaları ve AI arama hacmi." },
  { id: "business_data", label: "Business Data API", priority: "P1", accountKey: "business_data", cadence: "Haftalık", description: "İşletme kayıtları ve Google işletme profili bilgisi." },
  { id: "reviews", label: "Reviews (Business Data)", priority: "P2", accountKey: "business_data", cadence: "Haftalık veya ihtiyaç halinde", description: "Google, Trustpilot ve Tripadvisor yorumları. Sağlayıcıda Business Data altındadır." },
  { id: "content_analysis", label: "Content Analysis API", priority: "P1", accountKey: "content_analysis", cadence: "Aylık", description: "Web'de marka anılmaları, ifade eğilimleri ve duygu analizi." },
  { id: "domain_analytics", label: "Domain Analytics API", priority: "P2", accountKey: "domain_analytics", cadence: "İhtiyaç halinde", description: "Rakip sitelerin kullandığı teknolojiler ve alan adı bilgisi." },
  { id: "merchant", label: "Merchant API", priority: "P3", accountKey: "merchant", cadence: "Pasif", passiveByDefault: true, description: "Google Shopping / Amazon ürün verileri. Müşteri kararıyla başlangıçta pasif." },
  { id: "app_data", label: "App Data API", priority: "P3", accountKey: "app_data", cadence: "Pasif", passiveByDefault: true, description: "Mobil uygulama mağazası verileri. Müşteri kararıyla başlangıçta pasif." },
];

const E = (family: FamilyId, id: string, label: string, description: string, paths: string[], wired?: Endpoint["wired"]): Endpoint => ({ id: `${family}.${id}`, family, label, description, paths, wired });

export const ENDPOINTS: Endpoint[] = [
  // SERP
  E("serp", "google_organic", "Google Organic", "Kelime başına Google sırası (mobil + masaüstü). Standart kuyruk + canlı ölçüm.", ["serp/google/organic/task_post", "serp/google/organic/live/advanced"], { module: "Anahtar Kelimeler", href: "/anahtar-kelimeler" }),
  E("serp", "google_maps", "Google Maps", "Harita sonuçlarında işletmenin sırası.", ["serp/google/maps/task_post", "serp/google/maps/live/advanced"], { module: "Yerel & İtibar", href: "/yerel" }),
  E("serp", "google_ai_mode", "Google AI Mode", "Google AI Mode yanıtında görünürlük.", ["serp/google/ai_mode/*", "serp/google/ai_mode/*/*"]),
  E("serp", "bing_organic", "Bing Organic", "Bing organik sırası.", ["serp/bing/organic/*", "serp/bing/organic/*/*"]),
  E("serp", "youtube_organic", "YouTube Organic", "YouTube arama sonuçları.", ["serp/youtube/organic/*", "serp/youtube/organic/*/*"]),
  E("serp", "google_images_news", "Google Images / News", "Görsel ve haber sonuçları.", ["serp/google/images/*", "serp/google/images/*/*", "serp/google/news/*", "serp/google/news/*/*"]),
  // On-Page
  E("on_page", "crawl", "Tarama görevi + özet", "Sağlayıcıda site taraması başlatır; sayfalar, indekslenemeyenler, kopya etiket/içerik, bağlantılar, yönlendirme zincirleri, microdata sonuçları bu görevden okunur.", ["on_page/task_post"]),
  E("on_page", "lighthouse", "Lighthouse", "Sağlayıcı üzerinden Lighthouse. Panel aynı ölçümü PageSpeed API ile ücretsiz yapıyor.", ["on_page/lighthouse/*", "on_page/lighthouse/*/*"]),
  // Backlinks
  E("backlinks", "summary", "Summary", "Alan adı bağlantı özeti.", ["backlinks/summary/live"], { module: "Rakipler & Bağlantılar", href: "/rakipler/backlink" }),
  E("backlinks", "referring_domains", "Referring Domains", "Bağlantı veren alan adları.", ["backlinks/referring_domains/live"], { module: "Rakipler & Bağlantılar", href: "/rakipler/backlink" }),
  E("backlinks", "anchors", "Anchors", "Bağlantı metinleri.", ["backlinks/anchors/live"], { module: "Rakipler & Bağlantılar", href: "/rakipler/backlink" }),
  E("backlinks", "new_lost", "New & Lost", "Yeni ve kaybedilen bağlantıların zaman serisi.", ["backlinks/timeseries_new_lost_summary/live"], { module: "Rakipler & Bağlantılar", href: "/rakipler/backlink" }),
  E("backlinks", "backlinks", "Backlinks (liste)", "Tek tek bağlantı listesi.", ["backlinks/backlinks/live"]),
  E("backlinks", "competitors", "Competitors", "Bağlantı profili benzer siteler.", ["backlinks/competitors/live"]),
  E("backlinks", "domain_intersection", "Domain Intersection", "Rakiplere bağlantı verip Bifire'a vermeyen siteler.", ["backlinks/domain_intersection/live"]),
  // Labs
  E("labs", "ranked_keywords", "Ranked Keywords", "Sitenin ve rakiplerin sıralandığı kelimeler (kelime fırsatları).", ["dataforseo_labs/google/ranked_keywords/live"], { module: "Rakipler & Bağlantılar", href: "/rakipler/kelime-firsatlari" }),
  E("labs", "keywords_for_site", "Keywords for Site", "Siteye uygun kelime önerileri.", ["dataforseo_labs/google/keywords_for_site/live"]),
  E("labs", "related_suggested", "Related / Suggested Keywords", "İlgili ve önerilen kelimeler.", ["dataforseo_labs/google/related_keywords/live", "dataforseo_labs/google/keyword_suggestions/live"]),
  E("labs", "serp_competitors", "SERP Competitors", "Takip edilen kelimelerde organik rakipler.", ["dataforseo_labs/google/serp_competitors/live"]),
  E("labs", "domain_intersection", "Domain Intersection", "Rakiplerle ortak kelimeler.", ["dataforseo_labs/google/domain_intersection/live"]),
  E("labs", "search_intent", "Search Intent", "Kelimelerin arama niyeti.", ["dataforseo_labs/google/search_intent/live"]),
  E("labs", "historical_serps", "Historical SERPs", "Geçmiş arama sonuçları.", ["dataforseo_labs/google/historical_serps/live"]),
  // Keywords Data
  E("keywords_data", "google_ads_volume", "Google Ads Search Volume", "Aylık arama hacmi ve rekabet.", ["keywords_data/google_ads/search_volume/live"], { module: "Anahtar Kelimeler", href: "/anahtar-kelimeler/kelimeler" }),
  E("keywords_data", "google_trends", "Google Trends", "İlgi eğilimi.", ["keywords_data/google_trends/explore/live"]),
  E("keywords_data", "dataforseo_trends", "DataForSEO Trends", "Sağlayıcının eğilim verisi.", ["keywords_data/dataforseo_trends/*/live"]),
  E("keywords_data", "bing_volume", "Bing Search Volume", "Bing arama hacmi.", ["keywords_data/bing/search_volume/live"]),
  E("keywords_data", "clickstream", "Clickstream Volume", "Tıklama akışına dayalı hacim tahmini.", ["keywords_data/clickstream_data/*/live"]),
  // AI Optimization
  E("ai_optimization", "llm_responses", "LLM Responses", "ChatGPT, Claude, Gemini, Perplexity'nin sorulara gerçek yanıtı; marka/rakip anılması ve kaynaklar.", ["ai_optimization/*/llm_responses/live"], { module: "AI Görünürlüğü", href: "/ai-gorunurlugu" }),
  E("ai_optimization", "llm_mentions", "LLM Mentions", "Google AI Overview ve ChatGPT yanıtlarında marka anılmaları (pilot).", ["ai_optimization/llm_mentions/search_mentions/live"], { module: "AI Görünürlüğü", href: "/ai-gorunurlugu/ai-overview" }),
  E("ai_optimization", "llm_mentions_timeseries", "Mentions Timeseries", "Anılmaların zaman serisi.", ["ai_optimization/llm_mentions/*/live"]),
  E("ai_optimization", "llm_scraper", "LLM Scraper", "AI arayüzünün kazınmış yanıtı (kaynak listesiyle).", ["ai_optimization/*/llm_scraper/*", "ai_optimization/*/llm_scraper/*/*"]),
  E("ai_optimization", "ai_keyword_data", "AI Keyword Data", "Kelimelerin AI asistanlarında aranma hacmi.", ["ai_optimization/ai_keyword_data/*/live"]),
  // Business Data
  E("business_data", "google_business_info", "Google Business Data", "İşletme profili: puan, yorum sayısı, kategori, adres.", ["business_data/google/my_business_info/live"], { module: "Yerel & İtibar", href: "/yerel/isletme-profili" }),
  E("business_data", "business_listings", "Business Listings", "Bölgedeki işletme kayıtları (yerel rakipler).", ["business_data/business_listings/search/live"]),
  // Reviews
  E("reviews", "google", "Google Reviews", "Google yorumları (en yeniden).", ["business_data/google/reviews/task_post"], { module: "Yerel & İtibar", href: "/yerel/isletme-profili" }),
  E("reviews", "trustpilot", "Trustpilot", "Trustpilot yorumları.", ["business_data/trustpilot/*"]),
  E("reviews", "tripadvisor", "Tripadvisor", "Tripadvisor yorumları.", ["business_data/tripadvisor/*"]),
  // Content Analysis
  E("content_analysis", "search", "Search / Summary", "Web'de markanın geçtiği içerikler ve özet.", ["content_analysis/search/live", "content_analysis/summary/live"]),
  E("content_analysis", "phrase_trends", "Phrase Trends", "İfadenin zaman içindeki anılma eğilimi.", ["content_analysis/phrase_trends/live"]),
  E("content_analysis", "sentiment", "Sentiment", "Anılmaların duygu dağılımı.", ["content_analysis/sentiment_analysis/live", "content_analysis/rating_distribution/live"]),
  // Domain Analytics
  E("domain_analytics", "technologies", "Technologies", "Sitenin kullandığı teknolojiler.", ["domain_analytics/technologies/*/live"]),
  E("domain_analytics", "whois", "Whois", "Alan adı kayıt bilgisi.", ["domain_analytics/whois/*/live"]),
  // Merchant / App Data
  E("merchant", "google_shopping", "Google Shopping", "Ürün ve fiyat verisi.", ["merchant/google/*", "merchant/google/*/*"]),
  E("merchant", "amazon", "Amazon", "Amazon ürün verisi.", ["merchant/amazon/*", "merchant/amazon/*/*"]),
  E("app_data", "google_play", "Google Play", "Uygulama arama ve bilgi.", ["app_data/google/*", "app_data/google/*/*"]),
  E("app_data", "app_store", "App Store", "Uygulama arama ve bilgi.", ["app_data/apple/*", "app_data/apple/*/*"]),
];

/** Ücretsiz uçlar: sonuç alma, hazır görev listesi, konum/dil listeleri, hesap bilgisi, On-Page görev sonuçları. Kapıdan her zaman geçer. */
const FREE_PATTERNS = [/\/tasks_ready$/, /\/task_get(\/|$)/, /(^|\/)locations(_and_languages)?$/, /(^|\/)languages$/, /^appendix\//, /^on_page\/(summary|pages|non_indexable|duplicate_tags|duplicate_content|links|redirect_chains|microdata)(\/|$)/];

/** `/v3/serp/google/organic/task_get/advanced/<id>` → `serp/google/organic/task_get/advanced/<id>` */
export function normalizePath(path: string): string {
  return path.replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, "").replace(/^\/?v3\//, "").replace(/^\/+|\/+$/g, "");
}

export function isFreePath(path: string): boolean {
  const p = normalizePath(path);
  return FREE_PATTERNS.some((re) => re.test(p));
}

function matches(pattern: string, path: string): boolean {
  const a = pattern.split("/");
  const b = path.split("/");
  return a.length === b.length && a.every((seg, i) => seg === "*" || seg === b[i]);
}

/** Yolu katalogdaki uca eşler (ilk eşleşen; özel uçlar genel desenlerden önce yazıldı). */
export function endpointForPath(path: string): Endpoint | null {
  const p = normalizePath(path);
  return ENDPOINTS.find((e) => e.paths.some((pat) => matches(pat, p))) ?? null;
}

/** Ücretsiz bir yolun (task_get, tasks_ready) ait olduğu aile: ilk iki parça ailenin bir ucuyla örtüşürse. */
export function familyForPath(path: string): FamilyId | null {
  const ep = endpointForPath(path);
  if (ep) return ep.family;
  const p = normalizePath(path);
  const head = p.split("/").slice(0, 3).join("/");
  const hit = ENDPOINTS.find((e) => e.paths.some((pat) => pat.split("/").slice(0, 3).join("/") === head));
  if (hit) return hit.family;
  const top = p.split("/")[0];
  if (top === "appendix") return null;
  return (FAMILIES.find((f) => f.id === top || f.accountKey === top)?.id as FamilyId | undefined) ?? null;
}

export const familyById = (id: FamilyId) => FAMILIES.find((f) => f.id === id)!;
export const endpointById = (id: string) => ENDPOINTS.find((e) => e.id === id) ?? null;
export const endpointsOf = (family: FamilyId) => ENDPOINTS.filter((e) => e.family === family);

/** DB'de kayıt yokken geçerli durum. Aile: pasif aileler kapalı. Uç: yalnız panelde kullanılanlar açık. */
export const FAMILY_KEY = (id: FamilyId) => `family:${id}`;
export function defaultEnabled(key: string): boolean {
  if (key.startsWith("family:")) return !FAMILIES.find((f) => `family:${f.id}` === key)?.passiveByDefault;
  const ep = endpointById(key);
  return Boolean(ep?.wired) && !familyById(ep!.family).passiveByDefault;
}

export type Decision = { ok: true; endpoint: Endpoint | null } | { ok: false; reason: string; endpoint: Endpoint | null };

/**
 * Kapı kararı (saf): ücretli bir çağrı yalnız (1) katalogda tanımlı, (2) panelde kullanılan, (3) ailesi ve kendisi etkin uca gider.
 * `state`: DB'deki etkin/pasif kayıtları (anahtar → etkin); kayıt yoksa varsayılan.
 */
export function decide(path: string, state: ReadonlyMap<string, boolean>): Decision {
  if (isFreePath(path)) return { ok: true, endpoint: endpointForPath(path) };
  const ep = endpointForPath(path);
  if (!ep) return { ok: false, endpoint: null, reason: `DataForSEO ucu katalogda yok (${normalizePath(path)}); ücretli çağrı yapılmadı.` };
  const fam = familyById(ep.family);
  const on = (k: string) => state.get(k) ?? defaultEnabled(k);
  if (!ep.wired) return { ok: false, endpoint: ep, reason: `${fam.label} › ${ep.label} panelde henüz kullanılmıyor; ücretli çağrı yapılmadı.` };
  if (!on(FAMILY_KEY(ep.family))) return { ok: false, endpoint: ep, reason: `${fam.label} ailesi pasif (DataForSEO menüsü). Ücretli çağrı yapılmadı.` };
  if (!on(ep.id)) return { ok: false, endpoint: ep, reason: `${fam.label} › ${ep.label} ucu pasif (DataForSEO menüsü). Ücretli çağrı yapılmadı.` };
  return { ok: true, endpoint: ep };
}

/** Hesap bilgisinde (appendix/user_data › rates/price) görülen aile anahtarlarından aile bazında doğrulama. */
export function familiesSeen(accountKeys: readonly string[]): Record<FamilyId, boolean | null> {
  const keys = new Set(accountKeys);
  const out = {} as Record<FamilyId, boolean | null>;
  for (const f of FAMILIES) out[f.id] = keys.size === 0 ? null : keys.has(f.accountKey) ? true : null;
  return out;
}

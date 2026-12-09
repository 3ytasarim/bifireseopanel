import { normalizePrompt, PROMPT_MAX_CHARS, PROMPT_MIN_CHARS, type AiIntentName } from "./core";

/**
 * OpenAI ile test sorusu adayı üretiminin saf çekirdeği (Faz 4 Adım 0): istem metni, yanıt şeması, ayıklama, maliyet.
 * Adaylar kullanıcı onaylamadan test setine girmez; üretim yalnız öneri listesi doldurur.
 */

export const GEN_MAX_COUNT = 40;
export const GEN_DEFAULT_COUNT = 20;
/** Yanıt için üst sınır (40 soru + gerekçe rahat sığar; akıl yürüten modellerde iç düşünme de bu sınırdan yer). */
export const GEN_MAX_OUTPUT_TOKENS = 8000;

export type GenerationContext = {
  brand: string;
  brandTerms: string[];
  siteUrl: string;
  city: string;
  country: string;
  /** Kategori / hizmet sayfalarının başlıkları. */
  categories: string[];
  /** Panelde takip edilen kelimeler. */
  keywords: string[];
  /** Search Console'da en çok gösterim alan sorgular. */
  gscQueries: string[];
  competitors: string[];
  /** Listede zaten olan sorular (tekrar üretilmesin). */
  existing: string[];
};

export type GenerationRequest = { count: number; intents: AiIntentName[]; focus: string };

const INTENT_GUIDE: Record<AiIntentName, string> = {
  CATEGORY: "CATEGORY: firma / marka / ürün önerisi isteyen sorular (marka adı GEÇMEZ). Asıl ölçüt: asistan markayı kendiliğinden anıyor mu.",
  LOCAL: "LOCAL: şehir veya semt geçen, yakında firma / showroom / montaj arayan sorular (marka adı GEÇMEZ).",
  INFO: "INFO: satın alma öncesi bilgi soruları (fiyat, karşılaştırma, güvenlik, kurulum, bakım). Marka adı GEÇMEZ.",
  BRAND: "BRAND: markanın adı geçen sorular (güvenilir mi, fiyatları, hizmet bölgesi, rakiplerle karşılaştırma).",
};

const list = (items: string[], max: number) => (items.length ? items.slice(0, max).map((i) => `- ${i}`).join("\n") : "- (yok)");

export function buildGenerationMessages(ctx: GenerationContext, req: GenerationRequest) {
  const system = [
    "Bir SEO/GEO uzmanısın. Görevin, bir işletmenin yapay zekâ asistanlarında (ChatGPT, Gemini, Claude, Perplexity) görünürlüğünü haftalık ölçmek için test soruları yazmak.",
    "Kurallar:",
    "- Sorular gerçek bir Türk müşterinin asistana yazacağı doğal Türkçe cümleler olsun; anahtar kelime listesi gibi değil.",
    "- Her soru tek başına anlaşılır, 8–200 karakter, soru işaretiyle bitsin.",
    "- BRAND dışındaki sorularda marka adı ve alan adı geçmesin.",
    "- Rakip adlarını soruya yazma.",
    "- Var olan sorularla aynı anlamı taşıyan soru yazma; çeşitlilik sağla.",
    "- Uydurma ürün adı, fiyat ya da iddia ekleme.",
    "- Her soru için 'reason' alanına bu sorunun neden ölçmeye değer olduğunu tek kısa cümleyle yaz.",
  ].join("\n");

  const user = [
    `İşletme: ${ctx.brand} (${ctx.siteUrl}). Marka yazımları: ${ctx.brandTerms.join(", ")}.`,
    `Pazar: ${ctx.country}${ctx.city ? `, öncelikli şehir ${ctx.city}` : ""}.`,
    "",
    "Sitedeki kategori ve hizmet sayfaları:",
    list(ctx.categories, 30),
    "",
    "Takip edilen anahtar kelimeler:",
    list(ctx.keywords, 40),
    "",
    "Search Console'da en çok gösterim alan sorgular:",
    list(ctx.gscQueries, 30),
    "",
    "Rakipler (soruya yazma, yalnız bağlam):",
    list(ctx.competitors, 10),
    "",
    "Listede zaten olan sorular (tekrarlama):",
    list(ctx.existing, 60),
    "",
    `İstenen: ${req.count} yeni soru. Niyet türleri ve tanımları:`,
    ...req.intents.map((i) => `- ${INTENT_GUIDE[i]}`),
    "Soruları seçilen niyetlere dengeli dağıt.",
    req.focus ? `Ek odak: ${req.focus}` : "",
  ]
    .filter((l) => l !== "")
    .join("\n");

  return { system, user };
}

/** OpenAI Structured Outputs (strict) şeması. */
export function generationSchema(intents: AiIntentName[]) {
  return {
    name: "prompt_candidates",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["prompts"],
      properties: {
        prompts: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["text", "intent", "reason"],
            properties: {
              text: { type: "string" },
              intent: { type: "string", enum: intents },
              reason: { type: "string" },
            },
          },
        },
      },
    },
  };
}

export type DraftCandidate = { text: string; normalized: string; intent: AiIntentName; reason: string | null; duplicate: boolean };

/**
 * Model çıktısını ayıklar: biçim dışı, sınır dışı ve seçilmemiş niyetteki satırlar atılır; aynı üretimdeki tekrarlar elenir;
 * listede zaten olan sorular "duplicate" işaretlenir (gösterilir ama eklenemez). En fazla `max` aday.
 */
export function parseCandidates(raw: unknown, opts: { intents: AiIntentName[]; existing: Set<string>; brandTerms: string[]; max: number }) {
  const out: DraftCandidate[] = [];
  let rejected = 0;
  const seen = new Set<string>();
  const items = raw && typeof raw === "object" && Array.isArray((raw as { prompts?: unknown }).prompts) ? (raw as { prompts: unknown[] }).prompts : [];
  const brands = opts.brandTerms.map((b) => normalizePrompt(b)).filter(Boolean);
  for (const it of items) {
    if (out.length >= opts.max) break;
    const o = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
    const text = typeof o.text === "string" ? o.text.replace(/\s+/g, " ").trim() : "";
    const intent = o.intent as AiIntentName;
    if (!text || text.length < PROMPT_MIN_CHARS || text.length > PROMPT_MAX_CHARS || !opts.intents.includes(intent)) {
      rejected++;
      continue;
    }
    const normalized = normalizePrompt(text);
    // Marka geçen ama BRAND olmayan soru, "kendiliğinden anılma" ölçümünü bozar: BRAND'e taşınır ya da atılır.
    const mentionsBrand = brands.some((b) => normalized.includes(b));
    const finalIntent: AiIntentName = mentionsBrand ? "BRAND" : intent;
    if (mentionsBrand && intent !== "BRAND" && !opts.intents.includes("BRAND")) {
      rejected++;
      continue;
    }
    if (seen.has(normalized)) {
      rejected++;
      continue;
    }
    seen.add(normalized);
    const reason = typeof o.reason === "string" && o.reason.trim() ? o.reason.trim().slice(0, 300) : null;
    out.push({ text, normalized, intent: finalIntent, reason, duplicate: opts.existing.has(normalized) });
  }
  return { candidates: out, rejected };
}

export type TokenPrices = { inputUsdPer1M: number; outputUsdPer1M: number };

export function estimateCostUsd(inputTokens: number, outputTokens: number, p: TokenPrices) {
  return Math.round(((inputTokens * p.inputUsdPer1M + outputTokens * p.outputUsdPer1M) / 1_000_000) * 1e6) / 1e6;
}

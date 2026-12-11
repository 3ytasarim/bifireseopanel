import { z } from "@/lib/zod";
import { FAMILIES, type FamilyId } from "@/lib/dataforseo/catalog";
import { locationsSchema, type LocationSettings } from "@/lib/serp/locations";

/**
 * Panelden değiştirilebilen ayarların şeması ve varsayılanları (saf modül: sunucu/worker/test ortak kullanır).
 * Veritabanındaki değer bozuksa veya alan eksikse varsayılan kullanılır; ayar okuma hiçbir zaman sistemi durdurmaz.
 */

const num = (min: number, max: number) =>
  z.coerce
    .number({ error: "Sayı girin." })
    .min(min, `En az ${min} olmalı.`)
    .max(max, `En fazla ${max} olmalı.`);

export const measurementSchema = z.object({
  /** Organik aramada ülke. DataForSEO location_code (Türkiye = 2792). */
  countryName: z.string().trim().min(2).max(80),
  locationCode: z.coerce.number().int().positive(),
  languageCode: z.string().trim().min(2).max(5),
  devices: z.array(z.enum(["mobile", "desktop"])).min(1, "En az bir cihaz seçin."),
  /** Harita aramaları için merkez nokta. */
  mapsLabel: z.string().trim().min(2).max(80),
  mapsLat: num(-90, 90),
  mapsLng: num(-180, 180),
  mapsZoom: z.coerce.number({ error: "Sayı girin." }).int("Tam sayı girin.").min(3, "En az 3 olmalı.").max(21, "En fazla 21 olmalı."),
});
export type MeasurementSettings = z.infer<typeof measurementSchema>;

/** Aylık DataForSEO bütçesi (USD). 0 = sınır yok. Aile tavanları genel tavandan bağımsız uygulanır. */
const familyIds = FAMILIES.map((f) => f.id) as [FamilyId, ...FamilyId[]];
export const budgetSchema = z.object({
  monthlyUsd: num(0, 10000),
  families: z.object(Object.fromEntries(familyIds.map((id) => [id, num(0, 10000).default(0)])) as unknown as Record<FamilyId, z.ZodDefault<ReturnType<typeof num>>>),
});
export type BudgetSettings = { monthlyUsd: number; families: Record<FamilyId, number> };

/** GA4'te dönüşüm sayılacak olay adları (ör. whatsapp_click, phone_click, form_submit). Boş = seçim yok. */
export const conversionsSchema = z.object({ events: z.array(z.string().trim().min(1).max(100)).max(20) });
export type ConversionSettings = z.infer<typeof conversionsSchema>;

export const balanceSchema = z
  .object({
    /** Bakiye bu değerin altına inince e-posta uyarısı. */
    warnBelowUsd: num(0, 1000),
    /** Bakiye bu değerin altına inince ücretli zamanlanmış işler duraklar. */
    pausePaidBelowUsd: num(0, 1000),
    /** Tek bir çalıştırmanın harcayabileceği en yüksek tutar. */
    maxCostPerRunUsd: num(0.01, 100),
  })
  .refine((v) => v.pausePaidBelowUsd <= v.warnBelowUsd, {
    path: ["pausePaidBelowUsd"],
    message: "Duraklatma eşiği uyarı eşiğinden büyük olamaz.",
  });
export type BalanceSettings = z.infer<typeof balanceSchema>;

const emailList = z
  .array(z.string().trim().toLowerCase().email("Geçerli bir e-posta adresi girin."))
  .max(10, "En fazla 10 alıcı girilebilir.");
const pathList = z
  .array(z.string().trim().regex(/^\/\S*$/,"Her satır / ile başlayan bir yol olmalı (ör. /iletisim)."))
  .min(1, "En az bir önemli sayfa girin.")
  .max(30, "En fazla 30 sayfa izlenebilir.");

export const alertsSchema = z.object({
  /** Uyarı e-postası alıcıları. Boşsa etkin yöneticilere gider. */
  recipients: emailList,
  /** Her gün kontrol edilen önemli sayfalar (yol). */
  importantPaths: pathList,
  /** Site haritasındaki URL sayısı bu oranda düşerse uyarı (%). */
  sitemapDropPercent: num(1, 90),
  /** SSL sertifikasının bitmesine bu kadar gün kala uyarı. */
  sslWarnDays: num(1, 60),
});
export type AlertSettings = z.infer<typeof alertsSchema>;

const modelName = z.string().trim().min(2, "Model adı girin.").max(60).regex(/^[a-z0-9][a-z0-9.\-]*$/i, "Yalnız harf, rakam, nokta ve tire.");

export const aiSchema = z.object({
  /** Ölçülen platformlar. */
  platforms: z.array(z.enum(["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"])).min(1, "En az bir platform seçin."),
  /** Platform başına DataForSEO model adı (sağlayıcı en güncel sürüme çözer). */
  chatgptModel: modelName,
  claudeModel: modelName,
  geminiModel: modelName,
  perplexityModel: modelName,
  /** Web aramasında ülke (ISO 3166-1 alfa-2) ve şehir. */
  countryIso: z.string().trim().length(2, "İki harfli ülke kodu girin (ör. TR).").transform((v) => v.toUpperCase()),
  city: z.string().trim().max(60).default(""),
  /** Markanın yanıtta aranacak yazımları (ör. Bifire, Bi Fire). Alan adı her zaman ayrıca aranır. */
  brandTerms: z.array(z.string().trim().min(2).max(40)).min(1, "En az bir marka yazımı girin.").max(10, "En fazla 10 yazım."),
  /** Aylık AI testi harcama tavanı (USD). Aşılacaksa test durur. */
  monthlyCapUsd: num(0.5, 500),
});
export type AiSettings = z.infer<typeof aiSchema>;

/** OpenAI ile soru adayı üretimi (Faz 4 Adım 0). Fiyatlar yalnız tahmin içindir; esas olan OpenAI faturasıdır. */
export const openaiSchema = z.object({
  model: z.string().trim().min(2, "Model adı girin.").max(60).regex(/^[a-zA-Z0-9._:-]+$/, "Model adında yalnız harf, rakam, nokta, tire."),
  inputUsdPer1M: num(0, 100),
  outputUsdPer1M: num(0, 400),
});
export type OpenAiSettings = z.infer<typeof openaiSchema>;

export const SETTING_DEFS = {
  measurement: {
    schema: measurementSchema,
    defaults: {
      countryName: "Türkiye",
      locationCode: 2792,
      languageCode: "tr",
      devices: ["mobile", "desktop"],
      mapsLabel: "İstanbul",
      mapsLat: 41.0082,
      mapsLng: 28.9784,
      mapsZoom: 11,
    } satisfies MeasurementSettings,
  },
  locations: {
    schema: locationsSchema,
    defaults: { list: [] } as LocationSettings,
  },
  conversions: {
    schema: conversionsSchema,
    defaults: { events: [] as string[] } satisfies ConversionSettings,
  },
  budget: {
    schema: budgetSchema,
    defaults: { monthlyUsd: 0, families: Object.fromEntries(FAMILIES.map((f) => [f.id, 0])) as Record<FamilyId, number> } satisfies BudgetSettings,
  },
  balance: {
    schema: balanceSchema,
    defaults: { warnBelowUsd: 10, pausePaidBelowUsd: 2, maxCostPerRunUsd: 3 } satisfies BalanceSettings,
  },
  ai: {
    schema: aiSchema,
    defaults: {
      platforms: ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"],
      chatgptModel: "gpt-4.1-mini",
      claudeModel: "claude-sonnet-4-5",
      geminiModel: "gemini-2.5-flash",
      perplexityModel: "sonar",
      countryIso: "TR",
      city: "Istanbul",
      brandTerms: ["Bifire", "Bi Fire", "Bifire Şömine"],
      monthlyCapUsd: 15,
    } satisfies AiSettings,
  },
  openai: {
    schema: openaiSchema,
    defaults: { model: "gpt-5-mini", inputUsdPer1M: 0.25, outputUsdPer1M: 2 } satisfies OpenAiSettings,
  },
  alerts: {
    schema: alertsSchema,
    defaults: {
      recipients: [],
      importantPaths: ["/", "/somine-modelleri", "/elektrikli-somineler", "/barbeku-modelleri", "/somine-rehberi", "/iletisim"],
      sitemapDropPercent: 10,
      sslWarnDays: 14,
    } satisfies AlertSettings,
  },
} as const;

export type SettingKey = keyof typeof SETTING_DEFS;
export type SettingValue<K extends SettingKey> = (typeof SETTING_DEFS)[K]["defaults"];

/** Saklanan değeri varsayılanlarla birleştirip doğrular; geçersizse varsayılana düşer. */
export function resolveSetting<K extends SettingKey>(key: K, stored: unknown): SettingValue<K> {
  const def = SETTING_DEFS[key];
  const merged = { ...def.defaults, ...(stored && typeof stored === "object" ? stored : {}) };
  const parsed = def.schema.safeParse(merged);
  return (parsed.success ? parsed.data : def.defaults) as SettingValue<K>;
}

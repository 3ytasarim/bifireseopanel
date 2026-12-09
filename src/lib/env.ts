import "server-only";
import { z } from "@/lib/zod";

/**
 * Sunucu ortam değişkenleri tek yerden, tipli ve doğrulanmış okunur.
 * Eksik/yanlış değerde açık bir hata ile durulur; sahte "bağlandı" davranışı yoktur.
 * API anahtarları burada DEĞİL, panelden girilip veritabanında şifreli tutulur (Secret tablosu).
 */
const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL tanımlı değil"),
  APP_URL: z.string().url(),
  APP_ENV: z.enum(["development", "staging", "production"]).default("development"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET en az 32 karakter olmalı"),
  DATA_ENCRYPTION_KEY: z.string().min(32, "DATA_ENCRYPTION_KEY en az 32 karakter olmalı"),
  /** Yöneticiler 2FA kurmadan panele giremez. Production'da varsayılan açık. */
  REQUIRE_ADMIN_MFA: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  SMTP_URL: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMTP_TLS_INSECURE: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  /** Yalnız geliştirme/test: DataForSEO yerine sahte sunucu. Production'da yok sayılır. */
  DATAFORSEO_API_URL: z.string().url().optional(),
  /** Yalnız production dışı: OpenAI yerine sahte sunucu (test). */
  OPENAI_API_URL: z.string().url().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  // `.env`'de boş bırakılan satır "tanımsız" sayılır (isteğe bağlı alanlar geçersiz olup uygulamayı düşürmesin).
  const defined = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = schema.safeParse(defined);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Ortam değişkenleri geçersiz: ${msg}`);
  }
  const e = parsed.data;
  if (e.APP_ENV === "production" && !e.APP_URL.startsWith("https://")) throw new Error("Production ortamında APP_URL https olmalı");
  cached = e;
  return e;
}

export const isProduction = () => env().APP_ENV === "production";

export function adminMfaRequired() {
  const e = env();
  return e.REQUIRE_ADMIN_MFA ?? e.APP_ENV === "production";
}

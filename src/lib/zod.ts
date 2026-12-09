import { z } from "zod";

/**
 * Tek zod giriş noktası: doğrulama hataları panelde Türkçe görünsün diye yerel ayar burada bir kez yapılır.
 * Alan özelinde daha anlaşılır mesaj gereken yerlerde şemada ayrıca mesaj verilir.
 */
z.config(z.locales.tr());

export { z };

/**
 * Dönüşüm göstergesi (saf). Yönetici GA4'te dönüşüm sayılacak olayları seçtiyse (Veri Kaynakları › Analytics)
 * yalnız onların organik sayısı "doğrulanmış dönüşüm" olur; seçim yoksa GA4 temel etkinlik toplamı
 * "doğrulanmamış" etiketiyle gösterilir. `verified` alanı olmayan eski raporlar eski etiketle açılır.
 */
export type VerifiedConversions = { events: string[]; count: number; prevCount: number } | null;

export type ConversionKpi = { label: string; value: number; prev: number; note: string | null };

export function conversionKpi(g: { keyEvents: number; prevKeyEvents: number; verified?: VerifiedConversions }): ConversionKpi {
  if (g.verified === undefined) return { label: "Dönüşüm", value: g.keyEvents, prev: g.prevKeyEvents, note: null };
  if (g.verified === null) return { label: "GA4 temel etkinlik", value: g.keyEvents, prev: g.prevKeyEvents, note: "Doğrulanmamış: dönüşüm olayları seçilmedi." };
  return { label: "Doğrulanmış dönüşüm", value: g.verified.count, prev: g.verified.prevCount, note: `Sayılan olaylar: ${g.verified.events.join(", ")}` };
}

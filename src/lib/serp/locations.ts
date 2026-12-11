import { z } from "@/lib/zod";

/**
 * Ek ölçüm konumları (saf modül). Ana konum ("" anahtarı) ölçüm ayarındaki ülke + harita merkezidir ve raporların tek
 * kaynağıdır; ek konumlar yalnız sıralama ekranlarında ayrı gösterilir.
 */

export const MAIN_LOCATION = "";
export const MAX_EXTRA_LOCATIONS = 8;
/**
 * Organik `location_coordinate` yarıçapı. DataForSEO belgesi 199,9–199999 aralığını verir; ilçe merkezini
 * hedeflemek için orta bir değer seçildi (sonuç ilçe merkezine göre kişiselleşir).
 */
export const ORGANIC_RADIUS = 5000;

export const locationSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,40}$/),
  label: z.string().trim().min(2, "Ad girin.").max(60),
  lat: z.coerce.number({ error: "Sayı girin." }).min(-90, "Enlem -90 ile 90 arasında olmalı.").max(90, "Enlem -90 ile 90 arasında olmalı."),
  lng: z.coerce.number({ error: "Sayı girin." }).min(-180, "Boylam -180 ile 180 arasında olmalı.").max(180, "Boylam -180 ile 180 arasında olmalı."),
  zoom: z.coerce.number({ error: "Sayı girin." }).int("Tam sayı girin.").min(3, "En az 3.").max(21, "En fazla 21."),
  organic: z.boolean(),
  maps: z.boolean(),
  active: z.boolean(),
});
export type ExtraLocation = z.infer<typeof locationSchema>;

export const locationsSchema = z.object({
  list: z.array(locationSchema).max(MAX_EXTRA_LOCATIONS, `En fazla ${MAX_EXTRA_LOCATIONS} ek konum.`),
});
export type LocationSettings = z.infer<typeof locationsSchema>;

/** Hazır öneriler (ilçe/il merkezi, yaklaşık). */
export const LOCATION_PRESETS: { label: string; lat: number; lng: number; zoom: number }[] = [
  { label: "İstanbul", lat: 41.0082, lng: 28.9784, zoom: 11 },
  { label: "Tuzla", lat: 40.8162, lng: 29.3006, zoom: 13 },
  { label: "Pendik", lat: 40.8775, lng: 29.2336, zoom: 13 },
  { label: "Kartal", lat: 40.8889, lng: 29.1856, zoom: 13 },
  { label: "Gebze", lat: 40.8027, lng: 29.4307, zoom: 13 },
  { label: "Sarıyer", lat: 41.1669, lng: 29.0503, zoom: 13 },
];

const TR_ASCII: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

/** "Sarıyer" → "sariyer". Çakışırsa sona sayı eklenir. */
export function locationKey(label: string, taken: Iterable<string> = []) {
  const base =
    label
      .toLocaleLowerCase("tr-TR")
      .replace(/[çğıöşüâîû]/g, (c) => TR_ASCII[c] ?? c)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "konum";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

const coord = (n: number) => n.toFixed(7).replace(/0+$/, "").replace(/\.$/, "");

/** Organik: "enlem,boylam,yarıçap". */
export const organicCoordinate = (lat: number, lng: number) => `${coord(lat)},${coord(lng)},${ORGANIC_RADIUS}`;

/** Ölçülecek ek konumlar (aktif ve en az bir türü açık olanlar). */
export const activeExtras = (s: LocationSettings) => s.list.filter((l) => l.active && (l.organic || l.maps));

/** Ekranda konum adı. */
export function locationLabel(key: string, s: LocationSettings, mainLabel = "Ana konum") {
  if (key === MAIN_LOCATION) return mainLabel;
  return s.list.find((l) => l.key === key)?.label ?? key;
}

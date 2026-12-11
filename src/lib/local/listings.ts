import type { ListingPlatform, ListingStatus } from "@prisma/client";
import type { Tone } from "@/components/ui/primitives";
import { z } from "@/lib/zod";

/** Google dışı işletme kayıtları (elle takip; API yok). Saf modül. */

export const LISTING_PLATFORM_LABEL: Record<ListingPlatform, string> = {
  APPLE_MAPS: "Apple Haritalar (Business Connect)",
  BING_PLACES: "Bing Places",
  YANDEX: "Yandex Business",
  FOURSQUARE: "Foursquare",
  YELP: "Yelp",
  FACEBOOK: "Facebook sayfası",
  OTHER: "Diğer",
};
export const LISTING_PLATFORMS = Object.keys(LISTING_PLATFORM_LABEL) as ListingPlatform[];

export const LISTING_STATUS_VIEW: Record<ListingStatus, { label: string; tone: Tone }> = {
  NOT_CHECKED: { label: "Kontrol edilmedi", tone: "neutral" },
  MISSING: { label: "Kayıt yok", tone: "danger" },
  PENDING: { label: "Onay bekliyor", tone: "info" },
  LIVE: { label: "Yayında", tone: "success" },
  NEEDS_FIX: { label: "Düzeltilmeli", tone: "warning" },
};
export const LISTING_STATUSES = Object.keys(LISTING_STATUS_VIEW) as ListingStatus[];

/** Kontrol tarihi bu kadar günden eskiyse "yeniden bakılmalı". */
export const LISTING_STALE_DAYS = 90;

export const listingSchema = z.object({
  platform: z.enum(LISTING_PLATFORMS as [ListingPlatform, ...ListingPlatform[]], { error: "Platform seçin." }),
  name: z.string().trim().min(2, "Kayıttaki işletme adını girin.").max(120),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || /^https?:\/\/\S+$/i.test(v), "http(s):// ile başlayan bir bağlantı girin.")
    .transform((v) => v || null),
  status: z.enum(LISTING_STATUSES as [ListingStatus, ...ListingStatus[]]),
  napMatch: z.enum(["", "yes", "no"]).transform((v) => (v === "" ? null : v === "yes")),
  checkedOn: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Tarih seçin.")
    .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null)),
  note: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => v || null),
});
export type ListingInput = z.infer<typeof listingSchema>;

/** Kontrol tarihi eski mi (ya da hiç yok). */
export function listingStale(checkedOn: Date | null, now = new Date()) {
  return !checkedOn || now.getTime() - checkedOn.getTime() > LISTING_STALE_DAYS * 86_400_000;
}

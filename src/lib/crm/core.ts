/**
 * CRM talep özeti — saf yardımcılar (DB yok, birim testli).
 * Panel yalnız SAYI tutar: gün × kaynak × form türü × sayfa yolu. Teklif, aşama, tutar ya da kişi bilgisi yoktur.
 */

/** Her gün yeniden yazılan pencere (CRM'de sonradan "mükerrer/elenen" işaretlenenler de düzelsin). */
export const CRM_WINDOW_DAYS = 35;

export const SOURCE_LABEL: Record<string, string> = {
  WEBSITE_CONTACT: "Site · iletişim formu",
  WEBSITE_QUOTE: "Site · teklif formu",
  WEBSITE_SHOWROOM: "Site · showroom randevusu",
  WEBSITE_DESIGN: "Site · tasarım talebi",
  INSTAGRAM_LEAD_AD: "Instagram reklam formu",
  FACEBOOK_LEAD_AD: "Facebook reklam formu",
  WHATSAPP: "WhatsApp",
  INSTAGRAM_DM: "Instagram mesajı",
  PHONE: "Telefon",
  SHOWROOM: "Showroom ziyareti",
  REFERRAL: "Tavsiye",
  MANUAL: "Elle girilen",
  OTHER: "Diğer",
};

export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s;

/** SEO'nun doğrudan etkilediği talepler: sitedeki formlardan gelenler. */
export const isWebsiteSource = (s: string) => s.startsWith("WEBSITE_");

/** İstanbul günü (UTC+3, yaz saati yok) — YYYY-MM-DD. */
export function istanbulDay(d: Date) {
  return new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** CRM'den istenecek aralık: bugün dahil son `days` gün (İstanbul). */
export function crmRange(now: Date, days = CRM_WINDOW_DAYS) {
  const to = istanbulDay(now);
  const from = istanbulDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  return { from, to };
}

/** Panelde sayfa ile eşleştirmek için yol sadeleştirme (Page.path ile aynı biçim: sondaki "/" yok, kök "/"). */
export function normalizePath(p: string) {
  const s = p.trim().split(/[?#]/)[0];
  if (!s.startsWith("/")) return "";
  return s.length > 1 ? s.replace(/\/+$/, "") || "/" : s;
}

export type CrmRow = { day: string; source: string; formType: string; path: string; count: number };

/** Aynı anahtara düşen satırları toplar (yol sadeleşince çakışabilir), sıfırları atar. */
export function mergeRows(rows: CrmRow[]): CrmRow[] {
  const map = new Map<string, CrmRow>();
  for (const r of rows) {
    if (!r.count) continue;
    const row = { ...r, formType: r.formType.trim().toLowerCase(), path: normalizePath(r.path) };
    const k = `${row.day}|${row.source}|${row.formType}|${row.path}`;
    const prev = map.get(k);
    if (prev) prev.count += row.count;
    else map.set(k, row);
  }
  return [...map.values()];
}

/** Kaynak bazında toplam (çoktan aza). */
export function bySource(rows: { source: string; count: number }[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.source, (m.get(r.source) ?? 0) + r.count);
  return [...m.entries()].map(([source, count]) => ({ source, label: sourceLabel(source), website: isWebsiteSource(source), count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "tr"));
}

/** CRM kök adresi: https zorunlu; yalnız geliştirmede localhost üzerinden http'ye izin verilir. Geçersizse null. */
export function crmOrigin(raw: string | null | undefined, appEnv: string): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(local && u.protocol === "http:" && appEnv !== "production")) return null;
  return u.origin;
}

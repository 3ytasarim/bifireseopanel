const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Küçük harf + boşluk temizliği. Türkçe klavyedeki "ı"/"İ" e-posta adreslerinde "i" sayılır. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const e = raw.trim().replace(/[İı]/g, "i").toLocaleLowerCase("en-US");
  return EMAIL_RE.test(e) ? e : null;
}

import type { Severity } from "@prisma/client";
import type { DayRange, Totals } from "./weekly";

/** Rapor çıktıları (e-posta, PDF, panel) için ortak Türkçe biçimlendirme. Saf modül. */

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export function fmtDay(s: string, withYear = true) {
  const [y, m, d] = s.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
}

export function fmtRange(r: DayRange) {
  const sameYear = r.start.slice(0, 4) === r.end.slice(0, 4);
  return `${fmtDay(r.start, !sameYear)} – ${fmtDay(r.end)}`;
}

export function fmtStamp(iso: string) {
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export const fmtInt = (v: number) => Math.round(v).toLocaleString("tr-TR");
export const fmtPct = (v: number | null, digits = 1) => (v === null ? "—" : `%${(v * 100).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`);
export const fmtPos = (v: number | null) => (v === null ? "—" : v.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** Yüzde değişim metni ve yönü. Önceki 0 ise yüzde verilmez. */
export function change(cur: number, prev: number): { text: string; dir: "up" | "down" | "flat" } {
  if (!prev) return cur ? { text: "yeni", dir: "up" } : { text: "—", dir: "flat" };
  const r = (cur - prev) / prev;
  const n = Math.round(r * 100);
  if (n === 0) return { text: "%0", dir: "flat" };
  return { text: `${n > 0 ? "+" : "−"}%${Math.abs(n)}`, dir: n > 0 ? "up" : "down" };
}

/** Konumda küçük sayı iyidir: fark puan olarak, iyileşme "up". */
export function positionChange(cur: number | null, prev: number | null): { text: string; dir: "up" | "down" | "flat" } {
  if (cur === null || prev === null) return { text: "—", dir: "flat" };
  const d = Math.round((prev - cur) * 10) / 10;
  if (d === 0) return { text: "değişmedi", dir: "flat" };
  return { text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d).toLocaleString("tr-TR")} sıra`, dir: d > 0 ? "up" : "down" };
}

export function ctrChange(cur: Totals, prev: Totals): { text: string; dir: "up" | "down" | "flat" } {
  if (cur.ctr === null || prev.ctr === null) return { text: "—", dir: "flat" };
  const d = Math.round((cur.ctr - prev.ctr) * 1000) / 10;
  if (d === 0) return { text: "değişmedi", dir: "flat" };
  return { text: `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("tr-TR")} puan`, dir: d > 0 ? "up" : "down" };
}

export const SEVERITY_TEXT: Record<Severity, string> = { CRITICAL: "Kritik", HIGH: "Yüksek", MEDIUM: "Orta", LOW: "Düşük" };
export const STRATEGY_TEXT: Record<string, string> = { mobile: "Mobil", desktop: "Masaüstü" };
export const FIELD_TEXT: Record<string, string> = { FAST: "Hızlı", AVERAGE: "Orta", SLOW: "Yavaş" };

/** Bölüm kutusu metni: "bağlı değil", "veri yok" ve "API hatası" ayrı yazılır. */
export function unavailableText(u: { state: "not_connected" | "no_data" | "error"; note?: string }, what: string, notConnected = `${what} henüz bağlanmadı.`, noData = `${what} verisi yok.`) {
  if (u.state === "not_connected") return notConnected;
  const head = u.state === "error" ? `${what} verisi alınamadı: son istek hata verdi (API Control Center › Kayıtlar).` : noData;
  return `${head} ${u.note ?? ""}`.trim();
}

export const signed = (v: number) => (v > 0 ? `+${fmtInt(v)}` : v < 0 ? `−${fmtInt(-v)}` : "0");

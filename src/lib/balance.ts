/**
 * Bakiye modeli (saf fonksiyonlar). Aylık tavan yok: yüklenen bakiye bitene kadar kullanılır.
 *  - Kalan tahmini süre = bakiye ÷ son 30 günün ortalama günlük harcaması.
 *  - Bakiye uyarı eşiğinin altındaysa uyarı; duraklatma eşiğinin altındaysa ücretli zamanlanmış işler çalışmaz.
 */

export type BalanceState = "unknown" | "ok" | "warn" | "paused";

export function balanceState(balanceUsd: number | null, warnBelowUsd: number, pausePaidBelowUsd: number): BalanceState {
  if (balanceUsd === null || !Number.isFinite(balanceUsd)) return "unknown";
  if (balanceUsd < pausePaidBelowUsd) return "paused";
  if (balanceUsd < warnBelowUsd) return "warn";
  return "ok";
}

/** Ücretli iş çalışabilir mi? Bakiye bilinmiyorsa (sağlayıcı henüz bağlı değil) çalışmaz. */
export function paidAllowed(balanceUsd: number | null, pausePaidBelowUsd: number): boolean {
  return balanceUsd !== null && Number.isFinite(balanceUsd) && balanceUsd >= pausePaidBelowUsd;
}

/**
 * Kalan gün tahmini. Son 30 günde harcama yoksa veya izleme 7 günden kısaysa güvenilir tahmin yoktur (null).
 * `trackedDays`: harcama kaydının başladığı günden bu yana geçen gün (en fazla 30 alınır).
 */
export function runwayDays(balanceUsd: number | null, spentLast30Usd: number, trackedDays: number): number | null {
  if (balanceUsd === null || balanceUsd <= 0) return balanceUsd === null ? null : 0;
  const days = Math.min(30, trackedDays);
  if (days < 7 || spentLast30Usd <= 0) return null;
  const perDay = spentLast30Usd / days;
  return Math.floor(balanceUsd / perDay);
}

/** Tahmini maliyet tek çalıştırma üst sınırını aşıyor mu? */
export function exceedsRunCap(estimatedUsd: number, maxCostPerRunUsd: number) {
  return estimatedUsd > maxCostPerRunUsd;
}

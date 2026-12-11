import { createHash } from "node:crypto";
import type { FamilyId } from "@/lib/dataforseo/catalog";

/**
 * Aylık bütçe modeli (saf). Bakiye korumasının (lib/balance.ts) üstüne eklenir; ikisi birlikte uygulanır.
 *  - Genel aylık tavan + aile bazında tavan; 0 = sınır yok.
 *  - Taahhüt = bu ay gerçekleşen harcama + açık rezervasyonların kalan kısmı. Yeni ücretli iş tahmini taahhüde eklenince
 *    tavanı aşıyorsa reddedilir (iş "atlandı", elle başlatmada hata mesajı).
 *  - Uyarı eşikleri gerçekleşen harcamaya göre (%70 / %80 / %90 / %100).
 */

export const BUDGET_THRESHOLDS = [70, 80, 90, 100] as const;
export type Threshold = (typeof BUDGET_THRESHOLDS)[number];

/** Aynı sorgunun zamanlanmış işte yeniden ödenmemesi için tazelik süresi (gün). */
export const FRESHNESS_DAYS: Partial<Record<FamilyId, number>> = {
  serp: 6,
  backlinks: 6,
  business_data: 6,
  reviews: 6,
  labs: 25,
  keywords_data: 25,
  ai_optimization: 6,
  content_analysis: 25,
};

export type Commitment = { spentUsd: number; reservedUsd: number };
export type BudgetLimits = { monthlyUsd: number; familyUsd: number };

export type BudgetDecision = { ok: true } | { ok: false; reason: string; scope: "monthly" | "family" };

const money = (v: number) => `${v.toFixed(2)} USD`;

export function budgetDecision(estimatedUsd: number, all: Commitment, family: Commitment, limits: BudgetLimits, familyLabel: string): BudgetDecision {
  const after = (c: Commitment) => c.spentUsd + c.reservedUsd + Math.max(0, estimatedUsd);
  if (limits.familyUsd > 0 && after(family) > limits.familyUsd + 1e-9) {
    return {
      ok: false,
      scope: "family",
      reason: `${familyLabel} aylık bütçesi yetmiyor: bu ay ${money(family.spentUsd)} harcandı, ${money(family.reservedUsd)} süren işlere ayrıldı; bu iş ~${money(estimatedUsd)}. Tavan ${money(limits.familyUsd)} (API Control Center › Bütçe).`,
    };
  }
  if (limits.monthlyUsd > 0 && after(all) > limits.monthlyUsd + 1e-9) {
    return {
      ok: false,
      scope: "monthly",
      reason: `Aylık DataForSEO bütçesi yetmiyor: bu ay ${money(all.spentUsd)} harcandı, ${money(all.reservedUsd)} süren işlere ayrıldı; bu iş ~${money(estimatedUsd)}. Tavan ${money(limits.monthlyUsd)} (API Control Center › Bütçe).`,
    };
  }
  return { ok: true };
}

/** Gerçekleşen harcamanın geçtiği eşikler (tavan 0 ise hiçbiri). */
export function crossedThresholds(spentUsd: number, limitUsd: number): Threshold[] {
  if (!(limitUsd > 0)) return [];
  const pct = (spentUsd / limitUsd) * 100;
  return BUDGET_THRESHOLDS.filter((t) => pct >= t);
}

export function usedPercent(spentUsd: number, limitUsd: number): number | null {
  return limitUsd > 0 ? Math.round((spentUsd / limitUsd) * 1000) / 10 : null;
}

/** Açık rezervasyonun kalan kısmı: tahmin − çalıştırmanın şimdiye kadarki gerçek harcaması (en az 0). */
export function remainingReserved(estimatedUsd: number, actualSoFarUsd: number) {
  return Math.max(0, estimatedUsd - actualSoFarUsd);
}

/** Sorgu parmak izi: aynı aile + tür + girdiler → aynı değer (girdi sırası önemsiz). */
export function fingerprint(family: FamilyId, kind: string, inputs: Record<string, unknown>): string {
  const norm = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(norm).map((x) => JSON.stringify(x)).sort()
      : v && typeof v === "object"
        ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]))
        : v;
  return createHash("sha256").update(JSON.stringify({ family, kind, inputs: norm(inputs) })).digest("hex").slice(0, 32);
}

/** İstanbul takvim ayı anahtarı (UTC+3): "2026-12". */
export function monthKey(now = new Date()) {
  const l = new Date(now.getTime() + 3 * 3600_000);
  return `${l.getUTCFullYear()}-${String(l.getUTCMonth() + 1).padStart(2, "0")}`;
}

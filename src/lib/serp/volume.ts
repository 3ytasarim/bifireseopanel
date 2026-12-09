import type { VolumeRow } from "@/lib/providers/dataforseo-serp";
import { normalizeKeyword } from "./core";

/** Arama hacmi yanıtı dönüşümleri (saf). */

const MAX_WORDS = 10;
const MAX_CHARS = 80;

/** Google Ads'in kabul ettiği kelime: en fazla 80 karakter ve 10 kelime. */
export function volumeEligible(text: string) {
  return text.length <= MAX_CHARS && text.trim().split(/\s+/).length <= MAX_WORDS;
}

/** Yanıt satırlarını kelime × ay kayıtlarına çevirir (saf). Ay = ayın ilk günü (UTC). */
export function volumeRecords(rows: VolumeRow[], byNormalized: Map<string, string>) {
  const out: { keywordId: string; month: Date; volume: number | null; cpcUsd: number | null; competition: string | null }[] = [];
  for (const r of rows) {
    const keywordId = byNormalized.get(normalizeKeyword(r.keyword));
    if (!keywordId) continue;
    const months = r.monthly_searches ?? [];
    for (const m of months) out.push({ keywordId, month: new Date(Date.UTC(m.year, m.month - 1, 1)), volume: m.search_volume ?? null, cpcUsd: null, competition: null });
    // En yeni aya CPC ve rekabet de yazılır.
    const latest = [...months].sort((a, b) => b.year - a.year || b.month - a.month)[0];
    if (latest) {
      const rec = out.find((o) => o.keywordId === keywordId && o.month.getTime() === Date.UTC(latest.year, latest.month - 1, 1));
      if (rec) Object.assign(rec, { cpcUsd: r.cpc ?? null, competition: r.competition ?? null });
    }
  }
  return out;
}


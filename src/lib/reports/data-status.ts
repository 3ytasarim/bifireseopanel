import type { Cell, DocSection } from "./doc";
import { fmtDay, fmtInt } from "./format";

/**
 * Rapor dönemindeki veri kaynaklarının durumu (Faz 5 Adım 6). "Veri yok", "sıfır" ve "API hatası" ayrı gösterilir.
 * Saf modül; sayılar `services/report-data-status.ts` içinde toplanır.
 */

export type SourceState = "not_connected" | "no_data" | "error" | "zero" | "ok";

export const SOURCE_STATE_TEXT: Record<SourceState, string> = {
  not_connected: "Bağlı değil",
  no_data: "Veri yok",
  error: "API hatası",
  zero: "Sıfır",
  ok: "Veri var",
};

export type SourceStatus = {
  source: string;
  state: SourceState;
  /** Dönemdeki veri satırı (gün, ölçüm, çalıştırma…). */
  rows: number;
  /** En son verinin günü (YYYY-MM-DD); hiç yoksa null. */
  lastDay: string | null;
  /** Dönemde başarısız biten iş sayısı (veri gelmiş olsa da). */
  failures: number;
};

export type SourceInput = {
  source: string;
  configured: boolean;
  rows: number;
  /** Sıfır ayrımı yapılabilen kaynaklarda dönemin toplamı (tıklama + gösterim gibi); yapılamıyorsa null. */
  total: number | null;
  lastDay: string | null;
  failures: number;
  successes: number;
  /** Entegrasyon şu anda hata durumunda mı. */
  integrationError: boolean;
};

/**
 * Durum sırası: bağlı değil → veri varsa (sıfır / veri var) → veri yoksa hata mı, yok mu.
 * Veri yokken başarısız iş ya da hata durumundaki entegrasyon varsa ve başarılı iş yoksa "API hatası".
 */
export function classifySource(i: SourceInput): SourceStatus {
  const base = { source: i.source, rows: i.rows, lastDay: i.lastDay, failures: i.failures };
  if (!i.configured && !i.rows) return { ...base, state: "not_connected" };
  if (i.rows) return { ...base, state: i.total === 0 ? "zero" : "ok" };
  if ((i.failures > 0 || i.integrationError) && i.successes === 0) return { ...base, state: "error" };
  return { ...base, state: "no_data" };
}

export function dataStatusSection(rows: SourceStatus[] | undefined): DocSection | null {
  if (!rows?.length) return null;
  return {
    title: "Veri kaynakları",
    note: "Bağlı değil: anahtar girilmedi. Veri yok: bağlı, bu dönemde veri gelmedi. API hatası: bu dönemde istek başarısız oldu; ayrıntı API Control Center › Kayıtlar'da. Sıfır: veri geldi, değer 0.",
    blocks: [
      {
        kind: "table",
        head: ["Kaynak", "Durum", "Kayıt", "Son veri", "Başarısız deneme"],
        widths: [30, 20, 14, 18, 18],
        align: ["left", "left", "right", "left", "right"],
        rows: rows.map((r): Cell[] => [
          r.source,
          { text: SOURCE_STATE_TEXT[r.state], bold: r.state === "error", muted: r.state === "not_connected", dir: r.state === "error" ? "down" : undefined },
          fmtInt(r.rows),
          r.lastDay ? fmtDay(r.lastDay) : { text: "—", muted: true },
          r.failures ? { text: fmtInt(r.failures), dir: "down" } : "0",
        ]),
      },
    ],
  };
}

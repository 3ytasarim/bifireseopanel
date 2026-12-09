import type { Cell, DocSection } from "./doc";
import { fmtDay, fmtInt, signed } from "./format";

/**
 * Haftalık (v4), aylık (v3) ve genel analize eklenen Faz 4 bölümü: Google işletme profilleri ve yorumlar (saf modül).
 * Alan raporda isteğe bağlıdır; eski sürümlerde yoktur ve bölüm çizilmez.
 */

export type LocalProfiles =
  | {
      state: "ok";
      at: string | null;
      /** Bifire profili bağlı mı (yoksa yorum satırları gösterilmez). */
      ownTracked: boolean;
      rows: { name: string; own: boolean; rating: number | null; votes: number | null; ratingDelta: number | null; votesDelta: number | null }[];
      newReviews: number;
      newLow: number;
      newUnanswered: number;
    }
  | { state: "none"; note: string };

const rating = (v: number | null) => (v == null ? "—" : v.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const ratingDelta = (v: number | null) => (v == null || v === 0 ? "—" : `${v > 0 ? "+" : "−"}${Math.abs(v).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`);

/** `period`: "Bu hafta" / "Bu ay" — yorum sayılarının dönemi. */
export function localProfilesSection(l: LocalProfiles | undefined, period = "Bu hafta"): DocSection | null {
  if (!l) return null;
  const title = "İşletme profili ve yorumlar";
  if (l.state !== "ok") return { title, blocks: [{ kind: "box", text: l.note }] };
  const own = l.rows.find((r) => r.own);
  const comps = l.rows.filter((r) => !r.own && r.rating != null);
  const avg = comps.length ? comps.reduce((a, r) => a + (r.rating ?? 0), 0) / comps.length : null;
  return {
    title,
    note: `${l.at ? `Son ölçüm ${fmtDay(l.at.slice(0, 10))} · ` : ""}Google işletme profilleri (DataForSEO). Fark, dönem başındaki ölçüme göredir.`,
    blocks: [
      ...(l.ownTracked && own
        ? [
            {
              kind: "kpis" as const,
              items: [
                { label: "Bifire puanı", value: rating(own.rating), sub: avg != null ? `rakip ort. ${rating(Math.round(avg * 10) / 10)}` : undefined },
                { label: "Toplam yorum", value: own.votes == null ? "—" : fmtInt(own.votes), ...(own.votesDelta != null ? { delta: { text: signed(own.votesDelta), dir: own.votesDelta > 0 ? ("up" as const) : own.votesDelta < 0 ? ("down" as const) : ("flat" as const) } } : {}) },
                { label: `${period} yeni yorum`, value: fmtInt(l.newReviews), sub: l.newLow ? `${l.newLow} tanesi 1–2 yıldız` : "düşük puan yok" },
                { label: "Yanıtlanmamış", value: fmtInt(l.newUnanswered), sub: period.toLowerCase() },
              ],
            },
          ]
        : [{ kind: "text" as const, text: "Bifire'nin Google işletme profili henüz bağlı değil; yalnız rakipler izleniyor.", muted: true }]),
      {
        kind: "table" as const,
        head: ["İşletme", "Puan", "Fark", "Yorum", "Fark"],
        widths: [40, 15, 15, 15, 15],
        align: ["left" as const, "right" as const, "right" as const, "right" as const, "right" as const],
        rows: l.rows.map((r): Cell[] => [r.own ? `${r.name} (biz)` : r.name, rating(r.rating), ratingDelta(r.ratingDelta), r.votes == null ? "—" : fmtInt(r.votes), r.votesDelta == null ? "—" : signed(r.votesDelta)]),
        empty: "İzlenen profil yok.",
      },
    ],
  };
}

import { fmtUsd } from "@/lib/format";
import type { DocSection, Cell } from "./doc";
import { fmtDay, fmtInt, fmtStamp } from "./format";
import { MOVE_TEXT, posText, type Overtake, type RankMove } from "./rankings";
import type { BalanceLine, RankingsBlock, TaskSummary } from "./weekly";

/**
 * Haftalık (v2+) ve aylık raporun ortak bölümleri (saf). Rakam yoksa uydurulmaz; bölüm "ölçüm yok" kutusu gösterir.
 */

const PRIORITY_TEXT = { HIGH: "Yüksek", MEDIUM: "Orta", LOW: "Düşük" } as const;

const moveDir = (k: RankMove["kind"]) => (k === "enter10" || k === "up" ? "up" : "down");

export function movesTable(moves: RankMove[], title = "Önemli hareketler", empty = "İlk 10'a giren/çıkan ya da 5 sıradan fazla oynayan kelime yok."): DocSection["blocks"][number] {
  return {
    kind: "table",
    title,
    head: ["Kelime", "Önce", "Şimdi", "Durum"],
    widths: [46, 12, 12, 30],
    align: ["left", "right", "right", "left"],
    rows: moves.map((m): Cell[] => [m.keyword, posText(m.prev), { text: posText(m.cur), bold: true }, { text: MOVE_TEXT[m.kind], dir: moveDir(m.kind) }]),
    empty,
  };
}

export function overtakesTable(xs: Overtake[]): DocSection["blocks"][number] {
  return {
    kind: "table",
    title: "Bifire'nin önüne geçen rakipler",
    head: ["Kelime", "Rakip", "Rakip sırası", "Bifire"],
    widths: [40, 28, 16, 16],
    align: ["left", "left", "right", "right"],
    rows: xs.map((o): Cell[] => [o.keyword, o.competitor, { text: String(o.competitorPos), dir: "down" }, posText(o.selfPos)]),
    empty: "Bu ölçümde önümüze yeni geçen rakip yok.",
  };
}

const delta = (cur: number, prev: number) => {
  const d = cur - prev;
  return { text: d === 0 ? "değişmedi" : `${d > 0 ? "+" : "−"}${Math.abs(d)}`, dir: (d > 0 ? "up" : d < 0 ? "down" : "flat") as "up" | "down" | "flat" };
};

export function rankingsSection(r: RankingsBlock | undefined, title = "Anahtar kelime sıralamaları"): DocSection | null {
  if (!r) return null;
  if (r.state === "not_measured") return { title, blocks: [{ kind: "box", text: r.note }] };
  return {
    title,
    note: `Son ölçüm ${fmtStamp(r.lastAt)} · Türkiye geneli organik sonuç, mobil ve masaüstünün iyisi · 100+ = ilk 100'de yok.`,
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "İlk 3", value: fmtInt(r.top3), delta: r.compared ? delta(r.top3, r.prevTop3) : undefined, sub: `${fmtInt(r.measured)} kelime ölçüldü` },
          { label: "İlk 10", value: fmtInt(r.top10), delta: r.compared ? delta(r.top10, r.prevTop10) : undefined, sub: r.compared ? `${fmtInt(r.compared)} kelimede önceki ölçümle` : "önceki ölçüm yok" },
        ],
      },
      movesTable(r.moves),
      overtakesTable(r.overtakes),
    ],
  };
}

export function tasksSection(t: TaskSummary | undefined, periodWord = "Bu hafta"): DocSection | null {
  if (!t) return null;
  return {
    title: "Görevler",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: `${periodWord} açılan`, value: fmtInt(t.opened) },
          { label: `${periodWord} doğrulanan`, value: fmtInt(t.verified), sub: `${fmtInt(t.applied)} uygulandı · ${fmtInt(t.dismissed)} vazgeçildi` },
          { label: "Açık", value: fmtInt(t.open), sub: `${fmtInt(t.awaiting)} doğrulama bekliyor` },
          { label: "Geciken", value: fmtInt(t.overdueTotal), delta: t.overdueTotal ? { text: "bitiş tarihi geçti", dir: "down" } : undefined },
        ],
      },
      {
        kind: "table",
        title: t.overdueTotal > t.overdue.length ? `Geciken görevler (ilk ${t.overdue.length} / ${t.overdueTotal})` : "Geciken görevler",
        head: ["Görev", "Bitiş", "Öncelik"],
        widths: [62, 20, 18],
        rows: t.overdue.map((o): Cell[] => [o.title, { text: fmtDay(o.dueDate), dir: "down" }, PRIORITY_TEXT[o.priority]]),
        empty: "Bitiş tarihi geçmiş açık görev yok.",
      },
    ],
  };
}

export function balanceSection(b: BalanceLine | null | undefined, periodWord = "Bu hafta"): DocSection | null {
  if (b === undefined) return null;
  if (b === null) return { title: "DataForSEO bakiyesi", blocks: [{ kind: "box", text: "Henüz ücretli ölçüm yapılmadı." }] };
  return {
    title: "DataForSEO bakiyesi",
    note: b.takenAt ? `Bakiye ${fmtStamp(b.takenAt)} tarihinde okundu.` : undefined,
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: `${periodWord} harcanan`, value: fmtUsd(b.spent) },
          { label: "Güncel bakiye", value: b.balance === null ? "—" : fmtUsd(b.balance), sub: b.runwayDays === null ? "kalan süre hesaplanamadı" : `yaklaşık ${fmtInt(b.runwayDays)} gün yeter` },
        ],
      },
    ],
  };
}

export const present = (xs: (DocSection | null)[]) => xs.filter((x): x is DocSection => x !== null);

import type { ReportAction } from "./weekly";

/**
 * Rapor bölümlerinin çıktıdan bağımsız tarifi (saf). Aynı bölüm hem e-posta/panel HTML'ine hem PDF'e çizilir.
 * Metinler düz yazıdır; HTML çizici kaçışlar.
 */

export type Dir = "up" | "down" | "flat";
export type Cell = string | { text: string; dir?: Dir; bold?: boolean; muted?: boolean };

export type Block =
  | { kind: "kpis"; items: { label: string; value: string; delta?: { text: string; dir: Dir }; sub?: string }[] }
  | { kind: "table"; title?: string; head: string[]; widths: number[]; align?: ("left" | "right")[]; rows: Cell[][]; empty?: string }
  | { kind: "text"; text: string; muted?: boolean }
  | { kind: "box"; text: string }
  | { kind: "actions"; items: ReportAction[]; empty: string };

export type DocSection = { title: string; note?: string; blocks: Block[] };

export const cellText = (c: Cell) => (typeof c === "string" ? c : c.text);

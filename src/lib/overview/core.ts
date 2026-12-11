import type { TaskPriority } from "@prisma/client";

/** Genel Bakış kartlarının saf kuralları. */

export const RANK_MOVE_MIN = 5;
export const RANK_CHANGES_MAX = 8;
export const PRIORITY_TASKS_MAX = 5;

type CellLite = { position: number | null; prev: number | null; hasPrev: boolean };
type RowLite = { id: string; text: string; cells: Partial<Record<"ORGANIC:MOBILE" | "ORGANIC:DESKTOP", CellLite>> };

export type RankChange = { id: string; text: string; device: "Mobil" | "Masaüstü"; prev: number | null; cur: number | null; reason: string; up: boolean; score: number };

const SLOT_LABEL = { "ORGANIC:MOBILE": "Mobil", "ORGANIC:DESKTOP": "Masaüstü" } as const;

/** Sınır geçişi: ilk 3 ve ilk 10'a giriş/çıkış. */
function boundary(prev: number | null, cur: number | null): string | null {
  const inTop = (p: number | null, n: number) => p != null && p <= n;
  if (!inTop(prev, 3) && inTop(cur, 3)) return "İlk 3'e girdi";
  if (inTop(prev, 3) && !inTop(cur, 3)) return "İlk 3'ten çıktı";
  if (!inTop(prev, 10) && inTop(cur, 10)) return "İlk 10'a girdi";
  if (inTop(prev, 10) && !inTop(cur, 10)) return "İlk 10'dan çıktı";
  return null;
}

/**
 * Önemli organik sıra değişimleri (ana konum, son iki ölçüm): en az RANK_MOVE_MIN sıra ya da ilk 3/10 sınırı geçişi.
 * Kelime başına en büyük değişim (mobil/masaüstü) kalır; en fazla RANK_CHANGES_MAX.
 */
export function importantRankChanges(rows: RowLite[]): RankChange[] {
  const best = new Map<string, RankChange>();
  for (const r of rows) {
    for (const key of ["ORGANIC:MOBILE", "ORGANIC:DESKTOP"] as const) {
      const c = r.cells[key];
      if (!c?.hasPrev) continue;
      const { prev, position: cur } = c;
      if (prev == null && cur == null) continue;
      const crossed = boundary(prev, cur);
      const moved = prev != null && cur != null ? prev - cur : null;
      if (!crossed && (moved == null || Math.abs(moved) < RANK_MOVE_MIN)) continue;
      const up = cur != null && (prev == null || cur < prev);
      // Sınır geçişi önce gelir (ilk 3 > ilk 10), sonra hareket büyüklüğü.
      const score = (crossed ? (crossed.includes("3") ? 200 : 100) : 0) + Math.min(100, Math.abs(moved ?? 100));
      const reason = crossed ?? `${Math.abs(moved!)} sıra ${up ? "yükseldi" : "düştü"}`;
      const ch: RankChange = { id: r.id, text: r.text, device: SLOT_LABEL[key], prev, cur, reason, up, score };
      const had = best.get(r.id);
      if (!had || ch.score > had.score) best.set(r.id, ch);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.text.localeCompare(b.text, "tr")).slice(0, RANK_CHANGES_MAX);
}

const PRIORITY_RANK: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/** Haftanın öncelikli görevleri: öncelik, sonra son tarih (boş en sonda), sonra en eski. */
export function sortPriorityTasks<T extends { priority: TaskPriority; dueDate: Date | null; createdAt: Date }>(tasks: T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      (a.dueDate?.getTime() ?? Number.POSITIVE_INFINITY) - (b.dueDate?.getTime() ?? Number.POSITIVE_INFINITY) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

/** AI çalıştırması özeti: platformların toplamı. */
export function aiTotals(stats: { answered: number; mentioned: number; cited: number }[]) {
  const t = stats.reduce((a, s) => ({ answered: a.answered + s.answered, mentioned: a.mentioned + s.mentioned, cited: a.cited + s.cited }), { answered: 0, mentioned: 0, cited: 0 });
  return { ...t, mentionRate: t.answered ? t.mentioned / t.answered : null, citeRate: t.answered ? t.cited / t.answered : null };
}

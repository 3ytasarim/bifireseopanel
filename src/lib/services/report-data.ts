import "server-only";
import { prisma } from "@/lib/db";
import type { KeywordPair, Measurement } from "@/lib/reports/rankings";
import type { BalanceLine, TaskSummary } from "@/lib/reports/weekly";
import { balanceSummary } from "./balance-summary";

export type { BalanceLine, TaskSummary };

/**
 * Haftalık ve aylık raporun ortak veri toplayıcıları (salt okuma; worker ve web ortak).
 */

const DAY = 86_400_000;

type Run = { at: Date; self: number | null; comps: Record<string, number>; seenSelf: boolean };

/**
 * Kelime başına organik ölçümler (çalıştırma = mobil + masaüstü birlikte; iki cihazın iyisi alınır).
 * `cur`: `at` anına kadarki son ölçüm (varsa `curFrom` sonrasında olmalı).
 * `prev`: "previous" ise cur'dan önceki ölçüm, tarih verilirse o ana kadarki son ölçüm.
 */
export async function rankingPairs(projectId: string, opts: { at: Date; curFrom?: Date; prev: "previous" | Date }) {
  const keywords = await prisma.keyword.findMany({ where: { projectId, active: true }, select: { id: true, text: true, group: { select: { name: true } } } });
  if (!keywords.length) return { pairs: [] as KeywordPair[], names: {} as Record<string, string>, lastAt: null as Date | null, any: false };
  const since = new Date(Math.min(opts.at.getTime(), opts.prev instanceof Date ? opts.prev.getTime() : opts.at.getTime()) - 120 * DAY);
  const [obs, competitors] = await Promise.all([
    prisma.rankObservation.findMany({
      // Raporlar yalnız ana konumu kullanır (ek konumlar sıralama ekranında ayrı).
      where: { projectId, keywordId: { in: keywords.map((k) => k.id) }, type: "ORGANIC", location: "", measuredAt: { gte: since, lte: opts.at } },
      select: { keywordId: true, competitorId: true, position: true, measuredAt: true, task: { select: { runId: true } } },
    }),
    prisma.competitor.findMany({ where: { projectId }, select: { id: true, name: true } }),
  ]);
  const runs = new Map<string, Map<string, Run>>();
  for (const o of obs) {
    const byRun = runs.get(o.keywordId) ?? new Map<string, Run>();
    const r = byRun.get(o.task.runId) ?? { at: o.measuredAt, self: null, comps: {}, seenSelf: false };
    if (o.measuredAt > r.at) r.at = o.measuredAt;
    if (o.competitorId === null) {
      r.seenSelf = true;
      if (o.position !== null) r.self = r.self === null ? o.position : Math.min(r.self, o.position);
    } else if (o.position !== null) {
      r.comps[o.competitorId] = Math.min(r.comps[o.competitorId] ?? Infinity, o.position);
    }
    byRun.set(o.task.runId, r);
    runs.set(o.keywordId, byRun);
  }
  const toM = (r: Run): Measurement => ({ at: r.at.toISOString(), self: r.self, comps: r.comps });
  const pairs: KeywordPair[] = [];
  let lastAt: Date | null = null;
  for (const k of keywords) {
    const list = [...(runs.get(k.id)?.values() ?? [])].filter((r) => r.seenSelf).sort((a, b) => a.at.getTime() - b.at.getTime());
    const curIdx = list.findLastIndex((r) => r.at <= opts.at);
    if (curIdx < 0) continue;
    const cur = list[curIdx];
    if (opts.curFrom && cur.at < opts.curFrom) continue;
    const prev = opts.prev === "previous" ? (list[curIdx - 1] ?? null) : (list.findLast((r) => r.at <= (opts.prev as Date)) ?? null);
    pairs.push({ keyword: k.text, group: k.group?.name ?? null, cur: toM(cur), prev: prev && prev !== cur ? toM(prev) : null });
    if (!lastAt || cur.at > lastAt) lastAt = cur.at;
  }
  return { pairs, names: Object.fromEntries(competitors.map((c) => [c.id, c.name])), lastAt, any: obs.length > 0 };
}

/** Dönem içindeki görev hareketleri (olay kayıtlarından) ve şu anki geciken görevler. */
export async function taskSummary(projectId: string, from: Date, to: Date, today: Date): Promise<TaskSummary> {
  const inPeriod = { gte: from, lt: to };
  const [opened, moves, open, awaiting, overdue, overdueTotal] = await Promise.all([
    prisma.task.count({ where: { projectId, createdAt: inPeriod } }),
    prisma.taskEvent.groupBy({ by: ["toStatus"], where: { task: { projectId }, createdAt: inPeriod, fromStatus: { not: null } }, _count: true }),
    prisma.task.count({ where: { projectId, status: "OPEN" } }),
    prisma.task.count({ where: { projectId, status: "APPLIED" } }),
    prisma.task.findMany({ where: { projectId, status: "OPEN", dueDate: { lt: today } }, orderBy: [{ dueDate: "asc" }, { priority: "asc" }], take: 10, select: { title: true, dueDate: true, priority: true } }),
    prisma.task.count({ where: { projectId, status: "OPEN", dueDate: { lt: today } } }),
  ]);
  const m = new Map(moves.map((x) => [x.toStatus, x._count]));
  return {
    opened,
    applied: m.get("APPLIED") ?? 0,
    verified: m.get("VERIFIED") ?? 0,
    dismissed: m.get("DISMISSED") ?? 0,
    open,
    awaiting,
    overdue: overdue.map((t) => ({ title: t.title, dueDate: t.dueDate!.toISOString().slice(0, 10), priority: t.priority })),
    overdueTotal,
  };
}

/** Bakiye satırı: son bakiye, dönem harcaması, kalan tahmini gün. Hiç DataForSEO kullanımı yoksa null. */
export async function balanceLine(projectId: string, from: Date, to: Date): Promise<BalanceLine | null> {
  const [sum, b] = await Promise.all([
    prisma.apiUsage.aggregate({ where: { projectId, provider: "DATAFORSEO", createdAt: { gte: from, lt: to } }, _sum: { costUsd: true } }),
    balanceSummary(projectId),
  ]);
  if (b.balance === null && !sum._sum.costUsd) return null;
  return { balance: b.balance, takenAt: b.takenAt?.toISOString() ?? null, spent: Number(sum._sum.costUsd ?? 0), runwayDays: b.runway };
}

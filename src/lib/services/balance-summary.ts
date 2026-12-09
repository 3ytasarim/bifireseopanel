import "server-only";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { balanceState, runwayDays } from "@/lib/balance";

const DAY = 86_400_000;

/** Panel için bakiye özeti: son bakiye, son 30 gün harcaması, kalan tahmini gün ve durum. */
export async function balanceSummary(projectId: string) {
  const since = new Date(Date.now() - 30 * DAY);
  const [snapshot, spent, first, settings] = await Promise.all([
    prisma.balanceSnapshot.findFirst({ where: { provider: "DATAFORSEO" }, orderBy: { takenAt: "desc" } }),
    prisma.apiUsage.aggregate({ where: { projectId, provider: "DATAFORSEO", createdAt: { gte: since } }, _sum: { costUsd: true } }),
    prisma.apiUsage.findFirst({ where: { projectId, provider: "DATAFORSEO" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    getSetting(projectId, "balance"),
  ]);
  const balance = snapshot ? Number(snapshot.balanceUsd) : null;
  const spent30 = Number(spent._sum.costUsd ?? 0);
  const trackedDays = first ? Math.floor((Date.now() - first.createdAt.getTime()) / DAY) : 0;
  return {
    balance,
    takenAt: snapshot?.takenAt ?? null,
    spent30,
    trackedDays,
    runway: runwayDays(balance, spent30, trackedDays),
    state: balanceState(balance, settings.warnBelowUsd, settings.pausePaidBelowUsd),
    settings,
  };
}

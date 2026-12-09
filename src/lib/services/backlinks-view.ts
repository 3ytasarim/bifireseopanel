import "server-only";
import type { BacklinkRunKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { SeriesRow } from "@/lib/backlinks/core";

/** Backlink ekranlarının okuma sorguları. */

const asSeries = (v: unknown): SeriesRow[] => (Array.isArray(v) ? (v as SeriesRow[]).filter((r) => r && typeof r.date === "string") : []);

export async function lastRun(projectId: string, kind: BacklinkRunKind) {
  return prisma.backlinkRun.findFirst({ where: { projectId, kind }, orderBy: { startedAt: "desc" } });
}

/** Son başarılı haftalık çekim + bir önceki (fark için). */
export async function weeklyOverview(projectId: string) {
  const runs = await prisma.backlinkRun.findMany({ where: { projectId, kind: "WEEKLY", status: { in: ["DONE", "PARTIAL"] } }, orderBy: { startedAt: "desc" }, take: 2, select: { id: true, startedAt: true } });
  if (!runs.length) return null;
  const [cur, prev] = runs;
  const [snaps, prevSnaps, domains, anchors, competitors] = await Promise.all([
    prisma.backlinkSnapshot.findMany({ where: { runId: cur.id } }),
    prev ? prisma.backlinkSnapshot.findMany({ where: { runId: prev.id }, select: { domain: true, referringDomains: true, backlinks: true, rank: true } }) : [],
    prisma.backlinkDomain.findMany({ where: { runId: cur.id }, orderBy: [{ rank: { sort: "desc", nulls: "last" } }, { domain: "asc" }] }),
    prisma.backlinkAnchor.findMany({ where: { runId: cur.id }, orderBy: [{ referringDomains: { sort: "desc", nulls: "last" } }] }),
    prisma.competitor.findMany({ where: { projectId }, select: { id: true, name: true } }),
  ]);
  const prevBy = new Map(prevSnaps.map((s) => [s.domain, s]));
  const names = new Map(competitors.map((c) => [c.id, c.name]));
  const rows = snaps
    .map((s) => {
      const weekly = asSeries(s.weekly);
      const last = weekly[weekly.length - 1];
      const p = prevBy.get(s.domain);
      return {
        competitorId: s.competitorId,
        name: s.competitorId ? (names.get(s.competitorId) ?? s.domain) : null,
        domain: s.domain,
        rank: s.rank,
        backlinks: s.backlinks,
        referringDomains: s.referringDomains,
        dofollowShare: s.referringDomains && s.referringNofollow !== null ? (s.referringDomains - s.referringNofollow) / s.referringDomains : null,
        spamScore: s.spamScore,
        lastWeek: last ?? null,
        net12: weekly.reduce((a, w) => a + w.newDomains - w.lostDomains, 0),
        deltaDomains: p?.referringDomains != null && s.referringDomains != null ? s.referringDomains - p.referringDomains : null,
        weekly,
      };
    })
    .sort((a, b) => (a.competitorId === null ? -1 : b.competitorId === null ? 1 : (b.referringDomains ?? 0) - (a.referringDomains ?? 0)));
  return {
    run: cur,
    prevAt: prev?.startedAt ?? null,
    rows,
    self: rows.find((r) => r.competitorId === null) ?? null,
    top: domains.filter((d) => d.kind === "TOP"),
    fresh: domains.filter((d) => d.kind === "NEW"),
    lost: domains.filter((d) => d.kind === "LOST"),
    anchors,
  };
}

export async function gapOverview(projectId: string) {
  const run = await prisma.backlinkRun.findFirst({ where: { projectId, kind: "GAP", status: { in: ["DONE", "PARTIAL"] } }, orderBy: { startedAt: "desc" } });
  if (!run) return null;
  const [gaps, competitors] = await Promise.all([
    prisma.backlinkGap.findMany({ where: { runId: run.id }, orderBy: [{ rank: { sort: "desc", nulls: "last" } }, { domain: "asc" }] }),
    prisma.competitor.findMany({ where: { projectId }, select: { id: true, name: true, domain: true } }),
  ]);
  return { run, gaps: gaps.sort((a, b) => b.competitorIds.length - a.competitorIds.length || (b.rank ?? 0) - (a.rank ?? 0)), names: new Map(competitors.map((c) => [c.id, c.name])) };
}

import "server-only";
import { prisma } from "@/lib/db";
import { change, mapsUrl } from "@/lib/gbp/core";
import type { LocalProfiles } from "@/lib/reports/faz4-sections";
import { gbpEstimate } from "./gbp";

/** İşletme profili ekranı ve raporlar için okuma modeli. */
export async function gbpOverview(projectId: string, now: Date) {
  const [profiles, est, lastTask] = await Promise.all([
    prisma.gbpProfile.findMany({
      where: { projectId },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      include: { competitor: { select: { name: true, domain: true } }, snapshots: { orderBy: { takenAt: "desc" }, take: 12 } },
    }),
    gbpEstimate(projectId),
    prisma.gbpReviewTask.findFirst({ where: { projectId }, orderBy: { postedAt: "desc" } }),
  ]);
  const rows = profiles.map((p) => {
    const snaps = p.snapshots.map((s) => ({ takenAt: s.takenAt, rating: s.rating, votes: s.votes }));
    const latest = p.snapshots[0] ?? null;
    return {
      id: p.id,
      competitorId: p.competitorId,
      own: p.competitorId === null,
      name: p.competitorId ? (p.competitor?.name ?? "Rakip") : "Bifire",
      status: p.status,
      title: p.title,
      address: p.address,
      category: p.category,
      domain: p.domain,
      url: mapsUrl(p),
      lastError: p.lastError,
      latest: latest
        ? { takenAt: latest.takenAt, rating: latest.rating, votes: latest.votes, totalPhotos: latest.totalPhotos, isClaimed: latest.isClaimed, workStatus: latest.workStatus, additionalCategories: latest.additionalCategories, distribution: latest.distribution as Record<string, number> | null }
        : null,
      change30: change(snaps, 30, now),
      series: [...snaps].reverse(),
    };
  });
  return { rows, own: rows.find((r) => r.own) ?? null, estimate: est, lastTask };
}

export type ReviewFilter = { stars: number | null; unanswered: boolean };

export async function ownReviews(projectId: string, f: ReviewFilter, now: Date) {
  const own = await prisma.gbpProfile.findFirst({ where: { projectId, competitorId: null, status: "CONFIRMED" }, select: { id: true } });
  if (!own) return null;
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const where = { profileId: own.id, ...(f.stars ? { rating: f.stars } : {}), ...(f.unanswered ? { hasOwnerAnswer: false } : {}) };
  const [items, total, unanswered, last30, low30] = await Promise.all([
    prisma.gbpReview.findMany({ where, orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { firstSeenAt: "desc" }], take: 100 }),
    prisma.gbpReview.count({ where: { profileId: own.id } }),
    prisma.gbpReview.count({ where: { profileId: own.id, hasOwnerAnswer: false } }),
    prisma.gbpReview.count({ where: { profileId: own.id, publishedAt: { gte: since30 } } }),
    prisma.gbpReview.count({ where: { profileId: own.id, publishedAt: { gte: since30 }, rating: { lte: 2 } } }),
  ]);
  return { items, total, unanswered, last30, low30 };
}

/** Rapor bölümü: dönem sonundaki son ölçüm, dönem başına göre fark ve dönemde yayımlanan Bifire yorumları. */
export async function localProfilesBlock(projectId: string, from: Date, to: Date): Promise<LocalProfiles> {
  const profiles = await prisma.gbpProfile.findMany({
    where: { projectId, status: "CONFIRMED" },
    include: { competitor: { select: { name: true } }, snapshots: { where: { takenAt: { lt: to } }, orderBy: { takenAt: "asc" }, select: { takenAt: true, rating: true, votes: true } } },
  });
  if (!profiles.length) return { state: "none", note: "İşletme profili takibi kurulmadı (Yerel › İşletme profili)." };
  const measured = profiles.filter((p) => p.snapshots.length);
  if (!measured.length) return { state: "none", note: "İşletme profilleri bu dönemde henüz ölçülmedi." };
  const rows = profiles.map((p) => {
    const before = [...p.snapshots].reverse().find((x) => x.takenAt < from) ?? null;
    const last = p.snapshots.at(-1) ?? null;
    const comparable = last && before && before !== last;
    return {
      name: p.competitorId ? (p.competitor?.name ?? "Rakip") : "Bifire",
      own: p.competitorId === null,
      rating: last?.rating ?? null,
      votes: last?.votes ?? null,
      ratingDelta: comparable && last.rating != null && before.rating != null ? Math.round((last.rating - before.rating) * 100) / 100 : null,
      votesDelta: comparable && last.votes != null && before.votes != null ? last.votes - before.votes : null,
    };
  });
  const own = profiles.find((p) => p.competitorId === null);
  const reviews = own ? await prisma.gbpReview.findMany({ where: { profileId: own.id, publishedAt: { gte: from, lt: to } }, select: { rating: true, hasOwnerAnswer: true } }) : [];
  const at = measured.flatMap((p) => p.snapshots.map((x) => x.takenAt)).reduce((a, b) => (b > a ? b : a));
  return {
    state: "ok",
    at: at.toISOString(),
    ownTracked: Boolean(own),
    rows: rows.sort((a, b) => Number(b.own) - Number(a.own) || (b.rating ?? 0) - (a.rating ?? 0)),
    newReviews: reviews.length,
    newLow: reviews.filter((r) => r.rating !== null && r.rating <= 2).length,
    newUnanswered: reviews.filter((r) => !r.hasOwnerAnswer).length,
  };
}

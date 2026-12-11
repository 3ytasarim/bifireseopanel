import "server-only";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import type { VerifiedConversions } from "@/lib/reports/conversion";

type Range = { gte: Date; lte: Date };

/** Seçili GA4 olaylarının organik sayısı (iki dönem). Seçim yoksa null: rapor "doğrulanmamış" yazar. */
export async function verifiedConversions(projectId: string, cur: Range, prev: Range): Promise<VerifiedConversions> {
  const { events } = await getSetting(projectId, "conversions");
  if (!events.length) return null;
  const [c, p] = await Promise.all([
    prisma.ga4EventDay.aggregate({ where: { projectId, eventName: { in: events }, date: cur }, _sum: { eventCount: true } }),
    prisma.ga4EventDay.aggregate({ where: { projectId, eventName: { in: events }, date: prev }, _sum: { eventCount: true } }),
  ]);
  return { events, count: c._sum.eventCount ?? 0, prevCount: p._sum.eventCount ?? 0 };
}

/** Son 90 günde görülen organik olaylar (seçim listesi için), en sık önce. */
export async function seenEvents(projectId: string, now = new Date()) {
  const rows = await prisma.ga4EventDay.groupBy({
    by: ["eventName"],
    where: { projectId, date: { gte: new Date(now.getTime() - 90 * 86_400_000) } },
    _sum: { eventCount: true, count: true },
    orderBy: { _sum: { eventCount: "desc" } },
  });
  return rows.map((r) => ({ name: r.eventName, eventCount: r._sum.eventCount ?? 0, keyEvents: r._sum.count ?? 0 }));
}

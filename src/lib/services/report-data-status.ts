import type { IntegrationKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { classifySource, type SourceInput, type SourceStatus } from "@/lib/reports/data-status";
import { ymd } from "@/lib/reports/weekly";

/**
 * Rapor dönemi için veri kaynaklarının durumu (salt okuma). Dönem: tarih sütunları için [start, end] günleri,
 * zaman damgaları için [from, to). Başarısız iş: kalıcı hata (DEAD_LETTER) ya da belirsiz biten ücretli istek.
 */

type Period = { start: Date; end: Date; from: Date; to: Date };
type Probe = { rows: number; total: number | null; last: Date | null };

const day = (d: Date | null | undefined) => (d ? ymd(d) : null);

export async function dataStatus(projectId: string, p: Period): Promise<SourceStatus[]> {
  const days = { gte: p.start, lte: p.end };
  const stamp = { gte: p.from, lt: p.to };
  const [integrations, jobs] = await Promise.all([
    prisma.integration.findMany({ where: { projectId }, select: { kind: true, status: true } }),
    prisma.job.groupBy({
      by: ["type", "status"],
      where: { projectId, status: { in: ["SUCCESS", "DEAD_LETTER", "VERIFY_PENDING"] }, updatedAt: stamp },
      _count: true,
    }),
  ]);
  const integration = new Map(integrations.map((i) => [i.kind, i.status]));
  const jobCount = (types: string[], ok: boolean) =>
    jobs.filter((j) => types.includes(j.type) && (ok ? j.status === "SUCCESS" : j.status !== "SUCCESS")).reduce((a, j) => a + j._count, 0);

  const sources: { source: string; kind: IntegrationKind; jobs: string[]; probe: () => Promise<Probe> }[] = [
    {
      source: "Search Console",
      kind: "GSC",
      jobs: ["google.gsc"],
      probe: async () => {
        const a = await prisma.gscSiteDay.aggregate({ where: { projectId, device: "ALL", date: days }, _count: true, _sum: { clicks: true, impressions: true }, _max: { date: true } });
        return { rows: a._count, total: (a._sum.clicks ?? 0) + (a._sum.impressions ?? 0), last: a._max.date };
      },
    },
    {
      source: "Google Analytics 4",
      kind: "GA4",
      jobs: ["google.ga4"],
      probe: async () => {
        const a = await prisma.ga4LandingDay.aggregate({ where: { projectId, date: days }, _count: true, _sum: { sessions: true }, _max: { date: true } });
        return { rows: a._count, total: a._sum.sessions ?? 0, last: a._max.date };
      },
    },
    {
      source: "PageSpeed",
      kind: "PAGESPEED",
      jobs: ["google.psi"],
      probe: async () => {
        const a = await prisma.psiResult.aggregate({ where: { projectId, measuredAt: stamp }, _count: true, _max: { measuredAt: true } });
        return { rows: a._count, total: null, last: a._max.measuredAt };
      },
    },
    {
      source: "Bing Webmaster",
      kind: "BING",
      jobs: ["bing.sync"],
      probe: async () => {
        const a = await prisma.bingTrafficDay.aggregate({ where: { projectId, date: days }, _count: true, _max: { date: true } });
        return { rows: a._count, total: null, last: a._max.date };
      },
    },
    {
      source: "SERP sıralaması",
      kind: "DATAFORSEO",
      jobs: ["serp.post", "serp.collect", "serp.live"],
      probe: async () => {
        const a = await prisma.rankObservation.aggregate({ where: { projectId, measuredAt: stamp }, _count: true, _max: { measuredAt: true } });
        return { rows: a._count, total: null, last: a._max.measuredAt };
      },
    },
    {
      source: "Backlink",
      kind: "DATAFORSEO",
      jobs: ["backlinks.weekly", "backlinks.gap"],
      probe: async () => {
        const a = await prisma.backlinkSnapshot.aggregate({ where: { run: { projectId }, measuredAt: stamp }, _count: true, _max: { measuredAt: true } });
        return { rows: a._count, total: null, last: a._max.measuredAt };
      },
    },
    {
      source: "AI görünürlüğü",
      kind: "DATAFORSEO",
      jobs: ["ai.run"],
      probe: async () => {
        const a = await prisma.aiRun.aggregate({ where: { projectId, finishedAt: stamp, status: { in: ["DONE", "PARTIAL"] } }, _count: true, _max: { finishedAt: true } });
        return { rows: a._count, total: null, last: a._max.finishedAt };
      },
    },
    {
      source: "İşletme profili",
      kind: "DATAFORSEO",
      jobs: ["gbp.weekly", "gbp.collect"],
      probe: async () => {
        const a = await prisma.gbpSnapshot.aggregate({ where: { projectId, takenAt: stamp }, _count: true, _max: { takenAt: true } });
        return { rows: a._count, total: null, last: a._max.takenAt };
      },
    },
  ];

  return Promise.all(
    sources.map(async (s) => {
      const probe = await s.probe();
      const status = integration.get(s.kind);
      const input: SourceInput = {
        source: s.source,
        configured: Boolean(status && status !== "NOT_CONFIGURED"),
        rows: probe.rows,
        total: probe.total,
        lastDay: day(probe.last),
        failures: jobCount(s.jobs, false),
        successes: jobCount(s.jobs, true),
        integrationError: status === "ERROR",
      };
      return classifySource(input);
    }),
  );
}

/** Entegrasyon hata durumundaysa bölüm kutusu "API hatası" der (veri yoksa). */
export async function integrationErrored(projectId: string, kind: IntegrationKind) {
  const i = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind } }, select: { status: true } });
  return i?.status === "ERROR";
}

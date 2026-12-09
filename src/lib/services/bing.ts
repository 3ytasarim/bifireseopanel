import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { secretKey } from "@/lib/integrations/catalog";
import { touchJob } from "@/lib/jobs/queue";
import { bingCrawlIssues, BingError, bingLinkCounts, bingPageStats, bingQueryStats, bingTraffic, bingUserSites, matchBingSite, type BingOpts, type BingStat } from "@/lib/providers/bing";
import { getSecret } from "@/lib/secrets";
import { normalizeUrl } from "@/lib/site/url";

/**
 * Bing Webmaster senkronu (worker'da çalışır; next/* yok). Ücretsiz.
 * Her çalışmada Bing'in döndürdüğü tüm geçmiş yeniden yazılır (gelen günler silinip eklenir; tekrar çalıştırılabilir).
 * Tarama sorunları son listenin kopyasıdır: listeden düşen URL silinir, kalanların ilk görülme tarihi korunur.
 */
export const BING_KEY = secretKey("BING", "apiKey");
const LINK_PAGES = 3;
const TOP_LINKS = 20;

export class BingNotConfigured extends Error {
  constructor(message = "Bing API anahtarı girilmedi.") {
    super(message);
    this.name = "BingNotConfigured";
  }
}

export type BingDeps = { opts?: BingOpts; now?: Date };
type Cfg = Record<string, unknown>;

async function apiKey(projectId: string) {
  const key = await getSecret(projectId, BING_KEY);
  if (!key) throw new BingNotConfigured();
  return key;
}

async function bingRow(projectId: string) {
  const row = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId, kind: "BING" } } });
  return { row, config: (row.config ?? {}) as Cfg };
}

/** Anahtarı dener ve Bing'de doğrulanmış site adresini bulur (config.siteUrl). */
export async function connectBing(projectId: string, deps: BingDeps = {}) {
  const [key, project, { row, config }] = await Promise.all([apiKey(projectId), prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } }), bingRow(projectId)]);
  const now = deps.now ?? new Date();
  try {
    const sites = await bingUserSites(key, deps.opts);
    const siteUrl = matchBingSite(sites, project.siteUrl);
    if (!siteUrl) throw new BingError(`Anahtar çalışıyor ama ${project.siteUrl} bu Bing hesabında doğrulanmış görünmüyor (${sites.length} site var).`, 14);
    await prisma.integration.update({ where: { id: row.id }, data: { status: "OK", lastError: null, lastCheckedAt: now, config: { ...config, siteUrl } as Prisma.InputJsonValue } });
    return { siteUrl, sites: sites.length };
  } catch (e) {
    const msg = e instanceof BingError ? e.message : "Bing bağlantısı denenemedi.";
    await prisma.integration.update({ where: { id: row.id }, data: { status: "ERROR", lastError: msg.slice(0, 500), lastCheckedAt: now } });
    throw e instanceof BingError ? e : new BingError(msg, null);
  }
}

const pageKey = (u: string) => normalizeUrl(u) ?? u;

/** Aynı gün + anahtar tekrarlanırsa birleştirir (normalleştirme sonrası aynı sayfa olabilir). */
export function mergeStats(rows: BingStat[], keyFn: (k: string) => string = (k) => k) {
  const m = new Map<string, BingStat>();
  for (const r of rows) {
    const key = keyFn(r.key);
    const id = `${r.date.toISOString().slice(0, 10)}|${key}`;
    const prev = m.get(id);
    if (!prev) {
      m.set(id, { ...r, key });
      continue;
    }
    const w = (a: number | null, ai: number, b: number | null, bi: number) => (a == null ? b : b == null ? a : ai + bi ? (a * ai + b * bi) / (ai + bi) : a);
    prev.avgImpressionPosition = w(prev.avgImpressionPosition, prev.impressions, r.avgImpressionPosition, r.impressions);
    prev.avgClickPosition = w(prev.avgClickPosition, prev.clicks, r.avgClickPosition, r.clicks);
    prev.clicks += r.clicks;
    prev.impressions += r.impressions;
  }
  return [...m.values()];
}

const dates = (rows: { date: Date }[]) => [...new Map(rows.map((r) => [r.date.getTime(), r.date])).values()];

export async function syncBing(projectId: string, opts: { jobId?: string | null } & BingDeps = {}) {
  const key = await apiKey(projectId);
  const { row, config } = await bingRow(projectId);
  const now = opts.now ?? new Date();
  let siteUrl = typeof config.siteUrl === "string" ? config.siteUrl : null;
  if (!siteUrl) siteUrl = (await connectBing(projectId, opts)).siteUrl;
  const o = opts.opts ?? {};
  try {
    const [traffic, queries, pages, issues, links] = await Promise.all([
      bingTraffic(key, siteUrl, o),
      bingQueryStats(key, siteUrl, o),
      bingPageStats(key, siteUrl, o),
      bingCrawlIssues(key, siteUrl, o),
      bingLinkCounts(key, siteUrl, LINK_PAGES, o),
    ]);
    if (opts.jobId) await touchJob(opts.jobId);
    const q = mergeStats(queries);
    const p = mergeStats(pages, pageKey);
    const stat = (r: BingStat) => ({ projectId, date: r.date, clicks: r.clicks, impressions: r.impressions, avgClickPosition: r.avgClickPosition, avgImpressionPosition: r.avgImpressionPosition });

    await prisma.$transaction([
      prisma.bingTrafficDay.deleteMany({ where: { projectId, date: { in: dates(traffic) } } }),
      prisma.bingTrafficDay.createMany({ data: traffic.map((t) => ({ projectId, ...t })), skipDuplicates: true }),
      prisma.bingQueryStat.deleteMany({ where: { projectId, date: { in: dates(q) } } }),
      prisma.bingQueryStat.createMany({ data: q.map((r) => ({ ...stat(r), query: r.key })), skipDuplicates: true }),
      prisma.bingPageStat.deleteMany({ where: { projectId, date: { in: dates(p) } } }),
      prisma.bingPageStat.createMany({ data: p.map((r) => ({ ...stat(r), url: r.key })), skipDuplicates: true }),
    ]);

    const issueUrls = [...new Map(issues.map((i) => [i.url, i])).values()];
    await prisma.$transaction([
      prisma.bingCrawlIssue.deleteMany({ where: { projectId, url: { notIn: issueUrls.map((i) => i.url) } } }),
      ...issueUrls.map((i) =>
        prisma.bingCrawlIssue.upsert({
          where: { projectId_url: { projectId, url: i.url } },
          create: { projectId, ...i, firstSeenAt: now, lastSeenAt: now },
          update: { httpCode: i.httpCode, issues: i.issues, inLinks: i.inLinks, lastSeenAt: now },
        }),
      ),
    ]);

    const linkSummary = {
      measuredAt: now.toISOString(),
      pagesRead: Math.min(links.totalPages, LINK_PAGES),
      totalPages: links.totalPages,
      urls: links.links.length,
      links: links.links.reduce((s, l) => s + l.count, 0),
      top: [...links.links].sort((a, b) => b.count - a.count).slice(0, TOP_LINKS),
    };
    await prisma.integration.update({
      where: { id: row.id },
      data: { status: "OK", lastError: null, lastCheckedAt: now, lastSyncAt: now, config: { ...config, siteUrl, linkSummary } as Prisma.InputJsonValue },
    });
    return { trafficDays: traffic.length, queryRows: q.length, pageRows: p.length, crawlIssues: issueUrls.length, linkUrls: links.links.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 500) : "Bilinmeyen hata";
    await prisma.integration.update({ where: { id: row.id }, data: { status: "ERROR", lastError: msg, lastCheckedAt: now } });
    throw e;
  }
}

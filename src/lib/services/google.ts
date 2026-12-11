import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { secretKey } from "@/lib/integrations/catalog";
import { touchJob } from "@/lib/jobs/queue";
import { ga4Date, ga4OrganicReport, GoogleError, gscQuery, inspectUrl, parseServiceAccount, runPagespeed, type ServiceAccount } from "@/lib/providers/google";
import { getSecret } from "@/lib/secrets";
import { getSetting } from "@/lib/settings";
import { normalizeUrl } from "@/lib/site/url";
import { refreshPlanStages } from "./content-plan";

/**
 * Google verisi senkronları (worker'da çalışır; next/* yok).
 * Search Console verisi 2–3 gün gecikmeli kesinleşir (dataState=final); her çalışmada son 10 gün yeniden yazılır.
 * İlk bağlantıda 16 ay geriye gidilir. Yazım "aralığı sil + toplu ekle" ile yapılır (tekrar çalıştırılabilir).
 */
export const SERVICE_ACCOUNT_KEY = secretKey("GSC", "serviceAccount");
const DAY = 86_400_000;
const BACKFILL_MONTHS = 16;

export class GoogleNotConfigured extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleNotConfigured";
  }
}

export const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

/** [start, end] aralığını en fazla `size` günlük parçalara böler (kapsayıcı uçlar). */
export function dateWindows(start: Date, end: Date, size: number): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  for (let s = utcDay(start); s <= end; s = addDays(s, size)) {
    const e = addDays(s, size - 1);
    out.push({ start: s, end: e > end ? utcDay(end) : e });
  }
  return out;
}

/** Tamamlanmış pazartesi–pazar haftalarının başlangıçları (en yeni önce), `last` gününü geçmeyen. */
export function completedWeeks(last: Date, count: number): Date[] {
  const d = utcDay(last);
  const dow = (d.getUTCDay() + 6) % 7; // pazartesi = 0
  // `last` pazar ise o hafta tamamdır.
  let monday = dow === 6 ? addDays(d, -6) : addDays(d, -dow - 7);
  const out: Date[] = [];
  for (let i = 0; i < count; i++) {
    out.push(monday);
    monday = addDays(monday, -7);
  }
  return out;
}

export async function loadServiceAccount(projectId: string): Promise<ServiceAccount> {
  const raw = await getSecret(projectId, SERVICE_ACCOUNT_KEY);
  if (!raw) throw new GoogleNotConfigured("Google hizmet hesabı anahtarı yüklenmedi.");
  return parseServiceAccount(raw);
}

type Cfg = Record<string, unknown>;
async function integration(projectId: string, kind: "GSC" | "GA4" | "PAGESPEED") {
  const row = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId, kind } } });
  return { row, config: (row.config ?? {}) as Cfg };
}

async function markResult(id: string, config: Cfg, error: unknown, patch: Cfg = {}) {
  const now = new Date();
  if (error) {
    const msg = error instanceof Error ? error.message.slice(0, 500) : "Bilinmeyen hata";
    await prisma.integration.update({ where: { id }, data: { status: "ERROR", lastError: msg, lastCheckedAt: now, config: { ...config, ...patch } as Prisma.InputJsonValue } });
  } else {
    await prisma.integration.update({ where: { id }, data: { status: "OK", lastError: null, lastCheckedAt: now, lastSyncAt: now, config: { ...config, ...patch } as Prisma.InputJsonValue } });
  }
}

/** Search Console sayfa adresini envanter anahtarına çevirir (aynı normalleştirme). */
const pageKey = (u: string) => normalizeUrl(u) ?? u;

// ───────────────────────────── Search Console ─────────────────────────────

export async function syncSearchConsole(projectId: string, opts: { jobId?: string | null; now?: Date } = {}) {
  const { row, config } = await integration(projectId, "GSC");
  const property = typeof config.property === "string" ? config.property : null;
  if (!property) throw new GoogleNotConfigured("Search Console mülkü seçilmedi.");
  const sa = await loadServiceAccount(projectId);
  const today = utcDay(opts.now ?? new Date());
  const end = addDays(today, -2);
  const backfill = !config.backfilledAt;
  const start = backfill ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - BACKFILL_MONTHS, today.getUTCDate())) : addDays(end, -9);
  const stats = { days: 0, pageRows: 0, queryRows: 0, segmentRows: 0, backfill };
  try {
    for (const w of dateWindows(start, end, backfill ? 30 : 10)) {
      const range = { startDate: ymd(w.start), endDate: ymd(w.end) };
      const [totals, devices, pages] = await Promise.all([
        gscQuery(sa, property, { ...range, dimensions: ["date"] }),
        gscQuery(sa, property, { ...range, dimensions: ["date", "device"] }),
        gscQuery(sa, property, { ...range, dimensions: ["date", "page"] }),
      ]);
      const site: Prisma.GscSiteDayCreateManyInput[] = [
        ...totals.map((r) => ({ projectId, date: new Date(r.keys[0]), device: "ALL", clicks: r.clicks, impressions: r.impressions, position: r.position })),
        ...devices.map((r) => ({ projectId, date: new Date(r.keys[0]), device: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position })),
      ];
      // Aynı sayfa normalleştirme sonrası birleşebilir (ör. sondaki /): topla.
      const merged = new Map<string, Prisma.GscPageDayCreateManyInput>();
      for (const r of pages) {
        const url = pageKey(r.keys[1]);
        const k = `${r.keys[0]}|${url}`;
        const prev = merged.get(k);
        if (prev) {
          const imp = prev.impressions + r.impressions;
          prev.position = imp ? (prev.position * prev.impressions + r.position * r.impressions) / imp : prev.position;
          prev.clicks += r.clicks;
          prev.impressions = imp;
        } else merged.set(k, { projectId, date: new Date(r.keys[0]), url, clicks: r.clicks, impressions: r.impressions, position: r.position });
      }
      const dateFilter = { projectId, date: { gte: w.start, lte: w.end } };
      await prisma.gscSiteDay.deleteMany({ where: dateFilter });
      await prisma.gscPageDay.deleteMany({ where: dateFilter });
      if (site.length) await prisma.gscSiteDay.createMany({ data: site, skipDuplicates: true });
      const pageRows = [...merged.values()];
      for (let i = 0; i < pageRows.length; i += 5000) await prisma.gscPageDay.createMany({ data: pageRows.slice(i, i + 5000), skipDuplicates: true });
      stats.days += totals.length;
      stats.pageRows += pageRows.length;
      if (opts.jobId) await touchJob(opts.jobId);
    }

    // Sorgu × sayfa: ilk bağlantıda 16 hafta, sonra son 2 tamamlanmış hafta yeniden yazılır.
    for (const monday of completedWeeks(end, backfill ? 16 : 2)) {
      const sunday = addDays(monday, 6);
      const rows = await gscQuery(sa, property, { startDate: ymd(monday), endDate: ymd(sunday), dimensions: ["query", "page"] });
      const merged = new Map<string, Prisma.GscQueryWeekCreateManyInput>();
      for (const r of rows) {
        const url = pageKey(r.keys[1]);
        const k = `${r.keys[0]}|${url}`;
        const prev = merged.get(k);
        if (prev) {
          prev.clicks += r.clicks;
          prev.impressions += r.impressions;
        } else merged.set(k, { projectId, weekStart: monday, query: r.keys[0].slice(0, 500), url, clicks: r.clicks, impressions: r.impressions, position: r.position });
      }
      await prisma.gscQueryWeek.deleteMany({ where: { projectId, weekStart: monday } });
      const data = [...merged.values()];
      for (let i = 0; i < data.length; i += 5000) await prisma.gscQueryWeek.createMany({ data: data.slice(i, i + 5000), skipDuplicates: true });
      stats.queryRows += data.length;

      // Cihaz × ülke kırılımı (sorgu ve sayfa için ayrı).
      const range = { startDate: ymd(monday), endDate: ymd(sunday) };
      const [qs, ps] = await Promise.all([
        gscQuery(sa, property, { ...range, dimensions: ["query", "device", "country"] }),
        gscQuery(sa, property, { ...range, dimensions: ["page", "device", "country"] }),
      ]);
      const seg = segmentRows(projectId, monday, [
        ...qs.map((r) => ({ kind: "query" as const, key: r.keys[0].slice(0, 500), device: r.keys[1], country: r.keys[2], clicks: r.clicks, impressions: r.impressions, position: r.position })),
        ...ps.map((r) => ({ kind: "page" as const, key: pageKey(r.keys[0]), device: r.keys[1], country: r.keys[2], clicks: r.clicks, impressions: r.impressions, position: r.position })),
      ]);
      await prisma.gscSegmentWeek.deleteMany({ where: { projectId, weekStart: monday } });
      for (let i = 0; i < seg.length; i += 5000) await prisma.gscSegmentWeek.createMany({ data: seg.slice(i, i + 5000), skipDuplicates: true });
      stats.segmentRows += seg.length;
    }
    await markResult(row.id, config, null, { backfilledAt: config.backfilledAt ?? new Date().toISOString(), lastDate: ymd(end) });
  } catch (e) {
    await markResult(row.id, config, e);
    throw e;
  }
  await refreshPlanStages(projectId);
  return stats;
}

// ───────────────────────────── URL Inspection ─────────────────────────────

/** Günlük kota 2.000 (mülk başına); ~570 URL'yi haftada bir dolaşmak için günde 120 yeter. */
export const INSPECT_PER_DAY = 120;

export async function inspectBatch(projectId: string, opts: { jobId?: string | null; limit?: number; delayMs?: number } = {}) {
  const { row, config } = await integration(projectId, "GSC");
  const property = typeof config.property === "string" ? config.property : null;
  if (!property) throw new GoogleNotConfigured("Search Console mülkü seçilmedi.");
  const sa = await loadServiceAccount(projectId);
  const limit = opts.limit ?? INSPECT_PER_DAY;
  const pages = await prisma.page.findMany({ where: { projectId, status: "PUBLISHED" }, select: { url: true, publishedAt: true, firstSeenAt: true } });
  const seen = new Map((await prisma.urlInspection.findMany({ where: { projectId }, select: { url: true, inspectedAt: true } })).map((i) => [i.url, i.inspectedAt]));
  const staleBefore = Date.now() - 6 * DAY;
  // Önce hiç denetlenmemiş (yeni yayına girenler önce), sonra en eski denetlenenler.
  const queue = pages
    .filter((p) => !seen.has(p.url) || seen.get(p.url)!.getTime() < staleBefore)
    .sort((a, b) => {
      const sa_ = seen.get(a.url)?.getTime() ?? -1;
      const sb = seen.get(b.url)?.getTime() ?? -1;
      if (sa_ !== sb) return sa_ - sb;
      return (b.publishedAt ?? b.firstSeenAt).getTime() - (a.publishedAt ?? a.firstSeenAt).getTime();
    })
    .slice(0, limit);
  let done = 0;
  let errors = 0;
  let stoppedBy: string | null = null;
  for (const p of queue) {
    try {
      const r = await inspectUrl(sa, property, p.url);
      const data = { ...r, googleCanonical: r.googleCanonical ? pageKey(r.googleCanonical) : null, userCanonical: r.userCanonical ? pageKey(r.userCanonical) : null, error: null, inspectedAt: new Date() };
      await prisma.urlInspection.upsert({ where: { projectId_url: { projectId, url: p.url } }, create: { projectId, url: p.url, ...data }, update: data });
      done++;
    } catch (e) {
      if (e instanceof GoogleError && (e.code === "quota" || e.code === "auth" || e.code === "permission")) {
        stoppedBy = e.message;
        break;
      }
      errors++;
      const msg = e instanceof Error ? e.message.slice(0, 300) : "Hata";
      await prisma.urlInspection.upsert({ where: { projectId_url: { projectId, url: p.url } }, create: { projectId, url: p.url, error: msg }, update: { error: msg, inspectedAt: new Date() } });
    }
    if (done % 25 === 0 && opts.jobId) await touchJob(opts.jobId);
    await new Promise((r) => setTimeout(r, opts.delayMs ?? 300));
  }
  if (stoppedBy && done === 0) {
    await markResult(row.id, config, new Error(stoppedBy));
    throw new Error(stoppedBy);
  }
  await refreshPlanStages(projectId);
  return { inspected: done, errors, queued: queue.length, stoppedBy };
}

// ───────────────────────────── GA4 ─────────────────────────────

export async function syncAnalytics(projectId: string, opts: { jobId?: string | null; now?: Date } = {}) {
  const { row, config } = await integration(projectId, "GA4");
  const propertyId = typeof config.propertyId === "string" ? config.propertyId : null;
  if (!propertyId) throw new GoogleNotConfigured("GA4 mülk kimliği girilmedi.");
  const sa = await loadServiceAccount(projectId);
  const today = utcDay(opts.now ?? new Date());
  const end = addDays(today, -1);
  const backfill = !config.backfilledAt;
  const start = backfill ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - BACKFILL_MONTHS, today.getUTCDate())) : addDays(end, -6);
  const stats = { landingRows: 0, eventRows: 0, backfill };
  try {
    for (const w of dateWindows(start, end, backfill ? 31 : 7)) {
      const range = { startDate: ymd(w.start), endDate: ymd(w.end) };
      const [landing, events] = await Promise.all([
        ga4OrganicReport(sa, propertyId, { ...range, dimensions: ["date", "landingPage"], metrics: ["sessions", "engagedSessions", "keyEvents"] }),
        ga4OrganicReport(sa, propertyId, { ...range, dimensions: ["date", "eventName"], metrics: ["eventCount", "keyEvents"] }),
      ]);
      const lmap = new Map<string, Prisma.Ga4LandingDayCreateManyInput>();
      for (const r of landing) {
        const date = ga4Date(r.dims[0]);
        if (!date) continue;
        const path = landingPath(r.dims[1]);
        const k = `${r.dims[0]}|${path}`;
        const prev = lmap.get(k);
        if (prev) {
          prev.sessions += r.values[0];
          prev.engagedSessions += r.values[1];
          prev.keyEvents = (prev.keyEvents as number) + r.values[2];
        } else lmap.set(k, { projectId, date, landingPage: path, sessions: r.values[0], engagedSessions: r.values[1], keyEvents: r.values[2] });
      }
      const ev: Prisma.Ga4EventDayCreateManyInput[] = events
        .filter((r) => r.values[0] > 0 || r.values[1] > 0)
        .map((r) => ({ projectId, date: ga4Date(r.dims[0])!, eventName: r.dims[1].slice(0, 100), eventCount: r.values[0], count: r.values[1] }))
        .filter((r) => r.date);
      const where = { projectId, date: { gte: w.start, lte: w.end } };
      await prisma.ga4LandingDay.deleteMany({ where });
      await prisma.ga4EventDay.deleteMany({ where });
      const rows = [...lmap.values()];
      for (let i = 0; i < rows.length; i += 5000) await prisma.ga4LandingDay.createMany({ data: rows.slice(i, i + 5000), skipDuplicates: true });
      if (ev.length) await prisma.ga4EventDay.createMany({ data: ev, skipDuplicates: true });
      stats.landingRows += rows.length;
      stats.eventRows += ev.length;
      if (opts.jobId) await touchJob(opts.jobId);
    }
    await markResult(row.id, config, null, { backfilledAt: config.backfilledAt ?? new Date().toISOString(), lastDate: ymd(end) });
  } catch (e) {
    await markResult(row.id, config, e);
    throw e;
  }
  return stats;
}

type Segment = { kind: "query" | "page"; key: string; device: string; country: string; clicks: number; impressions: number; position: number };

/** Normalleştirme sonrası aynı anahtara düşen satırları birleştirir (konum gösterim ağırlıklı). */
export function segmentRows(projectId: string, weekStart: Date, rows: Segment[]): Prisma.GscSegmentWeekCreateManyInput[] {
  const m = new Map<string, Prisma.GscSegmentWeekCreateManyInput>();
  for (const r of rows) {
    const device = r.device.toUpperCase();
    const country = r.country.toLowerCase();
    const k = `${r.kind}|${r.key}|${device}|${country}`;
    const prev = m.get(k);
    if (prev) {
      const imp = prev.impressions + r.impressions;
      prev.position = imp ? (prev.position * prev.impressions + r.position * r.impressions) / imp : prev.position;
      prev.clicks += r.clicks;
      prev.impressions = imp;
    } else m.set(k, { projectId, weekStart, kind: r.kind, key: r.key, device, country, clicks: r.clicks, impressions: r.impressions, position: r.position });
  }
  return [...m.values()];
}

/** GA4 açılış sayfası değerini envanter yoluna yaklaştırır: sorgu ve sondaki / atılır; "(not set)" korunur. */
export function landingPath(v: string): string {
  if (!v || !v.startsWith("/")) return v || "(not set)";
  const p = v.split("?")[0].replace(/\/+$/, "");
  return p || "/";
}

// ───────────────────────────── PageSpeed ─────────────────────────────

export async function runPagespeedBatch(projectId: string, opts: { jobId?: string | null } = {}) {
  const { row, config } = await integration(projectId, "PAGESPEED");
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } });
  const { importantPaths } = await getSetting(projectId, "alerts");
  const apiKey = await getSecret(projectId, secretKey("PAGESPEED", "apiKey"));
  // Anahtarsız çağrılar Google'ın herkesle paylaşılan kotasını kullanır ve pratikte hep doludur.
  if (!apiKey) throw new GoogleNotConfigured("PageSpeed API anahtarı girilmedi.");
  let ok = 0;
  let failed = 0;
  let lastError: string | null = null;
  paths: for (const path of importantPaths) {
    const url = normalizeUrl(path, project.siteUrl);
    if (!url) continue;
    for (const strategy of ["mobile", "desktop"] as const) {
      try {
        const m = await runPagespeed(url, strategy, apiKey);
        await prisma.psiResult.create({ data: { projectId, url, strategy, ...m } });
        ok++;
      } catch (e) {
        failed++;
        lastError = e instanceof Error ? e.message.slice(0, 500) : "Hata";
        await prisma.psiResult.create({ data: { projectId, url, strategy, error: lastError } });
        // Kota/anahtar hatasında kalan ölçümler de başarısız olur: dur.
        if (e instanceof GoogleError && (e.code === "quota" || e.code === "auth")) break paths;
      }
      if (opts.jobId) await touchJob(opts.jobId);
    }
  }
  await prisma.psiResult.deleteMany({ where: { projectId, measuredAt: { lt: new Date(Date.now() - 400 * DAY) } } });
  await markResult(row.id, config, ok === 0 && lastError ? new Error(lastError) : null);
  if (ok === 0 && lastError) throw new Error(lastError);
  return { ok, failed };
}

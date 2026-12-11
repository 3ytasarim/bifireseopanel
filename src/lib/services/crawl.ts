import type { PageType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { touchJob } from "@/lib/jobs/queue";
import { USER_AGENT } from "@/lib/providers/site";
import { extractPage, parseRobots } from "@/lib/site/extract";
import { evaluateIssues, type FoundIssue, type MeasuredPage } from "@/lib/site/issues";
import { normalizeUrl, pathOf } from "@/lib/site/url";

/**
 * Haftalık site taraması (worker'da çalışır; next/* yok).
 * Kibar tarama: tek eşzamanlı istek, istekler arası bekleme (varsayılan 1 sn), robots.txt kurallarına uyum,
 * yalnız projenin alan adı. Tohum: envanterde yayında olan sayfalar; bunlarda bulunan ama envanterde olmayan iç hedefler
 * de (sınırlı sayıda) ölçülür — kırık bağlantıları yakalamak için.
 */
const FETCH_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 3_000_000;
/** Envanter dışı keşfedilen hedeflerden en fazla bu kadarı ölçülür. */
const MAX_DISCOVERED = 400;

export type CrawlOptions = { delayMs?: number; fetchImpl?: typeof fetch; jobId?: string | null; limit?: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function crawlDelayMs() {
  const v = Number(process.env.CRAWL_DELAY_MS);
  return Number.isFinite(v) && v >= 200 ? v : 1000;
}

export type Fetched = MeasuredPage & {
  contentType: string | null;
  h1: string | null;
  wordCount: number;
  textHash: string | null;
  simhash: string | null;
  anchors: Map<string, string | null>;
};

/** Tek sayfayı yönlendirmeleri elle izleyerek ölçer (tarama ve günlük kontroller ortak). */
export async function fetchOne(url: string, fetchImpl: typeof fetch = fetch): Promise<Fetched> {
  const base: Fetched = {
    url,
    statusCode: 0,
    error: null,
    redirects: [],
    finalUrl: null,
    responseMs: null,
    title: null,
    metaDescription: null,
    canonical: null,
    robots: null,
    h1Count: 0,
    imagesMissingAlt: 0,
    links: [],
    isHtml: false,
    contentType: null,
    h1: null,
    wordCount: 0,
    textHash: null,
    simhash: null,
    anchors: new Map(),
  };
  let current = url;
  const started = Date.now();
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchImpl(current, {
        redirect: "manual",
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "tr-TR,tr;q=0.9" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        const next = normalizeUrl(res.headers.get("location")!, current);
        await res.body?.cancel().catch(() => undefined);
        base.redirects.push({ url: current, status: res.status });
        if (!next || hop === MAX_REDIRECTS) {
          base.statusCode = res.status;
          base.error = !next ? "Geçersiz yönlendirme adresi" : "Çok fazla yönlendirme";
          break;
        }
        current = next;
        continue;
      }
      base.statusCode = res.status;
      base.finalUrl = base.redirects.length ? current : null;
      base.responseMs = Date.now() - started;
      base.contentType = res.headers.get("content-type");
      base.isHtml = /text\/html|application\/xhtml/i.test(base.contentType ?? "");
      const headerRobots = res.headers.get("x-robots-tag");
      if (res.ok && base.isHtml) {
        const text = await readLimited(res, MAX_HTML_BYTES);
        const x = extractPage(text, current);
        Object.assign(base, {
          title: x.title,
          metaDescription: x.metaDescription,
          canonical: x.canonical,
          robots: [x.robots, headerRobots].filter(Boolean).join(", ") || null,
          h1Count: x.h1Count,
          h1: x.h1,
          wordCount: x.wordCount,
          textHash: x.textHash,
          simhash: x.simhash,
          imagesMissingAlt: x.imagesMissingAlt,
          links: x.internalLinks.map((l) => l.url),
          anchors: new Map(x.internalLinks.map((l) => [l.url, l.anchor])),
        });
      } else {
        await res.body?.cancel().catch(() => undefined);
        if (headerRobots) base.robots = headerRobots;
      }
      break;
    }
  } catch (e) {
    base.statusCode = 0;
    base.error = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "Zaman aşımı" : "Bağlantı hatası";
    base.responseMs = Date.now() - started;
  }
  return base;
}

async function readLimited(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

export type CrawlResult = { runId: string; crawled: number; discovered: number; links: number; issuesOpened: number; issuesResolved: number; skippedByRobots: number };

export async function runCrawl(projectId: string, opts: CrawlOptions = {}): Promise<CrawlResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const delay = opts.delayMs ?? crawlDelayMs();

  // Aynı anda iki tarama çalışmasın (elle + zamanlanmış). 3 saatten eski RUNNING kayıt yarım kalmış sayılır.
  const running = await prisma.crawlRun.findFirst({ where: { projectId, status: "RUNNING", startedAt: { gt: new Date(Date.now() - 3 * 3600_000) } }, select: { id: true } });
  if (running) throw new CrawlBusy("Başka bir tarama zaten çalışıyor.");
  await prisma.crawlRun.updateMany({ where: { projectId, status: "RUNNING" }, data: { status: "FAILED", error: "Yarım kaldı (süreç durdu).", finishedAt: new Date() } });

  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const inventory = await prisma.page.findMany({ where: { projectId, status: "PUBLISHED" }, select: { url: true, type: true }, orderBy: [{ type: "asc" }, { path: "asc" }] });
  if (!inventory.length) throw new Error("Envanter boş: önce site envanteri senkronu çalışmalı.");
  const listed = new Map<string, PageType>(inventory.map((p) => [p.url, p.type]));

  const run = await prisma.crawlRun.create({ data: { projectId, jobId: opts.jobId ?? null } });
  try {
    const robotsRes = await fetchImpl(new URL("/robots.txt", project.siteUrl).toString(), { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).catch(() => null);
    const robots = parseRobots(robotsRes?.ok ? await robotsRes.text() : "");

    const measured = new Map<string, Fetched>();
    const queue = inventory.map((p) => p.url).slice(0, opts.limit ?? Infinity);
    const queued = new Set(queue);
    let discovered = 0;
    let skippedByRobots = 0;
    let lastBeat = Date.now();

    while (queue.length) {
      const url = queue.shift()!;
      if (!robots.allowed(pathOf(url))) {
        skippedByRobots++;
        continue;
      }
      const page = await fetchOne(url, fetchImpl);
      measured.set(url, page);
      for (const to of page.links) {
        if (queued.has(to) || discovered >= MAX_DISCOVERED || opts.limit) continue;
        queued.add(to);
        queue.push(to);
        discovered++;
      }
      if (Date.now() - lastBeat > 60_000) {
        lastBeat = Date.now();
        if (opts.jobId) await touchJob(opts.jobId);
        await prisma.crawlRun.update({ where: { id: run.id }, data: { pagesCrawled: measured.size } });
      }
      if (queue.length) await sleep(delay);
    }

    // Ölçümler.
    const rows: Prisma.CrawlPageCreateManyInput[] = [...measured.values()].map((m) => ({
      runId: run.id,
      url: m.url,
      statusCode: m.statusCode,
      finalUrl: m.finalUrl,
      redirects: m.redirects as Prisma.InputJsonValue,
      responseMs: m.responseMs,
      contentType: m.contentType?.slice(0, 120) ?? null,
      title: m.title?.slice(0, 500) ?? null,
      metaDescription: m.metaDescription?.slice(0, 1000) ?? null,
      canonical: m.canonical,
      robots: m.robots?.slice(0, 200) ?? null,
      h1Count: m.h1Count,
      h1: m.h1,
      wordCount: m.wordCount,
      textHash: m.textHash,
      simhash: m.simhash,
      imagesMissingAlt: m.imagesMissingAlt,
      outLinks: m.links.length,
      inLinks: 0,
      error: m.error,
    }));
    const inbound = new Map<string, number>();
    for (const m of measured.values()) if (m.statusCode > 0 && m.statusCode < 400) for (const to of m.links) inbound.set(to, (inbound.get(to) ?? 0) + 1);
    for (const r of rows) r.inLinks = inbound.get(r.url) ?? 0;
    for (let i = 0; i < rows.length; i += 500) await prisma.crawlPage.createMany({ data: rows.slice(i, i + 500) });

    const links = await saveLinks(projectId, run.id, measured);
    const issues = await reconcileIssues(projectId, run.id, evaluateIssues(measured, listed), new Set([...measured.values()].filter((m) => m.statusCode > 0).map((m) => m.url)));
    await checkPlannedLinks(projectId, project.siteUrl);

    await prisma.crawlRun.update({
      where: { id: run.id },
      data: { status: "DONE", finishedAt: new Date(), pagesCrawled: measured.size, linksFound: links, issuesOpened: issues.opened, issuesResolved: issues.resolved },
    });
    // Eski tarama ölçümleri: son 8 tarama tutulur (sorun geçmişi CrawlIssue'da kalır).
    const old = await prisma.crawlRun.findMany({ where: { projectId, status: { not: "RUNNING" } }, orderBy: { startedAt: "desc" }, skip: 8, select: { id: true } });
    if (old.length) await prisma.crawlRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });

    return { runId: run.id, crawled: measured.size, discovered, links, issuesOpened: issues.opened, issuesResolved: issues.resolved, skippedByRobots };
  } catch (e) {
    await prisma.crawlRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), error: e instanceof Error ? e.message.slice(0, 500) : "Bilinmeyen hata" } });
    throw e;
  }
}

export class CrawlBusy extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrawlBusy";
  }
}

/** İç bağlantı tablosunu bu taramanın gördükleriyle eşitler (toplu SQL; on binlerce satırda tek tek yazmaz). */
async function saveLinks(projectId: string, runId: string, measured: Map<string, Fetched>) {
  const from: string[] = [];
  const to: string[] = [];
  const anchor: (string | null)[] = [];
  for (const m of measured.values()) {
    if (m.statusCode <= 0 || m.statusCode >= 400 || !m.isHtml || m.redirects.length) continue;
    for (const target of m.links) {
      from.push(m.url);
      to.push(target);
      anchor.push(m.anchors.get(target) ?? null);
    }
  }
  const crawledSources = [...measured.values()].filter((m) => m.statusCode > 0 && m.statusCode < 400 && m.isHtml && !m.redirects.length).map((m) => m.url);
  for (let i = 0; i < from.length; i += 2000) {
    const f = from.slice(i, i + 2000);
    const t = to.slice(i, i + 2000);
    const a = anchor.slice(i, i + 2000);
    await prisma.$executeRaw`
      INSERT INTO internal_links (id, "projectId", "fromUrl", "toUrl", anchor, active, "firstSeenAt", "lastSeenAt", "lastRunId")
      SELECT gen_random_uuid(), ${projectId}::uuid, x.f, x.t, x.a, true, now(), now(), ${runId}::uuid
      FROM unnest(${f}::text[], ${t}::text[], ${a}::text[]) AS x(f, t, a)
      ON CONFLICT ("projectId", "fromUrl", "toUrl")
      DO UPDATE SET active = true, "lastSeenAt" = now(), "lastRunId" = EXCLUDED."lastRunId", anchor = COALESCE(EXCLUDED.anchor, internal_links.anchor)`;
  }
  // Bu taramada başarıyla ölçülen kaynak sayfalardaki, artık görülmeyen bağlantılar pasif olur.
  for (let i = 0; i < crawledSources.length; i += 2000) {
    await prisma.internalLink.updateMany({
      where: { projectId, fromUrl: { in: crawledSources.slice(i, i + 2000) }, active: true, OR: [{ lastRunId: null }, { lastRunId: { not: runId } }] },
      data: { active: false },
    });
  }
  return from.length;
}

/**
 * Bulunan sorunları kalıcı kayıtla eşitler: yeni → açılır, kapanmış → yeniden açılır,
 * açık olup artık bulunmayan → yalnız URL'si bu taramada ölçüldüyse kapanır.
 */
async function reconcileIssues(projectId: string, runId: string, found: FoundIssue[], measuredUrls: Set<string>) {
  const now = new Date();
  const existing = await prisma.crawlIssue.findMany({ where: { projectId }, select: { id: true, type: true, url: true, resolvedAt: true, detail: true, severity: true } });
  const key = (t: string, u: string) => `${t}\u0000${u}`;
  const byKey = new Map(existing.map((e) => [key(e.type, e.url), e]));
  const foundKeys = new Set(found.map((f) => key(f.type, f.url)));
  let opened = 0;
  let resolved = 0;

  const creates: Prisma.CrawlIssueCreateManyInput[] = [];
  const touches: { id: string; reopen: boolean; changed: boolean; detail: Prisma.InputJsonValue; severity: FoundIssue["severity"] }[] = [];
  for (const f of found) {
    const e = byKey.get(key(f.type, f.url));
    if (!e) {
      creates.push({ projectId, type: f.type, severity: f.severity, url: f.url, detail: f.detail as Prisma.InputJsonValue, firstSeenAt: now, lastSeenAt: now, lastRunId: runId });
      opened++;
    } else {
      touches.push({ id: e.id, reopen: Boolean(e.resolvedAt), changed: JSON.stringify(e.detail) !== JSON.stringify(f.detail) || e.severity !== f.severity, detail: f.detail as Prisma.InputJsonValue, severity: f.severity });
      if (e.resolvedAt) opened++;
    }
  }
  for (let i = 0; i < creates.length; i += 1000) await prisma.crawlIssue.createMany({ data: creates.slice(i, i + 1000), skipDuplicates: true });

  const plain = touches.filter((t) => !t.reopen).map((t) => t.id);
  for (let i = 0; i < plain.length; i += 2000) await prisma.crawlIssue.updateMany({ where: { id: { in: plain.slice(i, i + 2000) } }, data: { lastSeenAt: now, lastRunId: runId } });
  for (const t of touches) {
    if (t.reopen) await prisma.crawlIssue.update({ where: { id: t.id }, data: { resolvedAt: null, reopenCount: { increment: 1 }, lastSeenAt: now, lastRunId: runId, detail: t.detail, severity: t.severity } });
  }
  // Ayrıntısı (ör. kopya başlık listesi) değişen açık sorunlar güncellenir.
  for (const t of touches) if (!t.reopen && t.changed) await prisma.crawlIssue.update({ where: { id: t.id }, data: { detail: t.detail, severity: t.severity } });

  const toResolve = existing.filter((e) => !e.resolvedAt && !foundKeys.has(key(e.type, e.url)) && measuredUrls.has(e.url)).map((e) => e.id);
  for (let i = 0; i < toResolve.length; i += 2000) await prisma.crawlIssue.updateMany({ where: { id: { in: toResolve.slice(i, i + 2000) } }, data: { resolvedAt: now, lastRunId: runId } });
  resolved = toResolve.length;
  return { opened, resolved };
}

/** Takvimdeki planlanan bağlantılar: kaynak sayfa canlıda bağlantıyı veriyorsa "uygulandı"; artık vermiyorsa geri alınır. */
async function checkPlannedLinks(projectId: string, siteUrl: string) {
  const planned = await prisma.plannedLink.findMany({ where: { planItem: { projectId } }, include: { planItem: { select: { page: { select: { url: true, status: true } } } } } });
  if (!planned.length) return;
  const nos = planned.filter((p) => p.toPath.startsWith("no:")).map((p) => Number(p.toPath.slice(3)));
  const guidePages = nos.length ? await prisma.page.findMany({ where: { projectId, guideNo: { in: nos }, status: "PUBLISHED" }, select: { guideNo: true, url: true } }) : [];
  const byNo = new Map(guidePages.map((g) => [g.guideNo!, g.url]));
  const now = new Date();
  for (const p of planned) {
    const from = p.planItem.page?.status === "PUBLISHED" ? p.planItem.page.url : null;
    const target = p.toPath.startsWith("no:") ? (byNo.get(Number(p.toPath.slice(3))) ?? null) : normalizeUrl(p.toPath, siteUrl);
    const live = from && target ? await prisma.internalLink.findFirst({ where: { projectId, fromUrl: from, toUrl: target, active: true }, select: { id: true } }) : null;
    await prisma.plannedLink.update({ where: { id: p.id }, data: { lastCheckedAt: now, appliedAt: live ? (p.appliedAt ?? now) : null } });
  }
}

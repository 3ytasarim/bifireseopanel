import "server-only";
import { DataForSeoNotConfigured, EndpointDisabled, RunRefused, dataForSeoClient, endpointOn, endpointStates } from "./dataforseo-client";
import { reserveBudget, withReservation } from "./budget";
import type { Prisma, SerpDevice, SerpType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSecret } from "@/lib/secrets";
import { getSetting } from "@/lib/settings";
import { secretKey } from "@/lib/integrations/catalog";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { getSerpTask, liveSerp, postSerpTasks, tasksReady, type ClientOpts, type Creds, type SerpKind, type SerpResult, type SerpTaskInput } from "@/lib/providers/dataforseo-serp";
import { MAPS_DEPTH, ORGANIC_DEPTH, estimateRunCost, mapsCoordinate, normalizeDomain, parseSerp, round6 } from "@/lib/serp/core";
import { MAIN_LOCATION, activeExtras, organicCoordinate, type ExtraLocation } from "@/lib/serp/locations";

/**
 * Sıralama ölçümü (DataForSEO SERP). next/* içe aktarmaz: worker ve web ortak kullanır.
 *
 * Zamanlı ölçüm (standart kuyruk, ucuz):
 *   startRun → görev satırları (PENDING) → postRun (task_post, ücret burada) → collectRun (5 dk'da bir, ücretsiz)
 * Elle "şimdi ölç" (canlı kuyruk, anında): startRun(live) → serp.live işi → runLive.
 *
 * Çift ödeme koruması: her görev gönderilmeden önce `postedAt` yazılır; tekrar denemede `postedAt` dolu görev yeniden
 * gönderilmez. Yanıt kaydedilemeden kopan görev, toplama sırasında `tag` (= bizim görev kimliğimiz) ile bulunur.
 */

export { DataForSeoNotConfigured };
export { RunRefused };

/** Standart kuyrukta sonuç beklenen en uzun süre. */
export const RUN_TIMEOUT_MS = 6 * 3600_000;
/** Toplama aralığı. */
export const COLLECT_EVERY_MS = 5 * 60_000;
/** Elle canlı ölçümde tek seferde en fazla kelime. */
export const LIVE_MAX_KEYWORDS = 25;

const KIND: Record<SerpType, SerpKind> = { ORGANIC: "organic", MAPS: "maps" };
const DEVICE = { DESKTOP: "desktop", MOBILE: "mobile" } as const;

/** `collect`: yalnız ücretsiz sonuç alma (tasks_ready/task_get); ödenmiş görevler uç sonradan pasif yapılsa da toplanır. */
async function client(projectId: string, collect = false): Promise<{ creds: Creds; opts: ClientOpts }> {
  return dataForSeoClient(projectId, collect ? {} : { needs: ["serp.google_organic", "serp.google_maps"] });
}

/** Hangi SERP uçları etkin (tahmin ve plan pasif ucu saymaz). */
async function serpOn(projectId: string) {
  const state = await endpointStates(projectId);
  return { organic: endpointOn("serp.google_organic", state), maps: endpointOn("serp.google_maps", state) };
}

export async function dataForSeoConfigured(projectId: string) {
  const [login, password] = await Promise.all([getSecret(projectId, secretKey("DATAFORSEO", "login")), getSecret(projectId, secretKey("DATAFORSEO", "password"))]);
  return Boolean(login && password);
}

type PlannedTask = { keywordId: string; type: SerpType; device: SerpDevice; depth: number; location: string };

/**
 * Ölçüm planı: her kelime × ayarlı cihazlar (organik) + masaüstü Maps, ana konumda ve her ek konumda (konumun kendi
 * organik/harita seçimiyle). Pasif uç plana girmez.
 */
export function planTasks(keywordIds: string[], devices: ("mobile" | "desktop")[], on: { organic: boolean; maps: boolean }, extras: Pick<ExtraLocation, "key" | "organic" | "maps">[] = []): PlannedTask[] {
  const out: PlannedTask[] = [];
  const places = [{ key: MAIN_LOCATION, organic: true, maps: true }, ...extras];
  for (const keywordId of keywordIds) {
    for (const p of places) {
      if (on.organic && p.organic) for (const d of devices) out.push({ keywordId, type: "ORGANIC", device: d === "mobile" ? "MOBILE" : "DESKTOP", depth: ORGANIC_DEPTH, location: p.key });
      if (on.maps && p.maps) out.push({ keywordId, type: "MAPS", device: "DESKTOP", depth: MAPS_DEPTH, location: p.key });
    }
  }
  return out;
}

/** Ölçülecek kelimeler ve tahmini maliyet (onay ekranı ve iş öncesi kontrol). */
export async function estimateFor(projectId: string, keywordIds: string[] | null, live: boolean) {
  const [measurement, count, on, locs] = await Promise.all([
    getSetting(projectId, "measurement"),
    keywordIds ? Promise.resolve(keywordIds.length) : prisma.keyword.count({ where: { projectId, active: true } }),
    serpOn(projectId),
    getSetting(projectId, "locations"),
  ]);
  // "Şimdi ölç" yalnız ana konumu ölçer; zamanlı ölçüm aktif ek konumları da kapsar.
  const extras = live ? [] : activeExtras(locs);
  return { keywords: count, locations: 1 + extras.length, estimatedUsd: estimateRunCost({ keywords: count, organicDevices: on.organic ? measurement.devices.length : 0, maps: on.maps, live, extras }) };
}

/**
 * Çalıştırmayı oluşturur (görev satırları PENDING). Ağ çağrısı yapmaz.
 * Reddeder: kimlik yok, aktif kelime yok, üst sınır aşılıyor, aynı türde açık çalıştırma var.
 */
export async function startRun(
  projectId: string,
  input: { trigger: "SCHEDULED" | "MANUAL"; live: boolean; keywordIds?: string[]; jobId?: string | null; createdById?: string | null },
) {
  await client(projectId); // kimlik + en az bir SERP ucu etkin olmalı (yoksa çalıştırma hiç açılmaz)
  const [measurement, balance, locs] = await Promise.all([getSetting(projectId, "measurement"), getSetting(projectId, "balance"), getSetting(projectId, "locations")]);
  const extras = input.live ? [] : activeExtras(locs);
  const keywords = await prisma.keyword.findMany({
    where: { projectId, active: true, ...(input.keywordIds ? { id: { in: input.keywordIds } } : {}) },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  if (!keywords.length) throw new RunRefused(input.keywordIds ? "Seçili kelimeler arasında aktif kelime yok." : "Aktif kelime yok. Önce Anahtar Kelimeler'den kelime ekleyin.");
  if (input.live && keywords.length > LIVE_MAX_KEYWORDS) throw new RunRefused(`"Şimdi ölç" tek seferde en fazla ${LIVE_MAX_KEYWORDS} kelime ölçer.`);

  const on = await serpOn(projectId);
  const estimatedUsd = estimateRunCost({ keywords: keywords.length, organicDevices: on.organic ? measurement.devices.length : 0, maps: on.maps, live: input.live, extras });
  if (estimatedUsd > balance.maxCostPerRunUsd) {
    throw new RunRefused(`Tahmini maliyet (${estimatedUsd.toFixed(4)} USD) tek çalıştırma üst sınırını (${balance.maxCostPerRunUsd} USD) aşıyor. Kelime ya da ek konum sayısını azaltın ya da sınırı Ayarlar › Bakiye'den yükseltin.`);
  }
  await closeStaleRuns(projectId);
  const open = await prisma.serpRun.findFirst({ where: { projectId, status: "RUNNING", live: input.live }, select: { id: true } });
  if (open) throw new RunRefused("Süren bir ölçüm var. Bitince yeniden deneyin.");

  const planned = planTasks(
    keywords.map((k) => k.id),
    measurement.devices,
    on,
    extras,
  );
  const resv = await reserveBudget(projectId, {
    family: "serp",
    label: input.live ? `Sıralama · şimdi ölç (${keywords.length} kelime)` : `Sıralama ölçümü (${keywords.length} kelime${extras.length ? `, ${1 + extras.length} konum` : ""})`,
    estimatedUsd,
    trigger: input.trigger,
    createdById: input.createdById,
    query: { kind: input.live ? "live" : "standard", inputs: { keywords: keywords.map((k) => k.id), devices: on.organic ? measurement.devices : [], maps: on.maps, location: measurement.locationCode, lang: measurement.languageCode, extraLocations: extras.map((x) => x.key) } },
  });
  return withReservation(resv, "serp", () => prisma.serpRun.create({
    data: {
      projectId,
      jobId: input.jobId ?? null,
      trigger: input.trigger,
      live: input.live,
      estimatedUsd,
      taskCount: planned.length,
      createdById: input.createdById ?? null,
      tasks: { create: planned },
    },
    select: { id: true, taskCount: true, estimatedUsd: true },
  }));
}

/**
 * Takılı kalan çalıştırmaları kapatır: canlı ölçüm işi 30 dk içinde çalışmadıysa (ör. bakiye eşiği nedeniyle atlandı)
 * ya da standart çalıştırma zaman aşımından 1 saat sonra hâlâ açıksa (toplama işi kayboldu).
 */
export async function closeStaleRuns(projectId: string, now = new Date()) {
  const stale = await prisma.serpRun.findMany({
    where: {
      projectId,
      status: "RUNNING",
      OR: [
        { live: true, startedAt: { lt: new Date(now.getTime() - 30 * 60_000) } },
        { live: false, startedAt: { lt: new Date(now.getTime() - RUN_TIMEOUT_MS - 3600_000) } },
      ],
    },
    select: { id: true },
  });
  for (const r of stale) {
    await prisma.serpTask.updateMany({ where: { runId: r.id, status: "PENDING" }, data: { status: "TIMEOUT", error: "Ölçüm işi zamanında çalışmadı." } });
    await refreshRun(r.id, now);
  }
  return stale.length;
}

async function taskInputs(projectId: string, tasks: { id: string; type: SerpType; device: SerpDevice; depth: number; location: string; keyword: { text: string } }[]): Promise<SerpTaskInput[]> {
  const [m, locs] = await Promise.all([getSetting(projectId, "measurement"), getSetting(projectId, "locations")]);
  const coord = mapsCoordinate(m.mapsLat, m.mapsLng, m.mapsZoom);
  const byKey = new Map(locs.list.map((l) => [l.key, l]));
  return tasks.map((t) => {
    const base = { tag: t.id, keyword: t.keyword.text, device: DEVICE[t.device], depth: t.depth, languageCode: m.languageCode };
    const extra = t.location === MAIN_LOCATION ? null : byKey.get(t.location);
    // Ek konum ayardan silinmişse görev ana konuma düşmez (dropOrphans önceden kapatır).
    if (t.location !== MAIN_LOCATION && !extra) throw new Error(`Ek konum ayarlarda yok: ${t.location}`);
    if (t.type === "ORGANIC") return extra ? { ...base, locationCoordinate: organicCoordinate(extra.lat, extra.lng) } : { ...base, locationCode: m.locationCode };
    return { ...base, locationCoordinate: extra ? mapsCoordinate(extra.lat, extra.lng, extra.zoom) : coord };
  });
}

/** Ayarlardan silinmiş ek konumun bekleyen görevlerini ücret almadan kapatır; kalanları döndürür. */
async function dropOrphans<T extends { id: string; location: string }>(projectId: string, tasks: T[]): Promise<T[]> {
  const locs = await getSetting(projectId, "locations");
  const known = new Set([MAIN_LOCATION, ...locs.list.map((l) => l.key)]);
  const orphan = tasks.filter((t) => !known.has(t.location));
  if (orphan.length) await prisma.serpTask.updateMany({ where: { id: { in: orphan.map((t) => t.id) } }, data: { status: "FAILED", error: "Ek konum ayarlardan silindi; görev gönderilmedi." } });
  return tasks.filter((t) => known.has(t.location));
}

async function logUsage(projectId: string, jobId: string | null, endpoint: string, costUsd: number, units: number, ok: boolean) {
  await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint, costUsd: round6(costUsd), units, ok } });
}

/** Standart kuyruk: gönderilmemiş görevleri gönderir. */
export async function postRun(runId: string, jobId: string | null = null) {
  const run = await prisma.serpRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== "RUNNING" || run.live) return { posted: 0, failed: 0 };
  const { creds, opts } = await client(run.projectId);
  let posted = 0;
  let failed = 0;
  for (const type of ["ORGANIC", "MAPS"] as const) {
    const tasks = await dropOrphans(run.projectId, await prisma.serpTask.findMany({ where: { runId, type, status: "PENDING", postedAt: null }, include: { keyword: { select: { text: true } } } }));
    if (!tasks.length) continue;
    const inputs = await taskInputs(run.projectId, tasks);
    // Önce "gönderildi" işareti: yanıt kaydedilemeden süreç ölürse tekrar denemede görev yeniden ödenmez.
    await prisma.serpTask.updateMany({ where: { id: { in: tasks.map((t) => t.id) } }, data: { postedAt: new Date() } });
    let results;
    try {
      results = await postSerpTasks(creds, KIND[type], inputs, opts);
    } catch (e) {
      if (e instanceof EndpointDisabled) {
        // Bu tür (organik ya da harita) pasif: ücret yok; görevler gerekçesiyle kapanır, diğer tür sürer.
        await prisma.serpTask.updateMany({ where: { id: { in: tasks.map((t) => t.id) } }, data: { postedAt: null, status: "FAILED", error: e.message.slice(0, 300) } });
        failed += tasks.length;
        continue;
      }
      if (e instanceof DataForSeoError && e.uncertain) {
        // Yanıt yok: görevler kabul edilmiş olabilir. "Gönderildi" işareti kalır (yeniden ödenmez), iş doğrulama bekler.
        await prisma.serpTask.updateMany({ where: { id: { in: tasks.map((t) => t.id) } }, data: { error: "Gönderim yanıtı alınamadı; ücret alınmış olabilir." } });
        await logUsage(run.projectId, jobId, `serp/google/${KIND[type]}/task_post`, 0, tasks.length, false);
        throw e;
      }
      // Hiçbir görev kabul edilmedi (kimlik/bakiye/kod hatası): işaret geri alınır, iş tekrar denenebilir.
      await prisma.serpTask.updateMany({ where: { id: { in: tasks.map((t) => t.id) } }, data: { postedAt: null } });
      await logUsage(run.projectId, jobId, `serp/google/${KIND[type]}/task_post`, 0, tasks.length, false);
      throw e;
    }
    const cost = results.reduce((s, r) => s + r.costUsd, 0);
    await logUsage(run.projectId, jobId, `serp/google/${KIND[type]}/task_post`, cost, results.filter((r) => r.ok).length, results.every((r) => r.ok));
    await prisma.$transaction(
      results.map((r) =>
        prisma.serpTask.update({
          where: { id: r.tag },
          data: r.ok ? { providerTaskId: r.providerTaskId, costUsd: r.costUsd } : { status: "FAILED", error: r.error, costUsd: r.costUsd, providerTaskId: r.providerTaskId },
        }),
      ),
    );
    posted += results.filter((r) => r.ok).length;
    failed += results.filter((r) => !r.ok).length;
  }
  await refreshRun(runId);
  return { posted, failed };
}

type SaveCtx = { projectId: string; siteDomain: string; siteName: string; competitors: { id: string; domain: string; mapsName: string | null }[] };

async function saveCtx(projectId: string): Promise<SaveCtx> {
  const [project, competitors] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true, name: true } }),
    prisma.competitor.findMany({ where: { projectId, active: true }, select: { id: true, domain: true, mapsName: true } }),
  ]);
  const siteDomain = normalizeDomain(project.siteUrl);
  if (!siteDomain) throw new Error("Proje site adresi geçersiz.");
  // Maps eşleşmesi için markanın ilk kelimesi ("Bifire Şömine" → "Bifire"): ilan adı "Bifire Şömine & Barbekü" de olsa tutar.
  const siteName = project.name.split(/\s+/)[0] ?? project.name;
  return { projectId, siteDomain, siteName, competitors };
}

/** Tek görevin sonucunu kaydeder (tekrar çağrılırsa önceki gözlemlerin yerine yazar). */
async function saveResult(ctx: SaveCtx, task: { id: string; keywordId: string; type: SerpType; device: SerpDevice; location: string }, result: SerpResult, costUsd: number | null) {
  const parsed = parseSerp(KIND[task.type], result, {
    siteDomain: ctx.siteDomain,
    siteName: ctx.siteName,
    competitors: ctx.competitors.map((c) => ({ competitorId: c.id, domain: c.domain, mapsName: c.mapsName })),
  });
  const measuredAt = result.datetime ? safeDate(result.datetime) : new Date();
  const rows = [parsed.self, ...parsed.competitors].map((h) => ({
    projectId: ctx.projectId,
    keywordId: task.keywordId,
    taskId: task.id,
    competitorId: h.competitorId,
    type: task.type,
    device: task.device,
    location: task.location,
    measuredAt,
    position: h.position,
    absPosition: h.absPosition,
    url: h.url,
    title: h.title,
  }));
  const snapshot = {
    projectId: ctx.projectId,
    keywordId: task.keywordId,
    type: task.type,
    device: task.device,
    location: task.location,
    measuredAt,
    checkUrl: parsed.checkUrl,
    itemsCount: parsed.itemsCount,
    features: parsed.features,
    items: { items: parsed.items, topDomains: parsed.topDomains } as unknown as Prisma.InputJsonValue,
  };
  await prisma.$transaction([
    prisma.rankObservation.deleteMany({ where: { taskId: task.id } }),
    prisma.rankObservation.createMany({ data: rows }),
    prisma.serpSnapshot.upsert({ where: { taskId: task.id }, create: { taskId: task.id, ...snapshot }, update: snapshot }),
    prisma.serpTask.update({ where: { id: task.id }, data: { status: "DONE", collectedAt: new Date(), error: null, ...(costUsd !== null ? { costUsd } : {}) } }),
    ...(task.location === MAIN_LOCATION ? [prisma.keyword.update({ where: { id: task.keywordId }, data: { lastMeasuredAt: measuredAt } })] : []),
  ]);
}

function safeDate(s: string) {
  // DataForSEO: "2026-12-06 03:14:22 +00:00"
  const d = new Date(s.replace(" +00:00", "Z").replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/**
 * Hazır sonuçları toplar (ücretsiz). Önce tasks_ready; çalıştırma 60 dk'yı geçtiyse kalanlar tek tek sorulur.
 * 6 saat dolunca kalanlar zaman aşımına düşer.
 */
export async function collectRun(runId: string, now = new Date()) {
  const run = await prisma.serpRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== "RUNNING" || run.live) return { collected: 0, pending: 0, finished: run.status !== "RUNNING" };
  const { creds, opts } = await client(run.projectId, true);
  const ctx = await saveCtx(run.projectId);
  let collected = 0;
  const age = now.getTime() - run.startedAt.getTime();

  for (const type of ["ORGANIC", "MAPS"] as const) {
    const pending = await prisma.serpTask.findMany({ where: { runId, type, status: "PENDING", postedAt: { not: null } } });
    if (!pending.length) continue;
    const ready = await tasksReady(creds, KIND[type], opts);
    const byProvider = new Map(ready.map((r) => [r.id, r]));
    const byTag = new Map(ready.filter((r) => r.tag).map((r) => [r.tag!, r]));
    const targets: { task: (typeof pending)[number]; providerId: string }[] = [];
    for (const t of pending) {
      const r = (t.providerTaskId && byProvider.get(t.providerTaskId)) || byTag.get(t.id);
      if (r) targets.push({ task: t, providerId: r.id });
      else if (age > 60 * 60_000 && t.providerTaskId) targets.push({ task: t, providerId: t.providerTaskId });
    }
    for (const { task, providerId } of targets.slice(0, 200)) {
      const got = await getSerpTask(creds, KIND[type], providerId, opts);
      if (got.state === "pending") continue;
      if (got.state === "failed") {
        await prisma.serpTask.update({ where: { id: task.id }, data: { status: "FAILED", error: got.error, providerTaskId: task.providerTaskId ?? providerId } });
        continue;
      }
      if (!task.providerTaskId) await prisma.serpTask.update({ where: { id: task.id }, data: { providerTaskId: providerId } });
      await saveResult(ctx, task, got.result, null);
      collected++;
    }
  }

  if (age > RUN_TIMEOUT_MS) {
    await prisma.serpTask.updateMany({ where: { runId, status: "PENDING" }, data: { status: "TIMEOUT", error: "Sonuç 6 saat içinde gelmedi." } });
  }
  const r = await refreshRun(runId, now);
  return { collected, pending: r.pending, finished: r.finished };
}

/** Canlı ölçüm: görevleri sırayla çalıştırır. Bir görevin hatası diğerlerini durdurmaz; kimlik/bakiye hatası durdurur. */
export async function runLive(runId: string, jobId: string | null = null) {
  const run = await prisma.serpRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== "RUNNING" || !run.live) return { done: 0, failed: 0 };
  const { creds, opts } = await client(run.projectId);
  const ctx = await saveCtx(run.projectId);
  const tasks = await dropOrphans(run.projectId, await prisma.serpTask.findMany({ where: { runId, status: "PENDING", postedAt: null }, include: { keyword: { select: { text: true } } } }));
  const inputs = await taskInputs(run.projectId, tasks);
  let done = 0;
  let failed = 0;
  for (const [i, task] of tasks.entries()) {
    await prisma.serpTask.update({ where: { id: task.id }, data: { postedAt: new Date() } });
    const endpoint = `serp/google/${KIND[task.type]}/live/advanced`;
    try {
      const r = await liveSerp(creds, KIND[task.type], inputs[i], opts);
      const cost = r.costUsd ?? 0;
      await logUsage(run.projectId, jobId, endpoint, cost, 1, r.state === "ready");
      if (r.state === "ready") {
        await saveResult(ctx, task, r.result, cost);
        done++;
      } else {
        await prisma.serpTask.update({ where: { id: task.id }, data: { status: "FAILED", error: r.state === "failed" ? r.error : "Sonuç gelmedi.", costUsd: cost } });
        failed++;
      }
    } catch (e) {
      if (!(e instanceof EndpointDisabled)) await logUsage(run.projectId, jobId, endpoint, 0, 1, false);
      const message = e instanceof DataForSeoError || e instanceof EndpointDisabled ? e.message : "Beklenmeyen hata.";
      await prisma.serpTask.update({ where: { id: task.id }, data: { status: "FAILED", error: message } });
      failed++;
      // Kimlik ya da bakiye hatası: kalan görevler de başarısız olur, boşuna denenmez.
      if (e instanceof DataForSeoError && e.code !== null && (e.code === 40100 || (e.code >= 40200 && e.code < 40300))) {
        await prisma.serpTask.updateMany({ where: { runId, status: "PENDING" }, data: { status: "FAILED", error: message } });
        break;
      }
    }
  }
  await refreshRun(runId);
  return { done, failed };
}

/** Sayaçları ve maliyeti görevlerden yeniden hesaplar; bekleyen görev kalmadıysa çalıştırmayı kapatır. */
export async function refreshRun(runId: string, now = new Date()) {
  const groups = await prisma.serpTask.groupBy({ by: ["status"], where: { runId }, _count: { _all: true }, _sum: { costUsd: true } });
  const count = (s: string) => groups.find((g) => g.status === s)?._count._all ?? 0;
  const actualUsd = groups.reduce((s, g) => s + Number(g._sum.costUsd ?? 0), 0);
  const pending = count("PENDING");
  const doneCount = count("DONE");
  const failedCount = count("FAILED") + count("TIMEOUT");
  const finished = pending === 0;
  await prisma.serpRun.update({
    where: { id: runId },
    data: {
      doneCount,
      failedCount,
      actualUsd: round6(actualUsd),
      ...(finished ? { status: failedCount === 0 ? "DONE" : doneCount > 0 ? "PARTIAL" : "FAILED", finishedAt: now } : {}),
    },
  });
  return { pending, finished, doneCount, failedCount };
}

// ───────────── İş girişleri ─────────────

/** Zamanlı haftalık ölçüm: çalıştırma aç, gönder, toplama işini kur. */
export async function runScheduledSerp(projectId: string, jobId: string) {
  // İş tekrar deneniyorsa aynı işin açtığı çalıştırmayı sürdür.
  const existing = await prisma.serpRun.findFirst({ where: { projectId, jobId, status: "RUNNING" }, select: { id: true } });
  const run = existing ?? (await startRun(projectId, { trigger: "SCHEDULED", live: false, jobId }));
  const posted = await postRun(run.id, jobId);
  const state = await prisma.serpRun.findUniqueOrThrow({ where: { id: run.id }, select: { status: true, estimatedUsd: true } });
  if (state.status === "RUNNING") await scheduleCollect(projectId, run.id);
  return { runId: run.id, ...posted, estimatedUsd: Number(state.estimatedUsd) };
}

export async function scheduleCollect(projectId: string, runId: string, delayMs = COLLECT_EVERY_MS) {
  await enqueue({ type: "serp.collect", projectId, payload: { runId }, runAt: new Date(Date.now() + delayMs), maxAttempts: 5 });
}

/** Elle canlı ölçüm: çalıştırmayı açar ve worker'a iş bırakır. */
export async function requestLiveMeasure(projectId: string, keywordIds: string[], actorId: string) {
  const [bal, settings] = await Promise.all([latestBalance(), getSetting(projectId, "balance")]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, settings.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan \"Bağlantıyı test et\"e basın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
  const run = await startRun(projectId, { trigger: "MANUAL", live: true, keywordIds, createdById: actorId });
  await enqueue({ type: "serp.live", projectId, payload: { runId: run.id }, paid: true, maxAttempts: 1, createdById: actorId });
  return run;
}

export function runIdFrom(payload: Prisma.JsonValue): string {
  const id = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).runId : null;
  if (typeof id !== "string") throw new Error("İş yükünde runId yok.");
  return id;
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { enqueue } from "@/lib/jobs/queue";
import { paidAllowed } from "@/lib/balance";
import { RuleError } from "@/lib/errors";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import type { ClientOpts, Creds } from "@/lib/providers/dataforseo-serp";
import { businessInfoLive, getReviewTask, postReviewTask, type BusinessInfo } from "@/lib/providers/dataforseo-business";
import { estimateWeekly, INFO_LIVE_USD, lowReviewAlerts, MAX_COMPETITOR_PROFILES, parseProfileQuery, REVIEWS_FIRST_DEPTH, REVIEWS_WEEKLY_DEPTH, reviewRows, round6 } from "@/lib/gbp/core";
import { GBP_ALERT_PREFIX, notifyAlerts } from "./checks";
import { RunRefused } from "./serp";
import { reservedSync } from "./budget";
import { EndpointDisabled, dataForSeoClient } from "./dataforseo-client";

/**
 * İşletme profili ve yorumlar (Faz 4 Adım 1). next/* içe aktarmaz: worker ve web ortak kullanır.
 *  - Profil eşleme: kullanıcı ad/şehir, Maps bağlantısı, cid ya da place_id girer → canlı arama → bulunan işletme onaya sunulur.
 *  - Haftalık (gbp.weekly): her onaylı profil için canlı bilgi (puan, yorum sayısı, kategori, foto, sahiplenme).
 *    Kendi profilimiz için yorum görevi gönderilir; gbp.collect birkaç dakika sonra toplar.
 *  - Yeni, yanıtsız 1–2 yıldızlı yorum → "Yüksek" uyarı + e-posta; sahibi yanıtlayınca uyarı kapanır.
 */

export const ALERT_GBP_LOW_REVIEW = `${GBP_ALERT_PREFIX}low_review`;
const COLLECT_EVERY_MS = 5 * 60_000;
const COLLECT_MAX_ATTEMPTS = 24;
/** Aynı profil bu süre içinde ölçüldüyse yeniden ödeme yapılmaz (iş tekrar denemesi). */
const FRESH_MS = 6 * 3600_000;

type Client = { creds: Creds; opts: ClientOpts };
export type GbpDeps = { client?: Client; now?: Date; fetchImpl?: typeof fetch };

/** Yalnız bu kısa bağlantı alan adları açılır (başka adrese istek atılmaz). */
const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);

/** "Paylaş" kısa bağlantısını tek yönlendirme adımıyla uzun Haritalar adresine çevirir; olmazsa girdiyi aynen döndürür. */
async function expandShortLink(raw: string, fetchImpl: typeof fetch = fetch) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  if (u.protocol !== "https:" || !SHORT_HOSTS.has(u.hostname)) return raw;
  try {
    const res = await fetchImpl(u.toString(), { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10_000), cache: "no-store" });
    const loc = res.headers.get("location");
    return loc && /^https:\/\/(www\.)?google\.[a-z.]+\/maps/i.test(loc) ? loc : raw;
  } catch {
    return raw;
  }
}

/** `collect`: yalnız ücretsiz yorum sonucu alma; ödenmiş görevler uç sonradan pasif yapılsa da toplanır. */
async function client(projectId: string, deps?: GbpDeps, collect = false): Promise<Client> {
  if (deps?.client) return deps.client;
  return dataForSeoClient(projectId, collect ? {} : { needs: ["business_data.google_business_info", "reviews.google"] });
}

async function location(projectId: string) {
  const m = await getSetting(projectId, "measurement");
  return { locationCode: m.locationCode, languageCode: m.languageCode };
}

async function usage(projectId: string, jobId: string | null, endpoint: string, costUsd: number, units: number, ok: boolean) {
  await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint, costUsd: round6(costUsd), units, ok } });
}

async function assertPaidAllowed(projectId: string) {
  const [bal, settings] = await Promise.all([latestBalance(), getSetting(projectId, "balance")]);
  const value = bal ? Number(bal.balanceUsd) : null;
  if (!paidAllowed(value, settings.pausePaidBelowUsd)) {
    throw new RunRefused(value === null ? "DataForSEO bakiyesi henüz okunmadı. Ayarlar › Entegrasyonlar'dan bağlantıyı doğrulayın." : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin altında.`);
  }
}

const keywordOf = (p: { cid: string | null; placeId: string | null; query: string }) => (p.cid ? `cid:${p.cid}` : p.placeId ? `place_id:${p.placeId}` : p.query);

function snapshotData(projectId: string, profileId: string, info: BusinessInfo, costUsd: number, takenAt: Date) {
  return {
    profileId,
    projectId,
    takenAt,
    rating: info.rating,
    votes: info.votes,
    distribution: (info.distribution ?? undefined) as Prisma.InputJsonValue | undefined,
    category: info.category,
    additionalCategories: info.additionalCategories,
    totalPhotos: info.totalPhotos,
    isClaimed: info.isClaimed,
    workStatus: info.workStatus,
    costUsd: round6(costUsd),
  };
}

const profileFields = (info: BusinessInfo) => ({
  cid: info.cid,
  placeId: info.placeId,
  title: info.title,
  address: info.address,
  category: info.category,
  phone: info.phone,
  domain: info.domain,
});

/**
 * Profil arar ve onaya sunar (ücretli, ~0,0054 USD). competitorId boş = kendi işletmemiz.
 * Aynı hedef için onay bekleyen kayıt varsa yenisiyle değiştirilir; onaylı kayıt varsa önce kaldırılması istenir.
 */
export async function lookupProfile(projectId: string, input: { competitorId: string | null; query: string }, actorId: string | null, deps?: GbpDeps) {
  const q = parseProfileQuery(await expandShortLink(input.query.trim(), deps?.fetchImpl));
  if (!q) throw new RuleError("Geçerli bir işletme adı + şehir, Google Haritalar bağlantısı, cid ya da place_id girin.");
  const c = await client(projectId, deps);
  await assertPaidAllowed(projectId);
  if (input.competitorId) {
    const comp = await prisma.competitor.findFirst({ where: { id: input.competitorId, projectId }, select: { id: true } });
    if (!comp) throw new RuleError("Rakip bulunamadı.");
  }
  const existing = await prisma.gbpProfile.findMany({ where: { projectId }, select: { id: true, competitorId: true, status: true } });
  const same = existing.filter((p) => p.competitorId === input.competitorId);
  if (same.some((p) => p.status === "CONFIRMED")) throw new RuleError("Bu işletme için onaylı bir profil var. Değiştirmek için önce kaldırın.");
  const otherCompetitors = new Set(existing.filter((p) => p.competitorId && p.competitorId !== input.competitorId).map((p) => p.competitorId));
  if (input.competitorId && otherCompetitors.size >= MAX_COMPETITOR_PROFILES) throw new RuleError(`En fazla ${MAX_COMPETITOR_PROFILES} rakip profili izlenebilir.`);

  const loc = await location(projectId);
  let info: BusinessInfo | null;
  let costUsd = 0;
  try {
    const r = await businessInfoLive(c.creds, q.keyword, loc, c.opts);
    info = r.info;
    costUsd = r.costUsd;
    await usage(projectId, null, "business_data/google/my_business_info/live", costUsd, info ? 1 : 0, true);
  } catch (e) {
    if (!(e instanceof EndpointDisabled)) await usage(projectId, null, "business_data/google/my_business_info/live", (e as { costUsd?: number }).costUsd ?? 0, 0, false);
    throw e instanceof DataForSeoError || e instanceof EndpointDisabled ? new RuleError(e.message) : e;
  }
  if (!info || !info.title) throw new RuleError("Bu aramayla Google'da işletme bulunamadı. Haritalar bağlantısını ya da ad + şehir girin.");
  const dup = await prisma.gbpProfile.findFirst({ where: { projectId, status: "CONFIRMED", OR: [...(info.cid ? [{ cid: info.cid }] : []), ...(info.placeId ? [{ placeId: info.placeId }] : [])] }, select: { id: true } });
  if (dup) throw new RuleError(`Bulunan işletme (${info.title}) zaten başka bir kayıt için izleniyor.`);

  const now = deps?.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await tx.gbpProfile.deleteMany({ where: { projectId, competitorId: input.competitorId, status: "PENDING" } });
    const profile = await tx.gbpProfile.create({ data: { projectId, competitorId: input.competitorId, query: q.keyword, ...profileFields(info), createdById: actorId } });
    await tx.gbpSnapshot.create({ data: snapshotData(projectId, profile.id, info, costUsd, now) });
    return profile;
  });
}

export async function confirmProfile(projectId: string, id: string) {
  const r = await prisma.gbpProfile.updateMany({ where: { id, projectId, status: "PENDING" }, data: { status: "CONFIRMED", confirmedAt: new Date(), lastError: null } });
  if (!r.count) throw new RuleError("Onay bekleyen profil bulunamadı.");
}

/** Profili ve geçmişini siler (yorumlar ve uyarılar dahil). */
export async function removeProfile(projectId: string, id: string) {
  const p = await prisma.gbpProfile.findFirst({ where: { id, projectId }, select: { id: true, reviews: { select: { reviewId: true } } } });
  if (!p) throw new RuleError("Profil bulunamadı.");
  await prisma.$transaction([
    prisma.alert.updateMany({ where: { projectId, type: ALERT_GBP_LOW_REVIEW, resolvedAt: null, key: { in: p.reviews.map((r) => r.reviewId) } }, data: { resolvedAt: new Date() } }),
    prisma.gbpProfile.delete({ where: { id } }),
  ]);
}

export async function gbpEstimate(projectId: string) {
  const profiles = await prisma.gbpProfile.findMany({ where: { projectId, status: "CONFIRMED" }, select: { competitorId: true, reviewsSyncedAt: true } });
  const own = profiles.find((p) => p.competitorId === null);
  const depth = own ? (own.reviewsSyncedAt ? REVIEWS_WEEKLY_DEPTH : REVIEWS_FIRST_DEPTH) : null;
  return { profiles: profiles.length, ownDepth: depth, estimatedUsd: estimateWeekly(profiles.length, depth) };
}

/** Haftalık çekim (bütçe rezervasyonuyla). */
export async function runWeeklyGbp(projectId: string, jobId: string | null, deps?: GbpDeps) {
  if (deps) return runWeeklyGbpInner(projectId, jobId, deps); // testler: bütçe katmanı yok
  const est = await gbpEstimate(projectId);
  if (!est.profiles) return runWeeklyGbpInner(projectId, jobId);
  return reservedSync(projectId, { family: "business_data", label: `İşletme profilleri (${est.profiles} profil)`, estimatedUsd: est.estimatedUsd, trigger: "SCHEDULED" }, () => runWeeklyGbpInner(projectId, jobId));
}

/** Tekrar deneme ödeme yapmaz: son 6 saatte ölçülen profil atlanır, açık yorum görevi varsa yenisi gönderilmez. */
async function runWeeklyGbpInner(projectId: string, jobId: string | null, deps?: GbpDeps) {
  const c = await client(projectId, deps);
  const now = deps?.now ?? new Date();
  const [est, balance, loc] = await Promise.all([gbpEstimate(projectId), getSetting(projectId, "balance"), location(projectId)]);
  if (!est.profiles) return { profiles: 0, measured: 0, failed: 0, reviewTask: false, costUsd: 0 };
  if (est.estimatedUsd > balance.maxCostPerRunUsd) throw new RunRefused(`Tahmini maliyet (${est.estimatedUsd.toFixed(4)} USD) tek çalıştırma üst sınırını (${balance.maxCostPerRunUsd} USD) aşıyor.`);

  const profiles = await prisma.gbpProfile.findMany({ where: { projectId, status: "CONFIRMED" }, include: { snapshots: { orderBy: { takenAt: "desc" }, take: 1, select: { takenAt: true } } } });
  let measured = 0;
  let failed = 0;
  let costUsd = 0;
  for (const p of profiles) {
    if (p.snapshots[0] && now.getTime() - p.snapshots[0].takenAt.getTime() < FRESH_MS) continue;
    try {
      const r = await businessInfoLive(c.creds, keywordOf(p), loc, c.opts);
      costUsd += r.costUsd;
      await usage(projectId, jobId, "business_data/google/my_business_info/live", r.costUsd, r.info ? 1 : 0, Boolean(r.info));
      if (!r.info) {
        failed++;
        await prisma.gbpProfile.update({ where: { id: p.id }, data: { lastError: "Profil bu hafta bulunamadı (kapanmış ya da taşınmış olabilir)." } });
        continue;
      }
      await prisma.$transaction([
        prisma.gbpSnapshot.create({ data: snapshotData(projectId, p.id, r.info, r.costUsd, now) }),
        prisma.gbpProfile.update({ where: { id: p.id }, data: { ...profileFields(r.info), cid: r.info.cid ?? p.cid, placeId: r.info.placeId ?? p.placeId, lastError: null } }),
      ]);
      measured++;
    } catch (e) {
      if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled)) throw e;
      failed++;
      costUsd += (e as { costUsd?: number }).costUsd ?? 0;
      if (!(e instanceof EndpointDisabled)) await usage(projectId, jobId, "business_data/google/my_business_info/live", (e as { costUsd?: number }).costUsd ?? 0, 0, false);
      await prisma.gbpProfile.update({ where: { id: p.id }, data: { lastError: e.message.slice(0, 300) } });
    }
  }

  // Kendi profilimizin yorumları.
  let reviewTask = false;
  const own = profiles.find((p) => p.competitorId === null);
  if (own && est.ownDepth && !(await prisma.gbpReviewTask.findFirst({ where: { profileId: own.id, status: "RUNNING" }, select: { id: true } }))) {
    const task = await prisma.gbpReviewTask.create({ data: { profileId: own.id, projectId, depth: est.ownDepth } });
    try {
      const r = await postReviewTask(c.creds, { tag: task.id, keyword: keywordOf(own), depth: est.ownDepth, ...loc }, c.opts);
      costUsd += r.costUsd;
      await prisma.gbpReviewTask.update({ where: { id: task.id }, data: { providerTaskId: r.providerTaskId, costUsd: round6(r.costUsd) } });
      await usage(projectId, jobId, "business_data/google/reviews/task_post", r.costUsd, est.ownDepth, true);
      await enqueue({ type: "gbp.collect", projectId, runAt: new Date(Date.now() + COLLECT_EVERY_MS), maxAttempts: 3 });
      reviewTask = true;
    } catch (e) {
      if (!(e instanceof DataForSeoError || e instanceof EndpointDisabled)) throw e;
      await prisma.gbpReviewTask.update({ where: { id: task.id }, data: { status: "FAILED", error: e.message.slice(0, 300), collectedAt: new Date() } });
      if (!(e instanceof EndpointDisabled)) await usage(projectId, jobId, "business_data/google/reviews/task_post", 0, 0, false);
    }
  }
  return { profiles: profiles.length, measured, failed, reviewTask, costUsd: round6(costUsd) };
}

/** Açık yorum görevlerini toplar; hazır olmayanlar için kendini yeniden kuyruğa alır. */
export async function collectReviews(projectId: string, deps?: GbpDeps) {
  const c = await client(projectId, deps, true);
  const now = deps?.now ?? new Date();
  const tasks = await prisma.gbpReviewTask.findMany({ where: { projectId, status: "RUNNING", providerTaskId: { not: null } } });
  let pending = 0;
  let added = 0;
  let alertsOpened = 0;
  for (const t of tasks) {
    const r = await getReviewTask(c.creds, t.providerTaskId!, c.opts);
    if (r.state === "pending") {
      const attempts = t.attempts + 1;
      if (attempts >= COLLECT_MAX_ATTEMPTS) await prisma.gbpReviewTask.update({ where: { id: t.id }, data: { status: "FAILED", attempts, error: "Yorum görevi 2 saatte hazır olmadı.", collectedAt: now } });
      else {
        await prisma.gbpReviewTask.update({ where: { id: t.id }, data: { attempts } });
        pending++;
      }
      continue;
    }
    if (r.state === "failed") {
      await prisma.gbpReviewTask.update({ where: { id: t.id }, data: { status: "FAILED", error: r.error.slice(0, 300), collectedAt: now } });
      continue;
    }
    const rows = reviewRows(r.items);
    const known = new Set((await prisma.gbpReview.findMany({ where: { profileId: t.profileId, reviewId: { in: rows.map((x) => x.reviewId) } }, select: { reviewId: true } })).map((x) => x.reviewId));
    const fresh = rows.filter((x) => !known.has(x.reviewId));
    if (fresh.length) await prisma.gbpReview.createMany({ data: fresh.map((x) => ({ ...x, profileId: t.profileId, projectId, firstSeenAt: now })), skipDuplicates: true });
    for (const x of rows.filter((x) => known.has(x.reviewId))) {
      await prisma.gbpReview.updateMany({ where: { profileId: t.profileId, reviewId: x.reviewId }, data: { hasOwnerAnswer: x.hasOwnerAnswer, rating: x.rating, text: x.text } });
    }
    added += fresh.length;
    alertsOpened += await reconcileReviewAlerts(projectId, t.profileId, fresh, now);
    await prisma.$transaction([
      prisma.gbpReviewTask.update({ where: { id: t.id }, data: { status: "DONE", newCount: fresh.length, collectedAt: now } }),
      prisma.gbpProfile.update({ where: { id: t.profileId }, data: { reviewsSyncedAt: now } }),
    ]);
  }
  if (pending) await enqueue({ type: "gbp.collect", projectId, runAt: new Date(Date.now() + COLLECT_EVERY_MS), maxAttempts: 3 });
  if (alertsOpened) await notifyAlerts(projectId).catch((e) => console.error("[gbp] uyarı e-postası", e instanceof Error ? e.message : e));
  return { tasks: tasks.length, pending, added, alertsOpened };
}

/** Yeni düşük puanlı yorumlara uyarı açar; sahibi yanıtlamış yorumların uyarısını kapatır. */
async function reconcileReviewAlerts(projectId: string, profileId: string, fresh: ReturnType<typeof reviewRows>, now: Date) {
  const answered = await prisma.gbpReview.findMany({ where: { profileId, hasOwnerAnswer: true }, select: { reviewId: true } });
  if (answered.length) {
    await prisma.alert.updateMany({ where: { projectId, type: ALERT_GBP_LOW_REVIEW, resolvedAt: null, key: { in: answered.map((a) => a.reviewId) } }, data: { resolvedAt: now } });
  }
  let opened = 0;
  for (const r of lowReviewAlerts(fresh, now)) {
    const exists = await prisma.alert.findFirst({ where: { projectId, type: ALERT_GBP_LOW_REVIEW, key: r.reviewId }, select: { id: true } });
    if (exists) continue;
    const snippet = r.text ? `: "${r.text.slice(0, 80)}${r.text.length > 80 ? "…" : ""}"` : "";
    await prisma.alert.create({
      data: { projectId, type: ALERT_GBP_LOW_REVIEW, key: r.reviewId, severity: "HIGH", title: `Yeni ${r.rating} yıldızlı Google yorumu${snippet}`, detail: { profileId, rating: r.rating } as Prisma.InputJsonValue, openedAt: now, lastSeenAt: now },
    });
    opened++;
  }
  return opened;
}

/** Elle "şimdi çek": bakiye ve tavan kontrolüyle işi kuyruğa bırakır. */
export async function requestGbpNow(projectId: string, actorId: string) {
  await client(projectId);
  await assertPaidAllowed(projectId);
  const [est, balance] = await Promise.all([gbpEstimate(projectId), getSetting(projectId, "balance")]);
  if (!est.profiles) throw new RunRefused("Önce en az bir profili onaylayın.");
  if (est.estimatedUsd > balance.maxCostPerRunUsd) throw new RunRefused(`Tahmini maliyet (${est.estimatedUsd.toFixed(4)} USD) tek çalıştırma üst sınırını aşıyor.`);
  const open = await prisma.job.findFirst({ where: { projectId, type: "gbp.weekly", status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
  if (open) throw new RunRefused("Sırada bekleyen bir profil çekimi var.");
  await enqueue({ type: "gbp.weekly", projectId, paid: true, maxAttempts: 1, createdById: actorId });
  return est;
}

export const GBP_LOOKUP_USD = INFO_LIVE_USD;

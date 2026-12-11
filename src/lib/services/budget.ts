import "server-only";
import type { Prisma, RunTrigger, Severity } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { FAMILIES, familyById, familyForPath, type FamilyId } from "@/lib/dataforseo/catalog";
import { BUDGET_THRESHOLDS, FRESHNESS_DAYS, budgetDecision, crossedThresholds, fingerprint, monthKey, remainingReserved, type Commitment } from "@/lib/budget";
import { istanbulMonthStart } from "./dataforseo-view";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { RunRefused } from "./dataforseo-client";
import { BUDGET_ALERT_PREFIX } from "./checks";

const BUDGET_ALERT_TYPE = `${BUDGET_ALERT_PREFIX}threshold`;

/**
 * Bütçe rezervasyonu ve aylık tavan (API Control Center › Bütçe).
 * Akış: başlatma fonksiyonu `reserveBudget` → çalıştırmayı açar → `bindReservation(id, "serp:<runId>")`.
 * Açık rezervasyonlar `settleReservations` ile bağlı çalıştırmanın durumuna bakılarak kapanır (bitiş noktalarına kanca gerekmez).
 * Eşzamanlı işler (hacim, işletme profili) `closeReservation` ile kendileri kapatır.
 */

const RUN_MODELS = {
  serp: (id: string) => prisma.serpRun.findUnique({ where: { id }, select: { status: true, actualUsd: true } }),
  ai: (id: string) => prisma.aiRun.findUnique({ where: { id }, select: { status: true, actualUsd: true } }),
  backlinks: (id: string) => prisma.backlinkRun.findUnique({ where: { id }, select: { status: true, actualUsd: true } }),
  labs: (id: string) => prisma.labsRun.findUnique({ where: { id }, select: { status: true, actualUsd: true } }),
  mentions: (id: string) => prisma.llmMentionPilot.findUnique({ where: { id }, select: { status: true, actualUsd: true } }),
  analysis: (id: string) => prisma.analysisRun.findUnique({ where: { id }, select: { status: true, actualUsd: true } }),
} as const;
export type RunKind = keyof typeof RUN_MODELS;

const SYNC_TTL_MS = 12 * 3600_000;
const UNBOUND_TTL_MS = 10 * 60_000;

function parseRef(ref: string | null): { kind: RunKind; id: string } | null {
  const m = ref?.match(/^(serp|ai|backlinks|labs|mentions|analysis):(.+)$/);
  return m ? { kind: m[1] as RunKind, id: m[2] } : null;
}

/** Açık rezervasyonları kapatır/serbest bırakır; kalanların (tahmin − çalıştırmanın şimdiki harcaması) listesini döner. */
export async function settleReservations(projectId: string, now = new Date()) {
  const open = await prisma.apiReservation.findMany({ where: { projectId, status: "OPEN" } });
  const live: { family: string; remainingUsd: number }[] = [];
  for (const r of open) {
    const age = now.getTime() - r.createdAt.getTime();
    const bound = parseRef(r.ref);
    if (!bound) {
      const ttl = r.ref?.startsWith("sync:") ? SYNC_TTL_MS : UNBOUND_TTL_MS;
      if (age > ttl) await prisma.apiReservation.update({ where: { id: r.id }, data: { status: "RELEASED", outcome: r.ref ? "Süresi doldu" : "Çalıştırma açılamadı", closedAt: now } });
      else live.push({ family: r.family, remainingUsd: Number(r.estimatedUsd) });
      continue;
    }
    const run = await RUN_MODELS[bound.kind](bound.id);
    if (!run) {
      await prisma.apiReservation.update({ where: { id: r.id }, data: { status: "RELEASED", outcome: "Çalıştırma silinmiş", closedAt: now } });
    } else if (run.status !== "RUNNING") {
      await prisma.apiReservation.update({ where: { id: r.id }, data: { status: "CLOSED", actualUsd: run.actualUsd, outcome: run.status, closedAt: now } });
    } else {
      live.push({ family: r.family, remainingUsd: remainingReserved(Number(r.estimatedUsd), Number(run.actualUsd)) });
    }
  }
  return live;
}

/** Bu ayın gerçek DataForSEO harcaması (ApiUsage), aile bazında. */
export async function monthSpend(projectId: string, now = new Date()) {
  const rows = await prisma.apiUsage.groupBy({ by: ["endpoint"], where: { projectId, provider: "DATAFORSEO", createdAt: { gte: istanbulMonthStart(now) } }, _sum: { costUsd: true } });
  const byFamily = new Map<FamilyId, number>();
  let total = 0;
  for (const r of rows) {
    const v = Number(r._sum.costUsd ?? 0);
    total += v;
    const f = familyForPath(r.endpoint);
    if (f) byFamily.set(f, (byFamily.get(f) ?? 0) + v);
  }
  return { total, byFamily };
}

export async function budgetStatus(projectId: string, now = new Date()) {
  const [settings, live, spend] = await Promise.all([getSetting(projectId, "budget"), settleReservations(projectId, now), monthSpend(projectId, now)]);
  const reservedBy = new Map<string, number>();
  for (const l of live) reservedBy.set(l.family, (reservedBy.get(l.family) ?? 0) + l.remainingUsd);
  const reservedTotal = live.reduce((a, l) => a + l.remainingUsd, 0);
  const families = FAMILIES.map((f) => ({
    id: f.id,
    label: f.label,
    limitUsd: settings.families[f.id] ?? 0,
    spentUsd: spend.byFamily.get(f.id) ?? 0,
    reservedUsd: reservedBy.get(f.id) ?? 0,
  }));
  return { settings, all: { spentUsd: spend.total, reservedUsd: reservedTotal, limitUsd: settings.monthlyUsd }, families, month: monthKey(now) };
}

export type ReserveInput = {
  family: FamilyId;
  label: string;
  estimatedUsd: number;
  trigger: RunTrigger;
  /** Tazelik kontrolü için sorgu türü + girdiler (yalnız zamanlanmış işlerde uygulanır). */
  query?: { kind: string; inputs: Record<string, unknown> };
  createdById?: string | null;
};

/**
 * Ücretli işten önce çağrılır: tazelik + aylık/aile tavanı kontrolü, sonra tahmini tutarı ayırır.
 * Reddederse `RunRefused` (işler "atlandı", elle başlatmada mesaj).
 */
export async function reserveBudget(projectId: string, input: ReserveInput, now = new Date()): Promise<string> {
  const fp = input.query ? fingerprint(input.family, input.query.kind, input.query.inputs) : null;
  const days = FRESHNESS_DAYS[input.family];
  if (fp && days && input.trigger === "SCHEDULED") {
    const recent = await prisma.apiReservation.findFirst({
      where: { projectId, fingerprint: fp, status: "CLOSED", outcome: { in: ["DONE", "PARTIAL", "OK"] }, closedAt: { gte: new Date(now.getTime() - days * 86_400_000) } },
      orderBy: { closedAt: "desc" },
      select: { closedAt: true },
    });
    if (recent?.closedAt) {
      throw new RunRefused(`Aynı sorgu ${recent.closedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })} tarihinde yapıldı; ${days} günlük tazelik süresi içinde yeniden ödenmedi, mevcut sonuç kullanılıyor.`);
    }
  }
  const st = await budgetStatus(projectId, now);
  const fam = st.families.find((f) => f.id === input.family)!;
  const d = budgetDecision(input.estimatedUsd, st.all, fam satisfies Commitment, { monthlyUsd: st.all.limitUsd, familyUsd: fam.limitUsd }, familyById(input.family).label);
  if (!d.ok) throw new RunRefused(d.reason);
  const r = await prisma.apiReservation.create({
    data: { projectId, family: input.family, label: input.label.slice(0, 120), fingerprint: fp, trigger: input.trigger, estimatedUsd: Math.max(0, input.estimatedUsd), createdById: input.createdById ?? null },
  });
  return r.id;
}

/** Rezervasyonu açılan çalıştırmaya bağlar (kapanış, çalıştırma bitince kendiliğinden). */
export async function bindReservation(id: string, kind: RunKind, runId: string) {
  await prisma.apiReservation.update({ where: { id }, data: { ref: `${kind}:${runId}` } });
}

/** Eşzamanlı iş için: çağrı başlamadan önce işaretlenir (12 saat içinde kapanmazsa serbest kalır). */
export async function markSync(id: string) {
  await prisma.apiReservation.update({ where: { id }, data: { ref: `sync:${id}` } });
}

export async function closeReservation(id: string, actualUsd: number, outcome: "OK" | "FAILED") {
  await prisma.apiReservation.update({ where: { id }, data: { status: "CLOSED", actualUsd, outcome, closedAt: new Date() } });
}

export async function releaseReservation(id: string, reason: string) {
  await prisma.apiReservation.updateMany({ where: { id, status: "OPEN" }, data: { status: "RELEASED", outcome: reason.slice(0, 200), closedAt: new Date() } });
}

/** Çalıştırmayı rezervasyonla açar: açılamazsa rezervasyon serbest kalır. */
export async function withReservation<T extends { id: string }>(resvId: string, kind: RunKind, create: () => Promise<T>): Promise<T> {
  try {
    const run = await create();
    await bindReservation(resvId, kind, run.id);
    return run;
  } catch (e) {
    await releaseReservation(resvId, "Çalıştırma açılamadı");
    throw e;
  }
}

/**
 * Eşzamanlı ücretli iş (tek çağrı ya da kısa döngü): ayır → çalıştır → gerçek tutarla kapat.
 * Belirsiz sonuçta (zaman aşımı) rezervasyon açık kalır; 12 saat sonra kendiliğinden serbest kalır.
 */
export async function reservedSync<T extends { costUsd: number }>(projectId: string, input: ReserveInput, fn: () => Promise<T>): Promise<T> {
  const id = await reserveBudget(projectId, input);
  await markSync(id);
  try {
    const r = await fn();
    await closeReservation(id, r.costUsd, "OK");
    return r;
  } catch (e) {
    if (!(e instanceof DataForSeoError && e.uncertain)) await releaseReservation(id, e instanceof Error ? e.message : "Hata");
    throw e;
  }
}

// ───────────────────────────── Eşik uyarıları ─────────────────────────────

const SEVERITY: Record<(typeof BUDGET_THRESHOLDS)[number], Severity> = { 70: "LOW", 80: "MEDIUM", 90: "HIGH", 100: "CRITICAL" };

/**
 * Bu ay geçilen eşikler için uyarı açar (her eşik ayrı uyarı → bir kez e-posta). Önceki ayın bütçe uyarıları kapanır.
 * E-postayı mevcut uyarı bildirimi (checks.notifyAlerts) gönderir.
 */
export async function syncBudgetAlerts(projectId: string, now = new Date()) {
  const st = await budgetStatus(projectId, now);
  const scopes = [{ key: "all", label: "Aylık DataForSEO bütçesi", spent: st.all.spentUsd, limit: st.all.limitUsd }, ...st.families.map((f) => ({ key: f.id, label: `${f.label} bütçesi`, spent: f.spentUsd, limit: f.limitUsd }))];
  const wanted = new Map<string, { title: string; severity: Severity; detail: Prisma.InputJsonValue }>();
  const stillCrossed = new Set<string>();
  for (const s of scopes) {
    const crossed = crossedThresholds(s.spent, s.limit);
    for (const t of crossed) stillCrossed.add(`${st.month}:${s.key}:${t}`);
    // Aynı anda birden çok eşik geçildiyse yalnız en yükseği için uyarı (tek satır e-posta).
    for (const t of crossed.slice(-1)) {
      wanted.set(`${st.month}:${s.key}:${t}`, {
        title: `${s.label} %${t} doldu (${s.spent.toFixed(2)} / ${s.limit.toFixed(2)} USD)`,
        severity: SEVERITY[t],
        detail: { scope: s.key, threshold: t, spentUsd: s.spent, limitUsd: s.limit, month: st.month },
      });
    }
  }
  const open = await prisma.alert.findMany({ where: { projectId, type: BUDGET_ALERT_TYPE, resolvedAt: null }, select: { id: true, key: true } });
  const openKeys = new Set(open.map((a) => a.key));
  let opened = 0;
  for (const [key, a] of wanted) {
    if (openKeys.has(key)) continue;
    await prisma.alert.create({ data: { projectId, type: BUDGET_ALERT_TYPE, key, severity: a.severity, title: a.title, detail: a.detail } });
    opened++;
  }
  // Ay değişti ya da tavan yükseltildi: artık geçilmemiş eşik uyarıları kapanır (alttaki açık eşikler açık kalır).
  const stale = open.filter((a) => !stillCrossed.has(a.key)).map((a) => a.id);
  if (stale.length) await prisma.alert.updateMany({ where: { id: { in: stale } }, data: { resolvedAt: now } });
  return { opened, resolved: stale.length };
}

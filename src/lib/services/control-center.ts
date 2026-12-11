import "server-only";
import type { IntegrationKind, JobStatus, Provider } from "@prisma/client";

export { CONN_STATE, JOB_STATUS, connState, type ConnState };
import { CONN_STATE, JOB_STATUS, connState, type ConnState } from "./control-center-state";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { FAMILIES, familyForPath, type FamilyId } from "@/lib/dataforseo/catalog";
import { integrationDef } from "@/lib/integrations/catalog";
import { getSetting } from "@/lib/settings";
import { dataForSeoCatalogView, istanbulMonthStart } from "./dataforseo-view";
import { budgetStatus } from "./budget";
import { aiEstimate } from "./ai";
import { backlinkEstimate } from "./backlinks";
import { gbpEstimate } from "./gbp";
import { labsEstimate } from "./labs";
import { estimateFor } from "./serp";
import { VOLUME_TASK_USD } from "./volume";

/**
 * API Control Center görünümleri (salt okuma). Tek tabloda bütün kaynaklar: Google/Bing/site/OpenAI entegrasyonları
 * ve DataForSEO'nun 12 ailesi. "Son başarılı" ve "sonraki çalışma" iş kuyruğundan, DataForSEO çağrı sayıları ApiUsage'tan gelir.
 */

/** Kaynak → iş türleri (son başarılı / sonraki çalışma). */
const INTEGRATION_JOBS: Partial<Record<IntegrationKind, string[]>> = {
  SITE: ["site.inventory", "site.checks", "site.crawl"],
  GSC: ["google.gsc", "google.inspect"],
  GA4: ["google.ga4"],
  PAGESPEED: ["google.psi"],
  BING: ["bing.sync"],
};
const FAMILY_JOBS: Partial<Record<FamilyId, string[]>> = {
  serp: ["serp.post", "serp.collect", "serp.live"],
  backlinks: ["backlinks.weekly", "backlinks.gap"],
  labs: ["labs.opportunities"],
  keywords_data: ["keywords.volume"],
  ai_optimization: ["ai.run", "mentions.pilot"],
  business_data: ["gbp.weekly"],
  reviews: ["gbp.weekly", "gbp.collect"],
};
const INTEGRATION_ORDER: IntegrationKind[] = ["SITE", "GSC", "GA4", "PAGESPEED", "BING", "OPENAI"];
const PROVIDER_OF: Partial<Record<IntegrationKind, Provider>> = { GSC: "GOOGLE", GA4: "GOOGLE", PAGESPEED: "GOOGLE", BING: "BING", OPENAI: "OPENAI" };

export function dfsSandbox() {
  const e = env();
  return e.APP_ENV !== "production" && Boolean(e.DATAFORSEO_API_URL?.includes("sandbox"));
}

export type ConnRow = {
  key: string;
  group: "Entegrasyon" | "DataForSEO";
  label: string;
  href: string;
  state: ConnState;
  note: string | null;
  lastOkAt: Date | null;
  lastAt: Date | null;
  nextAt: Date | null;
  period: string;
  scope: string;
  sandbox: boolean;
};

function scopeOf(kind: IntegrationKind, config: Record<string, unknown>): string {
  const s = (k: string) => (typeof config[k] === "string" && config[k] ? String(config[k]) : null);
  switch (kind) {
    case "SITE":
      return s("baseUrl") ?? "Site dışa aktarma ucu (salt okuma)";
    case "GSC":
      return s("property") ? `Mülk: ${s("property")} (salt okuma)` : "Mülk seçilmedi";
    case "GA4":
      return s("propertyId") ? `Mülk: ${s("propertyId")} (salt okuma)` : "Mülk seçilmedi";
    case "PAGESPEED":
      return "Herkese açık sayfa ölçümü";
    case "BING":
      return "Webmaster verisi (salt okuma)";
    case "OPENAI":
      return "Metin önerisi (onaylı)";
    default:
      return "—";
  }
}

export async function connectionsView(projectId: string) {
  const monthStart = istanbulMonthStart();
  const allTypes = [...Object.values(INTEGRATION_JOBS), ...Object.values(FAMILY_JOBS)].flat();
  const [integrations, okJobs, anyJobs, schedules, monthJobs, providerUsage, dfs] = await Promise.all([
    prisma.integration.findMany({ where: { projectId } }),
    prisma.job.groupBy({ by: ["type"], where: { projectId, type: { in: allTypes }, status: "SUCCESS" }, _max: { completedAt: true } }),
    prisma.job.groupBy({ by: ["type"], where: { projectId, type: { in: allTypes } }, _max: { createdAt: true } }),
    prisma.schedule.findMany({ where: { projectId, enabled: true, jobType: { in: allTypes } }, select: { jobType: true, nextRunAt: true } }),
    prisma.job.groupBy({ by: ["type"], where: { projectId, type: { in: allTypes }, status: "SUCCESS", completedAt: { gte: monthStart } }, _count: { _all: true } }),
    prisma.apiUsage.groupBy({ by: ["provider", "ok"], where: { projectId, provider: { not: "DATAFORSEO" } }, _max: { createdAt: true }, _count: { _all: true } }),
    dataForSeoCatalogView(projectId),
  ]);
  const byKind = new Map(integrations.map((i) => [i.kind, i]));
  const max = <T,>(xs: (T | null | undefined)[], f: (x: T) => number) => xs.filter((x): x is T => x != null).sort((a, b) => f(b) - f(a))[0] ?? null;
  const jobStats = (types: string[]) => {
    const lastOk = max(okJobs.filter((j) => types.includes(j.type)).map((j) => j._max.completedAt), (d) => d.getTime());
    const last = max(anyJobs.filter((j) => types.includes(j.type)).map((j) => j._max.createdAt), (d) => d.getTime());
    const next = schedules.filter((s) => types.includes(s.jobType)).map((s) => s.nextRunAt).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const count = monthJobs.filter((j) => types.includes(j.type)).reduce((a, j) => a + j._count._all, 0);
    return { lastOk, last, next, count };
  };

  const rows: ConnRow[] = [];
  for (const kind of INTEGRATION_ORDER) {
    const i = byKind.get(kind);
    const types = INTEGRATION_JOBS[kind] ?? [];
    const js = jobStats(types);
    const prov = PROVIDER_OF[kind];
    const usage = kind === "OPENAI" && prov ? providerUsage.filter((u) => u.provider === prov) : [];
    const usageOk = max(usage.filter((u) => u.ok).map((u) => u._max.createdAt), (d) => d.getTime());
    const usageAny = max(usage.map((u) => u._max.createdAt), (d) => d.getTime());
    const state = connState(i?.status, i?.lastError);
    rows.push({
      key: kind,
      group: "Entegrasyon",
      label: integrationDef(kind)?.label ?? kind,
      href: "/ayarlar/entegrasyonlar",
      state,
      note: state === "error" || state === "auth" ? (i?.lastError ?? null) : null,
      lastOkAt: kind === "OPENAI" ? usageOk : (max([js.lastOk, i?.lastSyncAt], (d) => d.getTime()) ?? null),
      lastAt: kind === "OPENAI" ? usageAny : (max([js.last, i?.lastCheckedAt], (d) => d.getTime()) ?? null),
      nextAt: js.next,
      period: kind === "OPENAI" ? `${usage.reduce((a, u) => a + u._count._all, 0)} çağrı (toplam)` : types.length ? `${js.count} başarılı iş` : "—",
      scope: scopeOf(kind, (i?.config ?? {}) as Record<string, unknown>),
      sandbox: false,
    });
  }

  const dfsInt = byKind.get("DATAFORSEO");
  const dfsBase = connState(dfsInt?.status, dfsInt?.lastError);
  const sandbox = dfsSandbox();
  for (const f of dfs.families) {
    const js = jobStats(FAMILY_JOBS[f.id] ?? []);
    const lastFail = f.endpoints.map((e) => e.total.lastFailAt).filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const lastOk = f.endpoints.map((e) => e.total.lastOkAt).filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    let state: ConnState = dfsBase;
    if (state === "active" && (!f.enabled || f.activeCount === 0)) state = "passive";
    if (state === "active" && lastFail && (!lastOk || lastFail > lastOk)) state = "error";
    const verified = dfs.verification?.apiKeys.includes(f.accountKey);
    rows.push({
      key: `dfs:${f.id}`,
      group: "DataForSEO",
      label: f.label,
      href: `/dataforseo/${f.id}`,
      state,
      note: state === "error" ? "Son çağrı başarısız (ayrıntı Hata & Denetim'de)." : null,
      lastOkAt: lastOk ?? js.lastOk,
      lastAt: max([f.endpoints.map((e) => e.total.lastAt).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0], js.last], (d) => d.getTime()),
      nextAt: f.enabled ? js.next : null,
      period: `${f.month.calls} çağrı · ${f.month.costUsd.toFixed(2)} USD`,
      scope: f.wiredCount === 0 ? "Katalogda · panelde henüz kullanılmıyor" : `${f.activeCount}/${f.wiredCount} uç etkin${dfs.verification ? (verified ? " · hesapta var" : " · hesapta görülmedi") : ""}`,
      sandbox,
    });
  }
  return { rows, sandbox, monthStart };
}

// ───────────────────────────── Bütçe ─────────────────────────────

export async function budgetView(projectId: string) {
  const monthStart = istanbulMonthStart();
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [status, balance, daily, reservations, snapshots] = await Promise.all([
    budgetStatus(projectId),
    getSetting(projectId, "balance"),
    prisma.$queryRaw<{ day: string; cost: number; calls: number }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'Europe/Istanbul')::date, 'YYYY-MM-DD') AS day,
             COALESCE(SUM("costUsd"), 0)::float8 AS cost, COUNT(*)::int AS calls
      FROM api_usage WHERE "projectId" = ${projectId}::uuid AND provider = 'DATAFORSEO' AND "createdAt" >= ${since30}
      GROUP BY 1 ORDER BY 1 DESC`,
    prisma.apiReservation.findMany({ where: { projectId, createdAt: { gte: monthStart } }, orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.balanceSnapshot.findMany({ where: { provider: "DATAFORSEO", takenAt: { gte: monthStart } }, orderBy: { takenAt: "asc" }, select: { balanceUsd: true, takenAt: true } }),
  ]);
  const closed = reservations.filter((r) => r.status === "CLOSED");
  const estimated = closed.reduce((a, r) => a + Number(r.estimatedUsd), 0);
  const actualClosed = closed.reduce((a, r) => a + Number(r.actualUsd ?? 0), 0);
  // Bakiye farkı: ayın ilk ve son okuması arasındaki düşüş. Bakiye yüklemesi bu farkı bozar (eksi çıkarsa yükleme var demektir).
  const first = snapshots[0];
  const last = snapshots.at(-1);
  const balanceDrop = first && last && first !== last ? Number(first.balanceUsd) - Number(last.balanceUsd) : null;
  return {
    status,
    balance,
    daily,
    reservations,
    reconciliation: { estimated, actualClosed, actualAll: status.all.spentUsd, balanceDrop, firstAt: first?.takenAt ?? null, lastAt: last?.takenAt ?? null },
  };
}

// ───────────────────────────── Görevler ─────────────────────────────

/** Elle çalıştırma onay metni: tahmini tutar + bu ayın bütçe durumu. */
export async function paidConfirmTexts(projectId: string): Promise<Record<string, string>> {
  const safe = async <T,>(p: Promise<T>) => p.catch(() => null);
  const [serp, ai, blW, blG, labs, gbp, st] = await Promise.all([
    safe(estimateFor(projectId, null, false)),
    safe(aiEstimate(projectId)),
    safe(backlinkEstimate(projectId, "WEEKLY")),
    safe(backlinkEstimate(projectId, "GAP")),
    safe(labsEstimate(projectId)),
    safe(gbpEstimate(projectId)),
    budgetStatus(projectId),
  ]);
  const usd = (v: number | null | undefined) => (v == null ? "bilinmiyor" : `${v.toLocaleString("tr-TR", { maximumFractionDigits: 4 })} USD`);
  const left = st.all.limitUsd > 0 ? ` Bu ay kalan bütçe: ${Math.max(0, st.all.limitUsd - st.all.spentUsd - st.all.reservedUsd).toFixed(2)} USD.` : "";
  const t = (what: string, v: number | null | undefined) => `${what} şimdi çalıştırılsın mı? Tahmini maliyet ${usd(v)}.${left}`;
  return {
    "serp.post": serp ? `Sıralama ölçümü şimdi çalıştırılsın mı? ${serp.keywords} aktif kelime, tahmini maliyet ${usd(serp.estimatedUsd)} (standart kuyruk, sonuçlar 5–45 dk içinde).${left}` : t("Sıralama ölçümü", null),
    "keywords.volume": `Aylık arama hacmi şimdi çekilsin mi? Tek görev, tahmini maliyet ${usd(VOLUME_TASK_USD)}. Aynı ay içinde ikinci kez çekilmez.${left}`,
    "ai.run": t("AI görünürlüğü testi", ai?.estimatedUsd),
    "backlinks.weekly": t("Backlink verisi çekimi", blW?.estimatedUsd),
    "backlinks.gap": t("Bağlantı fırsatları hesabı", blG?.estimatedUsd),
    "labs.opportunities": t("Kelime fırsatları hesabı", labs?.estimatedUsd),
    "gbp.weekly": t("İşletme profilleri çekimi", gbp?.estimatedUsd),
  };
}

export const FAMILY_FILTERS: { id: FamilyId; label: string }[] = FAMILIES.map((f) => ({ id: f.id, label: f.label }));

// ───────────────────────────── Hata & denetim ─────────────────────────────

export type SourceFilter = { key: string; label: string };

export function sourceFilters(): SourceFilter[] {
  return [
    ...INTEGRATION_ORDER.map((k) => ({ key: k, label: integrationDef(k)?.label ?? k })),
    ...FAMILIES.map((f) => ({ key: `dfs:${f.id}`, label: `DataForSEO · ${f.label}` })),
  ];
}

/** Hata geçmişi: başarısız API çağrıları + başarısız/atlanan/doğrulama bekleyen işler, en yeni önce. */
export async function errorHistory(projectId: string, source: string | null, limit = 80) {
  const fam = source?.startsWith("dfs:") ? (source.slice(4) as FamilyId) : null;
  const kind = source && !fam ? (source as IntegrationKind) : null;
  const types = fam ? (FAMILY_JOBS[fam] ?? []) : kind ? (INTEGRATION_JOBS[kind] ?? []) : null;
  const provider: Provider | null = fam ? "DATAFORSEO" : kind ? (PROVIDER_OF[kind] ?? null) : null;
  const [usage, jobs] = await Promise.all([
    source && !provider
      ? Promise.resolve([])
      : prisma.apiUsage.findMany({ where: { projectId, ok: false, ...(provider ? { provider } : {}) }, orderBy: { createdAt: "desc" }, take: fam ? 400 : limit }),
    types && !types.length
      ? Promise.resolve([])
      : prisma.job.findMany({
          where: { projectId, status: { in: ["DEAD_LETTER", "RETRY", "VERIFY_PENDING", "SKIPPED"] }, lastError: { not: null }, ...(types ? { type: { in: types } } : {}) },
          orderBy: { createdAt: "desc" },
          take: limit,
        }),
  ]);
  const items = [
    ...usage
      .filter((u) => !fam || familyForPath(u.endpoint) === fam)
      .map((u) => ({ id: `u:${u.id}`, at: u.createdAt, kind: "call" as const, title: `${u.provider} · ${u.endpoint}`, detail: "Çağrı başarısız (ücret alındıysa tutar kayıtta)", status: null as JobStatus | null, jobType: null as string | null })),
    ...jobs.map((j) => ({ id: `j:${j.id}`, at: j.completedAt ?? j.updatedAt, kind: "job" as const, title: j.type, detail: j.lastError ?? "", status: j.status, jobType: j.type })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

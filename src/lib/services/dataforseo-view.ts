import "server-only";
import type { Tone } from "@/components/ui/primitives";
import { prisma } from "@/lib/db";
import { ENDPOINTS, FAMILIES, FAMILY_KEY, defaultEnabled, endpointForPath, familyForPath, type Endpoint, type Family, type FamilyId } from "@/lib/dataforseo/catalog";
import { endpointStates } from "./dataforseo-client";
import { accountVerification, type AccountVerification } from "./dataforseo-account";

/** İstanbul (UTC+3, yaz saati yok) takvim ayının başlangıcı. */
export function istanbulMonthStart(now = new Date()): Date {
  const local = new Date(now.getTime() + 3 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 3 * 3600_000);
}

export type UsageStat = { calls: number; failed: number; costUsd: number; lastAt: Date | null; lastOkAt: Date | null; lastFailAt: Date | null };
const empty = (): UsageStat => ({ calls: 0, failed: 0, costUsd: 0, lastAt: null, lastOkAt: null, lastFailAt: null });
const later = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b);

export type EndpointView = Endpoint & { enabled: boolean; effective: boolean; month: UsageStat; total: UsageStat };
export type FamilyView = Family & {
  enabled: boolean;
  endpoints: EndpointView[];
  wiredCount: number;
  activeCount: number;
  month: UsageStat;
  /** Ücretsiz hesap bilgisinde aile görüldü mü (true) ya da bilinmiyor (null). */
  seenInAccount: boolean | null;
};

/**
 * DataForSEO menüsünün verisi: katalog + DB'deki etkin/pasif kararları + ApiUsage'dan uç bazında çağrı/maliyet.
 * ApiUsage.endpoint yoldan uca eşlenir; eşleşmeyen (ör. appendix/user_data) "hesap" satırına düşer.
 */
export async function dataForSeoCatalogView(projectId: string, now = new Date()) {
  const monthStart = istanbulMonthStart(now);
  const [state, verification, monthRows, totalRows] = await Promise.all([
    endpointStates(projectId),
    accountVerification(projectId),
    prisma.apiUsage.groupBy({ by: ["endpoint", "ok"], where: { projectId, provider: "DATAFORSEO", createdAt: { gte: monthStart } }, _count: { _all: true }, _sum: { costUsd: true }, _max: { createdAt: true } }),
    prisma.apiUsage.groupBy({ by: ["endpoint", "ok"], where: { projectId, provider: "DATAFORSEO" }, _count: { _all: true }, _sum: { costUsd: true }, _max: { createdAt: true } }),
  ]);

  const fold = (rows: typeof monthRows) => {
    const byEndpoint = new Map<string, UsageStat>();
    const byFamily = new Map<FamilyId, UsageStat>();
    const other = empty();
    for (const r of rows) {
      const ep = endpointForPath(r.endpoint);
      const fam = ep?.family ?? familyForPath(r.endpoint);
      const targets = [ep ? byEndpoint.get(ep.id) ?? byEndpoint.set(ep.id, empty()).get(ep.id)! : null, fam ? byFamily.get(fam) ?? byFamily.set(fam, empty()).get(fam)! : other];
      for (const t of targets) {
        if (!t) continue;
        t.calls += r._count._all;
        t.costUsd += Number(r._sum.costUsd ?? 0);
        const at = r._max.createdAt;
        t.lastAt = later(t.lastAt, at);
        if (r.ok) t.lastOkAt = later(t.lastOkAt, at);
        else {
          t.failed += r._count._all;
          t.lastFailAt = later(t.lastFailAt, at);
        }
      }
    }
    return { byEndpoint, byFamily, other };
  };
  const month = fold(monthRows);
  const total = fold(totalRows);
  const on = (k: string) => state.get(k) ?? defaultEnabled(k);
  const seen = new Set(verification?.apiKeys ?? []);

  const families: FamilyView[] = FAMILIES.map((f) => {
    const enabled = on(FAMILY_KEY(f.id));
    const endpoints = ENDPOINTS.filter((e) => e.family === f.id).map<EndpointView>((e) => {
      const epOn = on(e.id);
      return { ...e, enabled: epOn, effective: Boolean(e.wired) && enabled && epOn, month: month.byEndpoint.get(e.id) ?? empty(), total: total.byEndpoint.get(e.id) ?? empty() };
    });
    return {
      ...f,
      enabled,
      endpoints,
      wiredCount: endpoints.filter((e) => e.wired).length,
      activeCount: endpoints.filter((e) => e.effective).length,
      month: month.byFamily.get(f.id) ?? empty(),
      seenInAccount: seen.size === 0 ? null : seen.has(f.accountKey) ? true : null,
    };
  });

  const monthCost = families.reduce((a, f) => a + f.month.costUsd, 0) + month.other.costUsd;
  return { families, monthStart, monthCost, account: month.other, verification: verification as AccountVerification };
}

/** Aile kartındaki durum etiketi. */
export function familyStatus(f: Pick<FamilyView, "enabled" | "activeCount" | "wiredCount">): [string, Tone] {
  if (!f.enabled) return ["Pasif", "warning"];
  if (f.activeCount > 0) return ["Aktif", "success"];
  if (f.wiredCount > 0) return ["Uçları pasif", "warning"];
  return ["Katalogda", "neutral"];
}


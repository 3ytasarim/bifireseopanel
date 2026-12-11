import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { getSecret } from "@/lib/secrets";
import { getSetting } from "@/lib/settings";
import { paidAllowed } from "@/lib/balance";
import { secretKey } from "@/lib/integrations/catalog";
import { DataForSeoError, fetchAccount } from "@/lib/providers/dataforseo";

/**
 * DataForSEO hesap/bakiye kontrolü. Web (Bağlantıyı test et) ve worker (günlük bakiye) ortak kullanır.
 * next/* içe aktarmaz: worker sürecinde de çalışır.
 */
export type AccountCheck = { ok: true; balanceUsd: number; login: string | null } | { ok: false; error: string; notConfigured?: boolean };

export async function checkDataForSeoAccount(projectId: string, jobId: string | null = null): Promise<AccountCheck> {
  const [login, password] = await Promise.all([getSecret(projectId, secretKey("DATAFORSEO", "login")), getSecret(projectId, secretKey("DATAFORSEO", "password"))]);
  if (!login || !password) return { ok: false, error: "DataForSEO kimlik bilgileri girilmedi.", notConfigured: true };

  const e = env();
  const baseUrl = e.APP_ENV !== "production" ? e.DATAFORSEO_API_URL : undefined;
  try {
    const acc = await fetchAccount({ login, password }, { baseUrl });
    const prev = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "DATAFORSEO" } }, select: { config: true } });
    const config = { ...((prev?.config ?? {}) as Record<string, unknown>), account: { checkedAt: new Date().toISOString(), apiKeys: acc.apiKeys, sandbox: Boolean(baseUrl && baseUrl.includes("sandbox")) } };
    await prisma.$transaction([
      prisma.balanceSnapshot.create({ data: { provider: "DATAFORSEO", balanceUsd: acc.balanceUsd } }),
      prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint: "appendix/user_data", costUsd: acc.costUsd, ok: true } }),
      prisma.integration.update({
        where: { projectId_kind: { projectId, kind: "DATAFORSEO" } },
        data: { status: "OK", lastCheckedAt: new Date(), lastSyncAt: new Date(), lastError: null, config },
      }),
    ]);
    return { ok: true, balanceUsd: acc.balanceUsd, login: acc.login };
  } catch (err) {
    const message = err instanceof DataForSeoError ? err.message : "DataForSEO kontrolü sırasında beklenmeyen hata.";
    if (!(err instanceof DataForSeoError)) console.error("[dataforseo] hesap kontrolü", err instanceof Error ? err.message : err);
    await prisma.integration
      .update({ where: { projectId_kind: { projectId, kind: "DATAFORSEO" } }, data: { status: "ERROR", lastCheckedAt: new Date(), lastError: message } })
      .catch(() => undefined);
    return { ok: false, error: message };
  }
}

/** Son bilinen bakiye (yoksa null). */
export async function latestBalance(provider: "DATAFORSEO" = "DATAFORSEO") {
  return prisma.balanceSnapshot.findFirst({ where: { provider }, orderBy: { takenAt: "desc" } });
}

/** DataForSEO'ya bağlı zamanlanmış işler: anahtar doğrulanınca kendi takvimlerinde çalışmaya başlarlar. */
export const DATAFORSEO_JOB_TYPES = ["serp.post", "ai.run", "backlinks.weekly", "backlinks.gap", "labs.opportunities", "keywords.volume", "gbp.weekly", "dataforseo.balance"] as const;

/** Entegrasyon kartındaki "devreye girenler" listesi: hangi iş, ne zaman, şu an çalışabilir mi. */
export async function dataForSeoActivation(projectId: string) {
  const [schedules, balance, settings] = await Promise.all([
    prisma.schedule.findMany({
      where: { projectId, jobType: { in: [...DATAFORSEO_JOB_TYPES] } },
      orderBy: { nextRunAt: "asc" },
      select: { id: true, label: true, jobType: true, kind: true, hour: true, minute: true, weekday: true, dayOfMonth: true, intervalMinutes: true, enabled: true, paid: true, nextRunAt: true, lastStatus: true },
    }),
    latestBalance(),
    getSetting(projectId, "balance"),
  ]);
  const balanceUsd = balance ? Number(balance.balanceUsd) : null;
  return { schedules, balanceUsd, pausePaidBelowUsd: settings.pausePaidBelowUsd, paidAllowed: paidAllowed(balanceUsd, settings.pausePaidBelowUsd) };
}

/** Son ücretsiz hesap doğrulamasında görülen aile anahtarları (DataForSEO menüsü için). */
export type AccountVerification = { checkedAt: string; apiKeys: string[]; sandbox: boolean } | null;
export async function accountVerification(projectId: string): Promise<AccountVerification> {
  const row = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "DATAFORSEO" } }, select: { config: true } });
  const a = (row?.config as { account?: AccountVerification } | null)?.account;
  return a && Array.isArray(a.apiKeys) ? a : null;
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { secretKey } from "@/lib/integrations/catalog";
import { getSecret } from "@/lib/secrets";
import { crmOrigin as originOf, crmRange, mergeRows } from "@/lib/crm/core";
import { CrmError, fetchCrmSummary } from "@/lib/providers/crm";

export class CrmNotConfigured extends Error {
  constructor(message = "CRM bağlantısı kurulmadı (Ayarlar › Entegrasyonlar › Bifire CRM).") {
    super(message);
    this.name = "CrmNotConfigured";
  }
}

/** CRM kök adresi (geçersizse null); geliştirmede localhost üzerinden http'ye izin verilir. */
export const crmOrigin = (raw: string | null | undefined) => originOf(raw, env().APP_ENV);

async function credentials(projectId: string) {
  const [base, secret] = await Promise.all([getSecret(projectId, secretKey("CRM", "baseUrl")), getSecret(projectId, secretKey("CRM", "hmacSecret"))]);
  const origin = crmOrigin(base);
  if (!origin || !secret) throw new CrmNotConfigured();
  return { origin, secret };
}

async function markIntegration(projectId: string, patch: Prisma.IntegrationUpdateInput) {
  await prisma.integration.upsert({
    where: { projectId_kind: { projectId, kind: "CRM" } },
    create: { projectId, kind: "CRM", status: (patch.status as "OK" | "ERROR") ?? "CONFIGURED", lastError: (patch.lastError as string | null) ?? null, lastCheckedAt: new Date() },
    update: patch,
  });
}

/** Bağlantı testi: son 7 günü ister, yazmaz. */
export async function testCrm(projectId: string, now = new Date()) {
  const { origin, secret } = await credentials(projectId);
  try {
    const s = await fetchCrmSummary(origin, secret, crmRange(now, 7));
    await markIntegration(projectId, { status: "OK", lastError: null, lastCheckedAt: now });
    return { leads: s.totals.leads, origin };
  } catch (e) {
    if (e instanceof CrmError) await markIntegration(projectId, { status: "ERROR", lastError: e.message, lastCheckedAt: now });
    throw e;
  }
}

/**
 * Günlük iş: son 35 günü CRM'den çeker ve bu pencereyi gün gün yeniden yazar
 * (CRM'de sonradan mükerrer/elenen işaretlenen talepler de düzelir). Ücretsizdir.
 */
export async function syncCrm(projectId: string, now = new Date()) {
  const { origin, secret } = await credentials(projectId);
  const range = crmRange(now);
  let summary;
  try {
    summary = await fetchCrmSummary(origin, secret, range);
  } catch (e) {
    if (e instanceof CrmError) await markIntegration(projectId, { status: "ERROR", lastError: e.message, lastCheckedAt: now });
    throw e;
  }
  const rows = mergeRows(summary.rows).filter((r) => r.day >= range.from && r.day <= range.to);
  const data: Prisma.CrmDayCreateManyInput[] = rows.map((r) => ({ projectId, date: new Date(`${r.day}T00:00:00Z`), source: r.source, formType: r.formType.slice(0, 40), path: r.path.slice(0, 300), count: r.count }));
  await prisma.crmDay.deleteMany({ where: { projectId, date: { gte: new Date(`${range.from}T00:00:00Z`), lte: new Date(`${range.to}T00:00:00Z`) } } });
  for (let i = 0; i < data.length; i += 5000) await prisma.crmDay.createMany({ data: data.slice(i, i + 5000), skipDuplicates: true });
  const total = rows.reduce((a, r) => a + r.count, 0);
  const row = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "CRM" } }, select: { config: true } });
  const config = { ...((row?.config as Record<string, unknown>) ?? {}), lastFrom: range.from, lastTo: range.to, lastTotal: total };
  await markIntegration(projectId, { status: "OK", lastError: null, lastCheckedAt: now, lastSyncAt: now, config: config as Prisma.InputJsonValue });
  return { from: range.from, to: range.to, rows: data.length, leads: total };
}

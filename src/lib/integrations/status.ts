import "server-only";
import type { IntegrationKind, IntegrationStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { mailConfigured } from "@/lib/mailer";
import { INTEGRATIONS, type IntegrationDef } from "./catalog";

export type IntegrationView = IntegrationDef & {
  status: IntegrationStatus;
  lastCheckedAt: Date | null;
  lastSyncAt: Date | null;
  lastError: string | null;
};

/** Katalog + veritabanı durumu. SMTP durumu ortam değişkenlerinden gelir (panelden girilmez). */
export async function listIntegrations(projectId: string): Promise<IntegrationView[]> {
  const rows = await prisma.integration.findMany({ where: { projectId } });
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  return INTEGRATIONS.map((def) => {
    const row = byKind.get(def.kind);
    const status: IntegrationStatus = def.kind === "SMTP" ? (mailConfigured() ? "CONFIGURED" : "NOT_CONFIGURED") : (row?.status ?? "NOT_CONFIGURED");
    return { ...def, status, lastCheckedAt: row?.lastCheckedAt ?? null, lastSyncAt: row?.lastSyncAt ?? null, lastError: row?.lastError ?? null };
  });
}

export function statusTone(s: IntegrationStatus) {
  return s === "OK" ? "success" : s === "CONFIGURED" ? "info" : s === "ERROR" ? "danger" : s === "PAUSED" ? "warning" : "neutral";
}

export type StatusMap = Partial<Record<IntegrationKind, IntegrationStatus>>;

import "server-only";
import type { KeywordSource, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { getSetting } from "@/lib/settings";
import { estimateRunCost, normalizeDomain } from "@/lib/serp/core";
import { normalizeUrl, pathOf } from "@/lib/site/url";

/** Aynı anda ölçülen en fazla aktif kelime (bakiye koruması). */
export const ACTIVE_KEYWORD_MAX = 300;
export const GROUP_MAX = 40;

/** Grup adını bulur ya da oluşturur. Boş → null. */
export async function resolveGroup(projectId: string, name: string | null | undefined, tx: Prisma.TransactionClient | typeof prisma = prisma) {
  const n = (name ?? "").replace(/\s+/g, " ").trim().slice(0, GROUP_MAX);
  if (!n) return null;
  const g = await tx.keywordGroup.upsert({ where: { projectId_name: { projectId, name: n } }, create: { projectId, name: n }, update: {} });
  return g.id;
}

/**
 * Hedef URL: tam adres ya da yol ("/somine-modelleri"). Envanterde yoksa hata.
 * Boş → null (hedef yok).
 */
export async function resolveTargetPage(projectId: string, raw: string | null | undefined) {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } });
  const abs = normalizeUrl(v, project.siteUrl);
  if (!abs) throw new RuleError("Hedef URL geçersiz.");
  const siteHost = normalizeDomain(project.siteUrl);
  if (normalizeDomain(abs) !== siteHost) throw new RuleError("Hedef URL Bifire sitesinden olmalı.");
  const path = pathOf(abs);
  const page = await prisma.page.findFirst({ where: { projectId, OR: [{ url: abs }, { path }, { path: path === "/" ? "/" : `${path}/` }] }, select: { id: true } });
  if (!page) throw new RuleError(`"${path}" sayfa envanterinde yok. Sayfalar ekranındaki bir adresi girin.`);
  return page.id;
}

/** Aktif kelime sınırı: eklenecek sayıyla birlikte aşılıyor mu? */
export async function assertActiveCapacity(projectId: string, adding: number) {
  const active = await prisma.keyword.count({ where: { projectId, active: true } });
  if (active + adding > ACTIVE_KEYWORD_MAX) {
    throw new RuleError(`Aktif kelime sınırı ${ACTIVE_KEYWORD_MAX}. Şu an ${active} aktif kelime var; ${Math.max(0, ACTIVE_KEYWORD_MAX - active)} tane daha eklenebilir.`);
  }
  return active;
}

/** Haftalık maliyete etkisi (ekleme mesajında gösterilir). */
export async function weeklyCostFor(projectId: string, keywords: number) {
  const m = await getSetting(projectId, "measurement");
  return estimateRunCost({ keywords, organicDevices: m.devices.length, maps: true });
}

export async function liveCostPerKeyword(projectId: string) {
  const m = await getSetting(projectId, "measurement");
  return estimateRunCost({ keywords: 1, organicDevices: m.devices.length, maps: true, live: true });
}

/** Toplu ekleme: var olanlar atlanır (pasifse pasif kalır). */
export async function insertKeywords(
  projectId: string,
  items: { text: string; normalized: string }[],
  opts: { groupId: string | null; source: KeywordSource; createdById: string },
) {
  const existing = new Set(
    (await prisma.keyword.findMany({ where: { projectId, normalized: { in: items.map((i) => i.normalized) } }, select: { normalized: true } })).map((k) => k.normalized),
  );
  const fresh = items.filter((i) => !existing.has(i.normalized));
  if (fresh.length) {
    await prisma.keyword.createMany({
      data: fresh.map((i) => ({ projectId, text: i.text, normalized: i.normalized, groupId: opts.groupId, source: opts.source, createdById: opts.createdById })),
      skipDuplicates: true,
    });
  }
  return { added: fresh.length, existed: items.length - fresh.length };
}

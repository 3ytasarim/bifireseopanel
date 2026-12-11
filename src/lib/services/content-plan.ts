import type { PlanStage } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { PlanRow } from "@/lib/site/plan-csv";

/**
 * İçerik takvimi: içe aktarım ve durum zinciri (worker + sunucu ortak; next/* yok).
 * Durum elle işaretlenmez: sayfa envanterinden (Yazıldı / Yayında), URL Denetimi (İndekslendi)
 * ve GSC gösterimi (Trafik alıyor) verisinden türetilir.
 */
const RANK: Record<PlanStage, number> = { PLANNED: 0, WRITTEN: 1, PUBLISHED: 2, INDEXED: 3, TRAFFIC: 4 };

/** Google sinyalleri: null = o kaynaktan henüz veri yok (mevcut aşama korunur). */
export type StageSignals = { indexed: boolean | null; traffic: boolean | null };

/**
 * Aşama: envanter (Yazıldı / Yayında) + URL Denetimi (İndekslendi) + son 28 günde GSC gösterimi (Trafik alıyor).
 * Google verisi yoksa yayındaki sayfanın ulaştığı aşama korunur.
 */
export function stageFor(current: PlanStage, pageStatus: "PUBLISHED" | "DRAFT" | "REMOVED" | null, signals: StageSignals = { indexed: null, traffic: null }): PlanStage {
  if (pageStatus === "PUBLISHED") {
    if (signals.traffic) return "TRAFFIC";
    if (signals.indexed) return "INDEXED";
    if (signals.indexed === false && !signals.traffic) return "PUBLISHED";
    if (signals.traffic === false && current === "TRAFFIC") return signals.indexed === null ? "INDEXED" : "PUBLISHED";
    return RANK[current] >= RANK.PUBLISHED ? current : "PUBLISHED";
  }
  if (pageStatus === "DRAFT") return "WRITTEN";
  return "PLANNED";
}

export async function refreshPlanStages(projectId: string) {
  const items = await prisma.contentPlanItem.findMany({ where: { projectId }, select: { id: true, no: true, targetPath: true, stage: true, pageId: true, approach: true } });
  if (!items.length) return { updated: 0 };
  const pages = await prisma.page.findMany({
    where: { projectId, OR: [{ guideNo: { in: items.map((i) => i.no) } }, { path: { in: items.map((i) => i.targetPath).filter((p): p is string => Boolean(p)) } }] },
    select: { id: true, guideNo: true, path: true, status: true, url: true, approach: true },
  });
  const urls = pages.map((p) => p.url);
  const since = new Date(Date.now() - 28 * 86_400_000);
  const [inspections, gscAny, impressions] = await Promise.all([
    prisma.urlInspection.findMany({ where: { projectId, url: { in: urls }, verdict: { not: null } }, select: { url: true, verdict: true } }),
    prisma.gscSiteDay.findFirst({ where: { projectId }, select: { id: true } }),
    prisma.gscPageDay.groupBy({ by: ["url"], where: { projectId, url: { in: urls }, date: { gte: since } }, _sum: { impressions: true } }),
  ]);
  const indexedBy = new Map(inspections.map((i) => [i.url, i.verdict === "PASS"]));
  const impBy = new Map(impressions.map((i) => [i.url, i._sum.impressions ?? 0]));
  // Öncelik: aynı rehber no'lu yayında olmayan REMOVED kaydı yerine en canlı olanı seç.
  const order = { PUBLISHED: 0, DRAFT: 1, REMOVED: 2 } as const;
  const pick = (cands: typeof pages) => cands.sort((a, b) => order[a.status] - order[b.status])[0] ?? null;
  const now = new Date();
  let updated = 0;
  for (const it of items) {
    const page = pick(pages.filter((p) => p.guideNo === it.no || (it.targetPath && p.path === it.targetPath)));
    const signals: StageSignals = page ? { indexed: indexedBy.get(page.url) ?? null, traffic: gscAny ? (impBy.get(page.url) ?? 0) > 0 : null } : { indexed: null, traffic: null };
    const stage = stageFor(it.stage, page?.status ?? null, signals);
    const pageId = page?.id ?? null;
    // Takvimde etiketlenen yaklaşım, sayfanın kendi etiketi yoksa sayfaya geçer (elle verilen etiket ezilmez).
    if (page && it.approach && !page.approach) {
      await prisma.page.update({ where: { id: page.id }, data: { approach: it.approach } });
      page.approach = it.approach;
    }
    if (stage !== it.stage || pageId !== it.pageId) {
      await prisma.contentPlanItem.update({ where: { id: it.id }, data: { stage, pageId, ...(stage !== it.stage ? { stageChangedAt: now } : {}) } });
      updated++;
    }
  }
  return { updated };
}

/**
 * CSV satırlarını takvime yazar: aynı numara varsa günceller (aşama korunur), yoksa ekler.
 * Dosyada olmayan mevcut kayıtlara dokunmaz. Planlanan bağlantılar dosyadakiyle değiştirilir
 * (daha önce "uygulandı" görülmüş bağlantıların tarihi korunur).
 */
export async function importPlanRows(projectId: string, rows: PlanRow[]) {
  let created = 0;
  let updatedCount = 0;
  for (const r of rows) {
    const data = { approach: r.approach, title: r.title, targetKeyword: r.targetKeyword, targetPath: r.targetPath?.startsWith("no:") ? null : r.targetPath, category: r.category, plannedDate: r.plannedDate, notes: r.notes };
    const existing = await prisma.contentPlanItem.findUnique({ where: { projectId_no: { projectId, no: r.no } }, select: { id: true } });
    const item = existing
      ? await prisma.contentPlanItem.update({ where: { id: existing.id }, data })
      : await prisma.contentPlanItem.create({ data: { projectId, no: r.no, ...data } });
    if (existing) updatedCount++;
    else created++;
    await prisma.$transaction([
      prisma.plannedLink.deleteMany({ where: { planItemId: item.id, toPath: { notIn: r.links } } }),
      prisma.plannedLink.createMany({ data: r.links.map((toPath) => ({ planItemId: item.id, toPath })), skipDuplicates: true }),
    ]);
  }
  await refreshPlanStages(projectId);
  return { created, updated: updatedCount };
}

export const STAGE_LABEL: Record<PlanStage, string> = {
  PLANNED: "Planlandı",
  WRITTEN: "Yazıldı",
  PUBLISHED: "Yayında",
  INDEXED: "İndekslendi",
  TRAFFIC: "Trafik alıyor",
};
export const STAGE_ORDER: PlanStage[] = ["PLANNED", "WRITTEN", "PUBLISHED", "INDEXED", "TRAFFIC"];

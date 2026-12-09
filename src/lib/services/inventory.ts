import type { PageSource, PageStatus, PageType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSecret } from "@/lib/secrets";
import { secretKey } from "@/lib/integrations/catalog";
import { fetchSiteExport, fetchSitemap, SiteError } from "@/lib/providers/site";
import { guessPageType, normalizeUrl, pathOf } from "@/lib/site/url";
import { refreshPlanStages } from "./content-plan";

/**
 * Sayfa envanteri senkronu (worker'da çalışır; next/* yok).
 * Kaynak: sitenin imzalı dışa aktarım ucu; sır yoksa veya uç hata verirse site haritası (tür yoldan tahmin edilir).
 * Sayfa satırları silinmez: kaynakta artık olmayan sayfa REMOVED olur. İzlenen alanlar değişince PageSnapshot yazılır.
 */

export type IncomingPage = {
  url: string;
  status: Exclude<PageStatus, "REMOVED">;
  type: PageType;
  title: string | null;
  guideNo: number | null;
  category: string | null;
  canonical: string | null;
  noindex: boolean;
  publishedAt: Date | null;
  siteUpdatedAt: Date | null;
};

/** Gelen sayı, yayındaki mevcut sayfaların bu oranından azsa senkron durur (eksik yanıt toplu "kaldırıldı" yazmasın). */
export const MIN_RATIO = 0.5;

export function siteBaseUrl(siteUrl: string, config: Prisma.JsonValue): string {
  const c = (config ?? {}) as { baseUrl?: unknown };
  return typeof c.baseUrl === "string" && c.baseUrl ? c.baseUrl : siteUrl;
}

const date = (s: string | null | undefined) => (s ? new Date(s) : null);

/** Öğeleri en fazla `size` eşzamanlı işle (veritabanı bağlantı havuzunu boğmadan). */
export async function inPool<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  });
  await Promise.all(workers);
}

async function loadIncoming(projectId: string, siteUrl: string, baseUrl: string) {
  const secret = await getSecret(projectId, secretKey("SITE", "hmacSecret"));
  let exportError: string | null = null;
  if (secret) {
    try {
      const data = await fetchSiteExport(baseUrl, secret);
      const pages: IncomingPage[] = [];
      for (const p of data.pages) {
        const url = normalizeUrl(p.url);
        if (!url) continue;
        pages.push({ url, status: "PUBLISHED", type: p.type, title: p.title, guideNo: p.guideNo, category: p.category, canonical: p.canonical ? normalizeUrl(p.canonical) : null, noindex: p.noindex, publishedAt: date(p.publishedAt), siteUpdatedAt: date(p.updatedAt) });
      }
      const published = new Set(pages.map((p) => p.url));
      for (const d of data.drafts) {
        const url = normalizeUrl(d.url);
        if (!url || published.has(url)) continue;
        pages.push({ url, status: "DRAFT", type: "GUIDE", title: d.title, guideNo: d.guideNo, category: d.category, canonical: null, noindex: false, publishedAt: date(d.scheduledAt), siteUpdatedAt: date(d.updatedAt) });
      }
      return { source: "EXPORT" as PageSource, pages, exportError };
    } catch (e) {
      if (!(e instanceof SiteError)) throw e;
      exportError = e.message;
    }
  }
  const entries = await fetchSitemap(siteUrl);
  const pages: IncomingPage[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const url = normalizeUrl(e.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    pages.push({ url, status: "PUBLISHED", type: guessPageType(pathOf(url)), title: null, guideNo: null, category: null, canonical: null, noindex: false, publishedAt: null, siteUpdatedAt: date(e.lastmod) });
  }
  return { source: "SITEMAP" as PageSource, pages, exportError };
}

type Existing = Prisma.PageGetPayload<{ select: { id: true; url: true; status: true; title: true; canonical: true; noindex: true; type: true; guideNo: true; category: true; source: true; publishedAt: true; siteUpdatedAt: true } }>;

/** Saf karşılaştırma: kaynağa göre hangi alanlar güncellenir ve hangi izlenen alanlar değişti. */
export function diffPage(existing: Existing, incoming: IncomingPage, source: PageSource) {
  // Site haritası yedeği tür/başlık/rehber no bilmez: daha önce uçtan gelmiş zengin bilgiyi ezme.
  const rich = source === "EXPORT";
  const next = {
    status: incoming.status,
    title: rich ? incoming.title : existing.title,
    canonical: rich ? incoming.canonical : existing.canonical,
    noindex: rich ? incoming.noindex : existing.noindex,
    type: rich || existing.source === "SITEMAP" ? incoming.type : existing.type,
    guideNo: rich ? incoming.guideNo : existing.guideNo,
    category: rich ? incoming.category : existing.category,
    publishedAt: rich ? incoming.publishedAt : existing.publishedAt,
    siteUpdatedAt: incoming.siteUpdatedAt ?? existing.siteUpdatedAt,
    source: rich ? source : existing.source,
  };
  const changes: string[] = [];
  if (existing.status !== next.status) changes.push("status");
  if ((existing.title ?? null) !== (next.title ?? null)) changes.push("title");
  if ((existing.canonical ?? null) !== (next.canonical ?? null)) changes.push("canonical");
  if (existing.noindex !== next.noindex) changes.push("noindex");
  const other =
    existing.type !== next.type ||
    existing.guideNo !== next.guideNo ||
    existing.category !== next.category ||
    existing.source !== next.source ||
    existing.publishedAt?.getTime() !== next.publishedAt?.getTime() ||
    existing.siteUpdatedAt?.getTime() !== next.siteUpdatedAt?.getTime();
  return { next, changes, dirty: changes.length > 0 || other };
}

export type InventoryResult = { source: PageSource; total: number; published: number; drafts: number; created: number; changed: number; removed: number; restored: number; exportError: string | null };

export async function syncInventory(projectId: string): Promise<InventoryResult> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const integration = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "SITE" } } });
  const baseUrl = siteBaseUrl(project.siteUrl, integration?.config ?? {});

  let loaded: Awaited<ReturnType<typeof loadIncoming>>;
  try {
    loaded = await loadIncoming(projectId, project.siteUrl, baseUrl);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Envanter okunamadı.";
    await prisma.integration.update({ where: { projectId_kind: { projectId, kind: "SITE" } }, data: { status: "ERROR", lastError: msg, lastCheckedAt: new Date() } }).catch(() => undefined);
    throw e;
  }
  const { source, pages: incoming, exportError } = loaded;

  const existing: Existing[] = await prisma.page.findMany({
    where: { projectId },
    select: { id: true, url: true, status: true, title: true, canonical: true, noindex: true, type: true, guideNo: true, category: true, source: true, publishedAt: true, siteUpdatedAt: true },
  });
  const byUrl = new Map(existing.map((p) => [p.url, p]));
  const livePublished = existing.filter((p) => p.status === "PUBLISHED").length;
  const incomingPublished = incoming.filter((p) => p.status === "PUBLISHED").length;
  if (livePublished > 20 && incomingPublished < livePublished * MIN_RATIO) {
    throw new Error(`Kaynak yalnız ${incomingPublished} yayında sayfa döndürdü (mevcut ${livePublished}). Eksik yanıt olabileceği için envanter değiştirilmedi.`);
  }

  const now = new Date();
  const toCreate: IncomingPage[] = [];
  const updates: { id: string; data: Prisma.PageUpdateInput; changes: string[]; snap: Omit<Prisma.PageSnapshotCreateManyInput, "pageId" | "changes"> }[] = [];
  let restored = 0;
  for (const inc of incoming) {
    const ex = byUrl.get(inc.url);
    if (!ex) {
      toCreate.push(inc);
      continue;
    }
    const { next, changes, dirty } = diffPage(ex, inc, source);
    if (ex.status === "REMOVED") restored++;
    if (dirty) {
      updates.push({
        id: ex.id,
        data: { ...next, removedAt: null, ...(changes.length ? { lastChangedAt: now } : {}) },
        changes,
        snap: { status: next.status, title: next.title, canonical: next.canonical, noindex: next.noindex, takenAt: now },
      });
    }
  }

  // Kaynakta olmayanlar → REMOVED. Site haritası yedeği taslakları bilmez: yalnız yayındakiler kaldırılabilir.
  const seen = new Set(incoming.map((p) => p.url));
  const removable = existing.filter((p) => !seen.has(p.url) && p.status !== "REMOVED" && (source === "EXPORT" || p.status === "PUBLISHED"));

  // Yeni sayfalar + ilk anlık görüntü.
  if (toCreate.length) {
    for (let i = 0; i < toCreate.length; i += 500) {
      const chunk = toCreate.slice(i, i + 500);
      await prisma.page.createMany({
        data: chunk.map((p) => ({ projectId, url: p.url, path: pathOf(p.url), type: p.type, source, status: p.status, title: p.title, guideNo: p.guideNo, category: p.category, canonical: p.canonical, noindex: p.noindex, publishedAt: p.publishedAt, siteUpdatedAt: p.siteUpdatedAt, firstSeenAt: now, lastSeenAt: now, lastChangedAt: now })),
        skipDuplicates: true,
      });
    }
    const created = await prisma.page.findMany({ where: { projectId, url: { in: toCreate.map((p) => p.url) } }, select: { id: true, status: true, title: true, canonical: true, noindex: true } });
    await prisma.pageSnapshot.createMany({ data: created.map((p) => ({ pageId: p.id, status: p.status, title: p.title, canonical: p.canonical, noindex: p.noindex, changes: ["created"], takenAt: now })) });
  }

  // Güncellemeler sınırlı paralellikle (ilk zengin senkronda yüzlerce satır değişir); anlık görüntüler toplu yazılır.
  await inPool(updates, 8, (u) => prisma.page.update({ where: { id: u.id }, data: u.data }));
  await inPool(removable, 8, (p) => prisma.page.update({ where: { id: p.id }, data: { status: "REMOVED", removedAt: now, lastChangedAt: now } }));
  const snaps: Prisma.PageSnapshotCreateManyInput[] = [
    ...updates.filter((u) => u.changes.length).map((u) => ({ pageId: u.id, ...u.snap, changes: u.changes })),
    ...removable.map((p) => ({ pageId: p.id, status: "REMOVED" as const, title: p.title, canonical: p.canonical, noindex: p.noindex, changes: ["status"], takenAt: now })),
  ];
  for (let i = 0; i < snaps.length; i += 1000) await prisma.pageSnapshot.createMany({ data: snaps.slice(i, i + 1000) });

  if (seen.size) await prisma.page.updateMany({ where: { projectId, url: { in: [...seen] } }, data: { lastSeenAt: now } });

  const ok = source === "EXPORT";
  await prisma.integration.update({
    where: { projectId_kind: { projectId, kind: "SITE" } },
    data: {
      lastSyncAt: now,
      lastCheckedAt: now,
      // Uç kurulmadıysa (sır yok) durum "Bağlanmadı" kalır; site haritası yedeği çalışsa da uç hatası görünür kalır.
      ...(ok ? { status: "OK", lastError: null } : exportError ? { status: "ERROR", lastError: `${exportError} Envanter site haritasından okundu.` } : {}),
      config: { ...((integration?.config as object) ?? {}), lastSource: source, lastCount: incoming.length },
    },
  });

  await refreshPlanStages(projectId);

  return {
    source,
    total: incoming.length,
    published: incoming.filter((p) => p.status === "PUBLISHED").length,
    drafts: incoming.filter((p) => p.status === "DRAFT").length,
    created: toCreate.length,
    changed: updates.filter((u) => u.changes.length).length,
    removed: removable.length,
    restored,
    exportError,
  };
}

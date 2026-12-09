import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileStack } from "lucide-react";
import type { PageType } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip, TextLink } from "@/components/ui/primitives";
import { inputClass } from "@/components/ui/input-class";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { pageClicks } from "@/lib/services/google-stats";
import { pageLeads } from "@/lib/services/crm-view";
import { filterQuery, inboundCounts, PAGE_SIZE, pageWhere, parsePageFilter } from "@/lib/services/pages-query";
import { PAGE_TYPE_LABEL } from "@/lib/site/url";
import { syncInventoryNow } from "../ayarlar/actions";
import { STATUS_VIEW } from "./labels";
import { SectionTabs } from "./tabs";

export const metadata: Metadata = { title: "Sayfalar" };


const TYPE_ORDER: PageType[] = ["HOME", "CATEGORY", "PRODUCT", "MODEL", "GUIDE", "GUIDE_HUB", "TAG", "SERVICE", "PROVINCE", "DISTRICT", "STATIC", "OTHER"];

export default async function PagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const project = await getProject();
  const f = parsePageFilter(await searchParams);
  const where = pageWhere(project.id, f);

  const [total, rows, byType, byStatus, site, lastCrawl] = await Promise.all([
    prisma.page.count({ where }),
    prisma.page.findMany({ where, orderBy: [{ type: "asc" }, { guideNo: "asc" }, { path: "asc" }], skip: (f.page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.page.groupBy({ by: ["type"], where: { projectId: project.id, status: "PUBLISHED" }, _count: true }),
    prisma.page.groupBy({ by: ["status"], where: { projectId: project.id }, _count: true }),
    prisma.integration.findUnique({ where: { projectId_kind: { projectId: project.id, kind: "SITE" } }, select: { lastSyncAt: true, config: true, status: true, lastError: true } }),
    prisma.crawlRun.findFirst({ where: { projectId: project.id, status: "DONE" }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  const [inbound, clicks, leads] = await Promise.all([inboundCounts(project.id, rows.map((r) => r.url)), pageClicks(project.id, rows.map((r) => r.url)), pageLeads(project.id, rows.map((r) => r.path))]);
  const typeCount = new Map(byType.map((r) => [r.type, r._count]));
  const statusCount = new Map(byStatus.map((r) => [r.status, r._count]));
  const published = statusCount.get("PUBLISHED") ?? 0;
  const source = (site?.config as { lastSource?: string } | null)?.lastSource;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isAdmin = actor.role === "ADMIN";

  return (
    <>
      <PageHeader
        eyebrow="URL envanteri"
        title="Sayfalar"
        description="Sitedeki her URL'nin türü ve yayın durumu. Liste sitenin kendisinden gelir; elle işaretleme yoktur. İç bağlantılar canlı sayfaların taranmasıyla çıkarılır."
        actions={
          isAdmin ? (
            <ActionForm action={syncInventoryNow} label="Şimdi senkronla" pendingText="Kuyruğa alınıyor…" inline />
          ) : null
        }
      />
      <SectionTabs active="envanter" />

      {!site?.lastSyncAt ? (
        <EmptyState icon={<FileStack aria-hidden className="size-6" />} title="Envanter henüz okunmadı">
          Her gün 06:00&apos;da otomatik senkron yapılır. Hemen görmek için &quot;Şimdi senkronla&quot; düğmesini kullanın.
        </EmptyState>
      ) : (
        <>
          {source === "SITEMAP" ? (
            <div className="mb-4">
              <Notice tone="warning" title="Envanter site haritasından okunuyor">
                Sitedeki dışa aktarım ucu henüz bağlı değil; türler adresten tahmin edildi, rehber numarası ve yayında olmayan taslaklar görünmüyor.{" "}
                {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Bağlantıyı kur</TextLink> : null}
                {site?.lastError ? <span className="mt-1 block text-xs">Son hata: {site.lastError}</span> : null}
              </Notice>
            </div>
          ) : null}

          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Yayında sayfa" value={published.toLocaleString("tr-TR")} source={<SourceChip source={source === "EXPORT" ? "Site dışa aktarımı" : "Site haritası"} kind="Birinci taraf" at={fmtDateTime(site.lastSyncAt)} />} />
            <Metric label="Rehber yazısı (yayında)" value={(typeCount.get("GUIDE") ?? 0).toLocaleString("tr-TR")} hint="Numaralı rehber makaleleri" />
            <Metric label="Yazıldı, yayında değil" value={source === "EXPORT" ? (statusCount.get("DRAFT") ?? 0).toLocaleString("tr-TR") : null} hint={source === "EXPORT" ? "Rehber taslakları ve ileri tarihli yazılar" : "Dışa aktarım ucu gerekir"} />
            <Metric label="Kaldırılan" value={(statusCount.get("REMOVED") ?? 0).toLocaleString("tr-TR")} hint="Daha önce görülüp artık sitede olmayan" source={<SourceChip source="Tarama" kind="Sistem" at={lastCrawl?.finishedAt ? fmtDateTime(lastCrawl.finishedAt) : null} />} />
          </div>

          <Card>
            <div className="mb-4 flex flex-wrap gap-2" aria-label="Türe göre filtre">
              <Link href={`/sayfalar${filterQuery(f, { tur: null, s: null })}`} className={chip(!f.type)}>
                Tümü <span className="tabular text-muted">{published}</span>
              </Link>
              {TYPE_ORDER.filter((t) => typeCount.get(t)).map((t) => (
                <Link key={t} href={`/sayfalar${filterQuery(f, { tur: t, s: null })}`} className={chip(f.type === t)}>
                  {PAGE_TYPE_LABEL[t]} <span className="tabular text-muted">{typeCount.get(t)}</span>
                </Link>
              ))}
            </div>

            <form method="get" className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              {f.type ? <input type="hidden" name="tur" value={f.type} /> : null}
              <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px] font-semibold">
                Ara
                <input name="q" defaultValue={f.q} placeholder="Adres, başlık veya rehber no (ör. 56)" className={inputClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Durum
                <select name="durum" defaultValue={f.status} className={inputClass}>
                  <option value="PUBLISHED">Yayında</option>
                  <option value="DRAFT">Yazıldı · yayında değil</option>
                  <option value="REMOVED">Kaldırıldı</option>
                  <option value="ALL">Tümü</option>
                </select>
              </label>
              <button type="submit" className={cn(btn.base, btn.secondary)}>
                Uygula
              </button>
              <a href={`/sayfalar/disa-aktar${filterQuery(f, { s: null })}`} className={cn(btn.base, btn.ghost)}>
                <Download aria-hidden className="size-4" /> CSV
              </a>
            </form>

            <p className="mb-2 text-xs text-muted" aria-live="polite">
              {total.toLocaleString("tr-TR")} sayfa{total > PAGE_SIZE ? ` · ${f.page}/${pages}. sayfa` : ""}
            </p>
            <DataTable
              head={["Adres", "Tür", "Başlık", "No", "Durum", "Tıklama (28 g)", "Talep (28 g)", "Gelen iç bağlantı", "Son değişiklik"]}
              empty="Bu filtreyle sayfa yok."
              rows={rows.map((p) => [
                <Link key="u" href={`/sayfalar/${p.id}`} className="font-semibold break-all text-accent-ink underline-offset-4 hover:underline">
                  {p.path}
                </Link>,
                <span key="t" className="whitespace-nowrap">{PAGE_TYPE_LABEL[p.type]}</span>,
                <span key="ti" className="line-clamp-2 max-w-xs">{p.title ?? <span className="text-muted">—</span>}</span>,
                <span key="n" className="tabular">{p.guideNo ?? "—"}</span>,
                <Badge key="s" tone={STATUS_VIEW[p.status][1]}>{STATUS_VIEW[p.status][0]}</Badge>,
                <span key="c" className="tabular" title={clicks ? `${clicks.get(p.url)?.impressions ?? 0} gösterim` : undefined}>{clicks ? (clicks.get(p.url)?.clicks ?? 0).toLocaleString("tr-TR") : <span className="text-muted">—</span>}</span>,
                <span key="l" className="tabular" title={leads ? "Bifire CRM: bu sayfadaki formlardan gelen talep (son 28 tamamlanmış gün)" : "CRM bağlı değil"}>{leads ? (leads.get(p.path) ?? 0).toLocaleString("tr-TR") : <span className="text-muted">—</span>}</span>,
                <span key="i" className="tabular">{lastCrawl ? (inbound.get(p.url) ?? 0) : <span className="text-muted">taranmadı</span>}</span>,
                <span key="d" className="whitespace-nowrap text-muted">{fmtDate(p.lastChangedAt ?? p.firstSeenAt)}</span>,
              ])}
            />
            {pages > 1 ? (
              <nav aria-label="Sayfalama" className="mt-4 flex items-center justify-between gap-3">
                {f.page > 1 ? (
                  <Link href={`/sayfalar${filterQuery(f, { s: String(f.page - 1) })}`} className={cn(btn.base, btn.secondary)}>
                    Önceki
                  </Link>
                ) : (
                  <span />
                )}
                {f.page < pages ? (
                  <Link href={`/sayfalar${filterQuery(f, { s: String(f.page + 1) })}`} className={cn(btn.base, btn.secondary)}>
                    Sonraki
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </Card>
        </>
      )}
    </>
  );
}

function chip(active: boolean) {
  return cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
    active ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong bg-surface hover:border-accent",
  );
}

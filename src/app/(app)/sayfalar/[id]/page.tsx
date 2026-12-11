import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Badge, btn, Card, cn, DataTable, PageHeader, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { STAGE_LABEL } from "@/lib/services/content-plan";
import { change, fmtChange, fmtPct, fmtPos, inspectionLabel, pageOrganic, pageSummary } from "@/lib/services/google-stats";
import { rankMatrix, sameUrl, type MatrixRow } from "@/lib/services/rankings";
import { ISSUE_RULES, SEVERITY_VIEW } from "@/lib/site/issues";
import { TASK_PRIORITY_VIEW, TASK_STATUS_VIEW } from "@/lib/tasks/core";
import { RankValue } from "@/components/rank";
import { PAGE_TYPE_LABEL, pathOf } from "@/lib/site/url";
import { STAGE_TONE, STATUS_VIEW } from "../labels";
import { ActionForm } from "@/components/ui/action-form";
import { APPROACH_SHORT, linksComplete, updatedAt } from "@/lib/content/core";
import { ApproachSelect } from "../../icerik/approach-select";
import { setPageApproach } from "../../icerik/actions";

export const metadata: Metadata = { title: "Sayfa ayrıntısı" };

const CHANGE_LABEL: Record<string, string> = { created: "İlk görüldü", status: "Durum", title: "Başlık", canonical: "Canonical", noindex: "noindex" };

export default async function PageDetail({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const project = await getProject();
  const page = await prisma.page.findFirst({ where: { id, projectId: project.id }, include: { planItems: { include: { plannedLinks: true } } } });
  if (!page) notFound();

  const [snapshots, inbound, outbound, issues, crawl, gsc, inspection, ga4, matrix, tasks, extLinks] = await Promise.all([
    prisma.pageSnapshot.findMany({ where: { pageId: page.id }, orderBy: { takenAt: "desc" }, take: 30 }),
    prisma.internalLink.findMany({ where: { projectId: project.id, toUrl: page.url, active: true }, orderBy: { fromUrl: "asc" }, take: 300 }),
    prisma.internalLink.findMany({ where: { projectId: project.id, fromUrl: page.url, active: true }, orderBy: { toUrl: "asc" }, take: 300 }),
    prisma.crawlIssue.findMany({ where: { projectId: project.id, url: page.url, resolvedAt: null }, orderBy: [{ severity: "asc" }, { firstSeenAt: "asc" }] }),
    prisma.crawlPage.findFirst({ where: { url: page.url, run: { projectId: project.id, status: "DONE" } }, orderBy: { fetchedAt: "desc" } }),
    pageSummary(project.id, page.url),
    prisma.urlInspection.findUnique({ where: { projectId_url: { projectId: project.id, url: page.url } } }),
    pageOrganic(project.id, page.path),
    rankMatrix(project.id, { includePassive: true }),
    prisma.task.findMany({
      where: { projectId: project.id, status: { in: ["OPEN", "APPLIED"] }, OR: [{ pageId: page.id }, { urls: { has: page.url } }] },
      orderBy: [{ priority: "asc" }, { createdAt: "desc" }],
      select: { id: true, title: true, status: true, priority: true, dueDate: true },
    }),
    prisma.externalLink.findMany({ where: { pageId: page.id, publication: { projectId: project.id } }, include: { publication: { select: { url: true, platform: true, title: true } } }, orderBy: { lastFoundAt: { sort: "desc", nulls: "last" } } }),
  ]);
  const pageUpdated = updatedAt(page);
  const ranksHere = matrix.rows.filter((r) => (["ORGANIC:MOBILE", "ORGANIC:DESKTOP"] as const).some((k) => r.cells[k]?.url && sameUrl(r.cells[k]!.url!, page.url)));
  const targeting = matrix.rows.filter((r) => r.targetPageId === page.id);
  const [inspLabel, inspTone] = inspectionLabel(inspection);
  const maxWeek = Math.max(1, ...(gsc?.weeks.map((w) => w.clicks) ?? [0]));
  const plan = page.planItems[0] ?? null;

  return (
    <>
      <Link href="/sayfalar" className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4" /> Sayfalar
      </Link>
      <PageHeader
        eyebrow={PAGE_TYPE_LABEL[page.type]}
        title={page.title ?? page.path}
        description={
          <a href={page.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all font-semibold text-accent-ink underline-offset-4 hover:underline">
            {page.url} <ExternalLink aria-hidden className="size-3.5 shrink-0" />
          </a>
        }
        actions={<Badge tone={STATUS_VIEW[page.status][1]}>{STATUS_VIEW[page.status][0]}</Badge>}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Son tarama" description={crawl ? `Ölçüm: ${fmtDateTime(crawl.fetchedAt)}` : "Bu sayfa henüz taranmadı. Haftalık tarama pazar 02:00'da çalışır."}>
            {crawl ? (
              <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">
                <Item k="HTTP durumu" v={crawl.error ? `Hata: ${crawl.error}` : String(crawl.statusCode)} />
                <Item k="Yanıt süresi" v={crawl.responseMs !== null ? `${crawl.responseMs} ms` : "—"} />
                <Item k="Title" v={crawl.title ?? "—"} wide />
                <Item k="Meta description" v={crawl.metaDescription ?? "—"} wide />
                <Item k="H1" v={crawl.h1 ? `${crawl.h1}${crawl.h1Count > 1 ? ` (+${crawl.h1Count - 1})` : ""}` : "Yok"} wide />
                <Item k="Canonical" v={crawl.canonical ?? "—"} wide />
                <Item k="Meta robots" v={crawl.robots ?? "—"} />
                <Item k="Kelime sayısı" v={crawl.wordCount.toLocaleString("tr-TR")} />
                <Item k="Alt metni eksik görsel" v={String(crawl.imagesMissingAlt)} />
                <Item k="Giden iç bağlantı" v={String(crawl.outLinks)} />
              </dl>
            ) : null}
          </Card>

          <Card title={`Açık teknik sorunlar (${issues.length})`}>
            <DataTable
              head={["Sorun", "Önem", "İlk görülme"]}
              empty="Açık sorun yok."
              rows={issues.map((i) => [
                <span key="t">{ISSUE_RULES[i.type]?.label ?? i.type}</span>,
                <Badge key="s" tone={SEVERITY_VIEW[i.severity][1]}>{SEVERITY_VIEW[i.severity][0]}</Badge>,
                <span key="d" className="whitespace-nowrap text-muted">{fmtDate(i.firstSeenAt)}</span>,
              ])}
            />
          </Card>

          <Card title={`Bu sayfanın sıralandığı takip edilen kelimeler (${ranksHere.length})`} description="Son ölçümde organik sonuçta bu adresin çıktığı kelimeler.">
            <KeywordTable rows={ranksHere} pageUrl={page.url} empty="Takip edilen kelimelerin son ölçümünde bu adres sıralanmadı." />
          </Card>

          <Card title={`Bu sayfayı hedefleyen kelimeler (${targeting.length})`} description="Hedef URL'si bu sayfa olan kelimeler. Başka adres sıralanıyorsa uyarı görünür.">
            <KeywordTable rows={targeting} pageUrl={page.url} empty="Bu sayfayı hedef URL olarak gösteren kelime yok." />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={`Gelen iç bağlantılar (${inbound.length})`} description="Bu sayfaya bağlantı veren canlı sayfalar.">
              <LinkList label="Gelen iç bağlantılar" items={inbound.map((l) => ({ url: l.fromUrl, anchor: l.anchor }))} empty={crawl ? "Bu sayfaya iç bağlantı yok (yetim sayfa)." : "Tarama sonrası görünür."} />
            </Card>
            <Card title={`Giden iç bağlantılar (${outbound.length})`} description="Bu sayfanın verdiği bağlantılar.">
              <LinkList label="Giden iç bağlantılar" items={outbound.map((l) => ({ url: l.toUrl, anchor: l.anchor }))} empty={crawl ? "İç bağlantı yok." : "Tarama sonrası görünür."} />
            </Card>
          </div>

          <Card
            title="Google performansı"
            description={gsc ? `Search Console · son 28 gün (${fmtDate(gsc.last)} tarihine kadar; veri 2–3 gün gecikmeli) · önceki 28 güne göre` : "Search Console bağlandığında tıklama, gösterim, sorgular ve indeks durumu burada görünür."}
            actions={<Badge tone={inspTone}>{inspLabel}</Badge>}
          >
            {gsc ? (
              <div className="flex flex-col gap-5">
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Stat k="Tıklama" v={gsc.cur.clicks.toLocaleString("tr-TR")} d={fmtChange(change(gsc.cur.clicks, gsc.prev.clicks))} />
                  <Stat k="Gösterim" v={gsc.cur.impressions.toLocaleString("tr-TR")} d={fmtChange(change(gsc.cur.impressions, gsc.prev.impressions))} />
                  <Stat k="CTR" v={fmtPct(gsc.cur.ctr)} />
                  <Stat k="Ortalama konum" v={fmtPos(gsc.cur.position)} d={gsc.prev.position && gsc.cur.position ? `önce ${fmtPos(gsc.prev.position)}` : null} />
                </dl>
                <div>
                  <p className="mb-2 text-xs text-muted">Haftalık tıklama (16 hafta)</p>
                  <div className="flex h-20 items-end gap-1" role="img" aria-label={`Son 16 haftanın tıklamaları: ${gsc.weeks.map((w) => w.clicks).join(", ")}`}>
                    {gsc.weeks.map((w) => (
                      <span key={w.start.toISOString()} title={`${fmtDate(w.start)} haftası: ${w.clicks} tıklama, ${w.impressions} gösterim`} className="flex-1 rounded-t bg-accent/70" style={{ height: `${Math.max(2, (w.clicks / maxWeek) * 100)}%` }} />
                    ))}
                  </div>
                </div>
                <DataTable
                  head={["Sorgu (son 5 hafta)", "Tıklama", "Gösterim", "Konum"]}
                  empty="Bu sayfa için sorgu verisi yok (Google düşük hacimli sorguları gizler)."
                  rows={gsc.queries.map((q) => [
                    <span key="q" className="break-words">{q.query}</span>,
                    <span key="c" className="tabular">{q.clicks}</span>,
                    <span key="i" className="tabular">{q.impressions.toLocaleString("tr-TR")}</span>,
                    <span key="p" className="tabular">{fmtPos(q.position)}</span>,
                  ])}
                />
              </div>
            ) : null}
            {inspection ? (
              <dl className="mt-5 grid gap-x-6 gap-y-3 border-t border-line pt-4 text-[13px] sm:grid-cols-2">
                <Item k="İndeks durumu (Google)" v={inspection.coverageState ?? inspection.error ?? "—"} wide />
                <Item k="Google son tarama" v={inspection.lastCrawlTime ? fmtDateTime(inspection.lastCrawlTime) : "—"} />
                <Item k="Denetlendi" v={fmtDateTime(inspection.inspectedAt)} />
                {inspection.googleCanonical && inspection.googleCanonical !== page.url ? <Item k="Google'ın seçtiği canonical" v={inspection.googleCanonical} wide /> : null}
              </dl>
            ) : null}
            {ga4 ? (
              <p className="mt-4 border-t border-line pt-4 text-[13px]">
                GA4 organik (son 28 gün, açılış sayfası): <strong>{ga4.sessions.toLocaleString("tr-TR")}</strong> oturum ·{" "}
                <strong>{Math.round(ga4.keyEvents).toLocaleString("tr-TR")}</strong> dönüşüm <span className="text-xs text-muted">(çerez onayı nedeniyle eksik sayılır)</span>
              </p>
            ) : null}
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card
            title={`Açık görevler (${tasks.length})`}
            actions={
              actor.role === "ADMIN" ? (
                <Link href={`/teknik-seo/gorevler/yeni?sayfa=${page.id}`} className={cn(btn.base, btn.secondary)}>
                  Görev aç
                </Link>
              ) : null
            }
          >
            {tasks.length ? (
              <ul className="flex flex-col divide-y divide-line text-[13px]">
                {tasks.map((t) => (
                  <li key={t.id} className="flex flex-col gap-1 py-2">
                    <TextLink href={`/teknik-seo/gorevler/${t.id}`}>{t.title}</TextLink>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={TASK_STATUS_VIEW[t.status][1]}>{TASK_STATUS_VIEW[t.status][0]}</Badge>
                      <Badge tone={TASK_PRIORITY_VIEW[t.priority][1]}>{TASK_PRIORITY_VIEW[t.priority][0]}</Badge>
                      {t.dueDate ? <span className="text-xs text-muted">bitiş {fmtDate(t.dueDate)}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">Bu sayfaya bağlı açık görev yok.</p>
            )}
          </Card>

          <Card title="Bilgiler">
            <dl className="flex flex-col gap-3 text-[13px]">
              <Item k="Tür" v={PAGE_TYPE_LABEL[page.type]} />
              {page.guideNo ? <Item k="Rehber no" v={String(page.guideNo)} /> : null}
              {page.category ? <Item k="Kategori" v={page.category} /> : null}
              <Item k="Yayın tarihi" v={fmtDate(page.publishedAt)} />
              <Item k="Sitede son güncelleme" v={fmtDate(page.siteUpdatedAt)} />
              <Item k="Güncellendi işareti" v={pageUpdated ? fmtDate(pageUpdated) : "Yok (ilk görülmeden sonra güncellenmedi)"} />
              <Item k="Tüketici yaklaşımı" v={page.approach ? APPROACH_SHORT[page.approach] : "Etiket yok"} />
              <Item k="Panelde ilk görülme" v={fmtDate(page.firstSeenAt)} />
              <Item k="Kaynak" v={page.source === "EXPORT" ? "Site dışa aktarımı" : "Site haritası"} />
            </dl>
          </Card>

          {actor.role === "ADMIN" ? (
            <Card title="Yaklaşım etiketi">
              <ActionForm action={setPageApproach} label="Kaydet" pendingText="Kaydediliyor…">
                <input type="hidden" name="pageId" value={page.id} />
                <ApproachSelect defaultValue={page.approach} emptyLabel="Etiket yok" />
              </ActionForm>
            </Card>
          ) : null}

          <Card title={`Dış yayınlardan gelen bağlantılar (${extLinks.length})`} description="İçerik & Bağlantılar › Dış yayınlar kayıtlarından.">
            {extLinks.length ? (
              <ul className="flex flex-col gap-2 text-[13px]">
                {extLinks.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2">
                    <span className="max-w-full truncate font-semibold">{l.publication.title ?? new URL(l.publication.url).hostname}</span>
                    <Badge tone={l.status === "FOUND" ? "success" : l.status === "MISSING" ? "danger" : "neutral"}>{l.status === "FOUND" ? "Var" : l.status === "MISSING" ? "Yok" : "Kontrol edilmedi"}</Badge>
                    {l.rel ? <Badge tone="warning">{l.rel}</Badge> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">
                Kayıtlı dış yayın bu sayfaya bağlantı vermiyor. <TextLink href="/icerik/dis-yayinlar">Dış yayınlar</TextLink>
              </p>
            )}
          </Card>

          {plan ? (
            <Card title={`İçerik takvimi · ${plan.no}`}>
              <div className="flex flex-col gap-3 text-[13px]">
                <Badge tone={STAGE_TONE[plan.stage]}>{STAGE_LABEL[plan.stage]}</Badge>
                <Item k="Planlanan tarih" v={fmtDate(plan.plannedDate)} />
                {plan.targetKeyword ? <Item k="Hedef kelime" v={plan.targetKeyword} /> : null}
                {plan.plannedLinks.length ? (
                  <Item k="Planlanan bağlantılar" v={linksComplete(plan.plannedLinks) ? "Bağlantılar tamam" : `${plan.plannedLinks.filter((l) => l.appliedAt).length} / ${plan.plannedLinks.length} uygulandı`} />
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card title="Değişiklik geçmişi">
            <ol className="flex flex-col divide-y divide-line text-[13px]">
              {snapshots.map((s) => (
                <li key={s.id} className="py-2.5">
                  <p className="font-semibold">{s.changes.map((c) => CHANGE_LABEL[c] ?? c).join(", ")}</p>
                  <p className="text-xs text-muted">
                    {fmtDateTime(s.takenAt)} · {STATUS_VIEW[s.status][0]}
                    {s.changes.includes("title") && s.title ? ` · “${s.title}”` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

function KeywordTable({ rows, pageUrl, empty }: { rows: MatrixRow[]; pageUrl: string; empty: string }) {
  return (
    <DataTable
      head={["Kelime", "Mobil", "Masaüstü", "Sıralanan URL"]}
      empty={empty}
      rows={rows.map((r) => {
        const m = r.cells["ORGANIC:MOBILE"];
        const d = r.cells["ORGANIC:DESKTOP"];
        const url = m?.url ?? d?.url ?? null;
        return [
          <Link key="k" href={`/anahtar-kelimeler/${r.id}`} className="font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
            {r.text}
          </Link>,
          m ? <RankValue key="m" position={m.position} delta={m.delta} hasPrev={m.hasPrev} notFound="100+" /> : <span key="m" className="text-muted">—</span>,
          d ? <RankValue key="d" position={d.position} delta={d.delta} hasPrev={d.hasPrev} notFound="100+" /> : <span key="d" className="text-muted">—</span>,
          url ? (
            <span key="u" className="flex flex-wrap items-center gap-1.5 break-all text-muted">
              {pathOf(url)}
              {!sameUrl(url, pageUrl) ? <Badge tone="warning">Bu sayfa değil</Badge> : null}
            </span>
          ) : (
            <span key="u" className="text-muted">—</span>
          ),
        ];
      })}
    />
  );
}

function Stat({ k, v, d }: { k: string; v: string; d?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="tabular text-xl font-bold">{v}</dd>
      {d ? <dd className="text-xs text-muted">{d}</dd> : null}
    </div>
  );
}

function Item({ k, v, wide }: { k: string; v: string; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="mt-0.5 break-words">{v}</dd>
    </div>
  );
}

function LinkList({ items, empty, label }: { items: { url: string; anchor: string | null }[]; empty: string; label: string }) {
  if (!items.length) return <p className="text-[13px] text-muted">{empty}</p>;
  return (
    <ul tabIndex={0} aria-label={label} className="flex max-h-96 flex-col divide-y divide-line overflow-y-auto text-[13px]">
      {items.map((l) => (
        <li key={l.url} className="py-2">
          <p className="break-all font-semibold">{pathOf(l.url)}</p>
          {l.anchor ? <p className="text-xs text-muted">“{l.anchor}”</p> : null}
        </li>
      ))}
    </ul>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { bingOverview } from "@/lib/services/bing-view";
import { fmtPct, fmtPos } from "@/lib/services/google-stats";
import { normalizeUrl, pathOf } from "@/lib/site/url";
import { bingSyncNow } from "../actions";
import { KeywordTabs } from "../tabs";

const mod = MODULES["anahtar-kelimeler"];
export const metadata: Metadata = { title: "Bing" };

const n = (v: number) => v.toLocaleString("tr-TR");
function delta(cur: number, prev: number | undefined) {
  if (prev == null || prev === 0) return undefined;
  const d = (cur - prev) / prev;
  return `Önceki 28 güne göre ${d > 0 ? "+" : ""}${(d * 100).toLocaleString("tr-TR", { maximumFractionDigits: 0 })}%`;
}

export default async function BingPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const o = await bingOverview(project.id);
  const status = o.integration?.status ?? "NOT_CONFIGURED";
  const pageIds = o.pages.length
    ? new Map((await prisma.page.findMany({ where: { projectId: project.id, url: { in: o.pages.map((p) => normalizeUrl(p.key) ?? p.key) } }, select: { id: true, url: true } })).map((p) => [p.url, p.id]))
    : new Map<string, string>();
  const hasData = o.end || o.queries.length || o.pages.length;

  return (
    <>
      <PageHeader eyebrow={mod.eyebrow} title={mod.title} description="Bing Webmaster Tools verisi: site toplamı, sorgular, sayfalar, tarama sorunları ve gelen bağlantılar. Bing, sorgu ve sayfa istatistiklerini haftalık günceller; Google verisiyle birebir karşılaştırılmaz." />
      <KeywordTabs active="bing" />

      {status === "NOT_CONFIGURED" ? (
        <div className="mb-4">
          <Notice tone="warning" title="Bing bağlı değil">
            Bing Webmaster Tools › Ayarlar › API Erişimi&apos;nden alınan anahtar girilince her gün 07:45&apos;te veri çekilir (ücretsiz).{" "}
            {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar."}
          </Notice>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
          <span className="inline-flex items-center gap-2">
            <span className="text-muted">Durum</span>
            <Badge tone={status === "OK" ? "success" : status === "ERROR" ? "danger" : "info"}>{status === "OK" ? "Bağlı" : status === "ERROR" ? "Hata" : "Anahtar kayıtlı"}</Badge>
          </span>
          {o.siteUrl ? (
            <span>
              <span className="text-muted">Site </span>
              <span className="font-semibold">{o.siteUrl}</span>
            </span>
          ) : null}
          <span>
            <span className="text-muted">Son senkron </span>
            <span className="font-semibold">{o.integration?.lastSyncAt ? fmtDateTime(o.integration.lastSyncAt) : "henüz yok"}</span>
          </span>
          {isAdmin ? (
            <span className="ml-auto">
              <ActionForm inline action={bingSyncNow} label="Şimdi senkronla" pendingText="Sıraya alınıyor…" variant="secondary" />
            </span>
          ) : null}
          {o.integration?.lastError ? <span className="basis-full text-danger">{o.integration.lastError}</span> : null}
        </div>
      )}

      {!hasData ? (
        status === "NOT_CONFIGURED" ? null : (
          <EmptyState icon={<Search aria-hidden className="size-6" />} title="Henüz Bing verisi yok">
            İlk senkron bittiğinde burada görünür. Bing yeni doğrulanan sitelerde veriyi birkaç gün sonra göstermeye başlar.
          </EmptyState>
        )
      ) : (
        <>
          {o.totals ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <Metric label="Tıklama (28 gün)" value={n(o.totals.clicks)} hint={delta(o.totals.clicks, o.previous?.clicks)} />
              <Metric label="Gösterim (28 gün)" value={n(o.totals.impressions)} hint={delta(o.totals.impressions, o.previous?.impressions)} />
              <Metric label="CTR (28 gün)" value={fmtPct(o.totals.impressions ? o.totals.clicks / o.totals.impressions : null)} hint={o.end ? `Son veri günü ${fmtDate(o.end)}` : undefined} />
            </div>
          ) : null}

          {o.weeks.length ? (
            <Card className="mb-4" title="Haftalık site toplamı" description="Son 13 hafta; tüm Bing dikeyleri (web, sohbet, haber, görsel…). Hafta pazartesi başlar.">
              <DataTable
                head={["Hafta", "Tıklama", "Gösterim", "CTR"]}
                rows={o.weeks.map((w) => [
                  <span key="d" className="whitespace-nowrap">
                    {fmtDate(new Date(`${w.weekStart}T00:00:00Z`))}
                    {w.days < 7 ? <span className="ml-2 text-xs text-muted">({w.days} gün)</span> : null}
                  </span>,
                  <span key="c" className="tabular">{n(w.clicks)}</span>,
                  <span key="i" className="tabular">{n(w.impressions)}</span>,
                  <span key="t" className="tabular">{fmtPct(w.impressions ? w.clicks / w.impressions : null)}</span>,
                ])}
              />
            </Card>
          ) : null}

          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <Card title="Sorgular" description={o.queriesTo ? `Bing'in son 28 günlük verisi (son veri ${fmtDate(o.queriesTo)}) · tıklamaya göre ilk 100` : undefined}>
              <DataTable
                head={["Sorgu", "Tıklama", "Gösterim", "CTR", "Ort. konum"]}
                empty="Sorgu verisi yok."
                rows={o.queries.map((q) => [
                  <span key="q" className="font-semibold break-words">{q.key}</span>,
                  <span key="c" className="tabular">{n(q.clicks)}</span>,
                  <span key="i" className="tabular">{n(q.impressions)}</span>,
                  <span key="t" className="tabular">{fmtPct(q.ctr)}</span>,
                  <span key="p" className="tabular">{fmtPos(q.position)}</span>,
                ])}
              />
            </Card>
            <Card title="Sayfalar" description={o.pagesTo ? `Bing'in son 28 günlük verisi (son veri ${fmtDate(o.pagesTo)}) · tıklamaya göre ilk 100` : undefined}>
              <DataTable
                head={["Sayfa", "Tıklama", "Gösterim", "CTR", "Ort. konum"]}
                empty="Sayfa verisi yok."
                rows={o.pages.map((p) => {
                  const id = pageIds.get(normalizeUrl(p.key) ?? p.key);
                  return [
                    id ? (
                      <Link key="u" href={`/sayfalar/${id}`} className="break-all text-accent-ink underline-offset-4 hover:underline">
                        {pathOf(p.key)}
                      </Link>
                    ) : (
                      <span key="u" className="break-all">{pathOf(p.key)}</span>
                    ),
                    <span key="c" className="tabular">{n(p.clicks)}</span>,
                    <span key="i" className="tabular">{n(p.impressions)}</span>,
                    <span key="t" className="tabular">{fmtPct(p.ctr)}</span>,
                    <span key="p" className="tabular">{fmtPos(p.position)}</span>,
                  ];
                })}
              />
            </Card>
          </div>
        </>
      )}

      {status !== "NOT_CONFIGURED" ? (
        <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
          <Card title="Bing tarama sorunları" description="Bing'in son bildirdiği liste. Düzeltilen sorunun listeden düşmesi birkaç gün sürebilir; kendi taramamız Teknik SEO'dadır.">
            <DataTable
              head={["Adres", "HTTP", "Sorun", "Gelen bağlantı", "İlk görülme"]}
              empty="Bing tarama sorunu bildirmiyor."
              rows={o.issues.map((i) => [
                <span key="u" className="break-all">{pathOf(i.url)}</span>,
                <span key="h" className="tabular">{i.httpCode ?? "—"}</span>,
                <span key="s" className="text-[13px] break-words">{i.issues || "—"}</span>,
                <span key="l" className="tabular">{i.inLinks ?? "—"}</span>,
                <span key="f" className="whitespace-nowrap">{fmtDate(i.firstSeenAt)}</span>,
              ])}
            />
          </Card>
          <Card title="Bing'e göre gelen bağlantılar" description={o.links ? `En çok bağlantı alan sayfalar · ${o.links.pagesRead}/${o.links.totalPages} sayfa okundu · ${fmtDate(new Date(o.links.measuredAt))}` : "İlk senkronda gelir."}>
            {o.links ? (
              <>
                <p className="mb-3 text-[13px]">
                  <span className="tabular font-semibold">{n(o.links.links)}</span> bağlantı, <span className="tabular font-semibold">{n(o.links.urls)}</span> sayfaya.
                </p>
                <DataTable
                  head={["Sayfa", "Bağlantı"]}
                  empty="Bağlantı yok."
                  rows={o.links.top.map((l) => [
                    <span key="u" className="break-all">{pathOf(l.url)}</span>,
                    <span key="c" className="tabular">{n(l.count)}</span>,
                  ])}
                />
              </>
            ) : (
              <Notice tone="info">Veri yok.</Notice>
            )}
          </Card>
        </div>
      ) : null}
      {hasData ? (
        <div className="mt-4">
          <SourceChip source="Bing Webmaster Tools" kind="Birinci taraf" at={o.integration?.lastSyncAt ? fmtDate(o.integration.lastSyncAt) : null} />
        </div>
      ) : null}
    </>
  );
}

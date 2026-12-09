import type { Metadata } from "next";
import { FileUp } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/input-class";
import { Badge, Card, cn, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { VIEW_LABEL, type CitationView } from "@/lib/ai/citations-csv";
import { citationOverview } from "@/lib/services/citations";
import { pathOf } from "@/lib/site/url";
import { deleteBingAiImport, importBingAi } from "../actions";
import { AiTabs } from "../tabs";

const mod = MODULES["ai-gorunurlugu"];
export const metadata: Metadata = { title: "Bing AI raporu" };

const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("tr-TR"));
const period = (a: Date | null | undefined, b: Date | null | undefined) => (a && b ? `${fmtDate(a)} – ${fmtDate(b)}` : "—");

function Extra({ extra }: { extra: unknown }) {
  const e = extra && typeof extra === "object" ? Object.entries(extra as Record<string, string>) : [];
  if (!e.length) return <span>—</span>;
  return <span className="text-xs text-muted break-words">{e.slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(" · ")}</span>;
}

export default async function BingAiPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const o = await citationOverview(project.id);
  const last4 = o.weeks.slice(0, 4);
  const sum4 = last4.reduce((s, w) => s + w.citations, 0);
  const prev4 = o.weeks.slice(4, 8).reduce((s, w) => s + w.citations, 0);
  const empty = !o.imports.length;

  return (
    <>
      <PageHeader
        eyebrow={mod.eyebrow}
        title={mod.title}
        description="Bing Webmaster Tools › AI Performance raporu: Copilot ve Bing yapay zekâ yanıtlarında Bifire sayfalarının kaynak gösterilmesi. API'de olmadığı için dışa aktarılan CSV ile yüklenir. Bing bu raporu örneklem olarak verir; tıklama ve sıra ölçmez."
      />
      <AiTabs active="bing" isAdmin={isAdmin} />

      <div className="mb-4">
        <Notice tone="info" title="Örneklem verisi">
          Bing, düşük hacimli alıntıları göstermeyebilir; grafik, sorgu ve sayfa toplamları birbirini tutmayabilir. Eğilim için aynı görünümü düzenli (ör. her ay) yükleyin. Aynı dosyayı tekrar yüklemek satırları çoğaltmaz.
        </Notice>
      </div>

      {isAdmin ? (
        <Card className="mb-4" title="CSV yükle" description="Bing'de AI Performance sayfasında: grafik için üstteki “Download”, sorgu veya sayfa listesi için tablonun üstündeki “Download all” → CSV.">
          <ActionForm action={importBingAi} label="Yükle ve içe aktar" pendingText="İçe aktarılıyor…" variant="primary">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              CSV dosyası
              <input type="file" name="file" accept=".csv,text/csv" required className={cn(inputClass, "py-2")} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Dönem başı
                <input type="date" name="start" className={inputClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Dönem sonu
                <input type="date" name="end" className={inputClass} />
              </label>
            </div>
            <p className="text-xs text-muted">Sorgu ve sayfa listeleri seçilen dönemin toplamıdır: Bing&apos;de seçtiğiniz aralığı girin. Günlük grafik dosyasında boş bırakın.</p>
            <details className="rounded-lg border border-line px-3 py-2">
              <summary className="min-h-11 cursor-pointer content-center text-[13px] font-semibold">Sütunlar otomatik bulunamazsa</summary>
              <p className="mb-3 text-xs text-muted">Dosyadaki başlığı aynen yazın. Boş alanlar otomatik bulunur.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["colDate", "Tarih sütunu", "Date"],
                  ["colQuery", "Sorgu sütunu", "Grounding query"],
                  ["colUrl", "Sayfa sütunu", "Page"],
                  ["colCitations", "Alıntı sütunu", "Citations"],
                ].map(([name, label, ph]) => (
                  <label key={name} className="flex flex-col gap-1.5 text-[13px] font-semibold">
                    {label}
                    <input name={name} placeholder={ph} maxLength={80} autoComplete="off" className={inputClass} />
                  </label>
                ))}
              </div>
            </details>
          </ActionForm>
        </Card>
      ) : null}

      {empty ? (
        <EmptyState icon={<FileUp aria-hidden className="size-6" />} title="Henüz rapor yüklenmedi">
          {isAdmin ? "Bing Webmaster Tools'tan dışa aktarılan CSV'yi yukarıdan yükleyin." : "Yönetici Bing raporunu yüklediğinde burada görünür."}
        </EmptyState>
      ) : (
        <>
          {o.weeks.length ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <Metric label="Alıntı (son 4 hafta)" value={n(sum4)} hint={prev4 ? `Önceki 4 hafta ${n(prev4)}` : "Karşılaştırma için daha eski veri yok"} />
              <Metric label="Haftalık ortalama" value={n(last4.length ? Math.round(sum4 / last4.length) : null)} hint="Son 4 hafta" />
              <Metric label="Son veri günü" value={o.series.length ? fmtDate(new Date(`${o.series[o.series.length - 1].date}T00:00:00Z`)) : "—"} hint="Günlük grafik dosyasından" />
            </div>
          ) : null}

          {o.weeks.length ? (
            <Card className="mb-4" title="Haftalık alıntı" description="Günlük grafik dosyasından, son 6 ay. Hafta pazartesi başlar.">
              <DataTable
                head={["Hafta", "Alıntı"]}
                rows={o.weeks.map((w) => [
                  <span key="d" className="whitespace-nowrap">
                    {fmtDate(new Date(`${w.weekStart}T00:00:00Z`))}
                    {w.days < 7 ? <span className="ml-2 text-xs text-muted">({w.days} gün)</span> : null}
                  </span>,
                  <span key="c" className="tabular">{n(w.citations)}</span>,
                ])}
              />
              {o.filteredDaily ? <p className="mt-3 text-xs text-muted">Sayfa ya da sorgu süzgeçli {o.filteredDaily} günlük satır bu toplama katılmadı.</p> : null}
            </Card>
          ) : null}

          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <Card title="Kaynak gösterilen sayfalar" description={`Dönem ${period(o.pagesPeriod?.periodStart, o.pagesPeriod?.periodEnd)} · alıntıya göre ilk 100`}>
              <DataTable
                head={["Sayfa", "Alıntı", "Diğer"]}
                empty="Sayfa listesi yüklenmedi."
                rows={o.pages.map((r) => [
                  <span key="u" className="break-all">{r.url ? pathOf(r.url) : "—"}</span>,
                  <span key="c" className="tabular font-semibold">{n(r.citations)}</span>,
                  <Extra key="e" extra={r.extra} />,
                ])}
              />
            </Card>
            <Card title="Grounding sorguları" description={`Dönem ${period(o.queriesPeriod?.periodStart, o.queriesPeriod?.periodEnd)} · Bing'in yanıt için yaptığı aramalar`}>
              <DataTable
                head={["Sorgu", "Alıntı", "Diğer"]}
                empty="Sorgu listesi yüklenmedi."
                rows={o.queries.map((r) => [
                  <span key="q" className="font-semibold break-words">{r.query}</span>,
                  <span key="c" className="tabular">{n(r.citations)}</span>,
                  <Extra key="e" extra={r.extra} />,
                ])}
              />
            </Card>
          </div>

          <Card title="Yüklenen dosyalar" description="Bir yüklemeyi silmek, o yüklemenin eklediği veya en son güncellediği satırları da siler.">
            <DataTable
              head={["Dosya", "Görünüm", "Dönem", "Yeni", "Güncel.", "Tekrar", "Geçersiz", "Yüklenme", ...(isAdmin ? [""] : [])]}
              rows={o.imports.map((i) => [
                <span key="f" className="break-all">{i.fileName}</span>,
                <Badge key="v">{VIEW_LABEL[i.view as CitationView] ?? i.view}</Badge>,
                <span key="p" className="whitespace-nowrap">{period(i.periodStart, i.periodEnd)}</span>,
                <span key="a" className="tabular">{n(i.added)}</span>,
                <span key="u" className="tabular">{n(i.updated)}</span>,
                <span key="d" className="tabular">{n(i.duplicates)}</span>,
                <span key="x" className={cn("tabular", i.invalid > 0 && "text-danger")}>{n(i.invalid)}</span>,
                <span key="t" className="whitespace-nowrap">{fmtDateTime(i.createdAt)}</span>,
                ...(isAdmin
                  ? [<ActionForm key="del" inline action={deleteBingAiImport.bind(null, i.id)} label="Sil" pendingText="Siliniyor…" variant="ghost" confirm={`${i.fileName} ve verileri silinsin mi?`} />]
                  : []),
              ])}
            />
            <div className="mt-3">
              <SourceChip source="Bing Webmaster Tools AI Performance" kind="Örneklem" at={o.imports[0] ? fmtDate(o.imports[0].createdAt) : null} />
            </div>
          </Card>
        </>
      )}
    </>
  );
}

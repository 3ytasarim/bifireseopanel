import type { Metadata } from "next";
import type { AnalysisRun } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/input-class";
import { Badge, btn, Card, cn, DataTable, Notice, PageHeader, SourceChip, TextLink, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { ANALYSIS_LIMITS, estimateAnalysis, type IntersectionRow, type SerpCompetitor } from "@/lib/providers/dataforseo-analysis";
import { latestAnalysis, type AnalysisParams } from "@/lib/services/analysis-runs";
import { dataForSeoConfigured } from "@/lib/services/serp";
import { pathOf } from "@/lib/site/url";
import { addSuggestedCompetitor, analysisNow } from "../actions";
import { CompetitorTabs } from "../tabs";

export const metadata: Metadata = { title: "Organik rakip keşfi" };

const STATUS: Record<AnalysisRun["status"], { label: string; tone: Tone }> = {
  RUNNING: { label: "Sürüyor", tone: "info" },
  DONE: { label: "Tamamlandı", tone: "success" },
  PARTIAL: { label: "Kısmen", tone: "warning" },
  FAILED: { label: "Başarısız", tone: "danger" },
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const fmtNum = (n: number | null, d = 0) => (n == null ? "—" : n.toLocaleString("tr-TR", { maximumFractionDigits: d }));

function RunLine({ run }: { run: AnalysisRun | null }) {
  if (!run) return <span className="text-muted">Henüz çalıştırılmadı.</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-muted">Son çalıştırma</span>
      <span className="font-semibold">{fmtDateTime(run.finishedAt ?? run.startedAt)}</span>
      <Badge tone={STATUS[run.status].tone}>{STATUS[run.status].label}</Badge>
      <span className="tabular text-muted">{fmtUsd(Number(run.actualUsd), 4)}</span>
      {run.status === "FAILED" && run.error ? <span className="text-danger">{run.error}</span> : null}
    </span>
  );
}

export default async function DiscoveryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const [configured, competitors, keywordCount, comp] = await Promise.all([
    dataForSeoConfigured(project.id),
    prisma.competitor.findMany({ where: { projectId: project.id }, select: { id: true, name: true, domain: true, active: true }, orderBy: { name: "asc" } }),
    prisma.keyword.count({ where: { projectId: project.id, active: true } }),
    latestAnalysis(project.id, "SERP_COMPETITORS"),
  ]);
  const selectedId = competitors.some((c) => c.id === one(sp.rakip)) ? one(sp.rakip) : (competitors.find((c) => c.active)?.id ?? "");
  const inter = await latestAnalysis(project.id, "DOMAIN_INTERSECTION", selectedId || undefined);
  const compRows = ((comp.done?.result as { rows?: SerpCompetitor[]; self?: string } | null)?.rows ?? []).slice(0, ANALYSIS_LIMITS.competitorsRows);
  const self = (comp.done?.result as { self?: string } | null)?.self ?? "";
  const known = new Set(competitors.map((c) => c.domain));
  const interRows = (inter.done?.result as { rows?: IntersectionRow[] } | null)?.rows ?? [];
  const interComp = inter.done ? (inter.done.params as AnalysisParams).competitor : null;
  const lastInterRun = inter.recent.find((r) => (r.params as AnalysisParams).competitorId === selectedId) ?? null;
  const usd = (n: number) => n.toFixed(3);

  return (
    <>
      <PageHeader
        eyebrow="Rakipler & Backlink"
        title="Organik rakip keşfi"
        description="DataForSEO Labs veritabanına göre takip edilen kelimelerde Google'da en sık çıkan alan adları ve Bifire ile bir rakibin ortak sıralandığı kelimeler. Labs verisi tahminidir, canlı SERP değildir. Her çalıştırma tek ücretli istektir; zamanlanmış değildir."
      />
      <CompetitorTabs active="kesif" />
      {!configured ? (
        <Notice tone="warning" title="DataForSEO bağlı değil">
          {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar."}
        </Notice>
      ) : null}

      <Card
        className="my-4"
        title="Takip edilen kelimelerde organik rakipler"
        description={`Labs › SERP Competitors · aktif kelimelerin hacme göre ilk ${ANALYSIS_LIMITS.competitorsKeywords}'ü (${Math.min(keywordCount, ANALYSIS_LIMITS.competitorsKeywords)} kelime) · en fazla ${ANALYSIS_LIMITS.competitorsRows} alan adı`}
      >
        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
          <RunLine run={comp.recent[0] ?? null} />
          {isAdmin && configured ? (
            <span className="ml-auto">
              <ActionForm
                inline
                action={analysisNow.bind(null, "SERP_COMPETITORS")}
                label="Şimdi çalıştır"
                pendingText="Başlatılıyor…"
                variant="secondary"
                confirm={`Organik rakip keşfi tek istekle çalışır. Tahmini en fazla ${usd(estimateAnalysis("SERP_COMPETITORS"))} USD. Devam edilsin mi?`}
              />
            </span>
          ) : null}
        </div>
        <DataTable
          label="Organik rakipler"
          head={["Alan adı", "Kesişen kelime", "Ortalama sıra", "Medyan sıra", "Tahmini trafik (ETV)", ""]}
          empty={comp.done ? "Sonuç boş döndü." : "Henüz sonuç yok."}
          rows={compRows.map((r) => [
            <span key="d" className="font-semibold break-all">
              {r.domain}
            </span>,
            <span key="k" className="tabular">
              {fmtNum(r.keywords)}
            </span>,
            <span key="a" className="tabular">
              {fmtNum(r.avgPosition, 1)}
            </span>,
            <span key="m" className="tabular">
              {fmtNum(r.medianPosition, 1)}
            </span>,
            <span key="e" className="tabular">
              {fmtNum(r.etv)}
            </span>,
            r.domain === self ? (
              <Badge key="s" tone="accent">
                Bifire
              </Badge>
            ) : known.has(r.domain) ? (
              <Badge key="s" tone="success">
                Takip ediliyor
              </Badge>
            ) : isAdmin ? (
              <ActionForm key="s" inline action={addSuggestedCompetitor.bind(null, r.domain)} label="Rakip olarak ekle" variant="ghost" />
            ) : (
              <span key="s" />
            ),
          ])}
        />
        {comp.done ? (
          <div className="mt-3">
            <SourceChip source="DataForSEO Labs" kind="Sağlayıcı ölçümü" at={fmtDate(comp.done.finishedAt ?? comp.done.startedAt)} />
          </div>
        ) : null}
      </Card>

      <Card title="Ortak kelimeler (Bifire × rakip)" description={`Labs › Domain Intersection · ikisinin de organik sıralandığı kelimeler, hacme göre ilk ${ANALYSIS_LIMITS.intersectionRows}. Rakipte olup Bifire'da olmayanlar Kelime fırsatları sekmesindedir.`}>
        {competitors.length ? (
          <>
            <form method="get" className="mb-3 flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Görüntülenen rakip
                <select name="rakip" defaultValue={selectedId} className={inputClass}>
                  {competitors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.domain})
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className={cn(btn.base, btn.secondary)}>
                Göster
              </button>
            </form>
            <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
              <RunLine run={lastInterRun} />
              {isAdmin && configured && selectedId ? (
                <span className="ml-auto">
                  <ActionForm
                    inline
                    action={analysisNow.bind(null, "DOMAIN_INTERSECTION")}
                    label="Bu rakiple çalıştır"
                    pendingText="Başlatılıyor…"
                    variant="secondary"
                    confirm={`Ortak kelimeler tek istekle çalışır. Tahmini en fazla ${usd(estimateAnalysis("DOMAIN_INTERSECTION"))} USD. Devam edilsin mi?`}
                  >
                    <input type="hidden" name="competitorId" value={selectedId} />
                  </ActionForm>
                </span>
              ) : null}
            </div>
            <DataTable
              label="Ortak kelimeler"
              head={["Kelime", "Aylık hacim", "Bifire", "Bifire URL", interComp ?? "Rakip", "Rakip URL"]}
              empty={inter.done ? "Ortak kelime yok." : "Bu rakip için henüz sonuç yok."}
              rows={interRows.map((r) => [
                <span key="k" className="font-semibold">
                  {r.keyword}
                </span>,
                <span key="v" className="tabular">
                  {fmtNum(r.volume)}
                </span>,
                <span key="s" className="tabular font-semibold">
                  {r.selfRank ?? "—"}
                </span>,
                <span key="su" className="break-all text-muted">
                  {r.selfUrl ? pathOf(r.selfUrl) : "—"}
                </span>,
                <span key="c" className="tabular font-semibold">
                  {r.compRank ?? "—"}
                </span>,
                <span key="cu" className="break-all text-muted">
                  {r.compUrl ?? "—"}
                </span>,
              ])}
            />
          </>
        ) : (
          <p className="text-sm text-muted">Önce bir rakip ekleyin.</p>
        )}
      </Card>
    </>
  );
}

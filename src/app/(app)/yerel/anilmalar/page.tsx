import type { Metadata } from "next";
import type { AnalysisRun } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, Metric, Notice, PageHeader, SourceChip, TextLink, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { getProject } from "@/lib/project";
import { ANALYSIS_LIMITS, estimateAnalysis, type Mention } from "@/lib/providers/dataforseo-analysis";
import { brandTerm, latestAnalysis, type AnalysisParams } from "@/lib/services/analysis-runs";
import { dataForSeoConfigured } from "@/lib/services/serp";
import { analysisNow } from "../../rakipler/actions";
import { LocalTabs } from "../tabs";

export const metadata: Metadata = { title: "Web'de anılmalar" };

const STATUS: Record<AnalysisRun["status"], { label: string; tone: Tone }> = {
  RUNNING: { label: "Sürüyor", tone: "info" },
  DONE: { label: "Tamamlandı", tone: "success" },
  PARTIAL: { label: "Kısmen", tone: "warning" },
  FAILED: { label: "Başarısız", tone: "danger" },
};
const SENTIMENT: Record<NonNullable<Mention["sentiment"]>, { label: string; tone: Tone }> = {
  positive: { label: "Olumlu", tone: "success" },
  neutral: { label: "Nötr", tone: "neutral" },
  negative: { label: "Olumsuz", tone: "danger" },
};

/** DataForSEO tarihi: "2026-11-30 08:15:00 +00:00". Okunamazsa ham ilk 10 karakter. */
function published(v: string | null) {
  if (!v) return "—";
  const d = new Date(v.replace(" +00:00", "Z").replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? v.slice(0, 10) : fmtDate(d);
}

export default async function MentionsPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const [configured, a, schedule, term] = await Promise.all([
    dataForSeoConfigured(project.id),
    latestAnalysis(project.id, "CONTENT_MENTIONS"),
    prisma.schedule.findFirst({ where: { projectId: project.id, jobType: "content.mentions" } }),
    brandTerm(project.id),
  ]);
  const rows = (a.done?.result as { rows?: Mention[] } | null)?.rows ?? [];
  const last = a.recent[0] ?? null;
  const counted = (k: Mention["sentiment"]) => rows.filter((r) => r.sentiment === k).length;
  const domains = new Set(rows.map((r) => r.domain)).size;

  return (
    <>
      <PageHeader
        eyebrow="Yerel & itibar"
        title="Web'de anılmalar"
        description={`DataForSEO Content Analysis ile web'de "${term}" geçen içerikler (Bifire'ın kendi sitesi hariç), en yeniden eskiye en fazla ${ANALYSIS_LIMITS.mentionsRows}. Ayda bir çalışır; duygu sağlayıcının metin analizidir. Aranan marka Ayarlar › AI'daki ilk marka yazımıdır.`}
      />
      <LocalTabs active="anilmalar" />
      {!configured ? (
        <Notice tone="warning" title="DataForSEO bağlı değil">
          {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar."}
        </Notice>
      ) : null}

      <div className="my-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="text-muted">Son çalıştırma</span>
          {last ? (
            <>
              <span className="font-semibold">{fmtDateTime(last.finishedAt ?? last.startedAt)}</span>
              <Badge tone={STATUS[last.status].tone}>{STATUS[last.status].label}</Badge>
              <span className="tabular text-muted">{fmtUsd(Number(last.actualUsd), 4)}</span>
              {last.status === "FAILED" && last.error ? <span className="text-danger">{last.error}</span> : null}
            </>
          ) : (
            <span className="font-semibold">Henüz yok</span>
          )}
        </span>
        {schedule ? (
          <span>
            <span className="text-muted">Zamanlı </span>
            <span className="font-semibold">{schedule.enabled ? `${describeSchedule(schedule)} · sonraki ${fmtDateTime(schedule.nextRunAt)}` : "kapalı"}</span>
          </span>
        ) : null}
        <span className="text-muted">Uç DataForSEO menüsünde pasifse zamanlı iş ücret almadan atlanır.</span>
        {isAdmin && configured ? (
          <span className="ml-auto">
            <ActionForm
              inline
              action={analysisNow.bind(null, "CONTENT_MENTIONS")}
              label="Şimdi çalıştır"
              pendingText="Başlatılıyor…"
              variant="secondary"
              confirm={`"${term}" anılmaları tek istekle aranır. Tahmini en fazla ${estimateAnalysis("CONTENT_MENTIONS").toFixed(3)} USD. Devam edilsin mi?`}
            />
          </span>
        ) : null}
      </div>

      {a.done ? (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Anılma" value={rows.length} hint={`${domains} farklı site · "${(a.done.params as AnalysisParams).term ?? term}"`} source={<SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={fmtDate(a.done.finishedAt ?? a.done.startedAt)} />} />
          <Metric label="Olumlu" value={counted("positive")} />
          <Metric label="Nötr" value={counted("neutral")} />
          <Metric label="Olumsuz" value={counted("negative")} hint="Varsa tek tek okunmalı" />
        </div>
      ) : null}

      <Card title="Anılmalar" description="Başlık kaynağa yeni sekmede gider.">
        <DataTable
          label="Web'de marka anılmaları"
          head={["Kaynak", "Başlık", "Tarih", "Duygu"]}
          empty={a.done ? "Anılma bulunamadı." : "Henüz sonuç yok."}
          rows={rows.map((r) => [
            <span key="d" className="font-semibold break-all">
              {r.domain}
            </span>,
            <div key="t" className="min-w-56">
              <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
                {r.title ?? r.url}
                <span className="sr-only"> (yeni sekmede açılır)</span>
              </a>
              {r.snippet ? <p className="mt-1 line-clamp-2 text-xs text-muted">{r.snippet}</p> : null}
            </div>,
            <span key="p" className="whitespace-nowrap text-muted">
              {published(r.published)}
            </span>,
            r.sentiment ? (
              <Badge key="s" tone={SENTIMENT[r.sentiment].tone}>
                {SENTIMENT[r.sentiment].label}
              </Badge>
            ) : (
              <span key="s" className="text-muted">
                —
              </span>
            ),
          ])}
        />
      </Card>
    </>
  );
}

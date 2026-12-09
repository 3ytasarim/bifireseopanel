import type { BacklinkRun } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Notice, TextLink, type Tone } from "@/components/ui/primitives";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { backlinkEstimate } from "@/lib/services/backlinks";
import { lastRun } from "@/lib/services/backlinks-view";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { dataForSeoConfigured } from "@/lib/services/serp";
import { backlinksNow } from "./actions";

const STATUS: Record<BacklinkRun["status"], { label: string; tone: Tone }> = {
  RUNNING: { label: "Sürüyor", tone: "info" },
  DONE: { label: "Tamamlandı", tone: "success" },
  PARTIAL: { label: "Kısmen", tone: "warning" },
  FAILED: { label: "Başarısız", tone: "danger" },
};

/** Backlink çekimi durumu + (yönetici) şimdi çek düğmesi. */
export async function BacklinkStatus({ projectId, isAdmin, kind }: { projectId: string; isAdmin: boolean; kind: "WEEKLY" | "GAP" }) {
  const [configured, last, schedule, balance, est] = await Promise.all([
    dataForSeoConfigured(projectId),
    lastRun(projectId, kind),
    prisma.schedule.findFirst({ where: { projectId, jobType: kind === "WEEKLY" ? "backlinks.weekly" : "backlinks.gap" } }),
    latestBalance(),
    backlinkEstimate(projectId, kind),
  ]);
  if (!configured) {
    return (
      <Notice tone="warning" title="DataForSEO bağlı değil">
        Backlink verisi DataForSEO Backlinks API ile çekilir.{" "}
        {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar"}.
      </Notice>
    );
  }
  const who = est.tracked.map((t) => t.domain).join(", ") || "rakip yok";
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
      <span className="inline-flex items-center gap-2">
        <span className="text-muted">Son çekim</span>
        {last ? (
          <>
            <span className="font-semibold">{fmtDateTime(last.finishedAt ?? last.startedAt)}</span>
            <Badge tone={STATUS[last.status].tone}>{STATUS[last.status].label}</Badge>
            <span className="tabular text-muted">{fmtUsd(Number(last.actualUsd), 4)}</span>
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
      <span>
        <span className="text-muted">Rakipler </span>
        <span className="font-semibold">{who}</span>
      </span>
      <span>
        <span className="text-muted">Bakiye </span>
        <span className="tabular font-semibold">{balance ? fmtUsd(Number(balance.balanceUsd)) : "okunmadı"}</span>
      </span>
      {isAdmin ? (
        <span className="ml-auto">
          <ActionForm
            inline
            action={backlinksNow.bind(null, kind)}
            label={kind === "WEEKLY" ? "Şimdi çek" : "Şimdi hesapla"}
            pendingText="Başlatılıyor…"
            variant="secondary"
            confirm={`${kind === "WEEKLY" ? "Bifire ve takip edilen rakiplerin backlink verisi" : "Bağlantı fırsatları"} şimdi çekilir. Tahmini maliyet ${est.estimatedUsd.toFixed(3)} USD. Devam edilsin mi?`}
          />
        </span>
      ) : null}
      {last?.error ? <span className="basis-full text-danger">{last.error}</span> : null}
    </div>
  );
}

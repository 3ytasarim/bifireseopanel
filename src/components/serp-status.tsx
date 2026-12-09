import type { SerpRun } from "@prisma/client";
import { Badge, Notice, TextLink, type Tone } from "@/components/ui/primitives";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { dataForSeoConfigured } from "@/lib/services/serp";

const RUN_STATUS: Record<SerpRun["status"], { label: string; tone: Tone }> = {
  RUNNING: { label: "Sürüyor", tone: "info" },
  DONE: { label: "Tamamlandı", tone: "success" },
  PARTIAL: { label: "Kısmen", tone: "warning" },
  FAILED: { label: "Başarısız", tone: "danger" },
};

/**
 * Ölçüm durumu: DataForSEO bağlı mı, son çalıştırma, sonraki zamanlı ölçüm, bakiye.
 * Sıralama, rakip ve harita ekranlarının üstünde ortak kullanılır.
 */
export async function SerpStatus({ projectId, isAdmin }: { projectId: string; isAdmin: boolean }) {
  const [configured, runs, schedule, balance] = await Promise.all([
    dataForSeoConfigured(projectId),
    prisma.serpRun.findMany({ where: { projectId }, orderBy: { startedAt: "desc" }, take: 1 }),
    prisma.schedule.findFirst({ where: { projectId, jobType: "serp.post" } }),
    latestBalance(),
  ]);
  const last = runs[0];

  if (!configured) {
    return (
      <Notice tone="warning" title="DataForSEO bağlı değil">
        Sıralama ölçümü için DataForSEO API kullanıcı adı ve parolası gerekir.{" "}
        {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar"}. Kelime ve rakipleri şimdiden ekleyebilirsiniz; bağlantı kurulunca ilk ölçümde ölçülür.
      </Notice>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
      <span className="inline-flex items-center gap-2">
        <span className="text-muted">Son ölçüm</span>
        {last ? (
          <>
            <span className="font-semibold">{fmtDateTime(last.finishedAt ?? last.startedAt)}</span>
            <Badge tone={RUN_STATUS[last.status].tone}>{RUN_STATUS[last.status].label}</Badge>
            {last.status === "RUNNING" ? (
              <span className="text-muted">
                {last.doneCount}/{last.taskCount} sorgu
              </span>
            ) : null}
            <span className="text-muted">{last.live ? "canlı" : "standart kuyruk"}</span>
          </>
        ) : (
          <span className="font-semibold">Henüz yok</span>
        )}
      </span>
      {last ? (
        <span>
          <span className="text-muted">Maliyet </span>
          <span className="tabular font-semibold">{fmtUsd(Number(last.actualUsd), 4)}</span>
        </span>
      ) : null}
      {schedule ? (
        <span>
          <span className="text-muted">Zamanlı ölçüm </span>
          <span className="font-semibold">{schedule.enabled ? `${describeSchedule(schedule)} · sonraki ${fmtDateTime(schedule.nextRunAt)}` : "kapalı"}</span>
        </span>
      ) : null}
      <span>
        <span className="text-muted">Bakiye </span>
        <span className="tabular font-semibold">{balance ? fmtUsd(Number(balance.balanceUsd)) : "okunmadı"}</span>
      </span>
      {last?.error ? <span className="basis-full text-danger">{last.error}</span> : null}
    </div>
  );
}

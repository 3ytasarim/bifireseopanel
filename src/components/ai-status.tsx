import type { AiRun } from "@prisma/client";
import { Badge, Notice, TextLink, type Tone } from "@/components/ui/primitives";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { getSetting } from "@/lib/settings";
import { aiSpentThisMonth } from "@/lib/services/ai";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { dataForSeoConfigured } from "@/lib/services/serp";

const RUN_STATUS: Record<AiRun["status"], { label: string; tone: Tone }> = {
  RUNNING: { label: "Sürüyor", tone: "info" },
  DONE: { label: "Tamamlandı", tone: "success" },
  PARTIAL: { label: "Kısmen", tone: "warning" },
  FAILED: { label: "Başarısız", tone: "danger" },
};

/** AI testi durumu: DataForSEO bağlı mı, son çalıştırma, zamanlı test, bu ayki harcama / tavan, bakiye. */
export async function AiStatus({ projectId, isAdmin }: { projectId: string; isAdmin: boolean }) {
  const [configured, last, schedule, balance, spent, settings] = await Promise.all([
    dataForSeoConfigured(projectId),
    prisma.aiRun.findFirst({ where: { projectId }, orderBy: { startedAt: "desc" } }),
    prisma.schedule.findFirst({ where: { projectId, jobType: "ai.run" } }),
    latestBalance(),
    aiSpentThisMonth(projectId),
    getSetting(projectId, "ai"),
  ]);

  if (!configured) {
    return (
      <Notice tone="warning" title="DataForSEO bağlı değil">
        AI testleri DataForSEO üzerinden sorulur; API kullanıcı adı ve parolası gerekir.{" "}
        {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar"}. Soruları şimdiden ekleyebilirsiniz; bağlantı kurulunca ilk testte sorulur.
      </Notice>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
      <span className="inline-flex items-center gap-2">
        <span className="text-muted">Son test</span>
        {last ? (
          <>
            <span className="font-semibold">{fmtDateTime(last.finishedAt ?? last.startedAt)}</span>
            <Badge tone={RUN_STATUS[last.status].tone}>{RUN_STATUS[last.status].label}</Badge>
            {last.status === "RUNNING" ? (
              <span className="text-muted">
                {last.doneCount + last.failedCount}/{last.taskCount} yanıt
              </span>
            ) : null}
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
      <span>
        <span className="text-muted">Bu ay </span>
        <span className="tabular font-semibold">
          {fmtUsd(spent, 2)} / {fmtUsd(settings.monthlyCapUsd, 0)}
        </span>
        <span className="text-muted"> tavan</span>
      </span>
      {schedule ? (
        <span>
          <span className="text-muted">Zamanlı test </span>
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

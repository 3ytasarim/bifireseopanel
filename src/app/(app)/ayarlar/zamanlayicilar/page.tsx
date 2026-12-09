import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, PageHeader, type Tone } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { handlerLabel } from "@/lib/jobs/handlers";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { getProject } from "@/lib/project";
import { estimateFor } from "@/lib/services/serp";
import { VOLUME_TASK_USD } from "@/lib/services/volume";
import { runScheduleNow, toggleSchedule } from "../actions";
import type { JobStatus } from "@prisma/client";

export const metadata: Metadata = { title: "Zamanlayıcılar" };

const JOB_LABEL: Record<JobStatus, [string, Tone]> = {
  PENDING: ["Sırada", "info"],
  PROCESSING: ["Çalışıyor", "info"],
  RETRY: ["Tekrar denenecek", "warning"],
  SUCCESS: ["Başarılı", "success"],
  DEAD_LETTER: ["Başarısız", "danger"],
  SKIPPED: ["Atlandı", "neutral"],
};

/** İlerleyen fazlarda eklenecek işler (bilgi amaçlı; docs/PROJECT_PLAN.md §6). */
export default async function SchedulesPage() {
  await requireAdmin();
  const project = await getProject();
  const [schedules, recent] = await Promise.all([
    prisma.schedule.findMany({ where: { projectId: project.id }, orderBy: { label: "asc" } }),
    prisma.job.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  // Ücretli işi elle çalıştırmadan önce tahmini maliyet gösterilir (PROJECT_PLAN §7).
  const serpEstimate = await estimateFor(project.id, null, false);
  const paidConfirm = (jobType: string) =>
    jobType === "serp.post"
      ? `Sıralama ölçümü şimdi çalıştırılsın mı? ${serpEstimate.keywords} aktif kelime, tahmini maliyet ${serpEstimate.estimatedUsd.toLocaleString("tr-TR", { maximumFractionDigits: 4 })} USD (standart kuyruk, sonuçlar 5–45 dk içinde).`
      : jobType === "keywords.volume"
        ? `Aylık arama hacmi şimdi çekilsin mi? ${serpEstimate.keywords} aktif kelime tek görevde, tahmini maliyet ${VOLUME_TASK_USD.toLocaleString("tr-TR")} USD. Aynı ay içinde ikinci kez çekilmez.`
        : "Bu iş ücretli bir sağlayıcıyı çağırır. Çalıştırılsın mı?";

  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="Zamanlayıcılar" description="Saatler Türkiye saatine göredir. İşleri ayrı çalışan arka plan işçisi yürütür; ücretli işler bakiye eşiğinin altında otomatik atlanır." />
      <div className="flex flex-col gap-4">
        <Card title="Etkin işler">
          <DataTable
            head={["İş", "Takvim", "Sonraki", "Son sonuç", ""]}
            empty="Zamanlayıcı yok. Kurulumda `npm run db:seed` çalıştırılmalı."
            rows={schedules.map((s) => [
              <div key="l">
                <p className="font-semibold">{s.label}</p>
                <p className="text-xs text-muted">{s.paid ? "Ücretli" : "Ücretsiz"}</p>
              </div>,
              describeSchedule(s),
              s.enabled ? fmtDateTime(s.nextRunAt) : <Badge key="d">Durduruldu</Badge>,
              s.lastStatus ? (
                <div key="s">
                  <Badge tone={JOB_LABEL[s.lastStatus][1]}>{JOB_LABEL[s.lastStatus][0]}</Badge>
                  {s.lastError ? <p className="mt-1 max-w-[260px] text-xs text-muted">{s.lastError}</p> : null}
                </div>
              ) : (
                <span key="n" className="text-muted">Henüz çalışmadı</span>
              ),
              <div key="a" className="flex flex-wrap gap-2">
                <ActionForm inline action={runScheduleNow.bind(null, s.id)} label="Şimdi çalıştır" pendingText="Sıraya alınıyor…" confirm={s.paid ? paidConfirm(s.jobType) : undefined} />
                <ActionForm inline action={toggleSchedule.bind(null, s.id)} label={s.enabled ? "Durdur" : "Başlat"} variant="ghost" />
              </div>,
            ])}
          />
        </Card>

        <Card title="Son çalıştırmalar" description="Son 20 iş">
          <DataTable
            head={["İş", "Durum", "Oluşturulma", "Bitiş", "Not"]}
            empty="Henüz çalıştırılan iş yok."
            rows={recent.map((j) => [
              handlerLabel(j.type),
              <Badge key="b" tone={JOB_LABEL[j.status][1]}>
                {JOB_LABEL[j.status][0]}
              </Badge>,
              fmtDateTime(j.createdAt),
              fmtDateTime(j.completedAt),
              <span key="e" className="text-xs text-muted">
                {j.lastError ?? (j.createdById ? "Elle başlatıldı" : "")}
              </span>,
            ])}
          />
        </Card>
      </div>
    </>
  );
}

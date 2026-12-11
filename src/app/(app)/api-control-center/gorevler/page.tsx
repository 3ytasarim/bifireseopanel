import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/guard";
import Link from "next/link";
import type { JobStatus } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, Notice, cn } from "@/components/ui/primitives";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { handlerLabel } from "@/lib/jobs/handlers";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { getProject } from "@/lib/project";
import { JOB_STATUS, paidConfirmTexts } from "@/lib/services/control-center";
import { runScheduleNow, toggleSchedule } from "../../ayarlar/actions";
import { resolveVerifyPending } from "../actions";

export const metadata: Metadata = { title: "API Control Center · Görevler" };

const FILTERS: (JobStatus | "ALL")[] = ["ALL", "PENDING", "PROCESSING", "RETRY", "SUCCESS", "DEAD_LETTER", "VERIFY_PENDING", "SKIPPED"];

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  await requireAdmin(); // düzen ile sayfa paralel çizilir; düzendeki kontrol sayfa içeriğini korumaz
  const sp = await searchParams;
  const status = FILTERS.includes(sp.durum as JobStatus) && sp.durum !== "ALL" ? (sp.durum as JobStatus) : null;
  const project = await getProject();
  const [schedules, jobs, counts, verify, confirms] = await Promise.all([
    prisma.schedule.findMany({ where: { projectId: project.id }, orderBy: { label: "asc" } }),
    prisma.job.findMany({ where: { projectId: project.id, ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.job.groupBy({ by: ["status"], where: { projectId: project.id }, _count: { _all: true } }),
    prisma.job.findMany({ where: { projectId: project.id, status: "VERIFY_PENDING" }, orderBy: { createdAt: "desc" } }),
    paidConfirmTexts(project.id),
  ]);
  const countOf = (s: JobStatus) => counts.find((c) => c.status === s)?._count._all ?? 0;

  return (
    <div className="flex flex-col gap-4">
      {verify.length ? (
        <Card title="Doğrulama bekleyen ücretli işler" description="İstek DataForSEO'ya gönderildi ama yanıt alınamadı; ücret alınmış olabilir. Panel bu işleri kendiliğinden tekrar denemez. DataForSEO panelindeki kullanım geçmişine bakıp karar verin.">
          <DataTable
            label="Doğrulama bekleyen işler"
            head={["İş", "Zaman", "Not", ""]}
            rows={verify.map((j) => [
              <span key="l" className="font-semibold">{handlerLabel(j.type)}</span>,
              <span key="t" className="whitespace-nowrap">{fmtDateTime(j.completedAt ?? j.createdAt)}</span>,
              <span key="n" className="text-xs text-muted">{j.lastError}</span>,
              <div key="a" className="flex flex-wrap gap-2">
                <ActionForm inline action={resolveVerifyPending.bind(null, j.id, "charged")} label="Ücret alınmış, kapat" pendingText="Kapatılıyor…" variant="ghost" />
                <ActionForm
                  inline
                  action={resolveVerifyPending.bind(null, j.id, "requeue")}
                  label="Yeniden kuyruğa al"
                  pendingText="Sıraya alınıyor…"
                  confirm="Yalnız DataForSEO panelinde bu isteğin ücretlendirilmediğini gördüyseniz devam edin; aksi halde ücret ikinci kez alınır. Yeniden kuyruğa alınsın mı?"
                />
              </div>,
            ])}
          />
        </Card>
      ) : null}

      <Card title="Zamanlayıcılar" description="Saatler Türkiye saatine göredir. Ücretli işler bakiye eşiği ve aylık bütçe kontrolünden geçer; elle çalıştırmada tahmini maliyet onaylanır.">
        <DataTable
          label="Zamanlayıcılar"
          head={["İş", "Takvim", "Sonraki", "Son sonuç", ""]}
          empty="Zamanlayıcı yok. Kurulumda `npm run db:seed` çalıştırılmalı."
          rows={schedules.map((s) => [
            <div key="l" className="min-w-44">
              <p className="font-semibold">{s.label}</p>
              <p className="text-xs text-muted">{s.paid ? "Ücretli" : "Ücretsiz"}</p>
            </div>,
            describeSchedule(s),
            s.enabled ? <span key="n" className="whitespace-nowrap">{fmtDateTime(s.nextRunAt)}</span> : <Badge key="d">Durduruldu</Badge>,
            s.lastStatus ? (
              <div key="s">
                <Badge tone={JOB_STATUS[s.lastStatus][1]}>{JOB_STATUS[s.lastStatus][0]}</Badge>
                {s.lastError ? <p className="mt-1 max-w-64 text-xs text-muted">{s.lastError}</p> : null}
              </div>
            ) : (
              <span key="n" className="text-muted">Henüz çalışmadı</span>
            ),
            <div key="a" className="flex flex-wrap gap-2">
              <ActionForm inline action={runScheduleNow.bind(null, s.id)} label="Şimdi çalıştır" pendingText="Sıraya alınıyor…" confirm={s.paid ? (confirms[s.jobType] ?? "Bu iş ücretli bir sağlayıcıyı çağırır. Çalıştırılsın mı?") : undefined} />
              <ActionForm inline action={toggleSchedule.bind(null, s.id)} label={s.enabled ? "Durdur" : "Başlat"} variant="ghost" />
            </div>,
          ])}
        />
      </Card>

      <Card title="İş kuyruğu" description="Son 50 iş. Durum seçerek süzün.">
        <nav aria-label="İş durumu süzgeci" className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const active = (f === "ALL" && !status) || f === status;
            return (
              <Link
                key={f}
                href={f === "ALL" ? "/api-control-center/gorevler" : `/api-control-center/gorevler?durum=${f}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold",
                  active ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-muted hover:text-fg",
                )}
              >
                {f === "ALL" ? "Tümü" : JOB_STATUS[f][0]}
                {f !== "ALL" ? <span className="tabular opacity-70">{countOf(f)}</span> : null}
              </Link>
            );
          })}
        </nav>
        {status === "VERIFY_PENDING" && !verify.length ? <Notice tone="success">Doğrulama bekleyen iş yok.</Notice> : null}
        <DataTable
          label="İş kuyruğu"
          head={["İş", "Durum", "Deneme", "Oluşturulma", "Bitiş", "Not"]}
          empty="Bu durumda iş yok."
          rows={jobs.map((j) => [
            <div key="l" className="min-w-40">
              <p>{handlerLabel(j.type)}</p>
              <p className="text-xs text-muted">{j.paid ? "Ücretli · " : ""}{j.createdById ? "Elle" : j.scheduleId ? "Zamanlanmış" : "Sistem"}</p>
            </div>,
            <Badge key="b" tone={JOB_STATUS[j.status][1]}>{JOB_STATUS[j.status][0]}</Badge>,
            <span key="d" className="tabular">{j.attempts}/{j.maxAttempts}</span>,
            <span key="c" className="whitespace-nowrap">{fmtDateTime(j.createdAt)}</span>,
            <span key="f" className="whitespace-nowrap">{fmtDateTime(j.completedAt)}</span>,
            <span key="e" className="text-xs text-muted">{j.lastError ?? ""}</span>,
          ])}
        />
      </Card>
    </div>
  );
}

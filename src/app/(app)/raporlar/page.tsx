import type { Metadata } from "next";
import type { ReportKind } from "@prisma/client";
import Link from "next/link";
import { FileText } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { mailConfigured } from "@/lib/mailer";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { fmtDay, fmtRange } from "@/lib/reports/format";
import { monthName } from "@/lib/reports/monthly";
import { ymd } from "@/lib/reports/weekly";
import { alertRecipients } from "@/lib/services/checks";
import { generateMonthlyNow, generateWeeklyNow } from "./actions";

const mod = MODULES["raporlar"];
export const metadata: Metadata = { title: mod.title };

const KIND: Record<ReportKind, { label: string; tone: Tone }> = { WEEKLY: { label: "Haftalık", tone: "neutral" }, MONTHLY: { label: "Aylık", tone: "accent" }, GENERAL: { label: "Genel analiz", tone: "info" } };

function periodText(r: { kind: ReportKind; periodStart: Date; periodEnd: Date }) {
  if (r.kind === "MONTHLY") return monthName(ymd(r.periodStart).slice(0, 7));
  if (r.kind === "GENERAL") return fmtDay(ymd(r.periodStart));
  return fmtRange({ start: ymd(r.periodStart), end: ymd(r.periodEnd) });
}

export default async function ReportsPage() {
  const actor = await requireActor();
  const project = await getProject();
  const isAdmin = actor.role === "ADMIN";
  const [reports, recipients, schedule, monthlySchedule] = await Promise.all([
    prisma.report.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, kind: true, trigger: true, periodStart: true, periodEnd: true, createdAt: true, sentAt: true, sentTo: true, sendError: true } }),
    alertRecipients(project.id),
    prisma.schedule.findFirst({ where: { projectId: project.id, jobType: "report.weekly" }, select: { enabled: true, nextRunAt: true } }),
    prisma.schedule.findFirst({ where: { projectId: project.id, jobType: "report.monthly" }, select: { enabled: true, nextRunAt: true } }),
  ]);
  const smtp = mailConfigured();

  return (
    <>
      <PageHeader
        eyebrow={mod.eyebrow}
        title={mod.title}
        description="Haftalık rapor her pazartesi 08:00'de önceki haftayı, aylık rapor her ayın 1'i 09:00'da önceki ayı özetler; ikisi de e-postayla ve PDF ekiyle gider. Her rapor üretildiği anda dondurulur: arşivdeki rapor sonradan veri değişse de aynı kalır."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/raporlar/onizleme" className={cn(btn.base, btn.secondary)}>
              Haftalığı önizle
            </Link>
            <Link href="/raporlar/onizleme?tur=aylik" className={cn(btn.base, btn.secondary)}>
              Aylığı önizle
            </Link>
            <Link href="/raporlar/genel-analiz" className={cn(btn.base, btn.secondary)}>
              Genel analiz
            </Link>
            {isAdmin ? <ActionForm action={generateWeeklyNow} label="Haftalığı şimdi üret" pendingText="Üretiliyor…" variant="primary" inline /> : null}
            {isAdmin ? <ActionForm action={generateMonthlyNow} label="Aylığı şimdi üret" pendingText="Üretiliyor…" inline /> : null}
          </div>
        }
      />
      {!smtp ? (
        <div className="mb-4">
          <Notice tone="warning" title="E-posta sunucusu (SMTP) ayarlı değil">
            Raporlar zamanında üretilir ve bu arşive eklenir, ama e-postayla gönderilmez. SMTP sunucuda ortam değişkeniyle tanımlanır (docs/DEPLOY.md).
          </Notice>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card title="Arşiv" description="En yeni önce. Zamanlanmış raporlar dönem başına bir kez üretilir; elle üretilenler ayrıca listelenir. Elle üretilen rapor yalnız size gönderilir.">
          {reports.length ? (
            <DataTable
              head={["Dönem", "Tür", "Üretildi", "E-posta", ""]}
              rows={reports.map((r) => [
                <Link key="p" href={`/raporlar/${r.id}`} className="font-semibold whitespace-nowrap text-accent-ink underline-offset-4 hover:underline">
                  {periodText(r)}
                </Link>,
                <span key="t" className="flex flex-wrap gap-1">
                  <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge>
                  {r.trigger === "MANUAL" ? <Badge>Elle</Badge> : null}
                </span>,
                <span key="c" className="whitespace-nowrap text-muted">{fmtDateTime(r.createdAt)}</span>,
                r.sentAt ? (
                  <span key="s" className="text-muted">
                    {fmtDateTime(r.sentAt)} · {r.sentTo.length} alıcı{r.sendError ? <span className="block text-xs text-warning">{r.sendError}</span> : null}
                  </span>
                ) : (
                  <span key="s" className="text-warning">{r.sendError ?? "Gönderilmedi"}</span>
                ),
                <span key="d" className="flex gap-3 whitespace-nowrap">
                  <a href={`/raporlar/${r.id}/pdf`} className="text-accent-ink underline-offset-4 hover:underline">
                    PDF
                  </a>
                  <a href={`/raporlar/${r.id}/excel`} className="text-accent-ink underline-offset-4 hover:underline">
                    Excel
                  </a>
                </span>,
              ])}
            />
          ) : (
            <EmptyState icon={<FileText aria-hidden className="size-6" />} title="Henüz rapor yok">
              İlk haftalık rapor {schedule?.nextRunAt ? fmtDateTime(schedule.nextRunAt) : "pazartesi 08:00"} tarihinde üretilir. Beklemeden görmek için Önizle&apos;ye basın.
            </EmptyState>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card title="Zamanlama ve alıcılar">
            <dl className="grid gap-3 text-sm">
              <div>
                <dt className="text-muted">Haftalık rapor</dt>
                <dd className="font-semibold">{schedule ? (schedule.enabled ? `Her pazartesi 08:00 · sonraki ${fmtDateTime(schedule.nextRunAt)}` : "Kapalı") : "Tanımlı değil"}</dd>
              </div>
              <div>
                <dt className="text-muted">Aylık rapor</dt>
                <dd className="font-semibold">{monthlySchedule ? (monthlySchedule.enabled ? `Her ayın 1'i 09:00 · sonraki ${fmtDateTime(monthlySchedule.nextRunAt)}` : "Kapalı") : "Tanımlı değil"}</dd>
              </div>
              <div>
                <dt className="text-muted">Alıcılar</dt>
                <dd className="font-semibold break-words">{recipients.length ? recipients.join(", ") : "Alıcı yok"}</dd>
              </div>
            </dl>
            {isAdmin ? (
              <p className="mt-4 text-sm text-muted">
                Alıcılar kritik uyarılarla ortaktır:{" "}
                <Link href="/ayarlar/uyarilar" className="text-accent-ink underline underline-offset-4">
                  Ayarlar › Kritik kontroller ve uyarılar
                </Link>
                . Saat: Ayarlar › Zamanlayıcılar.
              </p>
            ) : null}
          </Card>
          <Card title="Genel analiz" description="İstendiğinde tüm verileri tek raporda toplar: teknik sağlık, sıralama dağılımı, kelime boşlukları, backlink ve AI görünürlüğü rakiplerle karşılaştırmalı. Ücretli ölçümler önce tahminle onaya gelir.">
            <Link href="/raporlar/genel-analiz" className={cn(btn.base, btn.secondary)}>
              Genel analiz sayfasına git
            </Link>
          </Card>
        </div>
      </div>
    </>
  );
}

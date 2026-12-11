import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/report-view";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { fmtDay, fmtRange } from "@/lib/reports/format";
import { monthName, monthOf } from "@/lib/reports/monthly";
import { readReport, renderReport, reportActions } from "@/lib/services/reports";
import { sendReportToMe } from "../actions";

export const metadata: Metadata = { title: "Rapor" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const project = await getProject();
  const report = await prisma.report.findFirst({ where: { id, projectId: project.id } });
  if (!report) notFound();
  const stored = readReport(report.kind, report.data);
  const head =
    stored.kind === "MONTHLY"
      ? { eyebrow: "Aylık rapor", title: monthName(monthOf(stored.data.period)), actions: "Önceliklerden görev aç" }
      : stored.kind === "GENERAL"
        ? { eyebrow: "Genel analiz", title: fmtDay(stored.data.period.start), actions: "Eylem listesinden görev aç" }
        : { eyebrow: "Haftalık rapor", title: fmtRange(stored.data.period), actions: "Önerilen işlerden görev aç" };
  const view = renderReport(stored, { inPanel: true });
  const actions = reportActions(stored);

  return (
    <>
      <PageHeader
        eyebrow={head.eyebrow}
        title={head.title}
        description={
          <>
            <Badge tone={report.trigger === "SCHEDULED" ? "accent" : "neutral"}>{report.trigger === "SCHEDULED" ? "Zamanlanmış" : "Elle üretildi"}</Badge>{" "}
            Üretildi {fmtDateTime(report.createdAt)} · {report.sentAt ? `gönderildi ${fmtDateTime(report.sentAt)} (${report.sentTo.join(", ")})` : "e-posta gönderilmedi"}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/raporlar" className={cn(btn.base, btn.ghost)}>
              Arşiv
            </Link>
            <a href={`/raporlar/${report.id}/pdf`} className={cn(btn.base, btn.secondary)}>
              PDF indir
            </a>
            <a href={`/raporlar/${report.id}/excel`} className={cn(btn.base, btn.secondary)}>
              Excel
            </a>
            <a href={`/raporlar/${report.id}/csv`} className={cn(btn.base, btn.secondary)}>
              CSV
            </a>
            {actor.role === "ADMIN" ? <ActionForm action={sendReportToMe.bind(null, report.id)} label="Bana gönder" pendingText="Gönderiliyor…" inline /> : null}
          </div>
        }
      />
      {report.sendError ? (
        <div className="mb-4">
          <Notice tone="warning" title="E-posta">
            {report.sendError}
          </Notice>
        </div>
      ) : null}
      {actor.role === "ADMIN" && actions.length ? (
        <Card className="mb-4" title={head.actions} description="Görev, önerinin açıklaması ve adresleriyle dolu açılır; kaydetmeden önce düzenleyebilirsiniz.">
          <ul className="flex flex-col divide-y divide-line text-[13px]">
            {actions.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 flex-1 font-semibold break-words">{a.title}</span>
                <Link href={`/teknik-seo/gorevler/yeni?rapor=${report.id}&is=${i}`} className={cn(btn.base, btn.secondary)}>
                  Görev aç
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <ReportView html={view.embed} />
    </>
  );
}

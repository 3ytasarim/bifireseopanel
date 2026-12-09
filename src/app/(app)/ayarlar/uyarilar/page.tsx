import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, Notice, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { mailConfigured } from "@/lib/mailer";
import { getProject } from "@/lib/project";
import { alertRecipients } from "@/lib/services/checks";
import { getSetting } from "@/lib/settings";
import { SEVERITY_VIEW } from "@/lib/site/issues";
import { runChecksNow, sendTestAlertMail } from "../actions";
import { AlertSettingsForm } from "../settings-forms";

export const metadata: Metadata = { title: "Kritik kontroller ve uyarılar" };

export default async function AlertsPage() {
  await requireAdmin();
  const project = await getProject();
  const [settings, recipients, open, recent, lastJob] = await Promise.all([
    getSetting(project.id, "alerts"),
    alertRecipients(project.id),
    prisma.alert.findMany({ where: { projectId: project.id, resolvedAt: null }, orderBy: [{ severity: "asc" }, { openedAt: "asc" }] }),
    prisma.alert.findMany({ where: { projectId: project.id, resolvedAt: { not: null } }, orderBy: { resolvedAt: "desc" }, take: 15 }),
    prisma.job.findFirst({ where: { projectId: project.id, type: "site.checks", status: { in: ["SUCCESS", "DEAD_LETTER"] } }, orderBy: { completedAt: "desc" }, select: { completedAt: true, status: true } }),
  ]);
  const smtp = mailConfigured();

  return (
    <>
      <PageHeader
        eyebrow="Ayarlar"
        title="Kritik kontroller ve uyarılar"
        description="Her gün 06:15'te önemli sayfalar, robots.txt, site haritası ve SSL sertifikası kontrol edilir. Bir sorun çıkınca bir kez, düzelince bir kez e-posta gider; sorun sürdükçe her gün tekrar gönderilmez."
        actions={<ActionForm action={runChecksNow} label="Şimdi kontrol et" pendingText="Kuyruğa alınıyor…" inline />}
      />
      {!smtp ? (
        <div className="mb-4">
          <Notice tone="warning" title="E-posta sunucusu (SMTP) ayarlı değil">
            Kontroller çalışır ve sonuçlar burada görünür, ama e-posta gönderilmez. SMTP kurulduğunda açık uyarılar ilk kontrolde gönderilir.
          </Notice>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={`Açık uyarılar (${open.length})`} description={lastJob?.completedAt ? `Son kontrol: ${fmtDateTime(lastJob.completedAt)}` : "Henüz kontrol çalışmadı."}>
            <DataTable
              head={["Uyarı", "Önem", "Açıldı", "Son görülme", "E-posta"]}
              empty="Açık uyarı yok."
              rows={open.map((a) => [
                <span key="t" className="font-semibold">{a.title}</span>,
                <Badge key="s" tone={SEVERITY_VIEW[a.severity][1]}>{SEVERITY_VIEW[a.severity][0]}</Badge>,
                <span key="o" className="whitespace-nowrap text-muted">{fmtDateTime(a.openedAt)}</span>,
                <span key="l" className="whitespace-nowrap text-muted">{fmtDateTime(a.lastSeenAt)}</span>,
                <span key="m" className="whitespace-nowrap text-muted">{a.notifiedOpenAt ? "Gönderildi" : "Bekliyor"}</span>,
              ])}
            />
          </Card>
          <Card title="Son düzelenler">
            <DataTable
              head={["Uyarı", "Açıldı", "Düzeldi"]}
              empty="Henüz düzelen uyarı yok."
              rows={recent.map((a) => [
                <span key="t">{a.title}</span>,
                <span key="o" className="whitespace-nowrap text-muted">{fmtDateTime(a.openedAt)}</span>,
                <span key="r" className="whitespace-nowrap text-muted">{fmtDateTime(a.resolvedAt)}</span>,
              ])}
            />
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Card title="Ayarlar">
            <AlertSettingsForm value={settings} />
          </Card>
          <Card title="Deneme e-postası" description={recipients.length ? `Alıcılar: ${recipients.join(", ")}` : "Alıcı yok."}>
            <ActionForm action={sendTestAlertMail} label="Deneme e-postası gönder" pendingText="Gönderiliyor…" />
          </Card>
        </div>
      </div>
    </>
  );
}

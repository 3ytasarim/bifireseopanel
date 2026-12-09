import type { Metadata } from "next";
import { Badge, Card, DataTable, Metric, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { balanceSummary } from "@/lib/services/balance-summary";
import { BalanceForm } from "../settings-forms";

export const metadata: Metadata = { title: "Bakiye ve maliyet" };

const STATE: Record<string, [string, "success" | "warning" | "danger" | "neutral"]> = {
  ok: ["Normal", "success"],
  warn: ["Uyarı eşiğinin altında", "warning"],
  paused: ["Ücretli işler duraklatıldı", "danger"],
  unknown: ["Bilinmiyor", "neutral"],
};

export default async function BalancePage() {
  await requireAdmin();
  const project = await getProject();
  const [summary, usage] = await Promise.all([
    balanceSummary(project.id),
    prisma.apiUsage.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const [stateLabel, stateTone] = STATE[summary.state];

  return (
    <>
      <PageHeader
        eyebrow="Ayarlar"
        title="Bakiye ve maliyet"
        description="Aylık tavan yok: yüklenen bakiye bitene kadar kullanılır. Her ücretli çağrının gerçek maliyeti sağlayıcının yanıtından kaydedilir."
        actions={<Badge tone={stateTone}>{stateLabel}</Badge>}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric label="Güncel bakiye" value={summary.balance === null ? null : fmtUsd(summary.balance)} source={<SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={summary.takenAt ? fmtDateTime(summary.takenAt) : null} />} />
        <Metric label="Son 30 gün harcama" value={fmtUsd(summary.spent30)} hint={`${Math.min(30, summary.trackedDays)} günlük kayıt`} />
        <Metric label="Kalan tahmini süre" value={summary.runway === null ? null : `~${summary.runway} gün`} hint="En az 7 günlük harcama kaydıyla hesaplanır." />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Eşikler" description="Bakiye düşünce uyarı ve ücretli işleri otomatik durdurma. Bakiye yüklenince işler kendiliğinden devam eder.">
          <BalanceForm value={summary.settings} />
        </Card>
        <Card title="Son API çağrıları" description="Son 30 kayıt">
          <DataTable
            head={["Zaman", "Sağlayıcı", "Uç", "Maliyet"]}
            empty="Henüz kayıtlı API çağrısı yok."
            rows={usage.map((u) => [fmtDateTime(u.createdAt), u.provider, <code key="c" className="text-xs">{u.endpoint}</code>, <span key="m" className="tabular">{fmtUsd(Number(u.costUsd), 4)}</span>])}
          />
        </Card>
      </div>
    </>
  );
}

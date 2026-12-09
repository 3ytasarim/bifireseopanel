import type { Metadata } from "next";
import Link from "next/link";
import { ReportView } from "@/components/report-view";
import { btn, cn, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { getProject } from "@/lib/project";
import { fmtRange } from "@/lib/reports/format";
import { monthName, monthOf } from "@/lib/reports/monthly";
import { buildMonthlyReport } from "@/lib/services/report-monthly";
import { buildWeeklyReport } from "@/lib/services/report-weekly";
import { renderReport } from "@/lib/services/reports";

export const metadata: Metadata = { title: "Rapor önizleme" };
export const dynamic = "force-dynamic";

/** Son tamamlanmış hafta (?tur=aylik ise ay) için raporu şu anki veriyle üretir; kaydetmez, göndermez. */
export default async function PreviewPage({ searchParams }: { searchParams: Promise<{ tur?: string }> }) {
  await requireActor();
  const project = await getProject();
  const monthly = (await searchParams).tur === "aylik";
  const stored = monthly ? { kind: "MONTHLY" as const, data: await buildMonthlyReport(project.id) } : { kind: "WEEKLY" as const, data: await buildWeeklyReport(project.id) };
  const view = renderReport(stored, { inPanel: true });
  const title = stored.kind === "MONTHLY" ? `Aylık rapor · ${monthName(monthOf(stored.data.period))}` : `Haftalık rapor · ${fmtRange(stored.data.period)}`;
  return (
    <>
      <PageHeader
        eyebrow="Önizleme"
        title={title}
        description={`E-postanın konusu: ${view.subject}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={monthly ? "/raporlar/onizleme" : "/raporlar/onizleme?tur=aylik"} className={cn(btn.base, btn.secondary)}>
              {monthly ? "Haftalığı önizle" : "Aylığı önizle"}
            </Link>
            <Link href="/raporlar" className={cn(btn.base, btn.ghost)}>
              Arşiv
            </Link>
          </div>
        }
      />
      <div className="mb-4">
        <Notice tone="info" title="Kaydedilmedi">
          Bu önizleme şu anki veriyle üretildi; arşive eklenmez ve kimseye gönderilmez. Zamanlanmış rapor {monthly ? "her ayın 1'i 09:00'da" : "pazartesi 08:00'de"} aynı kurallarla üretilir.
        </Notice>
      </div>
      <ReportView html={view.embed} />
    </>
  );
}

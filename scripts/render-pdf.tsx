/**
 * Rapor PDF'i üretici (alt süreç). Girdi: stdin'den dondurulmuş rapor JSON'u. Çıktı: stdout'a PDF baytları.
 * Ayrı süreç olmasının nedeni: @react-pdf tam React çalışma zamanı ister; worker ve Next sunucusu ise
 * "react-server" koşuluyla çalışır. Bu süreç koşulsuz başlatılır (src/lib/reports/pdf.ts).
 */
import { renderGeneralPdf } from "@/lib/reports/general-pdf";
import type { GeneralReport } from "@/lib/reports/general";
import { renderMonthlyPdf } from "@/lib/reports/monthly-pdf";
import type { MonthlyReport } from "@/lib/reports/monthly";
import { renderWeeklyPdf } from "@/lib/reports/weekly-pdf";
import type { WeeklyReport } from "@/lib/reports/weekly";

async function main() {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  const report = JSON.parse(Buffer.concat(chunks).toString("utf8")) as WeeklyReport | MonthlyReport | GeneralReport;
  // Haftalık raporda "kind" alanı yoktur; aylıkta "monthly", genel analizde "general".
  const kind = "kind" in report ? report.kind : "weekly";
  const pdf = kind === "general" ? await renderGeneralPdf(report as GeneralReport) : kind === "monthly" ? await renderMonthlyPdf(report as MonthlyReport) : await renderWeeklyPdf(report as WeeklyReport);
  process.stdout.write(pdf);
}

main().catch((e) => {
  process.stderr.write(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

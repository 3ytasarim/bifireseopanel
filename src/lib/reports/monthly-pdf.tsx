import { Document, Page, renderToBuffer, Text } from "@react-pdf/renderer";
import { SectionsPdf } from "./doc-pdf";
import { fmtStamp } from "./format";
import { monthlySections, monthName, monthOf, type MonthlyReport } from "./monthly";
import { Footer, registerFonts, s } from "./weekly-pdf";

/** Aylık raporun PDF eki (A4). Yalnız dondurulmuş veriden üretilir. */
export function MonthlyReportPdf({ r }: { r: MonthlyReport }) {
  const month = monthName(monthOf(r.period));
  return (
    <Document title={`${r.project.name} aylık SEO raporu ${month}`} author="Bifire SEO–GEO Control" language="tr">
      <Page size="A4" style={s.page}>
        <Text style={s.eyebrow}>AYLIK SEO RAPORU</Text>
        <Text style={s.h1}>
          {r.project.name} · {month}
        </Text>
        <Text style={s.meta}>
          {r.project.siteUrl.replace(/^https?:\/\//, "")} · üretildi {fmtStamp(r.generatedAt)} · rapor üretildiği anda dondurulur
        </Text>
        <SectionsPdf sections={monthlySections(r)} />
        <Footer label={month} />
      </Page>
    </Document>
  );
}

export async function renderMonthlyPdf(r: MonthlyReport) {
  registerFonts();
  return renderToBuffer(<MonthlyReportPdf r={r} />);
}

import { Document, Page, renderToBuffer, Text } from "@react-pdf/renderer";
import { SectionsPdf } from "./doc-pdf";
import { fmtDay, fmtStamp } from "./format";
import { generalSections, type GeneralReport } from "./general";
import { Footer, registerFonts, s } from "./weekly-pdf";

/** Genel analizin PDF'i (A4). Yalnız dondurulmuş veriden üretilir. */
export function GeneralReportPdf({ r }: { r: GeneralReport }) {
  const day = fmtDay(r.period.start);
  return (
    <Document title={`${r.project.name} genel SEO analizi ${day}`} author="Bifire SEO–GEO Control" language="tr">
      <Page size="A4" style={s.page}>
        <Text style={s.eyebrow}>GENEL SEO ANALİZİ</Text>
        <Text style={s.h1}>
          {r.project.name} · {day}
        </Text>
        <Text style={s.meta}>
          {r.project.siteUrl.replace(/^https?:\/\//, "")} · üretildi {fmtStamp(r.generatedAt)} · rapor üretildiği anda dondurulur
        </Text>
        <SectionsPdf sections={generalSections(r)} />
        <Footer label={`Genel analiz ${day}`} />
      </Page>
    </Document>
  );
}

export async function renderGeneralPdf(r: GeneralReport) {
  registerFonts();
  return renderToBuffer(<GeneralReportPdf r={r} />);
}

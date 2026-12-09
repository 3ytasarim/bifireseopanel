import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { renderReportPdfIsolated } from "@/lib/reports/pdf";
import { readReport, reportFileName } from "@/lib/services/reports";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Arşivdeki raporun PDF'i, dondurulmuş veriden üretilir (her indirmede aynı içerik). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireActor();
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Bulunamadı", { status: 404 });
  const project = await getProject();
  const report = await prisma.report.findFirst({ where: { id, projectId: project.id }, select: { kind: true, data: true } });
  if (!report) return new Response("Bulunamadı", { status: 404 });
  const data = readReport(report.kind, report.data);
  try {
    const pdf = await renderReportPdfIsolated(data.data);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${reportFileName(data)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("[report-pdf]", e instanceof Error ? e.message : e);
    return new Response("PDF üretilemedi. Lütfen tekrar deneyin.", { status: 500 });
  }
}

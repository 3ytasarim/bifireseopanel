import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { readReport, reportFileName, reportTables } from "@/lib/services/reports";
import { buildXlsx, XLSX_TYPE } from "@/lib/export/xlsx";
import { tablesToSheets } from "@/lib/reports/export";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Arşivdeki raporun tabloları Excel olarak: Özet, Öneriler ve her tablo ayrı sayfa. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireActor();
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Bulunamadı", { status: 404 });
  const project = await getProject();
  const report = await prisma.report.findFirst({ where: { id, projectId: project.id }, select: { kind: true, data: true } });
  if (!report) return new Response("Bulunamadı", { status: 404 });
  const data = readReport(report.kind, report.data);
  const file = buildXlsx(tablesToSheets(reportTables(data)));
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${reportFileName(data).replace(/\.pdf$/, ".xlsx")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

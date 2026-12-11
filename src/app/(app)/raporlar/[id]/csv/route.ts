import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { readReport, reportFileName, reportTables } from "@/lib/services/reports";
import { tablesToCsv } from "@/lib/reports/export";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Arşivdeki raporun tüm tabloları tek CSV'de, art arda (Excel için UTF-8 BOM + noktalı virgül). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireActor();
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Bulunamadı", { status: 404 });
  const project = await getProject();
  const report = await prisma.report.findFirst({ where: { id, projectId: project.id }, select: { kind: true, data: true } });
  if (!report) return new Response("Bulunamadı", { status: 404 });
  const data = readReport(report.kind, report.data);
  return new Response(tablesToCsv(reportTables(data)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${reportFileName(data).replace(/\.pdf$/, ".csv")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

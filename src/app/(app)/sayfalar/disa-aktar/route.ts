import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import { pageWhere, parsePageFilter } from "@/lib/services/pages-query";
import { PAGE_TYPE_LABEL } from "@/lib/site/url";

export const dynamic = "force-dynamic";

const STATUS_TEXT = { PUBLISHED: "Yayında", DRAFT: "Yazıldı", REMOVED: "Kaldırıldı" } as const;

/** Sayfalar ekranındaki filtreyle aynı liste, Excel için (UTF-8 BOM + noktalı virgül). */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const f = parsePageFilter(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await prisma.page.findMany({ where: pageWhere(project.id, f), orderBy: [{ type: "asc" }, { guideNo: "asc" }, { path: "asc" }], take: 20_000 });
  const body = csvText(
    ["Adres", "Yol", "Tür", "Başlık", "Rehber no", "Kategori", "Durum", "Yayın tarihi", "Site güncelleme", "İlk görülme", "Son değişiklik"],
    rows.map((p) => [p.url, p.path, PAGE_TYPE_LABEL[p.type], p.title, p.guideNo, p.category, STATUS_TEXT[p.status], p.publishedAt, p.siteUpdatedAt, p.firstSeenAt, p.lastChangedAt]),
  );
  return csvResponse("bifire-sayfalar", body);
}

import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { pageWhere, parsePageFilter } from "@/lib/services/pages-query";
import { PAGE_TYPE_LABEL } from "@/lib/site/url";

export const dynamic = "force-dynamic";

const STATUS_TEXT = { PUBLISHED: "Yayında", DRAFT: "Yazıldı", REMOVED: "Kaldırıldı" } as const;

/** Formül enjeksiyonuna karşı (=, +, -, @ ile başlayan hücreler) ve ayırıcıya karşı güvenli CSV hücresi. */
function cell(v: unknown) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Sayfalar ekranındaki filtreyle aynı liste, Excel için (UTF-8 BOM + noktalı virgül). */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const f = parsePageFilter(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await prisma.page.findMany({ where: pageWhere(project.id, f), orderBy: [{ type: "asc" }, { guideNo: "asc" }, { path: "asc" }], take: 20_000 });
  const lines = [
    ["Adres", "Yol", "Tür", "Başlık", "Rehber no", "Kategori", "Durum", "Yayın tarihi", "Site güncelleme", "İlk görülme", "Son değişiklik"].join(";"),
    ...rows.map((p) =>
      [p.url, p.path, PAGE_TYPE_LABEL[p.type], p.title, p.guideNo, p.category, STATUS_TEXT[p.status], p.publishedAt?.toISOString().slice(0, 10), p.siteUpdatedAt?.toISOString().slice(0, 10), p.firstSeenAt.toISOString().slice(0, 10), p.lastChangedAt?.toISOString().slice(0, 10)]
        .map(cell)
        .join(";"),
    ),
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bifire-sayfalar-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

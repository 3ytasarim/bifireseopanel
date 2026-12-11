import { requireActor } from "@/lib/auth/guard";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import { fromParams, issueFilter, issueOrder, issueWhere } from "@/lib/services/list-filters";
import { SEVERITY_TEXT } from "@/lib/reports/format";
import { ISSUE_RULES } from "@/lib/site/issues";

export const dynamic = "force-dynamic";

/** Teknik SEO sorunları, ekrandaki filtreyle aynı (sayfalama olmadan, en fazla 20.000). */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const f = issueFilter(fromParams(new URL(req.url).searchParams));
  const rows = await prisma.crawlIssue.findMany({ where: issueWhere(project.id, f), orderBy: issueOrder(f), take: 20_000, select: { type: true, severity: true, url: true, firstSeenAt: true, lastSeenAt: true, resolvedAt: true, reopenCount: true } });
  const body = csvText(
    ["Sorun", "Tür kodu", "Önem", "Adres", "İlk görülme", "Son görülme", "Çözüldü", "Yeniden açılma"],
    rows.map((i) => [ISSUE_RULES[i.type]?.label ?? i.type, i.type, SEVERITY_TEXT[i.severity], i.url, i.firstSeenAt, i.lastSeenAt, i.resolvedAt, i.reopenCount]),
  );
  return csvResponse(f.resolved ? "bifire-teknik-sorunlar-cozulen" : "bifire-teknik-sorunlar", body);
}

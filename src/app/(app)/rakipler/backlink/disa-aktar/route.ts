import { requireActor } from "@/lib/auth/guard";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import { weeklyOverview } from "@/lib/services/backlinks-view";

export const dynamic = "force-dynamic";

const KIND = { TOP: "En güçlü", NEW: "Yeni", LOST: "Kaybedilen" } as const;

/** Son haftalık backlink ölçümünün yönlendiren alan adları (en güçlü, yeni, kaybedilen). */
export async function GET() {
  await requireActor();
  const project = await getProject();
  const o = await weeklyOverview(project.id);
  const rows = o ? [...o.top, ...o.fresh, ...o.lost] : [];
  const body = csvText(
    ["Liste", "Alan adı", "Otorite (rank)", "Backlink", "Bağlantı veren sayfa", "Spam skoru", "Yalnız nofollow", "İlk görülme", "Kaybolma", "Ölçüm"],
    rows.map((d) => [KIND[d.kind], d.domain, d.rank, d.backlinks, d.referringPages, d.spamScore, d.nofollowOnly === null ? "" : d.nofollowOnly ? "evet" : "hayır", d.firstSeen, d.lostDate, o?.run.startedAt]),
  );
  return csvResponse("bifire-backlink-alan-adlari", body);
}

import { requireActor } from "@/lib/auth/guard";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import type { RankBand } from "@/lib/serp/core";
import { MAIN_LOCATION } from "@/lib/serp/locations";
import { rankMatrix, SLOTS } from "@/lib/services/rankings";
import { getSetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

const BANDS: RankBand[] = ["top3", "top10", "top20", "top100", "none"];

/** Sıralama matrisi, ekrandaki filtre ve konumla aynı (Excel için UTF-8 BOM + noktalı virgül). */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const sp = new URL(req.url).searchParams;
  const band = BANDS.find((b) => b === sp.get("band")) ?? null;
  const locs = await getSetting(project.id, "locations");
  const reqLoc = sp.get("konum");
  const location = reqLoc && locs.list.some((l) => l.key === reqLoc) ? reqLoc : MAIN_LOCATION;
  const { rows } = await rankMatrix(project.id, { group: sp.get("group")?.slice(0, 40) || null, band, q: sp.get("q")?.slice(0, 100) || null, location });
  const head = ["Kelime", "Grup", "Konum", ...SLOTS.flatMap((s) => [`${s.label} sıra`, `${s.label} önceki`]), "Mobil URL", "Masaüstü URL", "Hedef URL", "Hedef değil", "Son ölçüm"];
  const locLabel = locs.list.find((l) => l.key === location)?.label ?? "Ana konum";
  const body = csvText(
    head,
    rows.map((r) => [
      r.text,
      r.group,
      locLabel,
      ...SLOTS.flatMap((s) => {
        const c = r.cells[s.key];
        return c ? [c.position ?? "yok", c.hasPrev ? (c.prev ?? "yok") : ""] : ["", ""];
      }),
      r.cells["ORGANIC:MOBILE"]?.url,
      r.cells["ORGANIC:DESKTOP"]?.url,
      r.targetUrl,
      r.mismatch ? "evet" : "",
      r.lastMeasuredAt,
    ]),
  );
  return csvResponse(location ? `bifire-siralama-${location}` : "bifire-siralama", body);
}

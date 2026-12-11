import { requireActor } from "@/lib/auth/guard";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import { competitorRankFilter, fromParams } from "@/lib/services/list-filters";
import { competitorRankTable } from "@/lib/services/rankings";
import { getSetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Delta = { kind: "none" | "up" | "down" | "same" | "new" | "lost"; by: number } | null;
/** Sıra değişimi: + yükseldi, − düştü. */
const deltaText = (d: Delta) => (!d || d.kind === "none" ? "" : d.kind === "up" ? `+${d.by}` : d.kind === "down" ? `-${d.by}` : d.kind === "new" ? "girdi" : d.kind === "lost" ? "çıktı" : "0");

/** Kelime × rakip son sıraları, ekrandaki sonuç türü ve konumla aynı. Boş hücre: ilk 100'de (haritada sonuçlarda) yok. */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const locs = await getSetting(project.id, "locations");
  const f = competitorRankFilter(fromParams(new URL(req.url).searchParams), locs.list.map((l) => l.key));
  const { slot, competitors, rows } = await competitorRankTable(project.id, f.slot, f.location);
  const locLabel = locs.list.find((l) => l.key === f.location)?.label ?? "Ana konum";
  const body = csvText(
    ["Kelime", "Grup", "Sonuç türü", "Konum", "Bifire", "Bifire değişim", ...competitors.flatMap((c) => [c.name, `${c.name} değişim`]), "Ölçüm"],
    rows.map((r) => [r.text, r.group, slot.label, locLabel, r.self.position, deltaText(r.self.delta), ...competitors.flatMap((c) => [r.comps[c.id].position, deltaText(r.comps[c.id].delta)]), r.measuredAt]),
  );
  return csvResponse(`bifire-rakip-siralari-${f.slotParam}${f.location ? `-${f.location}` : ""}`, body);
}

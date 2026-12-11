import { requireActor } from "@/lib/auth/guard";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import { fromParams, opportunityFilter } from "@/lib/services/list-filters";
import { labsOverview } from "@/lib/services/labs";

export const dynamic = "force-dynamic";

/** Son Labs çalıştırmasının kelime fırsatları, ekrandaki hacim/zorluk filtresiyle aynı. */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const o = await labsOverview(project.id, opportunityFilter(fromParams(new URL(req.url).searchParams)));
  const ranks = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, number>) : {});
  const body = csvText(
    ["Kelime", "Aylık hacim", "Zorluk", "TBM (USD)", "Rakip sayısı", "Rakipler (sıra)", "En iyi sıra", "Takipte", "Plana eklendi", "Ölçüm"],
    (o?.opps ?? []).map((x) => [
      x.keyword,
      x.searchVolume,
      x.difficulty,
      x.cpc,
      x.competitorIds.length,
      x.competitorIds.map((id) => `${o!.names.get(id) ?? "?"} (${ranks(x.ranks)[id] ?? "—"})`).join(", "),
      x.bestRank,
      o!.tracked.has(x.normalized) ? "evet" : "",
      x.addedPlanAt,
      o!.run.startedAt,
    ]),
  );
  return csvResponse("bifire-kelime-firsatlari", body);
}

import "server-only";
import type { SerpDevice, SerpType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { rankBand, rankDelta, type RankBand } from "@/lib/serp/core";
import { MAIN_LOCATION } from "@/lib/serp/locations";

/**
 * Sıralama ekranlarının okuma sorguları. Her kelime × tür × cihaz için son iki başarılı ölçüm karşılaştırılır.
 */

export const SLOTS = [
  { key: "ORGANIC:MOBILE", type: "ORGANIC", device: "MOBILE", label: "Mobil" },
  { key: "ORGANIC:DESKTOP", type: "ORGANIC", device: "DESKTOP", label: "Masaüstü" },
  { key: "MAPS:DESKTOP", type: "MAPS", device: "DESKTOP", label: "Harita" },
] as const satisfies readonly { key: string; type: SerpType; device: SerpDevice; label: string }[];
export type SlotKey = (typeof SLOTS)[number]["key"];

export type Cell = {
  position: number | null;
  prev: number | null;
  /** Önceki ölçüm var mı (yoksa değişim gösterilmez). */
  hasPrev: boolean;
  delta: ReturnType<typeof rankDelta>;
  url: string | null;
  measuredAt: Date;
  bestCompetitor: { name: string; position: number } | null;
};

export type MatrixRow = {
  id: string;
  text: string;
  active: boolean;
  group: string | null;
  targetUrl: string | null;
  targetPageId: string | null;
  cells: Partial<Record<SlotKey, Cell>>;
  /** Organikte sıralanan URL hedef URL'den farklı mı (herhangi bir cihazda). */
  mismatch: boolean;
  lastMeasuredAt: Date | null;
};

type LatestTask = { id: string; keywordId: string; type: SerpType; device: SerpDevice; rn: bigint; collectedAt: Date };

/** Kelime başına son iki başarılı görev (tür × cihaz), tek konumda ("" = ana konum). */
async function latestTasks(projectId: string, keywordIds: string[], location: string = MAIN_LOCATION) {
  if (!keywordIds.length) return [];
  return prisma.$queryRaw<LatestTask[]>`
    SELECT id, "keywordId", type, device, rn, "collectedAt" FROM (
      SELECT st.id::text AS id, st."keywordId"::text AS "keywordId", st.type, st.device, st."collectedAt",
        row_number() OVER (PARTITION BY st."keywordId", st.type, st.device ORDER BY st."collectedAt" DESC) AS rn
      FROM serp_tasks st JOIN keywords k ON k.id = st."keywordId"
      WHERE k."projectId" = ${projectId}::uuid AND st.status = 'DONE' AND st.location = ${location} AND st."keywordId" = ANY(${keywordIds}::uuid[])
    ) t WHERE rn <= 2`;
}

export type MatrixFilter = { group?: string | null; band?: RankBand | null; q?: string | null; includePassive?: boolean; location?: string };

export async function rankMatrix(projectId: string, f: MatrixFilter = {}) {
  const keywords = await prisma.keyword.findMany({
    where: {
      projectId,
      ...(f.includePassive ? {} : { active: true }),
      ...(f.group ? { group: { name: f.group } } : {}),
      ...(f.q ? { normalized: { contains: f.q.toLocaleLowerCase("tr-TR") } } : {}),
    },
    include: { group: { select: { name: true } }, targetPage: { select: { url: true } } },
    orderBy: [{ group: { name: "asc" } }, { normalized: "asc" }],
  });
  const tasks = await latestTasks(
    projectId,
    keywords.map((k) => k.id),
    f.location ?? MAIN_LOCATION,
  );
  const obs = tasks.length
    ? await prisma.rankObservation.findMany({
        where: { taskId: { in: tasks.map((t) => t.id) } },
        select: { taskId: true, competitorId: true, position: true, url: true, competitor: { select: { name: true } } },
      })
    : [];
  const byTask = new Map<string, typeof obs>();
  for (const o of obs) byTask.set(o.taskId, [...(byTask.get(o.taskId) ?? []), o]);

  const rows: MatrixRow[] = keywords.map((k) => {
    const cells: MatrixRow["cells"] = {};
    for (const s of SLOTS) {
      const mine = tasks.filter((t) => t.keywordId === k.id && t.type === s.type && t.device === s.device).sort((a, b) => Number(a.rn) - Number(b.rn));
      const cur = mine[0];
      if (!cur) continue;
      const prev = mine[1];
      const self = (byTask.get(cur.id) ?? []).find((o) => o.competitorId === null);
      const prevSelf = prev ? (byTask.get(prev.id) ?? []).find((o) => o.competitorId === null) : undefined;
      const comps = (byTask.get(cur.id) ?? []).filter((o) => o.competitorId && o.position != null).sort((a, b) => a.position! - b.position!);
      cells[s.key] = {
        position: self?.position ?? null,
        prev: prevSelf?.position ?? null,
        hasPrev: Boolean(prev),
        delta: rankDelta(prevSelf?.position, self?.position),
        url: self?.url ?? null,
        measuredAt: cur.collectedAt,
        bestCompetitor: comps[0] ? { name: comps[0].competitor?.name ?? "Rakip", position: comps[0].position! } : null,
      };
    }
    const target = k.targetPage?.url ?? null;
    const mismatch = Boolean(target) && (["ORGANIC:MOBILE", "ORGANIC:DESKTOP"] as const).some((key) => cells[key]?.url && !sameUrl(cells[key]!.url!, target!));
    return {
      id: k.id,
      text: k.text,
      active: k.active,
      group: k.group?.name ?? null,
      targetUrl: target,
      targetPageId: k.targetPageId,
      cells,
      mismatch,
      lastMeasuredAt: k.lastMeasuredAt,
    };
  });

  const filtered = f.band ? rows.filter((r) => rankBand(bestOrganic(r)) === f.band) : rows;
  return { rows: filtered, total: rows.length };
}

/** Mobil ve masaüstünün iyi olanı (yoksa null). */
export function bestOrganic(r: MatrixRow) {
  const ps = [r.cells["ORGANIC:MOBILE"]?.position, r.cells["ORGANIC:DESKTOP"]?.position].filter((p): p is number => p != null);
  return ps.length ? Math.min(...ps) : null;
}

export function sameUrl(a: string, b: string) {
  const n = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
  return n(a) === n(b);
}

/** Özet sayılar: kaç kelime ilk 3 / ilk 10'da (organik, iki cihazın iyisi). */
export function bandCounts(rows: MatrixRow[]) {
  const out: Record<RankBand, number> = { top3: 0, top10: 0, top20: 0, top100: 0, none: 0 };
  for (const r of rows) {
    if (!r.cells["ORGANIC:MOBILE"] && !r.cells["ORGANIC:DESKTOP"]) continue;
    out[rankBand(bestOrganic(r))]++;
  }
  return out;
}

/** Son çalıştırmalar (durum kartı). */
export async function recentRuns(projectId: string, take = 5) {
  return prisma.serpRun.findMany({ where: { projectId }, orderBy: { startedAt: "desc" }, take });
}

/**
 * Rakip karşılaştırması: her konu (Bifire + aktif rakipler) için son ölçümde ilk 3 / ilk 10 sayısı ve ortalama sıra.
 * Ortalama yalnız sonuçta bulunduğu kelimelerden hesaplanır; "bulunduğu kelime" sayısı yanında gösterilir.
 */
export async function competitorComparison(projectId: string, type: SerpType = "ORGANIC", device: SerpDevice = "MOBILE") {
  const keywords = await prisma.keyword.findMany({ where: { projectId, active: true }, select: { id: true } });
  const tasks = (await latestTasks(
    projectId,
    keywords.map((k) => k.id),
  )).filter((t) => Number(t.rn) === 1 && t.type === type && t.device === device);
  const competitors = await prisma.competitor.findMany({ where: { projectId, active: true }, orderBy: { name: "asc" } });
  const obs = tasks.length
    ? await prisma.rankObservation.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { competitorId: true, position: true, keywordId: true } })
    : [];
  const subjects = [{ id: null as string | null, name: "Bifire", domain: null as string | null }, ...competitors.map((c) => ({ id: c.id as string | null, name: c.name, domain: c.domain as string | null }))];
  const measured = tasks.length;
  const rows = subjects.map((s) => {
    const ps = obs.filter((o) => o.competitorId === s.id && o.position != null).map((o) => o.position!);
    return {
      ...s,
      found: ps.length,
      top3: ps.filter((p) => p <= 3).length,
      top10: ps.filter((p) => p <= 10).length,
      avg: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null,
    };
  });

  // Bifire'yi geçen rakipler: aynı kelimede rakip daha üstte (ya da Bifire yok, rakip ilk 10'da).
  const selfByKw = new Map(obs.filter((o) => o.competitorId === null).map((o) => [o.keywordId, o.position]));
  const beats = new Map<string, number>();
  for (const o of obs) {
    if (!o.competitorId || o.position == null) continue;
    const mine = selfByKw.get(o.keywordId);
    if ((mine == null && o.position <= 10) || (mine != null && o.position < mine)) beats.set(o.competitorId, (beats.get(o.competitorId) ?? 0) + 1);
  }
  return { measured, rows: rows.map((r) => ({ ...r, beatsSelf: r.id ? (beats.get(r.id) ?? 0) : null })) };
}

/**
 * Rakip önerisi: son ölçümlerde ilk 10'da en sık görülen alan adları (Bifire ve mevcut rakipler hariç).
 */
export async function competitorSuggestions(projectId: string, siteDomain: string, take = 10) {
  const since = new Date(Date.now() - 21 * 86_400_000);
  const snaps = await prisma.serpSnapshot.findMany({ where: { projectId, type: "ORGANIC", location: MAIN_LOCATION, measuredAt: { gte: since } }, select: { items: true, keywordId: true } });
  const existing = new Set((await prisma.competitor.findMany({ where: { projectId }, select: { domain: true } })).map((c) => c.domain));
  const counts = new Map<string, Set<string>>();
  for (const s of snaps) {
    const top = (s.items as { topDomains?: string[] } | null)?.topDomains ?? [];
    for (const d of top) {
      if (d === siteDomain || d.endsWith(`.${siteDomain}`) || existing.has(d)) continue;
      counts.set(d, (counts.get(d) ?? new Set()).add(s.keywordId));
    }
  }
  return [...counts.entries()]
    .map(([domain, kws]) => ({ domain, keywords: kws.size }))
    .sort((a, b) => b.keywords - a.keywords || a.domain.localeCompare(b.domain))
    .slice(0, take);
}

/** Harita sıralaması: kelime başına son Maps ölçümünde Bifire ve ilk 5 işletme. */
export async function mapsRanking(projectId: string) {
  const keywords = await prisma.keyword.findMany({ where: { projectId, active: true }, select: { id: true, text: true }, orderBy: { normalized: "asc" } });
  const tasks = (await latestTasks(
    projectId,
    keywords.map((k) => k.id),
  )).filter((t) => t.type === "MAPS");
  const cur = tasks.filter((t) => Number(t.rn) === 1);
  const [snaps, obs] = await Promise.all([
    cur.length ? prisma.serpSnapshot.findMany({ where: { taskId: { in: cur.map((t) => t.id) } }, select: { taskId: true, items: true } }) : [],
    tasks.length ? prisma.rankObservation.findMany({ where: { taskId: { in: tasks.map((t) => t.id) }, competitorId: null }, select: { taskId: true, position: true } }) : [],
  ]);
  const competitors = await prisma.competitor.findMany({ where: { projectId }, select: { domain: true, name: true } });
  return keywords
    .map((k) => {
      const c = cur.find((t) => t.keywordId === k.id);
      if (!c) return null;
      const p = tasks.find((t) => t.keywordId === k.id && Number(t.rn) === 2);
      const items = ((snaps.find((s) => s.taskId === c.id)?.items as { items?: { p: number | null; d: string | null; ti: string | null }[] } | null)?.items ?? []).slice(0, 5);
      const self = obs.find((o) => o.taskId === c.id)?.position ?? null;
      const prev = p ? (obs.find((o) => o.taskId === p.id)?.position ?? null) : null;
      return {
        id: k.id,
        text: k.text,
        measuredAt: c.collectedAt,
        position: self,
        delta: p ? rankDelta(prev, self) : null,
        top: items.map((i) => ({ position: i.p, title: i.ti, domain: i.d, competitor: competitors.find((x) => i.d && (i.d === x.domain || i.d.endsWith(`.${x.domain}`)))?.name ?? null })),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
}

/**
 * Kelime × takip edilen rakip tablosu: seçilen tür/cihaz/konumda son ölçümde her konunun sırası ve önceki ölçüme göre
 * değişim. Rakip sonuçta yoksa hücre boş (ilk 100 dışında ya da ölçülmedi).
 */
export async function competitorRankTable(projectId: string, slot: SlotKey = "ORGANIC:MOBILE", location: string = MAIN_LOCATION) {
  const s = SLOTS.find((x) => x.key === slot) ?? SLOTS[0];
  const [keywords, competitors] = await Promise.all([
    prisma.keyword.findMany({ where: { projectId, active: true }, select: { id: true, text: true, group: { select: { name: true } } }, orderBy: [{ group: { name: "asc" } }, { normalized: "asc" }] }),
    prisma.competitor.findMany({ where: { projectId, active: true }, select: { id: true, name: true, domain: true }, orderBy: { name: "asc" } }),
  ]);
  const tasks = (await latestTasks(projectId, keywords.map((k) => k.id), location)).filter((t) => t.type === s.type && t.device === s.device);
  const obs = tasks.length
    ? await prisma.rankObservation.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { taskId: true, competitorId: true, position: true } })
    : [];
  const pos = (taskId: string | undefined, cid: string | null) => {
    if (!taskId) return null;
    const ps = obs.filter((o) => o.taskId === taskId && o.competitorId === cid && o.position != null).map((o) => o.position!);
    return ps.length ? Math.min(...ps) : null;
  };
  const rows = keywords
    .map((k) => {
      const cur = tasks.find((t) => t.keywordId === k.id && Number(t.rn) === 1);
      if (!cur) return null;
      const prev = tasks.find((t) => t.keywordId === k.id && Number(t.rn) === 2);
      const cell = (cid: string | null) => {
        const p = pos(cur.id, cid);
        return { position: p, delta: prev ? rankDelta(pos(prev.id, cid), p) : null };
      };
      const self = cell(null);
      const comps = Object.fromEntries(competitors.map((c) => [c.id, cell(c.id)]));
      const all = [self.position, ...Object.values(comps).map((c) => c.position)].filter((p): p is number => p != null);
      return { id: k.id, text: k.text, group: k.group?.name ?? null, measuredAt: cur.collectedAt, self, comps, best: all.length ? Math.min(...all) : null };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  return { slot: s, competitors, rows };
}

/** Tek kelime: son ölçümde her takip edilen rakibin her slottaki sırası (ana konum). */
export async function keywordCompetitorRanks(projectId: string, keywordId: string) {
  const [tasks, competitors] = await Promise.all([latestTasks(projectId, [keywordId]), prisma.competitor.findMany({ where: { projectId, active: true }, select: { id: true, name: true, domain: true }, orderBy: { name: "asc" } })]);
  const obs = tasks.length ? await prisma.rankObservation.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { taskId: true, competitorId: true, position: true, url: true } }) : [];
  const find = (taskId: string | undefined, cid: string | null) => (taskId ? obs.find((o) => o.taskId === taskId && o.competitorId === cid && o.position != null) : undefined);
  const subjects = [{ id: null as string | null, name: "Bifire", domain: null as string | null }, ...competitors];
  return subjects.map((c) => ({
    ...c,
    cells: Object.fromEntries(
      SLOTS.map((s) => {
        const cur = tasks.find((t) => t.type === s.type && t.device === s.device && Number(t.rn) === 1);
        const prev = tasks.find((t) => t.type === s.type && t.device === s.device && Number(t.rn) === 2);
        const o = find(cur?.id, c.id);
        const p = find(prev?.id, c.id);
        return [s.key, cur ? { position: o?.position ?? null, url: o?.url ?? null, delta: prev ? rankDelta(p?.position, o?.position) : null } : null];
      }),
    ) as Record<SlotKey, { position: number | null; url: string | null; delta: ReturnType<typeof rankDelta> | null } | null>,
  }));
}

/** Tek kelime: her konumda (ana + ek) Bifire'ın son sırası. */
export async function keywordByLocation(keywordId: string) {
  const rows = await prisma.$queryRaw<{ location: string; type: SerpType; device: SerpDevice; position: number | null; collectedAt: Date }[]>`
    SELECT DISTINCT ON (st.location, st.type, st.device) st.location, st.type, st.device, ro.position, st."collectedAt"
    FROM serp_tasks st LEFT JOIN rank_observations ro ON ro."taskId" = st.id AND ro."competitorId" IS NULL
    WHERE st."keywordId" = ${keywordId}::uuid AND st.status = 'DONE'
    ORDER BY st.location, st.type, st.device, st."collectedAt" DESC`;
  return rows;
}

import "server-only";
import { prisma } from "@/lib/db";
import { PLATFORM_LABEL, platformStats, PLATFORMS } from "@/lib/ai/core";
import type { LlmPlatform } from "@/lib/providers/dataforseo-llm";
import { aiChanges, monthTotals, type AiMonth, type AiWeek, type BacklinkMonths, type BacklinkWeek } from "@/lib/reports/faz3-sections";
import { runOverview } from "./ai-view";
import { weeklyOverview } from "./backlinks-view";

/**
 * Haftalık ve aylık rapora Faz 3 verisi (salt okuma). Ölçüm dönem içinde yapılmadıysa uydurma rakam yerine not döner.
 */

const DAY = 86_400_000;
const LIST = 10;

async function backlinksConfigured(projectId: string) {
  return (await prisma.backlinkRun.count({ where: { projectId } })) > 0;
}

/** Haftalık: rapor haftasının bitişinden önceki 14 gün içindeki son çekim. */
export async function backlinkWeek(projectId: string, to: Date): Promise<BacklinkWeek> {
  const o = await weeklyOverview(projectId);
  if (!o) return { state: "none", note: (await backlinksConfigured(projectId)) ? "Başarılı backlink çekimi yok." : "Backlink takibi henüz çalışmadı (DataForSEO)." };
  if (o.run.startedAt.getTime() < to.getTime() - 14 * DAY) return { state: "none", note: `Son backlink çekimi ${o.run.startedAt.toISOString().slice(0, 10)}; bu hafta çekim yapılmadı.` };
  const pick = (xs: { domain: string; rank: number | null }[]) => xs.slice(0, LIST).map((d) => ({ domain: d.domain, rank: d.rank }));
  return {
    state: "ok",
    at: o.run.startedAt.toISOString(),
    prevAt: o.prevAt?.toISOString() ?? null,
    referringDomains: o.self?.referringDomains ?? null,
    delta: o.self?.deltaDomains ?? null,
    rank: o.self?.rank ?? null,
    fresh: pick(o.fresh),
    freshTotal: o.fresh.length,
    lost: pick(o.lost),
    lostTotal: o.lost.length,
  };
}

type Cell = { key: string; prompt: string; platform: string; mentioned: boolean };

async function selfCells(runId: string): Promise<Cell[]> {
  const rows = await prisma.aiAnswer.findMany({
    where: { runId, status: "DONE" },
    select: { promptId: true, platform: true, promptText: true, mentions: { where: { competitorId: null }, select: { mentioned: true } } },
  });
  return rows.map((r) => ({ key: `${r.promptId}|${r.platform}`, prompt: r.promptText, platform: PLATFORM_LABEL[r.platform as LlmPlatform] ?? r.platform, mentioned: Boolean(r.mentions[0]?.mentioned) }));
}

/** Haftalık: rapor haftasının bitişinden önceki 14 gün içindeki son test ve ondan önceki testle fark. */
export async function aiWeek(projectId: string, to: Date): Promise<AiWeek> {
  const runs = await prisma.aiRun.findMany({ where: { projectId, doneCount: { gt: 0 }, startedAt: { lt: to } }, orderBy: { startedAt: "desc" }, take: 2, select: { id: true, startedAt: true } });
  if (!runs.length) return { state: "none", note: "AI görünürlüğü testi henüz yapılmadı." };
  const [cur, prev] = runs;
  if (cur.startedAt.getTime() < to.getTime() - 14 * DAY) return { state: "none", note: `Son AI testi ${cur.startedAt.toISOString().slice(0, 10)}; bu hafta test yapılmadı.` };
  const [c, p] = await Promise.all([selfCells(cur.id), prev ? selfCells(prev.id) : Promise.resolve([])]);
  const platforms = PLATFORMS.map((pl) => PLATFORM_LABEL[pl])
    .map((label) => {
      const now = c.filter((x) => x.platform === label);
      const before = p.filter((x) => x.platform === label);
      return { platform: label, answered: now.length, mentioned: now.filter((x) => x.mentioned).length, prevMentioned: prev && before.length ? before.filter((x) => x.mentioned).length : null };
    })
    .filter((x) => x.answered > 0);
  const { gained, lost } = prev ? aiChanges(c, p) : { gained: [], lost: [] };
  return { state: "ok", at: cur.startedAt.toISOString(), prevAt: prev?.startedAt.toISOString() ?? null, platforms, gained, lost };
}

/** Aylık: son çekimin haftalık serisinden 3 ay ve rakip tablosu. */
export async function backlinkMonths(projectId: string, monthKey: string, monthEnd: Date): Promise<BacklinkMonths> {
  const o = await weeklyOverview(projectId);
  if (!o) return { state: "none", note: (await backlinksConfigured(projectId)) ? "Başarılı backlink çekimi yok." : "Backlink takibi henüz çalışmadı (DataForSEO)." };
  if (o.run.startedAt.getTime() < monthEnd.getTime() - 35 * DAY) return { state: "none", note: `Son backlink çekimi ${o.run.startedAt.toISOString().slice(0, 10)}; bu ay çekim yapılmadı.` };
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  return {
    state: "ok",
    at: o.run.startedAt.toISOString(),
    months: monthTotals(o.self?.weekly ?? [], monthKey),
    rows: o.rows.map((r) => ({ name: r.name ?? project.name, self: r.competitorId === null, referringDomains: r.referringDomains, rank: r.rank, net12: r.net12 })),
  };
}

/** Aylık: ay içindeki son AI testi (model payı, rakip anılması). */
export async function aiMonth(projectId: string, from: Date, to: Date): Promise<AiMonth> {
  const runs = await prisma.aiRun.findMany({ where: { projectId, doneCount: { gt: 0 }, startedAt: { gte: from, lt: to } }, orderBy: { startedAt: "desc" }, select: { id: true } });
  if (!runs.length) return { state: "none", note: "Bu ay AI görünürlüğü testi yapılmadı." };
  const o = await runOverview(projectId, runs[0].id);
  if (!o) return { state: "none", note: "Bu ay AI görünürlüğü testi yapılmadı." };
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  return {
    state: "ok",
    at: o.run.startedAt.toISOString(),
    runs: runs.length,
    platforms: platformStats(o.answers, o.platforms).map((s) => ({ platform: PLATFORM_LABEL[s.platform], answered: s.answered, mentioned: s.mentioned, cited: s.cited })),
    share: o.share.slice(0, 10).map((s) => ({ name: s.competitorId ? (o.names.get(s.competitorId) ?? s.domain) : project.name, self: s.competitorId === null, total: s.total, cited: s.cited })),
  };
}

import "server-only";
import { prisma } from "@/lib/db";
import { platformStats, shareTable, type AnswerLite } from "@/lib/ai/core";
import type { LlmPlatform } from "@/lib/providers/dataforseo-llm";

/** AI görünürlüğü ekranlarının okuma sorguları. */

const mentionSelect = { select: { competitorId: true, domain: true, mentioned: true, cited: true, position: true } } as const;

export type AnswerCell = AnswerLite & { id: string };

function toLite<T extends { platform: string }>(r: T) {
  return { ...r, platform: r.platform as LlmPlatform };
}

/** Her soru × platform için en son sonuçlanan yanıt (soru listesi). uuid v7 zaman sıralı olduğu için id azalan = en yeni. */
export async function latestCells(promptIds: string[]) {
  const out = new Map<string, Map<LlmPlatform, AnswerCell>>();
  if (!promptIds.length) return out;
  const rows = await prisma.aiAnswer.findMany({
    where: { promptId: { in: promptIds }, status: { in: ["DONE", "FAILED", "TIMEOUT"] } },
    orderBy: { id: "desc" },
    take: 5000,
    select: { id: true, promptId: true, platform: true, status: true, mentions: mentionSelect },
  });
  for (const r of rows) {
    const m = out.get(r.promptId) ?? new Map<LlmPlatform, AnswerCell>();
    if (!m.has(r.platform as LlmPlatform)) m.set(r.platform as LlmPlatform, toLite(r));
    out.set(r.promptId, m);
  }
  return out;
}

/** Son en az bir yanıtı tamamlanmış çalıştırma ve özetleri (genel bakış). */
export async function runOverview(projectId: string, runId?: string | null) {
  const run = await prisma.aiRun.findFirst({
    where: { projectId, doneCount: { gt: 0 }, ...(runId ? { id: runId } : {}) },
    orderBy: { startedAt: "desc" },
  });
  if (!run) return null;
  const answers = await prisma.aiAnswer.findMany({
    where: { runId: run.id },
    select: { id: true, promptId: true, platform: true, status: true, modelVersion: true, modelName: true, mentions: mentionSelect, prompt: { select: { text: true, intent: true } } },
  });
  const lite = answers.map(toLite);
  const platforms = [...new Set(lite.map((a) => a.platform))].sort((a, b) => ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"].indexOf(a) - ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"].indexOf(b));
  const prompts = [...new Map(answers.map((a) => [a.promptId, { id: a.promptId, text: a.prompt.text, intent: a.prompt.intent }])).values()].sort((a, b) => a.text.localeCompare(b.text, "tr"));
  const competitors = await prisma.competitor.findMany({ where: { projectId }, select: { id: true, name: true, domain: true } });
  const models = new Map<LlmPlatform, string>();
  for (const a of lite) if (!models.has(a.platform) && a.status === "DONE") models.set(a.platform, a.modelVersion ?? a.modelName);
  return {
    run,
    platforms,
    prompts,
    answers: lite,
    stats: platformStats(lite, platforms),
    share: shareTable(lite),
    names: new Map(competitors.map((c) => [c.id, c.name])),
    models,
  };
}

/** Son 8 çalıştırmada platform başına Bifire'nin anılma oranı (eğilim). */
export async function trend(projectId: string, limit = 8) {
  const runs = await prisma.aiRun.findMany({ where: { projectId, doneCount: { gt: 0 } }, orderBy: { startedAt: "desc" }, take: limit, select: { id: true, startedAt: true, trigger: true } });
  const out = [];
  for (const r of runs.reverse()) {
    const rows = await prisma.aiAnswer.findMany({ where: { runId: r.id, status: "DONE" }, select: { promptId: true, platform: true, status: true, mentions: { where: { competitorId: null }, ...mentionSelect } } });
    const lite = rows.map(toLite);
    out.push({ ...r, stats: platformStats(lite, ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"]) });
  }
  return out;
}

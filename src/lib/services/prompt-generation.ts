import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { getSecret } from "@/lib/secrets";
import { getSetting } from "@/lib/settings";
import { secretKey } from "@/lib/integrations/catalog";
import { PROMPT_ACTIVE_MAX, type AiIntentName } from "@/lib/ai/core";
import { buildGenerationMessages, estimateCostUsd, GEN_MAX_COUNT, GEN_MAX_OUTPUT_TOKENS, generationSchema, parseCandidates, type GenerationContext, type GenerationRequest } from "@/lib/ai/generate";
import { monthStartIstanbul } from "@/lib/services/ai";
import { checkOpenAi, completeJson, OpenAiError } from "@/lib/providers/openai";

/**
 * OpenAI ile soru adayı üretimi (Faz 4 Adım 0). Adaylar `ai_prompt_drafts` tablosunda bekler; kullanıcı ekleyince
 * AiPrompt olur (kaynak AI_SUGGESTED). Her çağrı (başarısız dahil) token ve tahmini maliyetle kaydedilir.
 */

export class OpenAiNotConfigured extends Error {
  constructor() {
    super("OpenAI bağlı değil. Ayarlar › Entegrasyonlar › OpenAI kartından API anahtarını girin.");
    this.name = "OpenAiNotConfigured";
  }
}

type Deps = { fetchImpl?: typeof fetch };

function providerOpts(deps: Deps) {
  const e = env();
  return { baseUrl: e.APP_ENV !== "production" ? e.OPENAI_API_URL : undefined, fetchImpl: deps.fetchImpl };
}

async function apiKey(projectId: string) {
  const key = await getSecret(projectId, secretKey("OPENAI", "apiKey"));
  if (!key) throw new OpenAiNotConfigured();
  return key;
}

/** Anahtarı ve modeli doğrular; entegrasyon durumunu günceller. */
export async function verifyOpenAi(projectId: string, deps: Deps = {}) {
  const settings = await getSetting(projectId, "openai");
  try {
    const r = await checkOpenAi(await apiKey(projectId), settings.model, providerOpts(deps));
    const warn = r.modelAvailable ? null : `Anahtar geçerli ama "${settings.model}" modeli bu hesapta listelenmiyor. Model adını değiştirin.`;
    await prisma.integration.upsert({
      where: { projectId_kind: { projectId, kind: "OPENAI" } },
      create: { projectId, kind: "OPENAI", status: warn ? "ERROR" : "OK", lastCheckedAt: new Date(), lastError: warn },
      update: { status: warn ? "ERROR" : "OK", lastCheckedAt: new Date(), lastError: warn },
    });
    return warn ? { ok: false as const, error: warn } : { ok: true as const, model: settings.model };
  } catch (e) {
    if (e instanceof OpenAiNotConfigured) return { ok: false as const, error: e.message, notConfigured: true };
    const message = e instanceof OpenAiError ? e.message : "OpenAI kontrolü sırasında beklenmeyen hata.";
    if (!(e instanceof OpenAiError)) console.error("[openai] doğrulama", e instanceof Error ? e.message : e);
    await prisma.integration
      .upsert({
        where: { projectId_kind: { projectId, kind: "OPENAI" } },
        create: { projectId, kind: "OPENAI", status: "ERROR", lastCheckedAt: new Date(), lastError: message },
        update: { status: "ERROR", lastCheckedAt: new Date(), lastError: message },
      })
      .catch(() => undefined);
    return { ok: false as const, error: message };
  }
}

const SINCE_DAYS = 90;

/** İstem bağlamı: site, kelimeler, GSC sorguları, rakipler, var olan sorular. */
export async function generationContext(projectId: string, now = new Date()): Promise<GenerationContext> {
  const since = new Date(now.getTime() - SINCE_DAYS * 86_400_000);
  const [project, ai, measurement, pages, keywords, gsc, competitors, existing] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, siteUrl: true } }),
    getSetting(projectId, "ai"),
    getSetting(projectId, "measurement"),
    prisma.page.findMany({ where: { projectId, status: "PUBLISHED", type: { in: ["CATEGORY", "SERVICE"] }, title: { not: null } }, select: { title: true }, orderBy: { path: "asc" }, take: 30 }),
    prisma.keyword.findMany({ where: { projectId, active: true }, select: { text: true }, orderBy: { createdAt: "asc" }, take: 40 }),
    prisma.gscQueryWeek.groupBy({ by: ["query"], where: { projectId, weekStart: { gte: since } }, _sum: { impressions: true }, orderBy: { _sum: { impressions: "desc" } }, take: 30 }),
    prisma.competitor.findMany({ where: { projectId }, select: { name: true }, orderBy: { createdAt: "asc" }, take: 10 }),
    prisma.aiPrompt.findMany({ where: { projectId }, select: { text: true }, orderBy: { createdAt: "asc" }, take: 80 }),
  ]);
  return {
    brand: ai.brandTerms[0] ?? project.name,
    brandTerms: ai.brandTerms,
    siteUrl: project.siteUrl,
    city: ai.city,
    country: measurement.countryName,
    categories: pages.map((p) => (p.title ?? "").replace(/\s*\|.*$/, "").trim()).filter(Boolean),
    keywords: keywords.map((k) => k.text),
    gscQueries: gsc.map((g) => g.query),
    competitors: competitors.map((c) => c.name),
    existing: existing.map((p) => p.text),
  };
}

export type GenerateResult = { generationId: string; created: number; duplicates: number; rejected: number; costUsd: number; model: string };

export async function generatePromptDrafts(projectId: string, actorId: string | null, req: GenerationRequest, deps: Deps = {}): Promise<GenerateResult> {
  const count = Math.max(1, Math.min(GEN_MAX_COUNT, Math.round(req.count)));
  const key = await apiKey(projectId);
  const [settings, ctx, existingRows] = await Promise.all([
    getSetting(projectId, "openai"),
    generationContext(projectId),
    prisma.aiPrompt.findMany({ where: { projectId }, select: { normalized: true } }),
  ]);
  const { system, user } = buildGenerationMessages(ctx, { ...req, count });
  const record = async (data: { ok: boolean; error?: string; inputTokens: number; outputTokens: number; model: string }) => {
    const costUsd = estimateCostUsd(data.inputTokens, data.outputTokens, settings);
    const gen = await prisma.aiPromptGeneration.create({
      data: { projectId, model: data.model, ok: data.ok, error: data.error ?? null, inputTokens: data.inputTokens, outputTokens: data.outputTokens, costUsd, createdById: actorId },
    });
    await prisma.apiUsage.create({ data: { projectId, provider: "OPENAI", endpoint: "chat/completions:prompt-candidates", costUsd, units: data.inputTokens + data.outputTokens, ok: data.ok } });
    return { gen, costUsd };
  };

  let completion;
  try {
    completion = await completeJson(key, { model: settings.model, system, user, schema: generationSchema(req.intents), maxOutputTokens: GEN_MAX_OUTPUT_TOKENS }, providerOpts(deps));
  } catch (e) {
    const t = e as { inputTokens?: number; outputTokens?: number };
    const message = e instanceof OpenAiError ? e.message : "OpenAI çağrısı başarısız.";
    await record({ ok: false, error: message, inputTokens: t.inputTokens ?? 0, outputTokens: t.outputTokens ?? 0, model: settings.model });
    if (e instanceof OpenAiError && e.status === 401) {
      await prisma.integration.updateMany({ where: { projectId, kind: "OPENAI" }, data: { status: "ERROR", lastError: message, lastCheckedAt: new Date() } });
    }
    throw e instanceof OpenAiError ? e : new OpenAiError(message, null);
  }

  const existing = new Set(existingRows.map((r) => r.normalized));
  const { candidates, rejected } = parseCandidates(completion.data, { intents: req.intents, existing, brandTerms: ctx.brandTerms, max: count });
  const { gen, costUsd } = await record({ ok: true, inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, model: completion.model });
  if (candidates.length) {
    await prisma.aiPromptDraft.createMany({
      data: candidates.map((c) => ({ generationId: gen.id, projectId, text: c.text, normalized: c.normalized, intent: c.intent, reason: c.reason, duplicate: c.duplicate })),
    });
  }
  return { generationId: gen.id, created: candidates.length, duplicates: candidates.filter((c) => c.duplicate).length, rejected, costUsd, model: completion.model };
}

/** Bekleyen (eklenmemiş, gizlenmemiş) adaylar; listeye sonradan eklenmiş olanlar "zaten var" olarak işaretlenir. */
export async function openDrafts(projectId: string) {
  const [drafts, prompts, activeCount, lastGen, monthSpend] = await Promise.all([
    prisma.aiPromptDraft.findMany({ where: { projectId, accepted: false, dismissed: false }, orderBy: [{ createdAt: "desc" }], take: 120 }),
    prisma.aiPrompt.findMany({ where: { projectId }, select: { normalized: true } }),
    prisma.aiPrompt.count({ where: { projectId, active: true } }),
    prisma.aiPromptGeneration.findFirst({ where: { projectId }, orderBy: { createdAt: "desc" } }),
    prisma.aiPromptGeneration.aggregate({ where: { projectId, createdAt: { gte: monthStartIstanbul() } }, _sum: { costUsd: true }, _count: true }),
  ]);
  const have = new Set(prompts.map((p) => p.normalized));
  return {
    drafts: drafts.map((d) => ({ ...d, intent: d.intent as AiIntentName, duplicate: d.duplicate || have.has(d.normalized) })),
    room: PROMPT_ACTIVE_MAX - activeCount,
    lastGen: lastGen ? { ...lastGen, costUsd: Number(lastGen.costUsd) } : null,
    monthUsd: Number(monthSpend._sum.costUsd ?? 0),
    monthCount: monthSpend._count,
  };
}

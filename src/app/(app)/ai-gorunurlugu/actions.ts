"use server";

import { revalidatePath } from "next/cache";
import type { AiIntent, AiPromptSource, ConsumerApproach } from "@prisma/client";
import { APPROACH_IDS } from "@/lib/content/core";
import { failure, fieldErrors, formObject, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { getSetting, putSetting } from "@/lib/settings";
import { normalizePrompt, parsePromptLines, PROMPT_ACTIVE_MAX, PROMPT_MAX_CHARS, PROMPT_MIN_CHARS } from "@/lib/ai/core";
import { suggestedPrompts } from "@/lib/ai/suggestions";
import { requestAiRunNow } from "@/lib/services/ai";
import { deleteImport, importCitations, MAX_FILE_BYTES } from "@/lib/services/citations";
import { VIEW_LABEL } from "@/lib/ai/citations-csv";
import { DataForSeoNotConfigured, RunRefused } from "@/lib/services/serp";
import { z } from "@/lib/zod";
import { GEN_MAX_COUNT } from "@/lib/ai/generate";
import { OpenAiError } from "@/lib/providers/openai";
import { generatePromptDrafts, OpenAiNotConfigured } from "@/lib/services/prompt-generation";
import { checkCoverage, PILOT_MAX_KEYWORDS, requestPilot } from "@/lib/services/mentions-pilot";
import { DataForSeoError } from "@/lib/providers/dataforseo";

const INTENTS = ["BRAND", "CATEGORY", "INFO", "LOCAL"] as const;

async function guard(key: string, limit = 60) {
  const actor = await assertAdmin();
  const rl = await rateLimit(`ai-${key}:${actor.id}`, limit, 3600);
  if (!rl.ok) throw new RuleError("Çok sık işlem yapıldı. Biraz sonra tekrar deneyin.");
  return { actor, project: await getProject() };
}

function refresh() {
  revalidatePath("/ai-gorunurlugu", "layout");
}

const promptSchema = z.object({
  text: z.string().trim().min(PROMPT_MIN_CHARS, `En az ${PROMPT_MIN_CHARS} karakter.`).max(PROMPT_MAX_CHARS, `En fazla ${PROMPT_MAX_CHARS} karakter (DataForSEO sınırı).`),
  intent: z.enum(INTENTS, { error: "Niyet seçin." }),
  approach: z.preprocess((v) => (v === "" ? undefined : v), z.enum(APPROACH_IDS as [ConsumerApproach, ...ConsumerApproach[]], { error: "Geçersiz yaklaşım." }).optional()),
  note: z.string().trim().max(200).optional(),
});

async function activeRoom(projectId: string) {
  return PROMPT_ACTIVE_MAX - (await prisma.aiPrompt.count({ where: { projectId, active: true } }));
}

/** Soruları ekler; var olanları atlar. Aktif üst sınır aşılırsa fazlası eklenmez. */
async function insertPrompts(projectId: string, actorId: string, items: { text: string; intent: AiIntent; source: AiPromptSource; approach?: ConsumerApproach | null }[]) {
  const existing = new Set((await prisma.aiPrompt.findMany({ where: { projectId, normalized: { in: items.map((i) => normalizePrompt(i.text)) } }, select: { normalized: true } })).map((p) => p.normalized));
  let room = await activeRoom(projectId);
  let added = 0;
  let skipped = 0;
  let overLimit = 0;
  for (const i of items) {
    const normalized = normalizePrompt(i.text);
    if (existing.has(normalized)) {
      skipped++;
      continue;
    }
    if (room <= 0) {
      overLimit++;
      continue;
    }
    await prisma.aiPrompt.create({ data: { projectId, text: i.text, normalized, intent: i.intent, approach: i.approach ?? null, source: i.source, createdById: actorId } });
    existing.add(normalized);
    room--;
    added++;
  }
  if (added) await audit({ actorId, action: "ai_prompts_added", entityType: "ai_prompt", summary: `${added} AI test sorusu eklendi` });
  return { added, skipped, overLimit };
}

function summary(r: { added: number; skipped: number; overLimit: number }, invalid = 0, duplicates = 0) {
  const parts = [`${r.added} soru eklendi`];
  if (r.skipped + duplicates) parts.push(`${r.skipped + duplicates} zaten vardı`);
  if (invalid) parts.push(`${invalid} geçersiz (${PROMPT_MIN_CHARS}–${PROMPT_MAX_CHARS} karakter olmalı)`);
  if (r.overLimit) parts.push(`${r.overLimit} eklenmedi: en fazla ${PROMPT_ACTIVE_MAX} aktif soru`);
  return `${parts.join(" · ")}.`;
}

export async function addPrompt(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("prompt");
    const p = promptSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const r = await insertPrompts(project.id, actor.id, [{ text: p.data.text.replace(/\s+/g, " "), intent: p.data.intent, approach: p.data.approach ?? null, source: "USER" }]);
    if (!r.added) return { ok: false, errors: { text: r.skipped ? "Bu soru zaten listede." : `En fazla ${PROMPT_ACTIVE_MAX} aktif soru olabilir.` }, values };
    refresh();
    return { ok: true, message: "Soru eklendi. Bir sonraki haftalık testte sorulur." };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function bulkAddPrompts(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("prompt-bulk", 30);
    const intent = z.enum(INTENTS).safeParse(values.intent);
    if (!intent.success) return { ok: false, errors: { intent: "Niyet seçin." }, values };
    const parsed = parsePromptLines(values.lines ?? "");
    if (!parsed.valid.length) return { ok: false, errors: { lines: "Her satıra bir soru yazın." }, values };
    if (parsed.valid.length > 100) return { ok: false, errors: { lines: "Tek seferde en fazla 100 soru." }, values };
    const r = await insertPrompts(project.id, actor.id, parsed.valid.map((v) => ({ text: v.text, intent: intent.data, source: "USER" as const })));
    refresh();
    return { ok: true, message: summary(r, parsed.invalid.length, parsed.duplicates) };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function addSuggestion(text: string, intent: AiIntent, source: "SUGGESTED" | "GSC", _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("prompt");
    const t = text.replace(/\s+/g, " ").trim();
    if (t.length < PROMPT_MIN_CHARS || t.length > PROMPT_MAX_CHARS || !INTENTS.includes(intent)) throw new RuleError("Geçersiz soru.");
    const r = await insertPrompts(project.id, actor.id, [{ text: t, intent, source }]);
    if (!r.added) throw new RuleError(r.skipped ? "Bu soru zaten listede." : `En fazla ${PROMPT_ACTIVE_MAX} aktif soru olabilir.`);
    refresh();
    return { ok: true, message: "Eklendi." };
  } catch (e) {
    return failure(e);
  }
}

/** Önerilen setin tamamı (listede olmayanlar). */
export async function addAllSuggestions(_: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("prompt-bulk", 30);
    const settings = await getSetting(project.id, "ai");
    const r = await insertPrompts(project.id, actor.id, suggestedPrompts(settings.brandTerms[0]).map((s) => ({ text: s.text, intent: s.intent, source: "SUGGESTED" as const })));
    refresh();
    return { ok: true, message: summary(r) };
  } catch (e) {
    return failure(e);
  }
}

// ───────────── OpenAI soru adayları (Faz 4 Adım 0) ─────────────

const genSchema = z.object({
  count: z.coerce.number({ error: "Sayı girin." }).int().min(5, "En az 5.").max(GEN_MAX_COUNT, `En fazla ${GEN_MAX_COUNT}.`),
  intents: z.array(z.enum(INTENTS)).min(1, "En az bir niyet seçin."),
  focus: z.string().trim().max(300, "En fazla 300 karakter.").default(""),
});

export async function generateDrafts(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("generate", 10);
    const p = genSchema.safeParse({ count: fd.get("count"), intents: fd.getAll("intents").map(String), focus: fd.get("focus") ?? "" });
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const r = await generatePromptDrafts(project.id, actor.id, p.data);
    await audit({ actorId: actor.id, action: "ai_prompt_drafts_generated", entityType: "ai_prompt_generation", entityId: r.generationId, summary: `${r.created} aday üretildi (${r.model}, ~${r.costUsd.toFixed(4)} USD)` });
    refresh();
    const parts = [`${r.created} aday üretildi`];
    if (r.duplicates) parts.push(`${r.duplicates} tanesi listede zaten var`);
    if (r.rejected) parts.push(`${r.rejected} kurala uymadığı için atıldı`);
    return { ok: true, message: `${parts.join(" · ")}. Tahmini maliyet ${r.costUsd.toLocaleString("tr-TR", { maximumFractionDigits: 4 })} USD.` };
  } catch (e) {
    if (e instanceof OpenAiNotConfigured || e instanceof OpenAiError) return { ok: false, message: e.message, values };
    return { ...failure(e), values };
  }
}

async function addDrafts(projectId: string, actorId: string, where: { id?: string }) {
  const drafts = await prisma.aiPromptDraft.findMany({ where: { projectId, accepted: false, dismissed: false, ...where }, orderBy: { createdAt: "asc" } });
  if (!drafts.length) throw new RuleError("Eklenecek aday yok.");
  const r = await insertPrompts(projectId, actorId, drafts.map((d) => ({ text: d.text, intent: d.intent, source: "AI_SUGGESTED" as const })));
  // Listeye giren ya da zaten listede olan adaylar kapanır; yer olmadığı için eklenemeyenler bekler.
  const have = new Set((await prisma.aiPrompt.findMany({ where: { projectId, normalized: { in: drafts.map((d) => d.normalized) } }, select: { normalized: true } })).map((p) => p.normalized));
  const done = drafts.filter((d) => have.has(d.normalized)).map((d) => d.id);
  if (done.length) await prisma.aiPromptDraft.updateMany({ where: { id: { in: done } }, data: { accepted: true } });
  return r;
}

export async function acceptDraft(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("prompt");
    const r = await addDrafts(project.id, actor.id, { id });
    refresh();
    if (r.added) return { ok: true, message: "Eklendi." };
    throw new RuleError(r.skipped ? "Bu soru zaten listede." : `En fazla ${PROMPT_ACTIVE_MAX} aktif soru olabilir.`);
  } catch (e) {
    return failure(e);
  }
}

export async function acceptAllDrafts(_: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("prompt-bulk", 30);
    const r = await addDrafts(project.id, actor.id, {});
    refresh();
    return { ok: true, message: summary(r) };
  } catch (e) {
    return failure(e);
  }
}

export async function dismissDraft(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { project } = await guard("prompt");
    const r = await prisma.aiPromptDraft.updateMany({ where: { id, projectId: project.id, accepted: false }, data: { dismissed: true } });
    if (!r.count) throw new RuleError("Aday bulunamadı.");
    refresh();
    return { ok: true, message: "Gizlendi." };
  } catch (e) {
    return failure(e);
  }
}

export async function dismissAllDrafts(_: ActionState): Promise<ActionState> {
  try {
    const { project } = await guard("prompt-bulk", 30);
    const r = await prisma.aiPromptDraft.updateMany({ where: { projectId: project.id, accepted: false, dismissed: false }, data: { dismissed: true } });
    refresh();
    return { ok: true, message: `${r.count} aday gizlendi.` };
  } catch (e) {
    return failure(e);
  }
}

export async function updatePrompt(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("prompt");
    const cur = await prisma.aiPrompt.findFirst({ where: { id, projectId: project.id } });
    if (!cur) throw new RuleError("Soru bulunamadı.");
    const p = promptSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const text = p.data.text.replace(/\s+/g, " ");
    const normalized = normalizePrompt(text);
    if (normalized !== cur.normalized && (await prisma.aiPrompt.findUnique({ where: { projectId_normalized: { projectId: project.id, normalized } } }))) {
      return { ok: false, errors: { text: "Bu soru zaten listede." }, values };
    }
    await prisma.aiPrompt.update({ where: { id }, data: { text, normalized, intent: p.data.intent, approach: p.data.approach ?? null, note: p.data.note || null } });
    await audit({ actorId: actor.id, action: "ai_prompt_updated", entityType: "ai_prompt", entityId: id, summary: "AI test sorusu düzenlendi", before: { text: cur.text }, after: { text } });
    refresh();
    return { ok: true, message: "Kaydedildi. Geçmiş yanıtlar sorulduğu andaki metinle saklanır." };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function setPromptActive(id: string, active: boolean, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("prompt", 300);
    const cur = await prisma.aiPrompt.findFirst({ where: { id, projectId: project.id } });
    if (!cur) throw new RuleError("Soru bulunamadı.");
    if (active && !cur.active && (await activeRoom(project.id)) <= 0) throw new RuleError(`En fazla ${PROMPT_ACTIVE_MAX} aktif soru olabilir.`);
    await prisma.aiPrompt.update({ where: { id }, data: { active } });
    await audit({ actorId: actor.id, action: active ? "ai_prompt_activated" : "ai_prompt_deactivated", entityType: "ai_prompt", entityId: id, summary: `AI sorusu ${active ? "aktif" : "pasif"}` });
    refresh();
    return { ok: true, message: active ? "Aktif." : "Pasif: geçmiş korunur." };
  } catch (e) {
    return failure(e);
  }
}

/** Yalnız hiç sorulmamış soru silinir; sorulmuşsa geçmiş korunur, pasife alınır. */
export async function deletePrompt(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("prompt", 200);
    const cur = await prisma.aiPrompt.findFirst({ where: { id, projectId: project.id }, include: { _count: { select: { answers: true } } } });
    if (!cur) throw new RuleError("Soru bulunamadı.");
    if (cur._count.answers > 0) throw new RuleError("Bu sorunun yanıt geçmişi var; silinmez. Pasife alın.");
    await prisma.aiPrompt.delete({ where: { id } });
    await audit({ actorId: actor.id, action: "ai_prompt_deleted", entityType: "ai_prompt", entityId: id, summary: "AI test sorusu silindi", before: { text: cur.text } });
    refresh();
    return { ok: true, message: "Silindi." };
  } catch (e) {
    return failure(e);
  }
}

export async function askNow(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { actor, project } = await guard("run", 20);
    const ids = [...new Set(fd.getAll("ids").map(String))].filter((s) => /^[0-9a-f-]{36}$/i.test(s));
    if (!ids.length) throw new RuleError("Sorulacak soruları seçin.");
    let run;
    try {
      run = await requestAiRunNow(project.id, ids, actor.id);
    } catch (e) {
      if (e instanceof RunRefused || e instanceof DataForSeoNotConfigured) throw new RuleError(e.message);
      throw e;
    }
    await audit({ actorId: actor.id, action: "ai_run_now", entityType: "ai_run", entityId: run.id, summary: `${ids.length} soru için AI testi (tahmini ${Number(run.estimatedUsd).toFixed(4)} USD)` });
    refresh();
    return { ok: true, message: `Test başladı: ${run.taskCount} soru × platform, tahmini ${Number(run.estimatedUsd).toFixed(4)} USD. Her yanıt 1–2 dakika sürebilir; Genel bakış sayfasını yenileyin.` };
  } catch (e) {
    return failure(e);
  }
}

export async function saveAiSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const o = formObject(fd);
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const value = {
      ...o,
      platforms: fd.getAll("platforms").map(String),
      brandTerms: (o.brandTerms ?? "")
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean),
      monthlyCapUsd: (o.monthlyCapUsd ?? "").replace(",", "."),
    };
    try {
      await putSetting(project.id, "ai", value, actor.id);
    } catch (e) {
      if (e instanceof z.ZodError) return { ok: false, message: "Alanları kontrol edin.", errors: fieldErrors(e), values: { ...o, platforms: value.platforms.join(",") } };
      throw e;
    }
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "ai", after: value });
    refresh();
    return { ok: true, message: "AI test ayarları kaydedildi. Sonraki testten itibaren geçerli." };
  } catch (e) {
    return { ...failure(e), values: o };
  }
}

// ───────────────────────────── Bing AI Performance içe aktarımı ─────────────────────────────

const dayInput = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .or(z.literal(""));

const importSchema = z.object({
  start: dayInput,
  end: dayInput,
  colDate: z.string().trim().max(80).optional(),
  colQuery: z.string().trim().max(80).optional(),
  colUrl: z.string().trim().max(80).optional(),
  colCitations: z.string().trim().max(80).optional(),
});

export async function importBingAi(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("import", 30);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new RuleError("Bir CSV dosyası seçin.");
    if (file.size > MAX_FILE_BYTES) throw new RuleError("Dosya 950 KB'tan büyük. Bing'de daha kısa bir tarih aralığı seçip ayrı dosyalar halinde yükleyin.");
    if (!/\.(csv|txt)$/i.test(file.name)) throw new RuleError("Yalnız .csv yüklenebilir. Bing'de dışa aktarırken CSV seçin (Excel dosyasını \"CSV UTF-8\" olarak kaydedebilirsiniz).");
    const p = importSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values, message: "Tarihleri kontrol edin." };
    const { start, end } = p.data;
    let period: { start: Date; end: Date } | null = null;
    if (start || end) {
      if (!start || !end) return { ok: false, errors: { [start ? "end" : "start"]: "Dönemin iki ucunu da girin." }, values };
      period = { start: new Date(`${start}T00:00:00Z`), end: new Date(`${end}T00:00:00Z`) };
      if (period.end < period.start) return { ok: false, errors: { end: "Bitiş başlangıçtan önce olamaz." }, values };
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(await file.arrayBuffer());
    const r = await importCitations(project.id, {
      fileName: file.name,
      text,
      period,
      overrides: { date: p.data.colDate || undefined, query: p.data.colQuery || undefined, url: p.data.colUrl || undefined, citations: p.data.colCitations || undefined },
      actorId: actor.id,
    });
    if (!r.ok) return { ok: false, values, message: `${r.message}${r.columns.length ? ` Dosyadaki sütunlar: ${r.columns.slice(0, 20).join(", ")}.` : ""}` };
    await audit({ actorId: actor.id, action: "ai_citation_import", entityType: "ai_citation_import", entityId: r.importId, summary: `Bing AI Performance (${VIEW_LABEL[r.view]}): ${r.added} yeni, ${r.updated} güncellendi, ${r.duplicates} tekrar, ${r.invalid} geçersiz` });
    refresh();
    const bad = r.invalidSample.length ? ` Geçersiz satırlar: ${r.invalidSample.slice(0, 5).map((e) => `${e.line}. satır ${e.message}`).join(" · ")}${r.invalid > 5 ? " …" : ""}` : "";
    return { ok: true, message: `${VIEW_LABEL[r.view]} içe aktarıldı: ${r.added} yeni, ${r.updated} güncellendi, ${r.duplicates} tekrar (atlandı), ${r.invalid} geçersiz.${bad}` };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function deleteBingAiImport(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("import", 30);
    if (!(await deleteImport(project.id, id))) throw new RuleError("İçe aktarım bulunamadı.");
    await audit({ actorId: actor.id, action: "ai_citation_import_deleted", entityType: "ai_citation_import", entityId: id, summary: "Bing AI Performance içe aktarımı silindi" });
    refresh();
    return { ok: true, message: "Silindi." };
  } catch (e) {
    return failure(e);
  }
}

// ---- LLM Mentions pilotu (Faz 4 Adım 3) ----

/** Ücretsiz kapsam kontrolü: ölçüm konumu/dili için Google AI Overview verisi var mı. */
export async function checkMentionsCoverage(_: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("mentions-coverage", 20);
    const c = await checkCoverage(project.id);
    await audit({ actorId: actor.id, action: "mentions_coverage_checked", entityType: "project", entityId: project.id, summary: c.supported ? `Destekleniyor (${c.responsesCount ?? "?"} yanıt)` : "Desteklenmiyor" });
    if (c.supported) {
      const count = c.responsesCount != null ? `${c.responsesCount.toLocaleString("tr-TR")} yanıt` : "yanıt sayısı bildirilmedi";
      return { ok: true, message: `${c.locationName ?? c.locationCode} · ${c.languageCode}: Google AI Overview verisi var (${count}; platformlar: ${c.platforms.join(", ")}). Pilot çalıştırılabilir. Bu kontrol ücretsizdir.` };
    }
    return { ok: false, message: c.locationName ? `${c.locationName} için "${c.languageCode}" dilinde Google AI Overview verisi yok (diller: ${c.languages.join(", ") || "—"}). Pilot çalıştırmanın anlamı yok.` : `LLM Mentions konum listesinde ${c.locationCode} kodlu konum yok.` };
  } catch (e) {
    if (e instanceof DataForSeoNotConfigured || e instanceof DataForSeoError) return { ok: false, message: e.message };
    return failure(e);
  }
}

const pilotSchema = z.object({
  keywords: z.array(z.string().trim().min(2).max(250)).min(1, "En az bir kelime seçin.").max(PILOT_MAX_KEYWORDS, `En fazla ${PILOT_MAX_KEYWORDS} kelime.`),
  brand: z.string().trim().min(2, "Marka adı en az 2 karakter.").max(60),
  includeDomain: z.boolean(),
  confirm: z.literal(true, { error: "Tahmini maliyeti onaylayın." }),
});

/** Onaylanan tek seferlik pilotu kuyruğa alır (ücretli). */
export async function startMentionsPilot(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("mentions-pilot", 5);
    const extra = String(fd.get("extra") ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const p = pilotSchema.safeParse({
      keywords: [...fd.getAll("keywords").map(String), ...extra],
      brand: fd.get("brand") ?? "",
      includeDomain: fd.get("includeDomain") === "on",
      confirm: fd.get("confirm") === "on",
    });
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const r = await requestPilot(project.id, actor.id, p.data);
    await audit({ actorId: actor.id, action: "mentions_pilot_requested", entityType: "llm_mention_pilot", entityId: r.pilot.id, summary: `${r.queries} sorgu, tahmini en fazla ${r.estimatedUsd.toFixed(2)} USD` });
    refresh();
    return { ok: true, message: `Pilot sıraya alındı: ${r.queries} sorgu, tahmini en fazla ${r.estimatedUsd.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} USD. Bir iki dakika içinde sonuçlar bu sayfada görünür.` };
  } catch (e) {
    if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused || e instanceof DataForSeoError) return { ok: false, message: e.message, values };
    return { ...failure(e), values };
  }
}

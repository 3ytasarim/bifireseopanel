"use server";

import { revalidatePath } from "next/cache";
import { failure, fieldErrors, formObject, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { keywordError, normalizeKeyword, parseBulkKeywords } from "@/lib/serp/core";
import { assertActiveCapacity, insertKeywords, resolveGroup, resolveTargetPage, weeklyCostFor } from "@/lib/services/keywords";
import { DataForSeoNotConfigured, RunRefused, requestLiveMeasure } from "@/lib/services/serp";
import { z } from "@/lib/zod";
import { enqueue } from "@/lib/jobs/queue";

const usd = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} USD`;

function refresh() {
  revalidatePath("/anahtar-kelimeler");
  revalidatePath("/anahtar-kelimeler/kelimeler");
}

async function guard(bucket: string, limit = 60) {
  const actor = await assertAdmin();
  const rl = await rateLimit(`${bucket}:${actor.id}`, limit, 3600);
  if (!rl.ok) throw new RuleError("Çok sık işlem yapıldı. Biraz sonra tekrar deneyin.");
  return { actor, project: await getProject() };
}

const addSchema = z.object({
  text: z.string().trim().min(1, "Kelime girin.").max(120),
  group: z.string().trim().max(40).optional(),
  target: z.string().trim().max(500).optional(),
});

export async function addKeyword(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("kw-add");
    const p = addSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const normalized = normalizeKeyword(p.data.text);
    const err = keywordError(normalized);
    if (err) return { ok: false, errors: { text: err }, values };
    const dup = await prisma.keyword.findUnique({ where: { projectId_normalized: { projectId: project.id, normalized } }, select: { active: true } });
    if (dup) return { ok: false, errors: { text: dup.active ? "Bu kelime zaten listede." : "Bu kelime listede ama pasif. Listeden aktif yapın." }, values };
    await assertActiveCapacity(project.id, 1);
    let targetPageId: string | null;
    try {
      targetPageId = await resolveTargetPage(project.id, p.data.target);
    } catch (e) {
      if (e instanceof RuleError) return { ok: false, errors: { target: e.message }, values };
      throw e;
    }
    const groupId = await resolveGroup(project.id, p.data.group);
    const kw = await prisma.keyword.create({
      data: { projectId: project.id, text: p.data.text.replace(/\s+/g, " "), normalized, groupId, targetPageId, source: "MANUAL", createdById: actor.id },
    });
    await audit({ actorId: actor.id, action: "keyword_added", entityType: "keyword", entityId: kw.id, summary: `Kelime eklendi: ${kw.text}` });
    refresh();
    const weekly = await weeklyCostFor(project.id, 1);
    return { ok: true, message: `"${kw.text}" eklendi. Bir sonraki pazar ölçümünde ölçülür (haftalık maliyete etkisi ≈ ${usd(weekly)}).` };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function bulkAddKeywords(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("kw-bulk", 20);
    const text = String(fd.get("lines") ?? "");
    if (text.length > 60_000) return { ok: false, errors: { lines: "Metin çok uzun." }, values };
    const parsed = parseBulkKeywords(text);
    if (parsed.tooMany) return { ok: false, errors: { lines: "Tek seferde en fazla 500 satır eklenebilir." }, values };
    if (!parsed.valid.length) return { ok: false, errors: { lines: parsed.invalid.length ? `Geçerli kelime yok (${parsed.invalid.length} geçersiz satır).` : "En az bir kelime girin." }, values };
    const existing = await prisma.keyword.count({ where: { projectId: project.id, normalized: { in: parsed.valid.map((v) => v.normalized) } } });
    await assertActiveCapacity(project.id, parsed.valid.length - existing);
    const groupId = await resolveGroup(project.id, String(fd.get("group") ?? ""));
    const r = await insertKeywords(project.id, parsed.valid, { groupId, source: "BULK", createdById: actor.id });
    await audit({ actorId: actor.id, action: "keyword_bulk_added", entityType: "keyword", summary: `Toplu ekleme: ${r.added} yeni, ${r.existed} zaten vardı, ${parsed.invalid.length} geçersiz` });
    refresh();
    const weekly = await weeklyCostFor(project.id, r.added);
    const parts = [`${r.added} kelime eklendi`];
    if (r.existed) parts.push(`${r.existed} zaten listedeydi`);
    if (parsed.duplicatesInInput) parts.push(`${parsed.duplicatesInInput} tekrar atlandı`);
    if (parsed.invalid.length) parts.push(`${parsed.invalid.length} geçersiz satır atlandı (${parsed.invalid.slice(0, 3).map((i) => `"${i.line}"`).join(", ")}${parsed.invalid.length > 3 ? "…" : ""})`);
    return { ok: true, message: `${parts.join(", ")}.${r.added ? ` Haftalık maliyete etkisi ≈ ${usd(weekly)}.` : ""}` };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function addFromGsc(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { actor, project } = await guard("kw-gsc", 20);
    const picked = fd.getAll("q").map(String).slice(0, 100);
    const parsed = parseBulkKeywords(picked.join("\n"));
    if (!parsed.valid.length) throw new RuleError("Listeden en az bir sorgu seçin.");
    const existing = await prisma.keyword.count({ where: { projectId: project.id, normalized: { in: parsed.valid.map((v) => v.normalized) } } });
    await assertActiveCapacity(project.id, parsed.valid.length - existing);
    const groupId = await resolveGroup(project.id, String(fd.get("group") ?? ""));
    const r = await insertKeywords(project.id, parsed.valid, { groupId, source: "GSC", createdById: actor.id });
    await audit({ actorId: actor.id, action: "keyword_gsc_added", entityType: "keyword", summary: `Search Console'dan ${r.added} kelime eklendi` });
    refresh();
    return { ok: true, message: `${r.added} sorgu takibe alındı.` };
  } catch (e) {
    return failure(e);
  }
}

const editSchema = z.object({
  group: z.string().trim().max(40).optional(),
  target: z.string().trim().max(500).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function updateKeyword(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("kw-edit");
    const kw = await prisma.keyword.findFirst({ where: { id, projectId: project.id } });
    if (!kw) throw new RuleError("Kelime bulunamadı.");
    const p = editSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    let targetPageId: string | null;
    try {
      targetPageId = await resolveTargetPage(project.id, p.data.target);
    } catch (e) {
      if (e instanceof RuleError) return { ok: false, errors: { target: e.message }, values };
      throw e;
    }
    const groupId = await resolveGroup(project.id, p.data.group);
    await prisma.keyword.update({ where: { id }, data: { groupId, targetPageId, note: p.data.note || null } });
    await audit({ actorId: actor.id, action: "keyword_updated", entityType: "keyword", entityId: id, summary: `Kelime düzenlendi: ${kw.text}` });
    refresh();
    revalidatePath(`/anahtar-kelimeler/${id}`);
    return { ok: true, message: "Kaydedildi." };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function setKeywordActive(id: string, active: boolean, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("kw-toggle", 200);
    const kw = await prisma.keyword.findFirst({ where: { id, projectId: project.id } });
    if (!kw) throw new RuleError("Kelime bulunamadı.");
    if (active && !kw.active) await assertActiveCapacity(project.id, 1);
    await prisma.keyword.update({ where: { id }, data: { active } });
    await audit({ actorId: actor.id, action: active ? "keyword_activated" : "keyword_deactivated", entityType: "keyword", entityId: id, summary: `${kw.text} ${active ? "aktif" : "pasif"} yapıldı` });
    refresh();
    return { ok: true, message: active ? "Aktif: bir sonraki ölçümde ölçülür." : "Pasif: geçmiş korunur, ölçülmez." };
  } catch (e) {
    return failure(e);
  }
}

/** Yalnız hiç ölçülmemiş kelime silinir (yazım hatası). Ölçülmüş kelimenin geçmişi korunur: pasife alınır. */
export async function deleteKeyword(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("kw-delete", 100);
    const kw = await prisma.keyword.findFirst({ where: { id, projectId: project.id }, include: { _count: { select: { serpTasks: true } } } });
    if (!kw) throw new RuleError("Kelime bulunamadı.");
    if (kw._count.serpTasks > 0) throw new RuleError("Bu kelime ölçülmüş; geçmişi korumak için silinmez. Pasife alın.");
    await prisma.keyword.delete({ where: { id } });
    await audit({ actorId: actor.id, action: "keyword_deleted", entityType: "keyword", entityId: id, summary: `Kelime silindi: ${kw.text}` });
    refresh();
    return { ok: true, message: "Silindi." };
  } catch (e) {
    return failure(e);
  }
}

/** "Şimdi ölç": seçili kelimeler canlı kuyrukta ölçülür (ücretli; onay ekranında tahmini maliyet gösterilir). */
export async function measureNow(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { actor, project } = await guard("kw-measure", 20);
    const ids = [...new Set(fd.getAll("ids").map(String))].filter((s) => /^[0-9a-f-]{36}$/i.test(s));
    if (!ids.length) throw new RuleError("Ölçülecek kelimeleri seçin.");
    let run;
    try {
      run = await requestLiveMeasure(project.id, ids, actor.id);
    } catch (e) {
      if (e instanceof RunRefused || e instanceof DataForSeoNotConfigured) throw new RuleError(e.message);
      throw e;
    }
    await audit({ actorId: actor.id, action: "serp_measure_now", entityType: "serp_run", entityId: run.id, summary: `${ids.length} kelime için canlı ölçüm (tahmini ${Number(run.estimatedUsd).toFixed(4)} USD)` });
    refresh();
    return { ok: true, message: `Ölçüm başladı: ${run.taskCount} sorgu, tahmini ${usd(Number(run.estimatedUsd))}. Birkaç dakika içinde tabloya düşer; sayfayı yenileyin.` };
  } catch (e) {
    return failure(e);
  }
}

/** Bing senkronunu hemen kuyruğa alır (ücretsiz). */
export async function bingSyncNow(_: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("bing-sync", 12);
    const row = await prisma.integration.findUnique({ where: { projectId_kind: { projectId: project.id, kind: "BING" } }, select: { status: true } });
    if (!row || row.status === "NOT_CONFIGURED") throw new RuleError("Önce Ayarlar › Entegrasyonlar'dan Bing API anahtarını girin.");
    const pending = await prisma.job.findFirst({ where: { projectId: project.id, type: "bing.sync", status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
    if (pending) return { ok: true, message: "Bing senkronu zaten sırada veya çalışıyor." };
    await enqueue({ type: "bing.sync", projectId: project.id, createdById: actor.id, maxAttempts: 1 });
    await audit({ actorId: actor.id, action: "job_run_manual", entityType: "job", entityId: "bing.sync", summary: "Bing senkronu elle başlatıldı" });
    revalidatePath("/anahtar-kelimeler/bing");
    return { ok: true, message: "Sıraya alındı. Bir dakika içinde biter; sayfayı yenileyin." };
  } catch (e) {
    return failure(e);
  }
}

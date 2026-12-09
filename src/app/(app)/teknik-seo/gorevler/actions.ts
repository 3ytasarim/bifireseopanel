"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { failure, fieldErrors, formObject, type ActionState } from "@/lib/action";
import { audit, diff } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeDomain } from "@/lib/serp/core";
import { changeTask, createTask, createTaskFromAlert, createTaskFromIssue, DuplicateTask } from "@/lib/services/tasks";
import { normalizeUrl } from "@/lib/site/url";
import { parseUrlList, type TaskAction } from "@/lib/tasks/core";
import { z } from "@/lib/zod";

const UUID = /^[0-9a-f-]{36}$/i;

function refresh(id?: string) {
  revalidatePath("/teknik-seo");
  revalidatePath("/teknik-seo/gorevler");
  if (id) revalidatePath(`/teknik-seo/gorevler/${id}`);
}

async function guard(bucket: string, limit = 120) {
  const actor = await assertAdmin();
  const rl = await rateLimit(`${bucket}:${actor.id}`, limit, 3600);
  if (!rl.ok) throw new RuleError("Çok sık işlem yapıldı. Biraz sonra tekrar deneyin.");
  return { actor, project: await getProject() };
}

/** Tarama sorunundan tek tıkla görev; açık görev varsa ona gider. */
export async function openTaskFromIssue(issueId: string): Promise<ActionState> {
  let target: string;
  try {
    const { actor, project } = await guard("task-new");
    if (!UUID.test(issueId)) throw new RuleError("Sorun bulunamadı.");
    try {
      target = (await createTaskFromIssue(project.id, actor.id, issueId)).id;
    } catch (e) {
      if (e instanceof DuplicateTask) target = e.taskId;
      else throw e;
    }
    refresh();
  } catch (e) {
    return failure(e);
  }
  redirect(`/teknik-seo/gorevler/${target}`);
}

export async function openTaskFromAlert(alertId: string): Promise<ActionState> {
  let target: string;
  try {
    const { actor, project } = await guard("task-new");
    if (!UUID.test(alertId)) throw new RuleError("Uyarı bulunamadı.");
    try {
      target = (await createTaskFromAlert(project.id, actor.id, alertId)).id;
    } catch (e) {
      if (e instanceof DuplicateTask) target = e.taskId;
      else throw e;
    }
    refresh();
  } catch (e) {
    return failure(e);
  }
  redirect(`/teknik-seo/gorevler/${target}`);
}

const fieldsSchema = z.object({
  title: z.string().trim().min(3, "Başlık en az 3 karakter.").max(200),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]),
  assigneeId: z.union([z.literal(""), z.string().regex(UUID)]).optional(),
  dueDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih geçersiz.")]).optional(),
  urls: z.string().max(10_000).optional(),
});

/** Adresleri site alan adına göre doğrular; yollar site adresine tamamlanır. Envanterdeki ilk adres bağlı sayfa olur. */
async function resolveUrls(projectId: string, siteUrl: string, raw: string | undefined) {
  const { urls, tooMany } = parseUrlList(raw ?? "");
  if (tooMany) throw new FieldError("urls", "En fazla 20 adres.");
  const host = normalizeDomain(siteUrl);
  const out: string[] = [];
  for (const u of urls) {
    const abs = normalizeUrl(u, siteUrl);
    if (!abs || normalizeDomain(abs) !== host) throw new FieldError("urls", `"${u.slice(0, 80)}" Bifire sitesinden bir adres değil.`);
    if (!out.includes(abs)) out.push(abs);
  }
  const page = out.length ? await prisma.page.findFirst({ where: { projectId, url: { in: out } }, select: { id: true } }) : null;
  return { urls: out, pageId: page?.id ?? null };
}

class FieldError extends Error {
  constructor(
    public field: string,
    message: string,
  ) {
    super(message);
  }
}

async function assertAssignee(id: string | null) {
  if (!id) return null;
  const u = await prisma.user.findFirst({ where: { id, status: "ACTIVE" }, select: { id: true } });
  if (!u) throw new FieldError("assigneeId", "Kullanıcı bulunamadı.");
  return u.id;
}

/** Elle / kelimeden / rapordan görev. Kaynak ve kelime gizli alanlarla gelir. */
export async function createTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  let id: string;
  try {
    const { actor, project } = await guard("task-new");
    const p = fieldsSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const source = values.source === "KEYWORD" ? "KEYWORD" : values.source === "REPORT" ? "REPORT" : "MANUAL";
    let keywordId: string | null = null;
    if (source === "KEYWORD") {
      const kw = UUID.test(values.keywordId ?? "") ? await prisma.keyword.findFirst({ where: { id: values.keywordId, projectId: project.id }, select: { id: true } }) : null;
      if (!kw) throw new RuleError("Kelime bulunamadı.");
      keywordId = kw.id;
    }
    let resolved;
    try {
      resolved = await resolveUrls(project.id, project.siteUrl, p.data.urls);
      await assertAssignee(p.data.assigneeId || null);
    } catch (e) {
      if (e instanceof FieldError) return { ok: false, errors: { [e.field]: e.message }, values };
      throw e;
    }
    const task = await createTask(project.id, actor.id, {
      title: p.data.title,
      description: p.data.description || null,
      source,
      priority: p.data.priority,
      keywordId,
      pageId: resolved.pageId,
      urls: resolved.urls,
      assigneeId: p.data.assigneeId || null,
      dueDate: p.data.dueDate ? new Date(`${p.data.dueDate}T00:00:00.000Z`) : null,
    });
    id = task.id;
    refresh();
  } catch (e) {
    return { ...failure(e), values };
  }
  redirect(`/teknik-seo/gorevler/${id}`);
}

export async function updateTask(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("task-edit");
    const task = await prisma.task.findFirst({ where: { id, projectId: project.id } });
    if (!task) throw new RuleError("Görev bulunamadı.");
    const p = fieldsSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    let resolved;
    try {
      // Tarama sorunu / uyarı görevinde adres kaynağa bağlıdır, değiştirilmez.
      resolved = task.issueId || task.alertId ? { urls: task.urls, pageId: task.pageId } : await resolveUrls(project.id, project.siteUrl, p.data.urls);
      await assertAssignee(p.data.assigneeId || null);
    } catch (e) {
      if (e instanceof FieldError) return { ok: false, errors: { [e.field]: e.message }, values };
      throw e;
    }
    const next = {
      title: p.data.title,
      description: p.data.description || null,
      priority: p.data.priority,
      assigneeId: p.data.assigneeId || null,
      dueDate: p.data.dueDate ? new Date(`${p.data.dueDate}T00:00:00.000Z`) : null,
      urls: resolved.urls,
      pageId: resolved.pageId,
    };
    const d = diff(task as unknown as Record<string, unknown>, next);
    if (!d.changed.length) return { ok: true, message: "Değişiklik yok." };
    await prisma.task.update({ where: { id }, data: next });
    await audit({ actorId: actor.id, action: "task_updated", entityType: "task", entityId: id, summary: `Görev düzenlendi: ${next.title}`, before: d.before, after: d.after });
    refresh(id);
    return { ok: true, message: "Kaydedildi." };
  } catch (e) {
    return { ...failure(e), values };
  }
}

const ACTIONS: TaskAction[] = ["apply", "verify", "recheck", "dismiss", "reopen", "unapply"];
const DONE_TEXT: Record<string, string> = { OPEN: "Görev açık.", APPLIED: "Uygulandı olarak işaretlendi.", VERIFIED: "Görev doğrulandı.", DISMISSED: "Görevden vazgeçildi." };

export async function taskAction(id: string, action: TaskAction, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { actor, project } = await guard(action === "recheck" || action === "apply" ? "task-check" : "task-status", action === "recheck" || action === "apply" ? 30 : 120);
    if (!ACTIONS.includes(action) || !UUID.test(id)) throw new RuleError("Geçersiz işlem.");
    const reason = String(fd.get("reason") ?? "").trim();
    if (action === "dismiss" && reason.length < 3) return { ok: false, errors: { reason: "Neden vazgeçildiğini kısaca yazın." } };
    const note = String(fd.get("note") ?? "").trim().slice(0, 500) || null;
    const r = await changeTask(project.id, id, action, actor.id, { reason, note });
    refresh(id);
    return { ok: r.status !== "APPLIED" || action !== "recheck", message: [DONE_TEXT[r.status], r.note].filter(Boolean).join(" ") };
  } catch (e) {
    return failure(e);
  }
}

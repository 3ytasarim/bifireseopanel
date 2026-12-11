import type { Prisma, Task, TaskPriority, TaskSource, TaskStatus } from "@prisma/client";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { fetchOne } from "@/lib/services/crawl";
import { evaluateIssues, ISSUE_RULES, type MeasuredPage } from "@/lib/site/issues";
import { pathOf } from "@/lib/site/url";
import { ACTION_TARGET, allowedActions, isLocalIssue, issueStillPresent, priorityForSeverity, rankChangeSince, verifyMode, type TaskAction, type VerifyMode } from "@/lib/tasks/core";

/**
 * Görev döngüsü (panel + worker ortak; next/* yok).
 * Her durum değişikliği TaskEvent'e ve denetim kaydına yazılır. Sistem değişikliklerinde actorId boştur.
 */

const ACTIVE: TaskStatus[] = ["OPEN", "APPLIED"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type NewTask = {
  title: string;
  description?: string | null;
  source: TaskSource;
  priority: TaskPriority;
  issueId?: string | null;
  alertId?: string | null;
  keywordId?: string | null;
  pageId?: string | null;
  urls?: string[];
  assigneeId?: string | null;
  dueDate?: Date | null;
};

export async function createTask(projectId: string, actorId: string | null, input: NewTask) {
  const task = await prisma.$transaction(async (tx) => {
    const t = await tx.task.create({
      data: {
        projectId,
        title: input.title.slice(0, 200),
        description: input.description?.slice(0, 4000) || null,
        source: input.source,
        priority: input.priority,
        issueId: input.issueId ?? null,
        alertId: input.alertId ?? null,
        keywordId: input.keywordId ?? null,
        pageId: input.pageId ?? null,
        urls: input.urls ?? [],
        assigneeId: input.assigneeId ?? null,
        dueDate: input.dueDate ?? null,
        createdById: actorId,
      },
    });
    await tx.taskEvent.create({ data: { taskId: t.id, fromStatus: null, toStatus: "OPEN", note: "Görev açıldı.", actorId } });
    await audit({ actorId, action: "task_created", entityType: "task", entityId: t.id, summary: `Görev açıldı: ${t.title}` }, tx);
    return t;
  });
  return task;
}

/** Aynı kaynak için açık görev varsa onu döndürür (tekrar açılmaz). */
async function activeTaskFor(where: Prisma.TaskWhereInput) {
  return prisma.task.findFirst({ where: { ...where, status: { in: ACTIVE } }, select: { id: true } });
}

export class DuplicateTask extends RuleError {
  constructor(public taskId: string) {
    super("Bu kaynak için zaten açık bir görev var.");
  }
}

export async function createTaskFromIssue(projectId: string, actorId: string, issueId: string) {
  const issue = await prisma.crawlIssue.findFirst({ where: { id: issueId, projectId } });
  if (!issue) throw new RuleError("Sorun bulunamadı.");
  const dup = await activeTaskFor({ issueId });
  if (dup) throw new DuplicateTask(dup.id);
  const rule = ISSUE_RULES[issue.type];
  const page = await prisma.page.findFirst({ where: { projectId, url: issue.url }, select: { id: true } });
  return createTask(projectId, actorId, {
    title: `${rule?.label ?? issue.type}: ${pathOf(issue.url)}`,
    description: rule?.help ?? null,
    source: "CRAWL_ISSUE",
    priority: priorityForSeverity(issue.severity),
    issueId: issue.id,
    pageId: page?.id ?? null,
    urls: [issue.url],
  });
}

export async function createTaskFromAlert(projectId: string, actorId: string, alertId: string) {
  const alert = await prisma.alert.findFirst({ where: { id: alertId, projectId } });
  if (!alert) throw new RuleError("Uyarı bulunamadı.");
  const dup = await activeTaskFor({ alertId });
  if (dup) throw new DuplicateTask(dup.id);
  // Uyarının konusu bir yol ise (ör. "/urunler") bağlı sayfa bulunur.
  const page = alert.key.startsWith("/") ? await prisma.page.findFirst({ where: { projectId, path: alert.key }, select: { id: true, url: true } }) : null;
  return createTask(projectId, actorId, {
    title: alert.title,
    description: "Günlük kritik kontrolden açıldı. Uyarı kapanınca görev kendiliğinden doğrulanır.",
    source: "ALERT",
    priority: priorityForSeverity(alert.severity),
    alertId: alert.id,
    pageId: page?.id ?? null,
    urls: page ? [page.url] : [],
  });
}

type TaskWithLinks = Task & { issue: { id: string; type: string; url: string; detail: Prisma.JsonValue; resolvedAt: Date | null } | null; alert: { id: string; resolvedAt: Date | null } | null };

export function modeOf(t: { issueId: string | null; alertId: string | null; issue?: { type: string } | null }): VerifyMode {
  return verifyMode({ issueId: t.issueId, issueType: t.issue?.type ?? null, alertId: t.alertId });
}

/** Durum geçişi (tek yer): alanları günceller, olay ve denetim kaydı yazar. */
async function moveTo(task: Pick<Task, "id" | "status" | "title">, to: TaskStatus, opts: { actorId: string | null; note?: string | null; reason?: string | null }) {
  const now = new Date();
  const data: Prisma.TaskUpdateInput = { status: to };
  if (to === "APPLIED") data.appliedAt = now;
  if (to === "VERIFIED") data.verifiedAt = now;
  if (to === "DISMISSED") Object.assign(data, { dismissedAt: now, dismissReason: opts.reason ?? null });
  if (to === "OPEN") Object.assign(data, { verifiedAt: null, dismissedAt: null, dismissReason: null, ...(task.status === "APPLIED" ? { appliedAt: null } : {}) });
  const note = opts.reason ? `Gerekçe: ${opts.reason}` : (opts.note ?? null);
  await prisma.$transaction(async (tx) => {
    // Eşzamanlı ikinci tıklama: durum değişmişse yazma.
    const r = await tx.task.updateMany({ where: { id: task.id, status: task.status }, data: data as Prisma.TaskUpdateManyMutationInput });
    if (!r.count) throw new RuleError("Görev bu arada değişti. Sayfayı yenileyin.");
    await tx.taskEvent.create({ data: { taskId: task.id, fromStatus: task.status, toStatus: to, note, actorId: opts.actorId } });
    await audit({ actorId: opts.actorId, action: "task_status", entityType: "task", entityId: task.id, summary: `${task.title}: ${task.status} → ${to}${note ? ` (${note})` : ""}`.slice(0, 500) }, tx);
  });
}

async function loadTask(projectId: string, taskId: string): Promise<TaskWithLinks> {
  const t = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    include: { issue: { select: { id: true, type: true, url: true, detail: true, resolvedAt: true } }, alert: { select: { id: true, resolvedAt: true } } },
  });
  if (!t) throw new RuleError("Görev bulunamadı.");
  return t;
}

export type ChangeResult = { status: TaskStatus; note: string | null };

/** Kullanıcı işlemi. "Uygulandı"da tarama sorunu hemen yeniden ölçülür. */
export async function changeTask(projectId: string, taskId: string, action: TaskAction, actorId: string, opts: { reason?: string | null; note?: string | null } = {}): Promise<ChangeResult> {
  const task = await loadTask(projectId, taskId);
  const mode = modeOf(task);
  if (!allowedActions(task.status, mode).includes(action)) throw new RuleError("Bu görevde bu işlem yapılamaz.");
  if (action === "dismiss" && !opts.reason?.trim()) throw new RuleError("Vazgeçme gerekçesi yazın.");

  if (action === "recheck") return recheck(task, actorId);

  const to = ACTION_TARGET[action]!;
  await moveTo(task, to, { actorId, note: opts.note, reason: action === "dismiss" ? opts.reason!.trim().slice(0, 500) : null });
  if (action !== "apply") return { status: to, note: null };

  // Uygulandı: kanıt hemen varsa doğrula.
  const applied = { ...task, status: "APPLIED" as const };
  if (mode === "recrawl") return recheck(applied, null);
  if (mode === "full_crawl" && task.issue?.resolvedAt) {
    await moveTo(applied, "VERIFIED", { actorId: null, note: "Sorun son taramada zaten kapanmış." });
    return { status: "VERIFIED", note: "Sorun son taramada zaten kapanmış." };
  }
  if (mode === "daily_check" && task.alert?.resolvedAt) {
    await moveTo(applied, "VERIFIED", { actorId: null, note: "Uyarı günlük kontrolde zaten kapanmış." });
    return { status: "VERIFIED", note: "Uyarı günlük kontrolde zaten kapanmış." };
  }
  return { status: "APPLIED", note: null };
}

/** Tarama sorunu görevini yalnız bağlı adresi (ve kırık bağlantı hedeflerini) ölçerek doğrular. Ücretsizdir. */
async function recheck(task: TaskWithLinks, actorId: string | null): Promise<ChangeResult> {
  if (!task.issue) throw new RuleError("Görevin bağlı tarama sorunu yok.");
  const r = await recheckIssue(task.projectId, task.issue);
  const now = new Date();
  await prisma.task.update({ where: { id: task.id }, data: { lastCheckAt: now, lastCheckNote: r.note } });
  if (r.gone) {
    await prisma.crawlIssue.updateMany({ where: { id: task.issue.id, resolvedAt: null }, data: { resolvedAt: now } });
    await moveTo(task, "VERIFIED", { actorId: null, note: r.note });
    return { status: "VERIFIED", note: r.note };
  }
  await prisma.taskEvent.create({ data: { taskId: task.id, fromStatus: task.status, toStatus: task.status, note: r.note, actorId } });
  return { status: task.status, note: r.note };
}

const STATUS_TYPES = new Set(["http_5xx", "http_4xx", "redirected", "redirect_chain"]);

/**
 * Tek sorunu yeniden ölçer. Sonuç kesin değilse (sayfa açılmıyor, artık yönlendiriyor) "gone" false döner:
 * içerik sorunu, sayfa hata verdiği için görünmüyorsa düzeldi sayılmaz.
 */
export async function recheckIssue(projectId: string, issue: { type: string; url: string; detail: Prisma.JsonValue }, fetchImpl: typeof fetch = fetch): Promise<{ gone: boolean; note: string }> {
  if (!isLocalIssue(issue.type)) return { gone: false, note: "Bu sorun türü yalnız haftalık tam taramada doğrulanır." };
  const page = await fetchOne(issue.url, fetchImpl);
  const measured = new Map<string, MeasuredPage>([[issue.url, page]]);
  if (issue.type === "broken_links") {
    const d = (issue.detail && typeof issue.detail === "object" && !Array.isArray(issue.detail) ? issue.detail : {}) as Record<string, unknown>;
    const old = Array.isArray(d.targets) ? d.targets.map(String) : [];
    // Sayfada hâlâ duran eski kırık hedefler yeniden ölçülür (en fazla 10).
    for (const t of old.filter((t) => page.links.includes(t)).slice(0, 10)) {
      await sleep(300);
      measured.set(t, await fetchOne(t, fetchImpl));
    }
  }
  const inv = await prisma.page.findMany({ where: { projectId, status: "PUBLISHED", url: { in: [...measured.keys()] } }, select: { url: true, type: true } });
  const found = evaluateIssues(measured, new Map(inv.map((p) => [p.url, p.type]))).filter((f) => f.url === issue.url && isLocalIssue(f.type));
  const label = ISSUE_RULES[issue.type]?.label ?? issue.type;
  const at = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date());

  if (issueStillPresent(found, issue.type, issue.url)) return { gone: false, note: `${at} yeniden ölçüldü: "${label}" hâlâ var.` };
  if (!STATUS_TYPES.has(issue.type)) {
    if (page.statusCode === 0 || page.statusCode >= 400) return { gone: false, note: `${at} yeniden ölçüldü: ${page.statusCode ? `sayfa HTTP ${page.statusCode} verdi` : `sayfa açılmadı (${page.error ?? "bağlantı hatası"})`}, sonuç belirsiz.` };
    if (page.redirects.length) return { gone: false, note: `${at} yeniden ölçüldü: sayfa artık yönlendiriyor, sonuç belirsiz.` };
  }
  return { gone: true, note: `${at} yeniden ölçüldü: "${label}" artık yok.` };
}

/**
 * Tarama ve günlük kontrolden sonra çalışır (worker):
 * kaynağı kapanmış açık/uygulandı görevler doğrulanır; doğrulanmış ama sorunu yeniden açılan görevler tekrar açılır.
 */
export async function verifyTasksFromSources(projectId: string, source: "crawl" | "checks") {
  let verified = 0;
  let reopened = 0;
  if (source === "crawl") {
    const done = await prisma.task.findMany({ where: { projectId, status: { in: ACTIVE }, issue: { resolvedAt: { not: null } } }, select: { id: true, status: true, title: true } });
    for (const t of done) {
      await moveTo(t, "VERIFIED", { actorId: null, note: t.status === "OPEN" ? "Tarama: sorun artık görülmüyor (Uygulandı işaretlenmeden düzelmiş)." : "Tarama: sorun artık görülmüyor." }).catch(() => undefined);
      verified++;
    }
    const back = await prisma.task.findMany({ where: { projectId, status: "VERIFIED", issue: { resolvedAt: null } }, select: { id: true, status: true, title: true, verifiedAt: true, issue: { select: { lastSeenAt: true } } } });
    for (const t of back) {
      if (!t.issue || !t.verifiedAt || t.issue.lastSeenAt <= t.verifiedAt) continue;
      await moveTo(t, "OPEN", { actorId: null, note: "Tarama: sorun yeniden görüldü." }).catch(() => undefined);
      reopened++;
    }
  } else {
    const done = await prisma.task.findMany({ where: { projectId, status: { in: ACTIVE }, alert: { resolvedAt: { not: null } } }, select: { id: true, status: true, title: true } });
    for (const t of done) {
      await moveTo(t, "VERIFIED", { actorId: null, note: "Günlük kontrol: uyarı kapandı." }).catch(() => undefined);
      verified++;
    }
  }
  return { verified, reopened };
}

/** Kelime görevi: uygulandıktan sonraki 4 haftada organik sıra değişimi (cihaz başına). */
export async function keywordTaskProgress(task: { keywordId: string | null; appliedAt: Date | null }) {
  if (!task.keywordId || !task.appliedAt) return null;
  const obs = await prisma.rankObservation.findMany({
    where: { keywordId: task.keywordId, competitorId: null, type: "ORGANIC", location: "", measuredAt: { gte: new Date(task.appliedAt.getTime() - 60 * 86_400_000) } },
    select: { device: true, measuredAt: true, position: true },
    orderBy: { measuredAt: "asc" },
  });
  const now = new Date();
  return {
    MOBILE: rankChangeSince(obs.filter((o) => o.device === "MOBILE"), task.appliedAt, now),
    DESKTOP: rankChangeSince(obs.filter((o) => o.device === "DESKTOP"), task.appliedAt, now),
  };
}

export async function activeUsers() {
  return prisma.user.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

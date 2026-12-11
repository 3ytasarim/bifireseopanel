"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { z } from "@/lib/zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { failure, fieldErrors, type ActionState } from "@/lib/action";
import { assertAdmin } from "@/lib/auth/guard";
import { RuleError } from "@/lib/errors";
import { FAMILIES } from "@/lib/dataforseo/catalog";
import { enqueue } from "@/lib/jobs/queue";
import { getProject } from "@/lib/project";
import { putSetting } from "@/lib/settings";
import { syncBudgetAlerts } from "@/lib/services/budget";

const num = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim().replace(",", ".") || "0";

export async function saveBudgetSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const value = { monthlyUsd: num(fd, "monthlyUsd"), families: Object.fromEntries(FAMILIES.map((f) => [f.id, num(fd, `family.${f.id}`)])) };
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    try {
      await putSetting(project.id, "budget", value, actor.id);
    } catch (e) {
      if (e instanceof z.ZodError) {
        const flat = { monthlyUsd: value.monthlyUsd, ...Object.fromEntries(Object.entries(value.families).map(([k, v]) => [`families.${k}`, v])) };
        return { ok: false, message: "Alanları kontrol edin.", errors: fieldErrors(e), values: flat };
      }
      throw e;
    }
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "budget", after: value as Prisma.InputJsonValue });
    // Tavan düşürüldüyse eşik uyarıları hemen açılır (e-posta günlük bakiye işinde gider).
    await syncBudgetAlerts(project.id);
    revalidatePath("/api-control-center", "layout");
    return { ok: true, message: "Bütçe kaydedildi." };
  } catch (e) {
    return failure(e);
  }
}

/**
 * "Doğrulama bekliyor" işi için yönetici kararı.
 *  - charged: DataForSEO panelinde ücretin alındığı görüldü → iş kapatılır, yeniden ödenmez.
 *  - requeue: ücret alınmadığı görüldü → aynı iş yeniden kuyruğa alınır (bütçe ve bakiye kontrolleri yeniden uygulanır).
 */
export async function resolveVerifyPending(jobId: string, decision: "charged" | "requeue", _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const job = await prisma.job.findUnique({ where: { id: jobId } });
    if (!job || job.status !== "VERIFY_PENDING") throw new RuleError("İş doğrulama beklemiyor.");
    if (decision === "charged") {
      await prisma.job.update({ where: { id: jobId }, data: { status: "SKIPPED", lastError: `Yönetici doğruladı: ücret alınmıştı, yeniden çalıştırılmadı. Önceki not: ${job.lastError ?? "—"}`.slice(0, 2000) } });
    } else {
      const open = await prisma.job.count({ where: { type: job.type, projectId: job.projectId, status: { in: ["PENDING", "PROCESSING", "RETRY"] } } });
      if (open) throw new RuleError("Aynı türde sırada bekleyen bir iş var.");
      await prisma.job.update({ where: { id: jobId }, data: { status: "SKIPPED", lastError: `Yönetici yeniden kuyruğa aldı. Önceki not: ${job.lastError ?? "—"}`.slice(0, 2000) } });
      await enqueue({ type: job.type, projectId: job.projectId, scheduleId: job.scheduleId, paid: job.paid, payload: (job.payload ?? undefined) as Prisma.InputJsonValue | undefined, maxAttempts: 1, createdById: actor.id });
    }
    await audit({ actorId: actor.id, action: "job_verify_resolved", entityType: "job", entityId: jobId, summary: `${job.type}: ${decision === "charged" ? "ücret alınmış, kapatıldı" : "yeniden kuyruğa alındı"}` });
    revalidatePath("/api-control-center", "layout");
    return { ok: true, message: decision === "charged" ? "İş kapatıldı." : "İş yeniden kuyruğa alındı." };
  } catch (e) {
    return failure(e);
  }
}

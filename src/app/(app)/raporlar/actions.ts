"use server";

import { revalidatePath } from "next/cache";
import { failure, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { mailConfigured } from "@/lib/mailer";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { createMonthlyReport, createWeeklyReport, deliverReport } from "@/lib/services/reports";
import { requestGeneral } from "@/lib/services/general";
import { DataForSeoNotConfigured, RunRefused } from "@/lib/services/serp";
import type { CollectKey } from "@/lib/reports/general";

/**
 * Son tamamlanmış hafta/ay için yeni rapor üretir (arşive "elle" olarak girer) ve yalnız isteyen kişiye gönderir.
 */
async function generateNow(kind: "WEEKLY" | "MONTHLY"): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const rl = await rateLimit(`report-now:${actor.id}`, 6, 3600);
    if (!rl.ok) throw new RuleError("Çok sık rapor üretildi. Biraz sonra tekrar deneyin.");
    const report = kind === "MONTHLY" ? await createMonthlyReport(project.id, { trigger: "MANUAL", createdById: actor.id }) : await createWeeklyReport(project.id, { trigger: "MANUAL", createdById: actor.id });
    const label = kind === "MONTHLY" ? "Aylık" : "Haftalık";
    const mail = mailConfigured() ? await deliverReport(report.id, [actor.email]).catch((e: Error) => ({ sent: false, reason: e.message })) : { sent: false, reason: "SMTP ayarlı değil." };
    await audit({ actorId: actor.id, action: "report_generated", entityType: "report", entityId: report.id, summary: `${label} rapor elle üretildi${mail.sent ? `, ${actor.email} adresine gönderildi` : ""}` });
    revalidatePath("/raporlar");
    return mail.sent
      ? { ok: true, message: `Rapor üretildi ve ${actor.email} adresine gönderildi.` }
      : { ok: true, message: `Rapor üretildi ve arşive eklendi. E-posta gönderilmedi: ${"reason" in mail ? mail.reason : ""}` };
  } catch (e) {
    return failure(e);
  }
}

export async function generateWeeklyNow(_: ActionState): Promise<ActionState> {
  return generateNow("WEEKLY");
}

export async function generateMonthlyNow(_: ActionState): Promise<ActionState> {
  return generateNow("MONTHLY");
}

/** Arşivdeki raporu (dondurulmuş haliyle) isteyen kişiye yeniden gönderir. Rapor değişmez. */
export async function sendReportToMe(id: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const report = await prisma.report.findFirst({ where: { id, projectId: project.id }, select: { id: true, sentAt: true, sentTo: true } });
    if (!report) throw new RuleError("Rapor bulunamadı.");
    if (!mailConfigured()) throw new RuleError("E-posta sunucusu (SMTP) ayarlı değil.");
    const rl = await rateLimit(`report-send:${actor.id}`, 10, 3600);
    if (!rl.ok) throw new RuleError("Çok sık gönderim yapıldı. Biraz sonra tekrar deneyin.");
    await deliverReport(report.id, [actor.email]).catch((e: Error) => {
      throw new RuleError(e.message);
    });
    // Asıl gönderim kaydını (zamanlanmış alıcılar) bozmamak için önceki değerler geri yazılır.
    if (report.sentAt) await prisma.report.update({ where: { id }, data: { sentAt: report.sentAt, sentTo: report.sentTo } });
    await audit({ actorId: actor.id, action: "report_resent", entityType: "report", entityId: id, summary: `Rapor ${actor.email} adresine yeniden gönderildi` });
    revalidatePath(`/raporlar/${id}`);
    return { ok: true, message: `Rapor ${actor.email} adresine gönderildi.` };
  } catch (e) {
    return failure(e);
  }
}

const COLLECT_KEYS: CollectKey[] = ["backlinks", "labs", "ai"];

/** Genel analiz onayı: seçilen ölçümleri başlatır, raporu arka planda kurar. */
export async function requestGeneralNow(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const rl = await rateLimit(`general-now:${actor.id}`, 4, 3600);
    if (!rl.ok) throw new RuleError("Çok sık genel analiz istendi. Biraz sonra tekrar deneyin.");
    const keys = fd.getAll("collect").filter((v): v is CollectKey => typeof v === "string" && (COLLECT_KEYS as string[]).includes(v));
    const sendEmail = fd.get("email") === "on";
    let a;
    try {
      a = await requestGeneral(project.id, { keys, sendEmail, actorId: actor.id });
    } catch (e) {
      if (e instanceof RunRefused || e instanceof DataForSeoNotConfigured) throw new RuleError(e.message);
      throw e;
    }
    const est = Number(a.estimatedUsd);
    await audit({ actorId: actor.id, action: "general_analysis", entityType: "general_analysis", entityId: a.id, summary: `Genel analiz istendi (${keys.length ? keys.join(", ") : "yeniden ölçüm yok"}, tahmini ${est.toFixed(4)} USD)` });
    revalidatePath("/raporlar", "layout");
    return { ok: true, message: keys.length ? `Başladı (tahmini ${est.toFixed(4)} USD). AI testi seçildiyse birkaç dakika sürebilir; hazır olunca aşağıdaki listede görünür.` : "Başladı. Mevcut veriyle bir dakika içinde hazır olur; sayfayı yenileyin." };
  } catch (e) {
    return failure(e);
  }
}

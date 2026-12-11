import "server-only";
import { prisma } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { paidAllowed } from "@/lib/balance";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { touchJob, claimJobs, completeJob, enqueue, failJob, skipJob, verifyPendingJob, type ClaimedJob } from "./queue";
import { handlers, SkipJob } from "./handlers";
import { nextRunAt } from "./schedule-time";

/**
 * Zamanı gelen zamanlayıcıları iş kuyruğuna alır. Aynı zamanlayıcı iki worker tarafından iki kez
 * kuyruğa alınmasın diye satır kilidi (FOR UPDATE SKIP LOCKED) kullanılır. Worker uzun süre kapalı kaldıysa
 * kaçırılan çalıştırmalar birikmez: tek iş açılır, sonraki zaman "şimdi"den hesaplanır.
 */
export async function tickSchedules(now = new Date()) {
  return prisma.$transaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM schedules WHERE enabled = true AND "nextRunAt" <= ${now}
      ORDER BY "nextRunAt" LIMIT 20 FOR UPDATE SKIP LOCKED`;
    let queued = 0;
    for (const { id } of due) {
      const s = await tx.schedule.findUniqueOrThrow({ where: { id } });
      // Önceki çalıştırması hâlâ kuyrukta/işlemdeyse yenisini açma.
      const open = await tx.job.count({ where: { scheduleId: s.id, status: { in: ["PENDING", "PROCESSING", "RETRY"] } } });
      if (open === 0) {
        await enqueue({ type: s.jobType, projectId: s.projectId, scheduleId: s.id, paid: s.paid }, tx);
        queued++;
      }
      await tx.schedule.update({ where: { id: s.id }, data: { lastRunAt: now, nextRunAt: nextRunAt(s, now) } });
    }
    return queued;
  });
}

async function paidGate(job: ClaimedJob): Promise<string | null> {
  if (!job.projectId) return "Ücretli iş bir projeye bağlı değil.";
  const [balance, settings] = await Promise.all([latestBalance(), getSetting(job.projectId, "balance")]);
  const value = balance ? Number(balance.balanceUsd) : null;
  if (!paidAllowed(value, settings.pausePaidBelowUsd)) {
    return value === null
      ? "DataForSEO bakiyesi bilinmiyor (bağlantı kurulmadı ya da henüz okunmadı)."
      : `Bakiye (${value.toFixed(2)} USD) duraklatma eşiğinin (${settings.pausePaidBelowUsd} USD) altında.`;
  }
  return null;
}

export async function processJob(job: ClaimedJob): Promise<"SUCCESS" | "SKIPPED" | "RETRY" | "DEAD_LETTER" | "VERIFY_PENDING"> {
  const handler = handlers[job.type];
  if (!handler) {
    await failJob({ ...job, attempts: job.maxAttempts }, new Error(`Bilinmeyen iş türü: ${job.type}`));
    return "DEAD_LETTER";
  }
  if (handler.paid || job.paid) {
    const reason = await paidGate(job);
    if (reason) {
      await skipJob(job, reason);
      return "SKIPPED";
    }
  }
  // Toplu alınan işlerde sıradaki iş beklerken kilidi eskimesin: çalışmaya başlarken kilidi tazele.
  await touchJob(job.id);
  try {
    const result = await handler.run(job);
    await completeJob(job, result);
    return "SUCCESS";
  } catch (e) {
    if (e instanceof SkipJob) {
      await skipJob(job, e.message);
      return "SKIPPED";
    }
    if (e instanceof DataForSeoError && e.uncertain) {
      await verifyPendingJob(job, e.message);
      return "VERIFY_PENDING";
    }
    return failJob(job, e);
  }
}

export async function processBatch(workerId: string, limit = 3) {
  const jobs = await claimJobs(workerId, limit);
  for (const job of jobs) {
    const status = await processJob(job);
    console.log(`[worker] ${job.type} → ${status}`);
  }
  return jobs.length;
}

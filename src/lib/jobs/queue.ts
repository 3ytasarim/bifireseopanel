import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * Veritabanı tabanlı dayanıklı iş kuyruğu.
 *  - claim: FOR UPDATE SKIP LOCKED → birden çok worker aynı işi almaz.
 *  - hata: üstel geri çekilme (1 dk × 2^n, en fazla 2 saat); maxAttempts aşılınca DEAD_LETTER.
 *  - kilitli kalan iş (worker çöktü): lockedAt 30 dk'dan eskiyse tekrar alınabilir.
 */
export type ClaimedJob = {
  id: string;
  projectId: string | null;
  scheduleId: string | null;
  type: string;
  payload: Prisma.JsonValue;
  paid: boolean;
  attempts: number;
  maxAttempts: number;
};

type Tx = Prisma.TransactionClient | typeof prisma;

export async function enqueue(
  input: { type: string; projectId?: string | null; scheduleId?: string | null; payload?: Prisma.InputJsonValue; paid?: boolean; runAt?: Date; maxAttempts?: number; createdById?: string | null },
  tx: Tx = prisma,
) {
  return tx.job.create({
    data: {
      type: input.type,
      projectId: input.projectId ?? null,
      scheduleId: input.scheduleId ?? null,
      payload: input.payload ?? {},
      paid: input.paid ?? false,
      runAt: input.runAt ?? new Date(),
      maxAttempts: input.maxAttempts ?? 3,
      createdById: input.createdById ?? null,
    },
  });
}

export function backoffMs(attempt: number, random = Math.random()) {
  const base = Math.min(60_000 * 2 ** Math.max(0, attempt - 1), 2 * 3600_000);
  return Math.round(base * (0.9 + random * 0.2));
}

export async function claimJobs(workerId: string, limit = 3): Promise<ClaimedJob[]> {
  return prisma.$queryRaw<ClaimedJob[]>`
    WITH claimed AS (
      UPDATE jobs SET status = 'PROCESSING', "lockedAt" = now(), "lockedBy" = ${workerId}, attempts = attempts + 1,
        "startedAt" = COALESCE("startedAt", now()), "updatedAt" = now()
      WHERE id IN (
        SELECT id FROM jobs
        WHERE (status IN ('PENDING','RETRY') AND "runAt" <= now())
           OR (status = 'PROCESSING' AND "lockedAt" < now() - interval '30 minutes')
        ORDER BY "runAt"
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "projectId", "scheduleId", type, payload, paid, attempts, "maxAttempts", "runAt"
    )
    SELECT id::text AS id, "projectId"::text AS "projectId", "scheduleId"::text AS "scheduleId", type, payload, paid, attempts, "maxAttempts"
    FROM claimed ORDER BY "runAt"`;
}

/**
 * Uzun işler (tarama) için canlılık sinyali: kilit zamanını tazeler. 30 dk boyunca tazelenmeyen PROCESSING iş
 * çökmüş sayılır ve yeniden alınır (claimJobs).
 */
export async function touchJob(jobId: string) {
  await prisma.job.update({ where: { id: jobId }, data: { lockedAt: new Date() } }).catch(() => undefined);
}

async function touchSchedule(job: ClaimedJob, status: "SUCCESS" | "DEAD_LETTER" | "SKIPPED" | "VERIFY_PENDING", error: string | null) {
  if (!job.scheduleId) return;
  await prisma.schedule.update({ where: { id: job.scheduleId }, data: { lastStatus: status, lastError: error } }).catch(() => undefined);
}

export async function completeJob(job: ClaimedJob, result: Prisma.InputJsonValue | null) {
  await prisma.job.update({
    where: { id: job.id },
    data: { status: "SUCCESS", completedAt: new Date(), lockedAt: null, lockedBy: null, lastError: null, result: result ?? undefined },
  });
  await touchSchedule(job, "SUCCESS", null);
}

export async function skipJob(job: ClaimedJob, reason: string) {
  await prisma.job.update({ where: { id: job.id }, data: { status: "SKIPPED", completedAt: new Date(), lockedAt: null, lockedBy: null, lastError: reason.slice(0, 2000) } });
  await touchSchedule(job, "SKIPPED", reason.slice(0, 500));
}

/** Ücretli istek belirsiz bitti: tekrar denenmez, yönetici doğrulayana kadar bekler. */
export async function verifyPendingJob(job: ClaimedJob, reason: string) {
  await prisma.job.update({ where: { id: job.id }, data: { status: "VERIFY_PENDING", completedAt: new Date(), lockedAt: null, lockedBy: null, lastError: reason.slice(0, 2000) } });
  await touchSchedule(job, "VERIFY_PENDING", reason.slice(0, 500));
}

export async function failJob(job: ClaimedJob, error: unknown) {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
  const dead = job.attempts >= job.maxAttempts;
  await prisma.job.update({
    where: { id: job.id },
    data: {
      status: dead ? "DEAD_LETTER" : "RETRY",
      lastError: message,
      lockedAt: null,
      lockedBy: null,
      completedAt: dead ? new Date() : null,
      runAt: dead ? undefined : new Date(Date.now() + backoffMs(job.attempts)),
    },
  });
  if (dead) await touchSchedule(job, "DEAD_LETTER", message.slice(0, 500));
  return dead ? "DEAD_LETTER" : "RETRY";
}

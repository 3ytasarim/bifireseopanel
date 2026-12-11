-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('OPEN', 'CLOSED', 'RELEASED');

-- AlterEnum
ALTER TYPE "JobStatus" ADD VALUE 'VERIFY_PENDING';

-- CreateTable
CREATE TABLE "api_reservations" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "family" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "ref" TEXT,
    "fingerprint" TEXT,
    "trigger" "RunTrigger" NOT NULL,
    "estimatedUsd" DECIMAL(12,6) NOT NULL,
    "actualUsd" DECIMAL(12,6),
    "status" "ReservationStatus" NOT NULL DEFAULT 'OPEN',
    "outcome" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(6),

    CONSTRAINT "api_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "api_reservations_projectId_status_idx" ON "api_reservations"("projectId", "status");

-- CreateIndex
CREATE INDEX "api_reservations_projectId_fingerprint_closedAt_idx" ON "api_reservations"("projectId", "fingerprint", "closedAt");

-- CreateIndex
CREATE INDEX "api_reservations_projectId_createdAt_idx" ON "api_reservations"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "api_reservations" ADD CONSTRAINT "api_reservations_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "ReportKind" AS ENUM ('WEEKLY');

-- CreateEnum
CREATE TYPE "ReportTrigger" AS ENUM ('SCHEDULED', 'MANUAL');

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "kind" "ReportKind" NOT NULL,
    "trigger" "ReportTrigger" NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "data" JSONB NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(6),
    "sentTo" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sendError" TEXT,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reports_projectId_kind_createdAt_idx" ON "reports"("projectId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "reports_projectId_kind_trigger_periodStart_idx" ON "reports"("projectId", "kind", "trigger", "periodStart");

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;


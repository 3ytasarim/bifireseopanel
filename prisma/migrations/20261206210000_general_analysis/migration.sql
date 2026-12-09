-- AlterEnum
ALTER TYPE "ReportKind" ADD VALUE 'GENERAL';

-- CreateTable
CREATE TABLE "general_analyses" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COLLECTING',
    "items" JSONB NOT NULL DEFAULT '[]',
    "estimatedUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "actualUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "aiRunId" UUID,
    "blRunId" UUID,
    "labsRunId" UUID,
    "sendEmail" BOOLEAN NOT NULL DEFAULT false,
    "reportId" UUID,
    "createdById" UUID,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "general_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "general_analyses_reportId_key" ON "general_analyses"("reportId");

-- CreateIndex
CREATE INDEX "general_analyses_projectId_createdAt_idx" ON "general_analyses"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "general_analyses" ADD CONSTRAINT "general_analyses_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

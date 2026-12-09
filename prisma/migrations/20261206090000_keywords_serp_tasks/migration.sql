-- CreateEnum
CREATE TYPE "KeywordSource" AS ENUM ('MANUAL', 'BULK', 'GSC');

-- CreateEnum
CREATE TYPE "SerpType" AS ENUM ('ORGANIC', 'MAPS');

-- CreateEnum
CREATE TYPE "SerpDevice" AS ENUM ('DESKTOP', 'MOBILE');

-- CreateEnum
CREATE TYPE "RunTrigger" AS ENUM ('SCHEDULED', 'MANUAL');

-- CreateEnum
CREATE TYPE "SerpRunStatus" AS ENUM ('RUNNING', 'DONE', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "SerpTaskStatus" AS ENUM ('PENDING', 'DONE', 'FAILED', 'TIMEOUT');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'APPLIED', 'VERIFIED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "TaskSource" AS ENUM ('CRAWL_ISSUE', 'ALERT', 'REPORT', 'KEYWORD', 'MANUAL');

-- CreateEnum
CREATE TYPE "TaskPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- AlterEnum
ALTER TYPE "ReportKind" ADD VALUE 'MONTHLY';

-- CreateTable
CREATE TABLE "keyword_groups" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "keyword_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "keywords" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "groupId" UUID,
    "targetPageId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source" "KeywordSource" NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "lastMeasuredAt" TIMESTAMPTZ(6),

    CONSTRAINT "keywords_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitors" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "domain" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mapsName" TEXT,
    "isMarketplace" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "competitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "serp_runs" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jobId" UUID,
    "trigger" "RunTrigger" NOT NULL,
    "live" BOOLEAN NOT NULL DEFAULT false,
    "status" "SerpRunStatus" NOT NULL DEFAULT 'RUNNING',
    "estimatedUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "actualUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "taskCount" INTEGER NOT NULL DEFAULT 0,
    "doneCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "serp_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "serp_tasks" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "keywordId" UUID NOT NULL,
    "type" "SerpType" NOT NULL,
    "device" "SerpDevice" NOT NULL,
    "depth" INTEGER NOT NULL,
    "providerTaskId" TEXT,
    "status" "SerpTaskStatus" NOT NULL DEFAULT 'PENDING',
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "postedAt" TIMESTAMPTZ(6),
    "collectedAt" TIMESTAMPTZ(6),
    "error" TEXT,

    CONSTRAINT "serp_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rank_observations" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "keywordId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "competitorId" UUID,
    "type" "SerpType" NOT NULL,
    "device" "SerpDevice" NOT NULL,
    "measuredAt" TIMESTAMPTZ(6) NOT NULL,
    "position" INTEGER,
    "absPosition" INTEGER,
    "url" TEXT,
    "title" TEXT,

    CONSTRAINT "rank_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "serp_snapshots" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "keywordId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "type" "SerpType" NOT NULL,
    "device" "SerpDevice" NOT NULL,
    "measuredAt" TIMESTAMPTZ(6) NOT NULL,
    "checkUrl" TEXT,
    "itemsCount" INTEGER,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "items" JSONB NOT NULL,

    CONSTRAINT "serp_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "keyword_volumes" (
    "keywordId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "volume" INTEGER,
    "cpcUsd" DECIMAL(10,4),
    "competition" TEXT,
    "fetchedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "keyword_volumes_pkey" PRIMARY KEY ("keywordId","month")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "source" "TaskSource" NOT NULL,
    "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "issueId" UUID,
    "alertId" UUID,
    "keywordId" UUID,
    "pageId" UUID,
    "urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assigneeId" UUID,
    "dueDate" DATE,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "appliedAt" TIMESTAMPTZ(6),
    "verifiedAt" TIMESTAMPTZ(6),
    "dismissedAt" TIMESTAMPTZ(6),
    "dismissReason" TEXT,
    "lastCheckAt" TIMESTAMPTZ(6),
    "lastCheckNote" TEXT,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_events" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "fromStatus" "TaskStatus",
    "toStatus" "TaskStatus",
    "note" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "keyword_groups_projectId_name_key" ON "keyword_groups"("projectId", "name");

-- CreateIndex
CREATE INDEX "keywords_projectId_active_idx" ON "keywords"("projectId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "keywords_projectId_normalized_key" ON "keywords"("projectId", "normalized");

-- CreateIndex
CREATE UNIQUE INDEX "competitors_projectId_domain_key" ON "competitors"("projectId", "domain");

-- CreateIndex
CREATE INDEX "serp_runs_projectId_startedAt_idx" ON "serp_runs"("projectId", "startedAt");

-- CreateIndex
CREATE INDEX "serp_runs_status_idx" ON "serp_runs"("status");

-- CreateIndex
CREATE UNIQUE INDEX "serp_tasks_providerTaskId_key" ON "serp_tasks"("providerTaskId");

-- CreateIndex
CREATE INDEX "serp_tasks_runId_status_idx" ON "serp_tasks"("runId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "serp_tasks_runId_keywordId_type_device_key" ON "serp_tasks"("runId", "keywordId", "type", "device");

-- CreateIndex
CREATE INDEX "rank_observations_keywordId_type_device_measuredAt_idx" ON "rank_observations"("keywordId", "type", "device", "measuredAt");

-- CreateIndex
CREATE INDEX "rank_observations_projectId_measuredAt_idx" ON "rank_observations"("projectId", "measuredAt");

-- CreateIndex
CREATE INDEX "rank_observations_competitorId_measuredAt_idx" ON "rank_observations"("competitorId", "measuredAt");

-- CreateIndex
CREATE INDEX "rank_observations_taskId_idx" ON "rank_observations"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "serp_snapshots_taskId_key" ON "serp_snapshots"("taskId");

-- CreateIndex
CREATE INDEX "serp_snapshots_keywordId_type_device_measuredAt_idx" ON "serp_snapshots"("keywordId", "type", "device", "measuredAt");

-- CreateIndex
CREATE INDEX "tasks_projectId_status_idx" ON "tasks"("projectId", "status");

-- CreateIndex
CREATE INDEX "tasks_issueId_idx" ON "tasks"("issueId");

-- CreateIndex
CREATE INDEX "tasks_keywordId_idx" ON "tasks"("keywordId");

-- CreateIndex
CREATE INDEX "tasks_pageId_idx" ON "tasks"("pageId");

-- CreateIndex
CREATE INDEX "task_events_taskId_createdAt_idx" ON "task_events"("taskId", "createdAt");

-- AddForeignKey
ALTER TABLE "keyword_groups" ADD CONSTRAINT "keyword_groups_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "keywords" ADD CONSTRAINT "keywords_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "keywords" ADD CONSTRAINT "keywords_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "keyword_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "keywords" ADD CONSTRAINT "keywords_targetPageId_fkey" FOREIGN KEY ("targetPageId") REFERENCES "pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitors" ADD CONSTRAINT "competitors_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serp_runs" ADD CONSTRAINT "serp_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serp_tasks" ADD CONSTRAINT "serp_tasks_runId_fkey" FOREIGN KEY ("runId") REFERENCES "serp_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serp_tasks" ADD CONSTRAINT "serp_tasks_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "keywords"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rank_observations" ADD CONSTRAINT "rank_observations_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rank_observations" ADD CONSTRAINT "rank_observations_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "keywords"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rank_observations" ADD CONSTRAINT "rank_observations_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "serp_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rank_observations" ADD CONSTRAINT "rank_observations_competitorId_fkey" FOREIGN KEY ("competitorId") REFERENCES "competitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serp_snapshots" ADD CONSTRAINT "serp_snapshots_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serp_snapshots" ADD CONSTRAINT "serp_snapshots_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "keywords"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serp_snapshots" ADD CONSTRAINT "serp_snapshots_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "serp_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "keyword_volumes" ADD CONSTRAINT "keyword_volumes_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "keywords"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "crawl_issues"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "keywords"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;


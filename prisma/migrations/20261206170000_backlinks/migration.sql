-- CreateEnum
CREATE TYPE "BacklinkRunKind" AS ENUM ('WEEKLY', 'GAP');

-- CreateEnum
CREATE TYPE "BacklinkDomainKind" AS ENUM ('TOP', 'NEW', 'LOST');

-- CreateTable
CREATE TABLE "backlink_runs" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jobId" UUID,
    "kind" "BacklinkRunKind" NOT NULL,
    "trigger" "RunTrigger" NOT NULL,
    "status" "SerpRunStatus" NOT NULL DEFAULT 'RUNNING',
    "estimatedUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "actualUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "backlink_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backlink_snapshots" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "competitorId" UUID,
    "domain" TEXT NOT NULL,
    "measuredAt" TIMESTAMPTZ(6) NOT NULL,
    "rank" INTEGER,
    "backlinks" INTEGER,
    "referringDomains" INTEGER,
    "referringNofollow" INTEGER,
    "referringMain" INTEGER,
    "brokenBacklinks" INTEGER,
    "spamScore" INTEGER,
    "weekly" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "backlink_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backlink_domains" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "kind" "BacklinkDomainKind" NOT NULL,
    "domain" TEXT NOT NULL,
    "rank" INTEGER,
    "backlinks" INTEGER,
    "referringPages" INTEGER,
    "spamScore" INTEGER,
    "nofollowOnly" BOOLEAN,
    "firstSeen" TIMESTAMPTZ(6),
    "lostDate" TIMESTAMPTZ(6),

    CONSTRAINT "backlink_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backlink_anchors" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "anchor" TEXT NOT NULL,
    "backlinks" INTEGER,
    "referringDomains" INTEGER,
    "firstSeen" TIMESTAMPTZ(6),

    CONSTRAINT "backlink_anchors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backlink_gaps" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "domain" TEXT NOT NULL,
    "rank" INTEGER,
    "competitorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "perCompetitor" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "backlink_gaps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "backlink_runs_projectId_kind_startedAt_idx" ON "backlink_runs"("projectId", "kind", "startedAt");

-- CreateIndex
CREATE INDEX "backlink_snapshots_domain_measuredAt_idx" ON "backlink_snapshots"("domain", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "backlink_snapshots_runId_domain_key" ON "backlink_snapshots"("runId", "domain");

-- CreateIndex
CREATE UNIQUE INDEX "backlink_domains_runId_kind_domain_key" ON "backlink_domains"("runId", "kind", "domain");

-- CreateIndex
CREATE UNIQUE INDEX "backlink_anchors_runId_anchor_key" ON "backlink_anchors"("runId", "anchor");

-- CreateIndex
CREATE UNIQUE INDEX "backlink_gaps_runId_domain_key" ON "backlink_gaps"("runId", "domain");

-- AddForeignKey
ALTER TABLE "backlink_runs" ADD CONSTRAINT "backlink_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backlink_snapshots" ADD CONSTRAINT "backlink_snapshots_runId_fkey" FOREIGN KEY ("runId") REFERENCES "backlink_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backlink_snapshots" ADD CONSTRAINT "backlink_snapshots_competitorId_fkey" FOREIGN KEY ("competitorId") REFERENCES "competitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backlink_domains" ADD CONSTRAINT "backlink_domains_runId_fkey" FOREIGN KEY ("runId") REFERENCES "backlink_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backlink_anchors" ADD CONSTRAINT "backlink_anchors_runId_fkey" FOREIGN KEY ("runId") REFERENCES "backlink_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backlink_gaps" ADD CONSTRAINT "backlink_gaps_runId_fkey" FOREIGN KEY ("runId") REFERENCES "backlink_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

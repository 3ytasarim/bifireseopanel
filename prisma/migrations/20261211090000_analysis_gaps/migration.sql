-- CreateEnum
CREATE TYPE "AnalysisKind" AS ENUM ('SERP_COMPETITORS', 'DOMAIN_INTERSECTION', 'CONTENT_MENTIONS');

-- CreateEnum
CREATE TYPE "ListingPlatform" AS ENUM ('APPLE_MAPS', 'BING_PLACES', 'YANDEX', 'FOURSQUARE', 'YELP', 'FACEBOOK', 'OTHER');

-- CreateEnum
CREATE TYPE "ListingStatus" AS ENUM ('NOT_CHECKED', 'MISSING', 'PENDING', 'LIVE', 'NEEDS_FIX');

-- DropIndex
DROP INDEX "serp_tasks_runId_keywordId_type_device_key";

-- AlterTable
ALTER TABLE "crawl_pages" ADD COLUMN     "simhash" TEXT,
ADD COLUMN     "textHash" TEXT;

-- AlterTable
ALTER TABLE "rank_observations" ADD COLUMN     "location" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "serp_snapshots" ADD COLUMN     "location" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "serp_tasks" ADD COLUMN     "location" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "analysis_runs" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "kind" "AnalysisKind" NOT NULL,
    "trigger" "RunTrigger" NOT NULL,
    "status" "SerpRunStatus" NOT NULL DEFAULT 'RUNNING',
    "params" JSONB NOT NULL DEFAULT '{}',
    "estimatedUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "actualUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "jobId" UUID,
    "createdById" UUID,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "analysis_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_listings" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "platform" "ListingPlatform" NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT,
    "status" "ListingStatus" NOT NULL DEFAULT 'NOT_CHECKED',
    "napMatch" BOOLEAN,
    "checkedOn" DATE,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "local_listings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "analysis_runs_projectId_kind_startedAt_idx" ON "analysis_runs"("projectId", "kind", "startedAt");

-- CreateIndex
CREATE INDEX "local_listings_projectId_platform_idx" ON "local_listings"("projectId", "platform");

-- CreateIndex
CREATE UNIQUE INDEX "serp_tasks_runId_keywordId_type_device_location_key" ON "serp_tasks"("runId", "keywordId", "type", "device", "location");

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_listings" ADD CONSTRAINT "local_listings_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

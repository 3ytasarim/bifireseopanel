-- CreateEnum
CREATE TYPE "PageType" AS ENUM ('HOME', 'CATEGORY', 'PRODUCT', 'MODEL', 'GUIDE', 'GUIDE_HUB', 'TAG', 'PROVINCE', 'DISTRICT', 'SERVICE', 'STATIC', 'OTHER');

-- CreateEnum
CREATE TYPE "PageSource" AS ENUM ('EXPORT', 'SITEMAP');

-- CreateEnum
CREATE TYPE "PageStatus" AS ENUM ('PUBLISHED', 'DRAFT', 'REMOVED');

-- CreateEnum
CREATE TYPE "PlanStage" AS ENUM ('PLANNED', 'WRITTEN', 'PUBLISHED', 'INDEXED', 'TRAFFIC');

-- CreateEnum
CREATE TYPE "CrawlStatus" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW');

-- CreateTable
CREATE TABLE "pages" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "type" "PageType" NOT NULL DEFAULT 'OTHER',
    "source" "PageSource" NOT NULL,
    "status" "PageStatus" NOT NULL,
    "title" TEXT,
    "guideNo" INTEGER,
    "category" TEXT,
    "canonical" TEXT,
    "noindex" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMPTZ(6),
    "siteUpdatedAt" TIMESTAMPTZ(6),
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(6),
    "lastChangedAt" TIMESTAMPTZ(6),

    CONSTRAINT "pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "page_snapshots" (
    "id" UUID NOT NULL,
    "pageId" UUID NOT NULL,
    "status" "PageStatus" NOT NULL,
    "title" TEXT,
    "canonical" TEXT,
    "noindex" BOOLEAN NOT NULL,
    "changes" TEXT[],
    "takenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "page_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_plan_items" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "targetKeyword" TEXT,
    "targetPath" TEXT,
    "category" TEXT,
    "plannedDate" DATE,
    "notes" TEXT,
    "pageId" UUID,
    "stage" "PlanStage" NOT NULL DEFAULT 'PLANNED',
    "stageChangedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "content_plan_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "planned_links" (
    "id" UUID NOT NULL,
    "planItemId" UUID NOT NULL,
    "toPath" TEXT NOT NULL,
    "anchor" TEXT,
    "appliedAt" TIMESTAMPTZ(6),
    "lastCheckedAt" TIMESTAMPTZ(6),

    CONSTRAINT "planned_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crawl_runs" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jobId" UUID,
    "status" "CrawlStatus" NOT NULL DEFAULT 'RUNNING',
    "pagesCrawled" INTEGER NOT NULL DEFAULT 0,
    "linksFound" INTEGER NOT NULL DEFAULT 0,
    "issuesOpened" INTEGER NOT NULL DEFAULT 0,
    "issuesResolved" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "crawl_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crawl_pages" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "finalUrl" TEXT,
    "redirects" JSONB NOT NULL DEFAULT '[]',
    "responseMs" INTEGER,
    "contentType" TEXT,
    "title" TEXT,
    "metaDescription" TEXT,
    "canonical" TEXT,
    "robots" TEXT,
    "h1Count" INTEGER NOT NULL DEFAULT 0,
    "h1" TEXT,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "imagesMissingAlt" INTEGER NOT NULL DEFAULT 0,
    "outLinks" INTEGER NOT NULL DEFAULT 0,
    "inLinks" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "fetchedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crawl_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "internal_links" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "fromUrl" TEXT NOT NULL,
    "toUrl" TEXT NOT NULL,
    "anchor" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRunId" UUID,

    CONSTRAINT "internal_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crawl_issues" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "severity" "Severity" NOT NULL,
    "url" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(6),
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "lastRunId" UUID,

    CONSTRAINT "crawl_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "severity" "Severity" NOT NULL,
    "title" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "openedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(6),
    "notifiedOpenAt" TIMESTAMPTZ(6),
    "notifiedResolveAt" TIMESTAMPTZ(6),

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pages_projectId_type_idx" ON "pages"("projectId", "type");

-- CreateIndex
CREATE INDEX "pages_projectId_status_idx" ON "pages"("projectId", "status");

-- CreateIndex
CREATE INDEX "pages_projectId_guideNo_idx" ON "pages"("projectId", "guideNo");

-- CreateIndex
CREATE UNIQUE INDEX "pages_projectId_url_key" ON "pages"("projectId", "url");

-- CreateIndex
CREATE INDEX "page_snapshots_pageId_takenAt_idx" ON "page_snapshots"("pageId", "takenAt");

-- CreateIndex
CREATE INDEX "content_plan_items_projectId_stage_idx" ON "content_plan_items"("projectId", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "content_plan_items_projectId_no_key" ON "content_plan_items"("projectId", "no");

-- CreateIndex
CREATE UNIQUE INDEX "planned_links_planItemId_toPath_key" ON "planned_links"("planItemId", "toPath");

-- CreateIndex
CREATE INDEX "crawl_runs_projectId_startedAt_idx" ON "crawl_runs"("projectId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "crawl_pages_runId_url_key" ON "crawl_pages"("runId", "url");

-- CreateIndex
CREATE INDEX "internal_links_projectId_toUrl_idx" ON "internal_links"("projectId", "toUrl");

-- CreateIndex
CREATE UNIQUE INDEX "internal_links_projectId_fromUrl_toUrl_key" ON "internal_links"("projectId", "fromUrl", "toUrl");

-- CreateIndex
CREATE INDEX "crawl_issues_projectId_resolvedAt_severity_idx" ON "crawl_issues"("projectId", "resolvedAt", "severity");

-- CreateIndex
CREATE UNIQUE INDEX "crawl_issues_projectId_type_url_key" ON "crawl_issues"("projectId", "type", "url");

-- CreateIndex
CREATE INDEX "alerts_projectId_resolvedAt_idx" ON "alerts"("projectId", "resolvedAt");

-- CreateIndex
CREATE INDEX "alerts_projectId_type_key_idx" ON "alerts"("projectId", "type", "key");

-- AddForeignKey
ALTER TABLE "pages" ADD CONSTRAINT "pages_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_snapshots" ADD CONSTRAINT "page_snapshots_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planned_links" ADD CONSTRAINT "planned_links_planItemId_fkey" FOREIGN KEY ("planItemId") REFERENCES "content_plan_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crawl_runs" ADD CONSTRAINT "crawl_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crawl_pages" ADD CONSTRAINT "crawl_pages_runId_fkey" FOREIGN KEY ("runId") REFERENCES "crawl_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_links" ADD CONSTRAINT "internal_links_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crawl_issues" ADD CONSTRAINT "crawl_issues_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;


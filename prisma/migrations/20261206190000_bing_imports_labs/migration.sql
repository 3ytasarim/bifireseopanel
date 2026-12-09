-- AlterEnum
ALTER TYPE "KeywordSource" ADD VALUE 'LABS';

-- CreateTable
CREATE TABLE "bing_query_stats" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "query" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "avgClickPosition" DOUBLE PRECISION,
    "avgImpressionPosition" DOUBLE PRECISION,

    CONSTRAINT "bing_query_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bing_page_stats" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "url" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "avgClickPosition" DOUBLE PRECISION,
    "avgImpressionPosition" DOUBLE PRECISION,

    CONSTRAINT "bing_page_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bing_traffic_days" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,

    CONSTRAINT "bing_traffic_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bing_crawl_issues" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "httpCode" INTEGER,
    "issues" TEXT NOT NULL,
    "inLinks" INTEGER,
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bing_crawl_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_citation_imports" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "view" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "columns" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "periodStart" DATE,
    "periodEnd" DATE,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "added" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "invalid" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_citation_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_citation_rows" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "view" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "date" DATE,
    "periodStart" DATE,
    "periodEnd" DATE,
    "query" TEXT,
    "url" TEXT,
    "citations" INTEGER,
    "citedPages" INTEGER,
    "extra" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "ai_citation_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labs_runs" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jobId" UUID,
    "trigger" "RunTrigger" NOT NULL,
    "status" "SerpRunStatus" NOT NULL DEFAULT 'RUNNING',
    "estimatedUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "actualUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "selfRanked" INTEGER,
    "createdById" UUID,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "labs_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "keyword_opportunities" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "keyword" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "searchVolume" INTEGER,
    "difficulty" INTEGER,
    "cpc" DOUBLE PRECISION,
    "competitorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ranks" JSONB NOT NULL DEFAULT '{}',
    "bestRank" INTEGER NOT NULL,
    "addedKeywordAt" TIMESTAMPTZ(6),
    "addedPlanAt" TIMESTAMPTZ(6),

    CONSTRAINT "keyword_opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bing_query_stats_projectId_date_query_key" ON "bing_query_stats"("projectId", "date", "query");

-- CreateIndex
CREATE UNIQUE INDEX "bing_page_stats_projectId_date_url_key" ON "bing_page_stats"("projectId", "date", "url");

-- CreateIndex
CREATE UNIQUE INDEX "bing_traffic_days_projectId_date_key" ON "bing_traffic_days"("projectId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "bing_crawl_issues_projectId_url_key" ON "bing_crawl_issues"("projectId", "url");

-- CreateIndex
CREATE INDEX "ai_citation_imports_projectId_createdAt_idx" ON "ai_citation_imports"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_citation_rows_projectId_source_view_date_idx" ON "ai_citation_rows"("projectId", "source", "view", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ai_citation_rows_projectId_source_view_key_key" ON "ai_citation_rows"("projectId", "source", "view", "key");

-- CreateIndex
CREATE INDEX "labs_runs_projectId_startedAt_idx" ON "labs_runs"("projectId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "keyword_opportunities_runId_normalized_key" ON "keyword_opportunities"("runId", "normalized");

-- AddForeignKey
ALTER TABLE "bing_query_stats" ADD CONSTRAINT "bing_query_stats_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bing_page_stats" ADD CONSTRAINT "bing_page_stats_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bing_traffic_days" ADD CONSTRAINT "bing_traffic_days_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bing_crawl_issues" ADD CONSTRAINT "bing_crawl_issues_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_citation_imports" ADD CONSTRAINT "ai_citation_imports_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_citation_rows" ADD CONSTRAINT "ai_citation_rows_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_citation_rows" ADD CONSTRAINT "ai_citation_rows_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ai_citation_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labs_runs" ADD CONSTRAINT "labs_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "keyword_opportunities" ADD CONSTRAINT "keyword_opportunities_runId_fkey" FOREIGN KEY ("runId") REFERENCES "labs_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

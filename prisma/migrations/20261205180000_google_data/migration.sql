-- CreateTable
CREATE TABLE "gsc_site_days" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "device" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    "fetchedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gsc_site_days_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "gsc_page_days" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "url" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "gsc_page_days_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "gsc_query_weeks" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "query" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "gsc_query_weeks_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "url_inspections" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "verdict" TEXT,
    "coverageState" TEXT,
    "indexingState" TEXT,
    "robotsTxtState" TEXT,
    "pageFetchState" TEXT,
    "googleCanonical" TEXT,
    "userCanonical" TEXT,
    "lastCrawlTime" TIMESTAMPTZ(6),
    "error" TEXT,
    "inspectedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "url_inspections_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ga4_landing_days" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "landingPage" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "engagedSessions" INTEGER NOT NULL,
    "keyEvents" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "ga4_landing_days_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ga4_event_days" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "eventName" TEXT NOT NULL,
    "count" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "ga4_event_days_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "psi_results" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "strategy" TEXT NOT NULL,
    "performance" INTEGER,
    "accessibility" INTEGER,
    "bestPractices" INTEGER,
    "seo" INTEGER,
    "labLcpMs" INTEGER,
    "labTbtMs" INTEGER,
    "labCls" DOUBLE PRECISION,
    "fieldLcpMs" INTEGER,
    "fieldInpMs" INTEGER,
    "fieldCls" DOUBLE PRECISION,
    "fieldCategory" TEXT,
    "fieldScope" TEXT,
    "error" TEXT,
    "measuredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "psi_results_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "gsc_site_days_projectId_date_device_key" ON "gsc_site_days"("projectId", "date", "device");
-- CreateIndex
CREATE INDEX "gsc_page_days_projectId_url_date_idx" ON "gsc_page_days"("projectId", "url", "date");
-- CreateIndex
CREATE UNIQUE INDEX "gsc_page_days_projectId_date_url_key" ON "gsc_page_days"("projectId", "date", "url");
-- CreateIndex
CREATE INDEX "gsc_query_weeks_projectId_url_weekStart_idx" ON "gsc_query_weeks"("projectId", "url", "weekStart");
-- CreateIndex
CREATE UNIQUE INDEX "gsc_query_weeks_projectId_weekStart_query_url_key" ON "gsc_query_weeks"("projectId", "weekStart", "query", "url");
-- CreateIndex
CREATE INDEX "url_inspections_projectId_inspectedAt_idx" ON "url_inspections"("projectId", "inspectedAt");
-- CreateIndex
CREATE UNIQUE INDEX "url_inspections_projectId_url_key" ON "url_inspections"("projectId", "url");
-- CreateIndex
CREATE INDEX "ga4_landing_days_projectId_landingPage_date_idx" ON "ga4_landing_days"("projectId", "landingPage", "date");
-- CreateIndex
CREATE UNIQUE INDEX "ga4_landing_days_projectId_date_landingPage_key" ON "ga4_landing_days"("projectId", "date", "landingPage");
-- CreateIndex
CREATE UNIQUE INDEX "ga4_event_days_projectId_date_eventName_key" ON "ga4_event_days"("projectId", "date", "eventName");
-- CreateIndex
CREATE INDEX "psi_results_projectId_url_strategy_measuredAt_idx" ON "psi_results"("projectId", "url", "strategy", "measuredAt");
-- AddForeignKey
ALTER TABLE "gsc_site_days" ADD CONSTRAINT "gsc_site_days_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "gsc_page_days" ADD CONSTRAINT "gsc_page_days_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "gsc_query_weeks" ADD CONSTRAINT "gsc_query_weeks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "url_inspections" ADD CONSTRAINT "url_inspections_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ga4_landing_days" ADD CONSTRAINT "ga4_landing_days_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ga4_event_days" ADD CONSTRAINT "ga4_event_days_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "psi_results" ADD CONSTRAINT "psi_results_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

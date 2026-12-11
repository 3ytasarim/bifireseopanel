-- AlterTable
ALTER TABLE "ga4_event_days" ADD COLUMN     "eventCount" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "gsc_segment_weeks" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "gsc_segment_weeks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gsc_segment_weeks_projectId_kind_weekStart_idx" ON "gsc_segment_weeks"("projectId", "kind", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "gsc_segment_weeks_projectId_weekStart_kind_key_device_count_key" ON "gsc_segment_weeks"("projectId", "weekStart", "kind", "key", "device", "country");

-- AddForeignKey
ALTER TABLE "gsc_segment_weeks" ADD CONSTRAINT "gsc_segment_weeks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

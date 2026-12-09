-- CreateEnum
CREATE TYPE "GbpProfileStatus" AS ENUM ('PENDING', 'CONFIRMED');

-- CreateTable
CREATE TABLE "gbp_profiles" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "competitorId" UUID,
    "query" TEXT NOT NULL,
    "cid" TEXT,
    "placeId" TEXT,
    "title" TEXT,
    "address" TEXT,
    "category" TEXT,
    "phone" TEXT,
    "domain" TEXT,
    "status" "GbpProfileStatus" NOT NULL DEFAULT 'PENDING',
    "confirmedAt" TIMESTAMPTZ(6),
    "reviewsSyncedAt" TIMESTAMPTZ(6),
    "lastError" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gbp_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gbp_snapshots" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "takenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rating" DOUBLE PRECISION,
    "votes" INTEGER,
    "distribution" JSONB,
    "category" TEXT,
    "additionalCategories" TEXT[],
    "totalPhotos" INTEGER,
    "isClaimed" BOOLEAN,
    "workStatus" TEXT,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,

    CONSTRAINT "gbp_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gbp_reviews" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "reviewId" TEXT NOT NULL,
    "rating" INTEGER,
    "text" TEXT,
    "publishedAt" TIMESTAMPTZ(6),
    "hasOwnerAnswer" BOOLEAN NOT NULL DEFAULT false,
    "authorInitials" TEXT,
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gbp_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gbp_review_tasks" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "providerTaskId" TEXT,
    "depth" INTEGER NOT NULL,
    "status" "SerpRunStatus" NOT NULL DEFAULT 'RUNNING',
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "newCount" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "postedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "collectedAt" TIMESTAMPTZ(6),

    CONSTRAINT "gbp_review_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gbp_profiles_projectId_status_idx" ON "gbp_profiles"("projectId", "status");

-- CreateIndex
CREATE INDEX "gbp_snapshots_profileId_takenAt_idx" ON "gbp_snapshots"("profileId", "takenAt");

-- CreateIndex
CREATE INDEX "gbp_snapshots_projectId_takenAt_idx" ON "gbp_snapshots"("projectId", "takenAt");

-- CreateIndex
CREATE INDEX "gbp_reviews_projectId_publishedAt_idx" ON "gbp_reviews"("projectId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "gbp_reviews_profileId_reviewId_key" ON "gbp_reviews"("profileId", "reviewId");

-- CreateIndex
CREATE INDEX "gbp_review_tasks_projectId_status_idx" ON "gbp_review_tasks"("projectId", "status");

-- AddForeignKey
ALTER TABLE "gbp_profiles" ADD CONSTRAINT "gbp_profiles_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gbp_profiles" ADD CONSTRAINT "gbp_profiles_competitorId_fkey" FOREIGN KEY ("competitorId") REFERENCES "competitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gbp_snapshots" ADD CONSTRAINT "gbp_snapshots_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "gbp_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gbp_reviews" ADD CONSTRAINT "gbp_reviews_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "gbp_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gbp_review_tasks" ADD CONSTRAINT "gbp_review_tasks_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "gbp_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

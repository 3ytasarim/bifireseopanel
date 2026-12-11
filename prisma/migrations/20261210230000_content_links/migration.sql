-- CreateEnum
CREATE TYPE "ConsumerApproach" AS ENUM ('TRUST', 'PRICE', 'FIT', 'SAFETY', 'COMPARE');

-- CreateEnum
CREATE TYPE "ExternalPlatform" AS ENUM ('BLOGGER', 'WORDPRESS', 'MEDIUM', 'TUMBLR', 'SUBSTACK', 'OTHER');

-- CreateEnum
CREATE TYPE "ExternalLinkStatus" AS ENUM ('UNCHECKED', 'FOUND', 'MISSING');

-- AlterTable
ALTER TABLE "ai_prompts" ADD COLUMN     "approach" "ConsumerApproach";

-- AlterTable
ALTER TABLE "content_plan_items" ADD COLUMN     "approach" "ConsumerApproach";

-- AlterTable
ALTER TABLE "pages" ADD COLUMN     "approach" "ConsumerApproach";

-- CreateTable
CREATE TABLE "external_publications" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "platform" "ExternalPlatform" NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT,
    "publishedOn" DATE,
    "approach" "ConsumerApproach",
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "lastCheckedAt" TIMESTAMPTZ(6),
    "httpStatus" INTEGER,
    "reachable" BOOLEAN,
    "noindex" BOOLEAN,
    "canonical" TEXT,
    "checkError" TEXT,

    CONSTRAINT "external_publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_links" (
    "id" UUID NOT NULL,
    "publicationId" UUID NOT NULL,
    "targetUrl" TEXT NOT NULL,
    "anchor" TEXT,
    "expected" BOOLEAN NOT NULL DEFAULT true,
    "pageId" UUID,
    "status" "ExternalLinkStatus" NOT NULL DEFAULT 'UNCHECKED',
    "foundAnchor" TEXT,
    "rel" TEXT,
    "firstFoundAt" TIMESTAMPTZ(6),
    "lastFoundAt" TIMESTAMPTZ(6),
    "missingSince" TIMESTAMPTZ(6),
    "lastCheckedAt" TIMESTAMPTZ(6),

    CONSTRAINT "external_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "external_publications_projectId_active_idx" ON "external_publications"("projectId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "external_publications_projectId_url_key" ON "external_publications"("projectId", "url");

-- CreateIndex
CREATE INDEX "external_links_pageId_idx" ON "external_links"("pageId");

-- CreateIndex
CREATE UNIQUE INDEX "external_links_publicationId_targetUrl_key" ON "external_links"("publicationId", "targetUrl");

-- AddForeignKey
ALTER TABLE "external_publications" ADD CONSTRAINT "external_publications_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_links" ADD CONSTRAINT "external_links_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "external_publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_links" ADD CONSTRAINT "external_links_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "AiPlatform" AS ENUM ('CHATGPT', 'CLAUDE', 'GEMINI', 'PERPLEXITY');

-- CreateEnum
CREATE TYPE "AiIntent" AS ENUM ('BRAND', 'CATEGORY', 'INFO', 'LOCAL');

-- CreateEnum
CREATE TYPE "AiPromptSource" AS ENUM ('SUGGESTED', 'GSC', 'USER');

-- CreateTable
CREATE TABLE "ai_prompts" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "intent" "AiIntent" NOT NULL DEFAULT 'CATEGORY',
    "source" "AiPromptSource" NOT NULL DEFAULT 'USER',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_prompts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jobId" UUID,
    "trigger" "RunTrigger" NOT NULL,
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

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_answers" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "promptId" UUID NOT NULL,
    "platform" "AiPlatform" NOT NULL,
    "modelName" TEXT NOT NULL,
    "modelVersion" TEXT,
    "promptText" TEXT NOT NULL,
    "status" "SerpTaskStatus" NOT NULL DEFAULT 'PENDING',
    "text" TEXT,
    "citations" JSONB NOT NULL DEFAULT '[]',
    "searchResults" JSONB NOT NULL DEFAULT '[]',
    "fanOut" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "webSearch" BOOLEAN,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "providerTaskId" TEXT,
    "raw" JSONB,
    "answeredAt" TIMESTAMPTZ(6),
    "postedAt" TIMESTAMPTZ(6),
    "error" TEXT,

    CONSTRAINT "ai_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_mentions" (
    "id" UUID NOT NULL,
    "answerId" UUID NOT NULL,
    "competitorId" UUID,
    "domain" TEXT NOT NULL,
    "mentioned" BOOLEAN NOT NULL,
    "cited" BOOLEAN NOT NULL,
    "position" INTEGER,
    "citedUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "ai_mentions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_prompts_projectId_active_idx" ON "ai_prompts"("projectId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "ai_prompts_projectId_normalized_key" ON "ai_prompts"("projectId", "normalized");

-- CreateIndex
CREATE INDEX "ai_runs_projectId_startedAt_idx" ON "ai_runs"("projectId", "startedAt");

-- CreateIndex
CREATE INDEX "ai_runs_status_idx" ON "ai_runs"("status");

-- CreateIndex
CREATE INDEX "ai_answers_projectId_answeredAt_idx" ON "ai_answers"("projectId", "answeredAt");

-- CreateIndex
CREATE INDEX "ai_answers_promptId_platform_answeredAt_idx" ON "ai_answers"("promptId", "platform", "answeredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ai_answers_runId_promptId_platform_key" ON "ai_answers"("runId", "promptId", "platform");

-- CreateIndex
CREATE INDEX "ai_mentions_competitorId_idx" ON "ai_mentions"("competitorId");

-- CreateIndex
CREATE UNIQUE INDEX "ai_mentions_answerId_domain_key" ON "ai_mentions"("answerId", "domain");

-- AddForeignKey
ALTER TABLE "ai_prompts" ADD CONSTRAINT "ai_prompts_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_answers" ADD CONSTRAINT "ai_answers_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ai_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_answers" ADD CONSTRAINT "ai_answers_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_answers" ADD CONSTRAINT "ai_answers_promptId_fkey" FOREIGN KEY ("promptId") REFERENCES "ai_prompts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_mentions" ADD CONSTRAINT "ai_mentions_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "ai_answers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_mentions" ADD CONSTRAINT "ai_mentions_competitorId_fkey" FOREIGN KEY ("competitorId") REFERENCES "competitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

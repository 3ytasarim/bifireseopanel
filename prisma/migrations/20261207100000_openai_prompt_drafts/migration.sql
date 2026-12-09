-- AlterEnum
ALTER TYPE "AiPromptSource" ADD VALUE 'AI_SUGGESTED';

-- AlterEnum
ALTER TYPE "IntegrationKind" ADD VALUE 'OPENAI';

-- AlterEnum
ALTER TYPE "Provider" ADD VALUE 'OPENAI';

-- CreateTable
CREATE TABLE "ai_prompt_generations" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "error" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_prompt_generations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_prompt_drafts" (
    "id" UUID NOT NULL,
    "generationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "intent" "AiIntent" NOT NULL,
    "reason" TEXT,
    "duplicate" BOOLEAN NOT NULL DEFAULT false,
    "accepted" BOOLEAN NOT NULL DEFAULT false,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_prompt_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_prompt_generations_projectId_createdAt_idx" ON "ai_prompt_generations"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_prompt_drafts_projectId_accepted_dismissed_idx" ON "ai_prompt_drafts"("projectId", "accepted", "dismissed");

-- CreateIndex
CREATE INDEX "ai_prompt_drafts_generationId_idx" ON "ai_prompt_drafts"("generationId");

-- AddForeignKey
ALTER TABLE "ai_prompt_generations" ADD CONSTRAINT "ai_prompt_generations_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_prompt_drafts" ADD CONSTRAINT "ai_prompt_drafts_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "ai_prompt_generations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

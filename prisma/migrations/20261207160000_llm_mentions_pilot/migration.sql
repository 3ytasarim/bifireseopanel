-- CreateTable
CREATE TABLE "llm_mention_pilots" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jobId" UUID,
    "status" "SerpRunStatus" NOT NULL DEFAULT 'RUNNING',
    "locationCode" INTEGER NOT NULL,
    "languageCode" TEXT NOT NULL,
    "rowLimit" INTEGER NOT NULL,
    "coverage" JSONB,
    "estimatedUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "actualUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "createdById" UUID,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "llm_mention_pilots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "llm_mention_queries" (
    "id" UUID NOT NULL,
    "pilotId" UUID NOT NULL,
    "order" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "status" "SerpTaskStatus" NOT NULL DEFAULT 'PENDING',
    "postedAt" TIMESTAMPTZ(6),
    "totalCount" INTEGER,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "llm_mention_queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "llm_mention_items" (
    "id" UUID NOT NULL,
    "queryId" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "aiSearchVolume" INTEGER,
    "lastResponseAt" TIMESTAMPTZ(6),
    "sources" JSONB NOT NULL,
    "selfMentioned" BOOLEAN NOT NULL,
    "selfCited" BOOLEAN NOT NULL,
    "competitors" TEXT[],

    CONSTRAINT "llm_mention_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "llm_mention_pilots_projectId_startedAt_idx" ON "llm_mention_pilots"("projectId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "llm_mention_queries_pilotId_order_key" ON "llm_mention_queries"("pilotId", "order");

-- CreateIndex
CREATE INDEX "llm_mention_items_queryId_idx" ON "llm_mention_items"("queryId");

-- AddForeignKey
ALTER TABLE "llm_mention_pilots" ADD CONSTRAINT "llm_mention_pilots_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "llm_mention_queries" ADD CONSTRAINT "llm_mention_queries_pilotId_fkey" FOREIGN KEY ("pilotId") REFERENCES "llm_mention_pilots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "llm_mention_items" ADD CONSTRAINT "llm_mention_items_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "llm_mention_queries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

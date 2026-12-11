-- CreateTable
CREATE TABLE "dfs_endpoint_states" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "dfs_endpoint_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dfs_endpoint_states_projectId_key_key" ON "dfs_endpoint_states"("projectId", "key");

-- AddForeignKey
ALTER TABLE "dfs_endpoint_states" ADD CONSTRAINT "dfs_endpoint_states_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

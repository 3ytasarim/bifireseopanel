-- AlterEnum
ALTER TYPE "IntegrationKind" ADD VALUE 'CRM';

-- CreateTable
CREATE TABLE "crm_days" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "formType" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "crm_days_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_days_projectId_path_date_idx" ON "crm_days"("projectId", "path", "date");

-- CreateIndex
CREATE UNIQUE INDEX "crm_days_projectId_date_source_formType_path_key" ON "crm_days"("projectId", "date", "source", "formType", "path");

-- AddForeignKey
ALTER TABLE "crm_days" ADD CONSTRAINT "crm_days_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

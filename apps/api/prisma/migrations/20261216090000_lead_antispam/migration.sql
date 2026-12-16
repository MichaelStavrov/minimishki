ALTER TYPE "LeadStatus" ADD VALUE 'SPAM';
ALTER TABLE "Lead" ADD COLUMN "phoneKey" TEXT;
CREATE INDEX "Lead_phoneKey_createdAt_idx" ON "Lead"("phoneKey", "createdAt");

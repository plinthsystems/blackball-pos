-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "frameNumber" INTEGER,
ADD COLUMN     "loserPlayerId" TEXT;

-- CreateTable
CREATE TABLE "SessionPlayer" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SessionPlayer_sessionId_idx" ON "SessionPlayer"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionPlayer_sessionId_position_key" ON "SessionPlayer"("sessionId", "position");

-- CreateIndex
CREATE INDEX "Bill_sessionId_frameNumber_idx" ON "Bill"("sessionId", "frameNumber");

-- AddForeignKey
ALTER TABLE "SessionPlayer" ADD CONSTRAINT "SessionPlayer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_loserPlayerId_fkey" FOREIGN KEY ("loserPlayerId") REFERENCES "SessionPlayer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

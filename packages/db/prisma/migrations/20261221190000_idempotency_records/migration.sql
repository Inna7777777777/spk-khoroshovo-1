CREATE TABLE "IdempotencyRecord" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PROCESSING',
  "statusCode" INTEGER,
  "responseBody" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IdempotencyRecord_status_check" CHECK ("status" IN ('PROCESSING', 'COMPLETED')),
  CONSTRAINT "IdempotencyRecord_key_length_check" CHECK (length("key") BETWEEN 8 AND 128),
  CONSTRAINT "IdempotencyRecord_request_hash_check" CHECK (length("requestHash") = 64)
);

CREATE UNIQUE INDEX "IdempotencyRecord_actorId_scope_key_key"
  ON "IdempotencyRecord" ("actorId", "scope", "key");
CREATE INDEX "IdempotencyRecord_createdAt_idx"
  ON "IdempotencyRecord" ("createdAt");

import type { Prisma, PrismaClient } from '@spk/db';

export interface AppendAuditInput {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  meta?: Record<string, unknown>;
  ip?: string | null;
}

type DbExecutor = PrismaClient | Prisma.TransactionClient;

export async function appendAuditLog(db: DbExecutor, input: AppendAuditInput) {
  return db.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      metaJson: (input.meta ?? {}) as Prisma.InputJsonValue,
      ip: input.ip ?? null,
    },
  });
}

export const AUDIT_LOG_IMMUTABILITY_SQL = `
CREATE OR REPLACE FUNCTION forbid_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;

CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION forbid_audit_log_mutation();
`.trim();
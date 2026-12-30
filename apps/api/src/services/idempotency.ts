import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Prisma, PrismaClient } from '@spk/db';

type ActorRequest = FastifyRequest & { actor?: { userId: string } | null };

/**
 * Shared HTTP idempotency boundary for POST mutations. A single persisted
 * record owns the request hash and final HTTP response; concurrent retries
 * wait for that response instead of racing route-local idempotency stores.
 */
export function registerIdempotencyHooks(app: FastifyInstance, prisma: PrismaClient, paths: readonly RegExp[]): void {
  const recordByRequest = new WeakMap<FastifyRequest, string>();
  app.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST') return;
    const pathname = request.url.split('?')[0] ?? '';
    if (!paths.some(pattern => pattern.test(pathname))) return;
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
      return reply.code(400).send({ error: 'IDEMPOTENCY_KEY_REQUIRED_OR_INVALID' });
    }
    const current = (request as ActorRequest).actor;
    if (!current?.userId) return reply.code(401).send({ error: 'UNAUTHENTICATED' });
    const scope = request.method + ' ' + pathname;
    // Query parameters can change mutation semantics even when the path and body are identical.
    // Include them in the fingerprint so a reused key cannot replay a different operation.
    const requestHash = createHash('sha256').update(JSON.stringify({ body: request.body ?? null, query: request.query ?? null, ...(typeof request.headers['if-match'] === 'string' ? { ifMatch: request.headers['if-match'] } : {}) })).digest('hex');
    const record = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(817238, hashtext(${current.userId + ':' + scope + ':' + key}))) AS lock_guard`;
      const existing = await tx.idempotencyRecord.findUnique({ where: { actorId_scope_key: { actorId: current.userId, scope, key } } });
      if (existing) return { existing };
      const created = await tx.idempotencyRecord.create({ data: {
        id: randomUUID(), actorId: current.userId, scope, key, requestHash,
      } });
      return { created };
    });
    if ('existing' in record) {
      const existing = record.existing;
      if (!existing) throw new Error('IDEMPOTENCY_RECORD_LOOKUP_FAILED');
      if (existing.requestHash !== requestHash) return reply.code(409).send({ error: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' });
      if (existing.status !== 'COMPLETED' || existing.statusCode === null) {
        for (let attempt = 0; attempt < 200; attempt += 1) {
          await new Promise(resolve => setTimeout(resolve, 25));
          const completed = await prisma.idempotencyRecord.findUnique({ where: { actorId_scope_key: { actorId: current.userId, scope, key } } });
          if (!completed) throw new Error('IDEMPOTENCY_RECORD_LOOKUP_FAILED');
          if (completed.requestHash !== requestHash) return reply.code(409).send({ error: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' });
          if (completed.status === 'COMPLETED' && completed.statusCode !== null) {
            return reply.code(completed.statusCode).send(completed.responseBody ?? { error: 'IDEMPOTENT_RESPONSE_EMPTY' });
          }
        }
        reply.header('Retry-After', '1');
        return reply.code(503).send({ error: 'IDEMPOTENCY_RESULT_NOT_READY' });
      }
      return reply.code(existing.statusCode).send(existing.responseBody ?? { error: 'IDEMPOTENT_RESPONSE_EMPTY' });
    }
    if (!('created' in record)) throw new Error('IDEMPOTENCY_RECORD_CREATION_FAILED');
    recordByRequest.set(request, record.created.id);
  });
  app.addHook('onSend', async (request, reply, payload) => {
    const recordId = recordByRequest.get(request);
    if (!recordId) return payload;
    let responseBody: Prisma.InputJsonValue;
    try {
      const text = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload ?? '');
      responseBody = JSON.parse(text) as Prisma.InputJsonValue;
    } catch {
      responseBody = { raw: Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload ?? '') };
    }
    await prisma.idempotencyRecord.update({
      where: { id: recordId },
      data: { status: 'COMPLETED', statusCode: reply.statusCode, responseBody, completedAt: new Date() },
    });
    return payload;
  });
}

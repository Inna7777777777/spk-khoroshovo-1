import Fastify from 'fastify';
import { PrismaClient } from '@spk/db';

const prisma = new PrismaClient();
const app = Fastify({ logger: true });

app.get('/health', async () => ({ status: 'ok' }));
app.get('/ready', async (_request, reply) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'ready', database: 'connected' };
  } catch {
    return reply.code(503).send({ status: 'not_ready', database: 'unavailable' });
  }
});

app.addHook('onClose', async () => { await prisma.$disconnect(); });

const port = Number(process.env.API_PORT ?? 4000);
const host = process.env.API_HOST ?? '0.0.0.0';
try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
}

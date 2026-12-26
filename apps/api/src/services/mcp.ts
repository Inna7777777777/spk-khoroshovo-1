import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { PrismaClient } from '@spk/db';
import { getSpkWeatherSafe } from './weather.js';
import { sanitizePublicLandingContent, sanitizePublicText } from './public-landing.js';

type JsonRpcId = string | number | null;
type JsonRpcRequest = { jsonrpc?: string; id?: JsonRpcId; method?: string; params?: Record<string, unknown> };
type McpDependencies = { prisma: PrismaClient };

const PROTOCOL_VERSION = '2025-11-25';
const TOOL_LIST = [
  {
    name: 'get_public_info',
    description: 'Возвращает только опубликованные публичные сведения СПК: объявления, инфраструктуру, официальные контакты и документы. Не содержит закрытых кабинетов, реестра жителей или персональных данных.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_meetings_status',
    description: 'Показывает ближайшие собрания, опубликованную повестку, число поданных голосов и расчётный статус кворума. Не раскрывает личности голосовавших.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_weather',
    description: 'Возвращает текущую погоду и доступный прогноз по координатам СПК.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
] as const;

function bearerAuthorized(request: FastifyRequest) {
  const configured = process.env.MCP_AUTH_TOKEN?.trim() ?? '';
  const header = request.headers.authorization;
  const supplied = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!configured || !supplied) return false;
  const expectedBytes = Buffer.from(configured, 'utf8');
  const suppliedBytes = Buffer.from(supplied, 'utf8');
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

function sendJsonRpc(reply: FastifyReply, id: JsonRpcId, result: unknown) {
  return reply
    .header('Content-Type', 'application/json')
    .header('Cache-Control', 'no-store')
    .code(200)
    .send({ jsonrpc: '2.0', id, result });
}

function toolText(value: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

async function publicInfo(prisma: PrismaClient) {
  const sections = await prisma.publicLandingSection.findMany({
    where: { section: { in: ['announcements', 'infrastructure', 'documents', 'contacts', 'localHelpers', 'messengerLinks'] } },
    select: { section: true, content: true, updatedAt: true },
  });
  const raw = Object.fromEntries(sections.map((row) => [row.section, row.content])) as Record<string, unknown>;
  const safe = sanitizePublicLandingContent(raw).content as Record<string, unknown>;
  return {
    organization: 'СПК «ХОРОШОВО-1»',
    publishedSections: safe,
    lastUpdatedAt: sections.reduce<Date | null>((latest, row) => !latest || row.updatedAt > latest ? row.updatedAt : latest, null),
    note: 'Возвращены только публичные опубликованные разделы. Если раздел отсутствует, сведения не опубликованы.',
  };
}

async function meetingsStatus(prisma: PrismaClient) {
  const meetings = await prisma.meeting.findMany({
    where: { startsAt: { gte: new Date() } },
    orderBy: { startsAt: 'asc' },
    take: 10,
    select: {
      id: true, title: true, startsAt: true, endsAt: true, form: true,
      agendaItems: { orderBy: { orderNo: 'asc' }, select: { orderNo: true, question: true, _count: { select: { ballots: true } } } },
    },
  });
  return Promise.all(meetings.map(async (meeting) => {
    const [eligibleVoters, ballotsCast] = await Promise.all([
      prisma.meetingEligibilitySnapshot.count({ where: { meetingId: meeting.id, canVote: true } }),
      prisma.ballot.count({ where: { agendaItem: { is: { meetingId: meeting.id } } } }),
    ]);
    return {
      title: sanitizePublicText(meeting.title),
      startsAt: meeting.startsAt,
      endsAt: meeting.endsAt,
      form: meeting.form,
      eligibleVoters,
      ballotsCast,
      quorumReached: eligibleVoters > 0 && ballotsCast > eligibleVoters / 2,
      agenda: meeting.agendaItems.map((item) => ({
        order: item.orderNo,
        question: sanitizePublicText(item.question),
        ballotsCast: item._count.ballots,
      })),
    };
  }));
}

async function callTool(name: string, prisma: PrismaClient) {
  if (name === 'get_public_info') return toolText(await publicInfo(prisma));
  if (name === 'get_meetings_status') return toolText(await meetingsStatus(prisma));
  if (name === 'get_weather') return toolText(await getSpkWeatherSafe());
  throw new Error('MCP_TOOL_NOT_FOUND');
}

/**
 * Stateless MCP Streamable HTTP endpoint. JSON-RPC requests are handled through
 * Fastify's bounded JSON parser; no session state or private user context is exposed.
 */
export function registerMcpRoute(app: FastifyInstance, dependencies: McpDependencies) {
  app.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/api/mcp',
    config: { rawBody: false },
    handler: async (request, reply) => {
      if (!bearerAuthorized(request)) return reply.code(401).header('WWW-Authenticate', 'Bearer').send({ error: 'UNAUTHORIZED' });

      const origin = request.headers.origin;
      if (origin && process.env.APP_ORIGIN && origin !== process.env.APP_ORIGIN) {
        return reply.code(403).send({ error: 'ORIGIN_NOT_ALLOWED' });
      }

      if (request.method === 'GET') {
        // This stateless server does not open server-initiated SSE streams.
        return reply.code(405).header('Allow', 'POST').send({ error: 'METHOD_NOT_ALLOWED' });
      }
      if (request.method === 'DELETE') return reply.code(405).header('Allow', 'POST').send({ error: 'METHOD_NOT_ALLOWED' });

      const accept = request.headers.accept ?? '';
      if (!accept.includes('application/json') && !accept.includes('text/event-stream') && accept !== '*/*') {
        return reply.code(406).send({ error: 'NOT_ACCEPTABLE' });
      }
      const rpc = request.body as JsonRpcRequest | undefined;
      if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
        return reply.code(400).send({ error: 'INVALID_JSON_RPC_REQUEST' });
      }
      const hasId = Object.prototype.hasOwnProperty.call(rpc, 'id');
      const id = rpc.id ?? null;
      if (rpc.method === 'notifications/initialized' || rpc.method.startsWith('notifications/')) {
        if (hasId) return sendJsonRpc(reply, id, {});
        return reply.code(202).send();
      }
      if (!hasId) return reply.code(400).send({ error: 'REQUEST_ID_REQUIRED' });

      if (rpc.method === 'initialize') {
        const requestedVersion = typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : PROTOCOL_VERSION;
        return sendJsonRpc(reply, id, {
          protocolVersion: requestedVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'spk-khoroshovo-1-mcp', version: '1.0.0' },
          instructions: 'Доступны только опубликованные публичные сведения СПК. Не запрашивайте и не раскрывайте персональные данные.',
        });
      }
      if (rpc.method === 'ping') return sendJsonRpc(reply, id, {});
      if (rpc.method === 'tools/list') return sendJsonRpc(reply, id, { tools: TOOL_LIST });
      if (rpc.method === 'tools/call') {
        const params = rpc.params ?? {};
        const name = typeof params.name === 'string' ? params.name : '';
        if (!TOOL_LIST.some((tool) => tool.name === name)) {
          return reply.code(200).send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } });
        }
        const args = params.arguments;
        if (args !== undefined && (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args as object).length > 0)) {
          return reply.code(200).send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Tool does not accept arguments' } });
        }
        try {
          return sendJsonRpc(reply, id, await callTool(name, dependencies.prisma));
        } catch {
          return sendJsonRpc(reply, id, { isError: true, content: [{ type: 'text', text: 'Не удалось получить публичные сведения. Попробуйте позже.' }] });
        }
      }
      return reply.code(200).send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    },
  });
}

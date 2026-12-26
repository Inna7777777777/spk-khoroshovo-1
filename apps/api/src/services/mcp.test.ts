import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import type { PrismaClient } from '@spk/db';
import { registerMcpRoute } from './mcp.js';

function rpcPayload(response: { headers: Record<string, unknown>; body: string }): any {
  const contentType = String(response.headers['content-type'] ?? '');
  if (contentType.includes('application/json')) return JSON.parse(response.body);
  const dataLine = response.body.split('\\n').find((line) => line.startsWith('data:'));
  if (!dataLine) throw new Error(`MCP response has no JSON-RPC data event: ${response.body}`);
  return JSON.parse(dataLine.slice(5).trim());
}

describe('MCP Streamable HTTP endpoint', () => {
  const previousToken = process.env.MCP_AUTH_TOKEN;
  after(() => {
    if (previousToken === undefined) delete process.env.MCP_AUTH_TOKEN;
    else process.env.MCP_AUTH_TOKEN = previousToken;
  });

  it('requires a configured bearer token and accepts initialize with valid credentials', async () => {
    process.env.MCP_AUTH_TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const app = Fastify();
    registerMcpRoute(app, { prisma: {} as PrismaClient });

    const unauthorized = await app.inject({
      method: 'POST', url: '/api/mcp', headers: { accept: 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'mcp-smoke-test', version: '1.0.0' } } },
    });
    assert.equal(unauthorized.statusCode, 401);

    const initialized = await app.inject({
      method: 'POST', url: '/api/mcp',
      headers: { authorization: 'Bearer aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'mcp-smoke-test', version: '1.0.0' } } },
    });
    assert.equal(initialized.statusCode, 200);
    const payload = rpcPayload(initialized);
    assert.equal(payload.jsonrpc, '2.0');
    assert.equal(payload.id, 1);
    assert.equal(payload.result.protocolVersion, '2025-11-25');
    assert.equal(payload.result.serverInfo.name, 'spk-khoroshovo-1-mcp');

    const listed = await app.inject({
      method: 'POST', url: '/api/mcp', headers: { authorization: 'Bearer aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
      payload: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    assert.equal(listed.statusCode, 200);
    assert.deepEqual(rpcPayload(listed).result.tools.map((tool: { name: string }) => tool.name), [
      'get_public_info', 'get_meetings_status', 'get_weather',
    ]);

    const get = await app.inject({ method: 'GET', url: '/api/mcp', headers: { authorization: 'Bearer aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'mcp-protocol-version': '2025-11-25', accept: 'text/event-stream' } });
    assert.equal(get.statusCode, 405);
    await app.close();
  });

  it('does not authenticate when MCP_AUTH_TOKEN is empty', async () => {
    delete process.env.MCP_AUTH_TOKEN;
    const app = Fastify();
    registerMcpRoute(app, { prisma: {} as PrismaClient });
    const response = await app.inject({
      method: 'POST', url: '/api/mcp', headers: { authorization: 'Bearer anything', accept: 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    assert.equal(response.statusCode, 401);
    await app.close();
  });
});

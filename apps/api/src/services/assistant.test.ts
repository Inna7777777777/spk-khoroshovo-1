import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { answerAssistant, assistantProviderStatus } from './assistant.js';

const saved = {
  ollamaEnabled: process.env.OLLAMA_ENABLED,
  ollamaUrl: process.env.OLLAMA_BASE_URL,
  ollamaModel: process.env.OLLAMA_MODEL,
  fetch: globalThis.fetch,
};
afterEach(() => {
  if (saved.ollamaEnabled === undefined) delete process.env.OLLAMA_ENABLED; else process.env.OLLAMA_ENABLED = saved.ollamaEnabled;
  if (saved.ollamaUrl === undefined) delete process.env.OLLAMA_BASE_URL; else process.env.OLLAMA_BASE_URL = saved.ollamaUrl;
  if (saved.ollamaModel === undefined) delete process.env.OLLAMA_MODEL; else process.env.OLLAMA_MODEL = saved.ollamaModel;
  globalThis.fetch = saved.fetch;
});

describe('SPK assistant local provider', () => {
  it('rejects empty and oversized messages before contacting a provider', async () => {
    await assert.rejects(() => answerAssistant({ provider: 'ollama', message: ' ' }), /ASSISTANT_MESSAGE_INVALID/);
    await assert.rejects(() => answerAssistant({ provider: 'ollama', message: 'x'.repeat(4001) }), /ASSISTANT_MESSAGE_INVALID/);
  });

  it('blocks obvious personal contact data before sending it to a model', async () => {
    await assert.rejects(() => answerAssistant({ provider: 'ollama', message: 'Мой телефон +7 999 123-45-67' }), /ASSISTANT_PERSONAL_DATA_BLOCKED/);
  });

  it('reports local Ollama availability without exposing credentials', () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    const status = assistantProviderStatus();
    assert.equal(status.ollama, true);
    assert.equal(JSON.stringify(status).includes('11434'), false);
  });

  it('calls the local OpenAI-compatible endpoint without requiring an API key', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.OLLAMA_MODEL = 'llama3.2:3b';
    let requestUrl = '';
    let requestInit: RequestInit | undefined;
    globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ локальной модели' } }] }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'ollama', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'ollama');
    assert.equal(result.answer, 'Ответ локальной модели');
    assert.equal(requestUrl, 'http://ollama:11434/v1/chat/completions');
    const headers = new Headers(requestInit?.headers);
    assert.equal(headers.get('authorization'), 'Bearer ollama');
    const payload = JSON.parse(String(requestInit?.body));
    assert.equal(payload.model, 'llama3.2:3b');
    assert.equal(payload.messages[0].role, 'system');
  });
});

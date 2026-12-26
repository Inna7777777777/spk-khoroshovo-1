import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { answerAssistant, assistantProviderStatus } from './assistant.js';

const saved = {
  ollamaEnabled: process.env.OLLAMA_ENABLED,
  ollamaUrl: process.env.OLLAMA_BASE_URL,
  ollamaModel: process.env.OLLAMA_MODEL,
  gigachatKey: process.env.GIGACHAT_AUTH_KEY,
  deepseekKey: process.env.DEEPSEEK_API_KEY,
  aiKey: process.env.AI_API_KEY,
  aiBase: process.env.AI_API_BASE_URL,
  aiModel: process.env.AI_MODEL,
  yandexKey: process.env.YANDEX_AI_API_KEY,
  yandexFolder: process.env.YANDEX_FOLDER_ID,
  defaultProvider: process.env.ASSISTANT_DEFAULT_PROVIDER,
  fetch: globalThis.fetch,
};
afterEach(() => {
  if (saved.ollamaEnabled === undefined) delete process.env.OLLAMA_ENABLED; else process.env.OLLAMA_ENABLED = saved.ollamaEnabled;
  if (saved.ollamaUrl === undefined) delete process.env.OLLAMA_BASE_URL; else process.env.OLLAMA_BASE_URL = saved.ollamaUrl;
  if (saved.ollamaModel === undefined) delete process.env.OLLAMA_MODEL; else process.env.OLLAMA_MODEL = saved.ollamaModel;
  if (saved.gigachatKey === undefined) delete process.env.GIGACHAT_AUTH_KEY; else process.env.GIGACHAT_AUTH_KEY = saved.gigachatKey;
  if (saved.deepseekKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = saved.deepseekKey;
  if (saved.aiKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = saved.aiKey;
  if (saved.aiBase === undefined) delete process.env.AI_API_BASE_URL; else process.env.AI_API_BASE_URL = saved.aiBase;
  if (saved.aiModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = saved.aiModel;
  if (saved.yandexKey === undefined) delete process.env.YANDEX_AI_API_KEY; else process.env.YANDEX_AI_API_KEY = saved.yandexKey;
  if (saved.yandexFolder === undefined) delete process.env.YANDEX_FOLDER_ID; else process.env.YANDEX_FOLDER_ID = saved.yandexFolder;
  if (saved.defaultProvider === undefined) delete process.env.ASSISTANT_DEFAULT_PROVIDER; else process.env.ASSISTANT_DEFAULT_PROVIDER = saved.defaultProvider;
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
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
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

  it('falls back to the next configured provider when Ollama is unreachable', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama.internal:11434';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    delete process.env.AI_API_KEY;
    delete process.env.GIGACHAT_AUTH_KEY;
    delete process.env.YANDEX_AI_API_KEY;
    delete process.env.YANDEX_FOLDER_ID;
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('ollama.internal')) throw new TypeError('connect ECONNREFUSED http://ollama.internal:11434');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Резервный ответ' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'auto', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Резервный ответ');
    assert.equal(calls.length, 2);
    assert.equal(calls[0], 'http://ollama.internal:11434/v1/chat/completions');
    assert.equal(calls[1], 'https://api.deepseek.com/chat/completions');
  });

  it('falls back after an Ollama timeout without exposing the internal URL', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama.internal:11434';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    delete process.env.AI_API_KEY;
    delete process.env.GIGACHAT_AUTH_KEY;
    delete process.env.YANDEX_AI_API_KEY;
    delete process.env.YANDEX_FOLDER_ID;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      if (String(input).includes('ollama.internal')) throw new DOMException('timeout at http://ollama.internal:11434', 'TimeoutError');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ после таймаута' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'auto', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Ответ после таймаута');
    assert.equal(JSON.stringify(result).includes('ollama.internal'), false);
  });

  it('falls back when Ollama reports that the requested model is not installed', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama.internal:11434';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    delete process.env.AI_API_KEY;
    delete process.env.GIGACHAT_AUTH_KEY;
    delete process.env.YANDEX_AI_API_KEY;
    delete process.env.YANDEX_FOLDER_ID;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      if (String(input).includes('ollama.internal')) return new Response('model not found', { status: 404 });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ резервной модели' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'auto', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Ответ резервной модели');
  });

  it('shows an explicit not-configured state when every provider is absent', async () => {
    process.env.OLLAMA_ENABLED = 'false';
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.AI_API_KEY;
    delete process.env.GIGACHAT_AUTH_KEY;
    delete process.env.YANDEX_AI_API_KEY;
    delete process.env.YANDEX_FOLDER_ID;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      throw new TypeError('network must not be called');
    }) as typeof fetch;

    const status = assistantProviderStatus();
    assert.equal(status.ollama, false);
    assert.equal(status.gigachat, false);
    assert.equal(status.deepseek, false);
    assert.equal(status.alice, false);

    const result = await answerAssistant({ provider: 'auto', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'unavailable');
    assert.match(result.answer, /Ассистент не настроен/);
    assert.equal(calls, 0);
  });

  it('returns a controlled response when no provider is configured or reachable', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama.internal:11434';
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.AI_API_KEY;
    delete process.env.GIGACHAT_AUTH_KEY;
    delete process.env.YANDEX_AI_API_KEY;
    delete process.env.YANDEX_FOLDER_ID;
    globalThis.fetch = (async () => { throw new TypeError('network failure'); }) as typeof fetch;

    const result = await answerAssistant({ provider: 'auto', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'unavailable');
    assert.match(result.answer, /временно недоступен/);
    assert.equal(JSON.stringify(result).includes('ollama.internal'), false);
  });
});

describe('SPK public AI provider configuration', () => {
  it('uses OpenAI-compatible AI_API settings and includes supplied public context', async () => {
    process.env.AI_API_KEY = 'test-ai-key';
    process.env.AI_API_BASE_URL = 'https://ai.example.test/v1';
    process.env.AI_MODEL = 'test-public-model';
    delete process.env.DEEPSEEK_API_KEY;
    let requestUrl = '';
    let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requestUrl = String(input);
      payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Публичный ответ' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Какие новости?', context: 'Объявление: проверка электросетей' });
    assert.equal(result.answer, 'Публичный ответ');
    assert.equal(requestUrl, 'https://ai.example.test/v1/chat/completions');
    assert.equal(payload.model, 'test-public-model');
    assert.ok(payload.messages.some((m: any) => String(m.content).includes('проверка электросетей')));
  });
});

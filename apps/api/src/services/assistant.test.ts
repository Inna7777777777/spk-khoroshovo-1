import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { answerAssistant, assistantProviderStatus } from './assistant.js';

const envKeys = [
  'AI_PRIMARY_PROVIDER', 'YANDEX_API_KEY', 'YANDEX_AI_API_KEY', 'YANDEX_FOLDER_ID',
  'YANDEX_MODEL_URI', 'YANDEX_AI_MODEL', 'DEEPSEEK_API_KEY', 'AI_API_KEY',
  'AI_API_BASE_URL', 'DEEPSEEK_MODEL', 'AI_MODEL', 'AI_PROVIDER_TIMEOUT_MS',
  'OLLAMA_ENABLED', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL',
  'GIGACHAT_AUTH_KEY', 'GIGACHAT_SCOPE', 'GIGACHAT_MODEL',
] as const;
const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;

beforeEach(() => {
  for (const key of envKeys) delete process.env[key];
  globalThis.fetch = originalFetch;
});

after(() => {
  for (const key of envKeys) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  globalThis.fetch = originalFetch;
});

describe('SPK multi-provider assistant', () => {
  it('rejects empty, oversized and obvious personal-data messages before network calls', async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls += 1; throw new Error('must not call provider'); }) as typeof fetch;
    await assert.rejects(() => answerAssistant({ message: ' ' }), /ASSISTANT_MESSAGE_INVALID/);
    await assert.rejects(() => answerAssistant({ message: 'x'.repeat(4001) }), /ASSISTANT_MESSAGE_INVALID/);
    await assert.rejects(() => answerAssistant({ message: 'Мой телефон +7 999 123-45-67' }), /ASSISTANT_PERSONAL_DATA_BLOCKED/);
    assert.equal(calls, 0);
  });

  it('uses Yandex AI Studio OpenAI-compatible endpoint and required headers', async () => {
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    process.env.YANDEX_MODEL_URI = 'gpt://folder-test/yandexgpt/latest';
    let url = '';
    let init: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      url = String(input); init = options;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Yandex' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'yandex', message: 'Какие новости?' });
    const headers = new Headers(init?.headers);
    const payload = JSON.parse(String(init?.body));
    assert.equal(result.provider, 'yandex');
    assert.equal(result.answer, 'Ответ Yandex');
    assert.equal(url, 'https://ai.api.cloud.yandex.net/v1/chat/completions');
    assert.equal(headers.get('authorization'), 'Api-Key test-yandex-key');
    assert.equal(headers.get('openai-project'), 'folder-test');
    assert.equal(payload.model, 'gpt://folder-test/yandexgpt/latest');
  });

  it('uses the official DeepSeek endpoint and configured model', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    process.env.DEEPSEEK_MODEL = 'deepseek-chat';
    let url = '';
    let payload: any;
    let init: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      url = String(input); init = options; payload = JSON.parse(String(options?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ DeepSeek' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'deepseek', message: 'Как пользоваться порталом?' });
    const headers = new Headers(init?.headers);
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Ответ DeepSeek');
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(headers.get('authorization'), 'Bearer test-deepseek-key');
    assert.equal(payload.model, 'deepseek-chat');
  });

  it('defaults to Yandex and falls back to DeepSeek after an upstream error', async () => {
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      if (String(input).includes('ai.api.cloud.yandex.net')) return new Response('temporary failure', { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Резервный ответ DeepSeek' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ message: 'Как работает кооператив?' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Резервный ответ DeepSeek');
    assert.deepEqual(calls, [
      'https://ai.api.cloud.yandex.net/v1/chat/completions',
      'https://api.deepseek.com/chat/completions',
    ]);
  });

  it('falls back to DeepSeek when the primary provider times out', async () => {
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      if (String(input).includes('ai.api.cloud.yandex.net')) throw new DOMException('timed out', 'TimeoutError');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ после таймаута' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ message: 'Как узнать дату собрания?' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Ответ после таймаута');
    assert.equal(calls.length, 2);
  });

  it('can reverse provider priority and fall back from DeepSeek to Yandex', async () => {
    process.env.AI_PRIMARY_PROVIDER = 'deepseek';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      if (String(input).includes('api.deepseek.com')) return new Response('unavailable', { status: 502 });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Yandex после fallback' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ message: 'Что опубликовано?' });
    assert.equal(result.provider, 'yandex');
    assert.equal(result.answer, 'Ответ Yandex после fallback');
    assert.ok(calls[0]?.includes('api.deepseek.com'));
    assert.ok(calls[1]?.includes('ai.api.cloud.yandex.net'));
  });

  it('reports provider availability without exposing credentials', () => {
    process.env.YANDEX_API_KEY = 'secret-yandex';
    process.env.YANDEX_FOLDER_ID = 'folder-secret';
    process.env.DEEPSEEK_API_KEY = 'secret-deepseek';
    const status = assistantProviderStatus();
    assert.equal(status.primaryProvider, 'yandex');
    assert.equal(status.yandex, true);
    assert.equal(status.deepseek, true);
    assert.equal(status.enabled, true);
    assert.equal(JSON.stringify(status).includes('secret-'), false);
  });

  it('reports local Ollama availability without exposing credentials', () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    const status = assistantProviderStatus();
    assert.equal(status.ollama, true);
    assert.equal(JSON.stringify(status).includes('11434'), false);
  });

  it('preserves the existing local Ollama provider for explicit selection', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.OLLAMA_MODEL = 'llama3.2:3b';
    let requestUrl = '';
    let requestInit: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requestUrl = String(input); requestInit = init;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ локальной модели' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'ollama', message: 'Как пользоваться форумом?' });
    assert.equal(result.provider, 'ollama');
    assert.equal(result.answer, 'Ответ локальной модели');
    assert.equal(requestUrl, 'http://ollama:11434/v1/chat/completions');
    assert.equal(new Headers(requestInit?.headers).get('authorization'), 'Bearer ollama');
    assert.equal(JSON.parse(String(requestInit?.body)).model, 'llama3.2:3b');
  });

  it('keeps Ollama as a tertiary fallback when no cloud provider is configured', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Ollama' } }] }), { status: 200 })) as typeof fetch;
    const result = await answerAssistant({ message: 'Нужна справка' });
    assert.equal(result.provider, 'ollama');
    assert.equal(result.answer, 'Ответ Ollama');
  });

  it('preserves legacy AI_API_BASE_URL settings while defaulting to the official DeepSeek host', async () => {
    process.env.AI_API_KEY = 'test-ai-key';
    process.env.AI_API_BASE_URL = 'https://ai.example.test/v1';
    process.env.AI_MODEL = 'test-public-model';
    let requestUrl = '';
    let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requestUrl = String(input); payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Публичный ответ' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'deepseek', message: 'Какие новости?', context: 'Объявление: проверка электросетей' });
    assert.equal(result.answer, 'Публичный ответ');
    assert.equal(requestUrl, 'https://ai.example.test/v1/chat/completions');
    assert.equal(payload.model, 'test-public-model');
    assert.ok(payload.messages.some((m: any) => String(m.content).includes('проверка электросетей')));
  });

  it('returns a controlled not-configured state when no provider is available', async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls += 1; throw new Error('must not call provider'); }) as typeof fetch;
    const status = assistantProviderStatus();
    assert.equal(status.enabled, false);
    const result = await answerAssistant({ message: 'Как обратиться в СПК?' });
    assert.equal(result.provider, 'unavailable');
    assert.match(result.answer, /Ассистент не настроен/);
    assert.equal(calls, 0);
  });

  it('returns a controlled response when configured providers are unavailable', async () => {
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    globalThis.fetch = (async () => { throw new TypeError('network failure'); }) as typeof fetch;
    const result = await answerAssistant({ message: 'Как обратиться в СПК?' });
    assert.equal(result.provider, 'unavailable');
    assert.match(result.answer, /временно недоступен/);
  });
});

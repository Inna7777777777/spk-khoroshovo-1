import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { answerAssistant, assistantProviderStatus } from './assistant.js';

const envKeys = [
  'AI_PRIMARY_PROVIDER', 'YANDEX_API_KEY', 'YANDEX_AI_API_KEY', 'YANDEX_FOLDER_ID',
  'YANDEX_MODEL_URI', 'YANDEX_AI_MODEL', 'DEEPSEEK_API_KEY', 'AI_API_KEY',
  'DEEPSEEK_MODEL', 'DEEPSEEK_BASE_URL', 'AI_MODEL', 'AI_PROVIDER_TIMEOUT_MS', 'OLLAMA_ENABLED', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL',
  'GIGACHAT_AUTH_KEY', 'GIGACHAT_SCOPE',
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

  it('defaults Yandex AI Studio model URI when the setting is missing or whitespace-only', async () => {
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    let payload: any;
    globalThis.fetch = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Yandex' } }] }), { status: 200 });
    }) as typeof fetch;

    for (const configured of [undefined, '', '   ']) {
      if (configured === undefined) delete process.env.YANDEX_MODEL_URI;
      else process.env.YANDEX_MODEL_URI = configured;
      const result = await answerAssistant({ provider: 'yandex', message: 'Проверка модели Yandex' });
      assert.equal(result.provider, 'yandex');
      assert.equal(payload.model, 'gpt://folder-test/yandexgpt-lite/latest');
    }
  });

  it('uses the official DeepSeek endpoint', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    process.env.DEEPSEEK_MODEL = 'deepseek-flash';
    let url = '';
    let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      url = String(input); payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ DeepSeek' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ provider: 'deepseek', message: 'Как пользоваться порталом?' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.answer, 'Ответ DeepSeek');
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(payload.model, 'deepseek-flash');
  });

  it('defaults DeepSeek to deepseek-chat when no model override is configured', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-deepseek-key';
    let payload: any;
    globalThis.fetch = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ DeepSeek' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Проверь публичную информацию.' });
    assert.equal(result.provider, 'deepseek');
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
    assert.deepEqual(calls, [
      'https://ai.api.cloud.yandex.net/v1/chat/completions',
      'https://api.deepseek.com/chat/completions',
    ]);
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
    assert.equal(calls[0], 'https://api.deepseek.com/chat/completions');
    assert.equal(calls[1], 'https://ai.api.cloud.yandex.net/v1/chat/completions');
  });

  it('auto-detects Groq from a gsk_ key and uses its default model', async () => {
    process.env.DEEPSEEK_API_KEY = 'gsk_test-groq-key';
    let url = ''; let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      url = String(input); payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Groq' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Проверка Groq' });
    assert.equal(result.provider, 'groq');
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(payload.model, 'llama-3.3-70b-versatile');
  });

  it('auto-detects Mistral from DEEPSEEK_BASE_URL and uses its default model', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-mistral-key';
    process.env.DEEPSEEK_BASE_URL = 'https://mistral.ai';
    let url = ''; let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      url = String(input); payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Mistral' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Проверка Mistral' });
    assert.equal(result.provider, 'mistral');
    assert.equal(url, 'https://api.mistral.ai/v1/chat/completions');
    assert.equal(payload.model, 'mistral-small-latest');
  });

  it('auto-detects Ollama and works without an API key', async () => {
    process.env.DEEPSEEK_BASE_URL = 'http://localhost:11434/v1';
    let url = ''; let auth = ''; let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      url = String(input); auth = new Headers(init?.headers).get('authorization') || ''; payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Ollama' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Проверка Ollama' });
    assert.equal(result.provider, 'ollama');
    assert.equal(url, 'http://localhost:11434/v1/chat/completions');
    assert.equal(auth, 'Bearer ollama');
    assert.equal(payload.model, 'qwen2.5:7b');
  });

  it('uses the default DeepSeek endpoint and model for an sk-style key', async () => {
    process.env.DEEPSEEK_API_KEY = 'sk-test-deepseek-key';
    let url = ''; let payload: any;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      url = String(input); payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ DeepSeek' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Проверка DeepSeek' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(payload.model, 'deepseek-chat');
  });

  it('reports only non-secret provider configuration status', () => {
    process.env.YANDEX_API_KEY = 'secret-yandex';
    process.env.YANDEX_FOLDER_ID = 'folder-secret';
    process.env.DEEPSEEK_API_KEY = 'secret-deepseek';
    const status = assistantProviderStatus();
    assert.equal(status.primaryProvider, 'yandex');
    assert.equal(status.yandex, true);
    assert.equal(status.deepseek, true);
    assert.equal(JSON.stringify(status).includes('secret-'), false);
  });

  it('returns a controlled unavailable result when no provider is configured', async () => {
    const result = await answerAssistant({ message: 'Как обратиться в СПК?' });
    assert.equal(result.provider, 'unavailable');
    assert.match(result.answer, /временно недоступен/);
  });
  it('uses Ollama as the first automatic provider when configured, then falls back to Yandex', async () => {
    process.env.AI_PRIMARY_PROVIDER = 'ollama';
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5:7b';
    process.env.YANDEX_API_KEY = 'test-yandex-key';
    process.env.YANDEX_FOLDER_ID = 'folder-test';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      if (String(input).startsWith('http://ollama:11434/')) {
        return new Response('Ollama unavailable', { status: 503 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ответ Yandex после Ollama' } }] }), { status: 200 });
    }) as typeof fetch;

    const result = await answerAssistant({ message: 'Как работает личный кабинет?' });
    assert.equal(result.provider, 'yandex');
    assert.equal(result.answer, 'Ответ Yandex после Ollama');
    assert.deepEqual(calls, [
      'http://ollama:11434/v1/chat/completions',
      'https://ai.api.cloud.yandex.net/v1/chat/completions',
    ]);
  });

  it('reports Ollama as the primary provider only when enabled', () => {
    process.env.AI_PRIMARY_PROVIDER = 'ollama';
    process.env.OLLAMA_ENABLED = 'true';
    assert.equal(assistantProviderStatus().primaryProvider, 'ollama');
    process.env.OLLAMA_ENABLED = 'false';
    assert.equal(assistantProviderStatus().primaryProvider, 'yandex');
  });

});

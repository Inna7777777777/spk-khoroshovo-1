import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { answerAssistant, assistantProviderStatus, validateOllamaBaseUrl } from './assistant.js';

const envKeys = [
  'AI_PROVIDER_TIMEOUT_MS', 'OLLAMA_ENABLED', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL',
  'YANDEX_API_KEY', 'YANDEX_FOLDER_ID', 'YANDEX_MODEL_URI',
  'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL',
  'GEMINI_API_KEY', 'GEMINI_MODEL',
  'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL',
  'OPENAI_API_KEY', 'OPENAI_MODEL',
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

const success = (answer: string) => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 });

describe('SPK unified AI provider adapter', () => {
  it('uses the exact priority Ollama, Yandex, DeepSeek, Gemini, Anthropic, OpenAI', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.YANDEX_API_KEY = 'yandex-key'; process.env.YANDEX_FOLDER_ID = 'folder';
    process.env.DEEPSEEK_API_KEY = 'deepseek-key';
    process.env.GEMINI_API_KEY = 'gemini-key';
    process.env.ANTHROPIC_API_KEY = 'anthropic-key';
    process.env.OPENAI_API_KEY = 'openai-key';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      const hostname = new URL(String(input)).hostname;
      if (hostname === 'ollama') return new Response('offline', { status: 503 });
      if (hostname === 'ai.api.cloud.yandex.net') return new Response('offline', { status: 503 });
      if (hostname === 'api.deepseek.com') return new Response('offline', { status: 503 });
      if (hostname === 'generativelanguage.googleapis.com') return new Response('offline', { status: 503 });
      if (hostname === 'api.anthropic.com') return new Response('offline', { status: 503 });
      return success('OpenAI final fallback');
    }) as typeof fetch;
    const result = await answerAssistant({ message: 'Объясни публичные правила кооператива.' });
    assert.equal(result.provider, 'openai');
    assert.equal(result.answer, 'OpenAI final fallback');
    assert.deepEqual(calls, [
      'http://ollama:11434/v1/chat/completions',
      'https://ai.api.cloud.yandex.net/v1/chat/completions',
      'https://api.deepseek.com/chat/completions',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      'https://api.anthropic.com/v1/messages',
      'https://api.openai.com/v1/chat/completions',
    ]);
  });


  it('accepts only explicitly local Ollama URLs on the Ollama port', () => {
    const valid = [
      'http://ollama:11434',
      'http://localhost:11434/',
      'https://localhost:11434/v1',
      'http://127.0.0.1:11434',
      'http://10.12.0.5:11434',
      'http://172.20.0.4:11434',
      'http://192.168.1.20:11434',
      'http://[::1]:11434',
      'http://[fd00::10]:11434',
    ];
    for (const value of valid) assert.doesNotThrow(() => validateOllamaBaseUrl(value), value);
    assert.equal(validateOllamaBaseUrl('http://ollama:11434/v1'), 'http://ollama:11434/v1');
  });

  it('rejects public, metadata, link-local and unapproved DNS hosts', () => {
    const invalid = [
      'http://example.com:11434',
      'https://8.8.8.8:11434',
      'http://169.254.169.254:11434/latest/meta-data',
      'http://169.254.10.2:11434',
      'http://0.0.0.0:11434',
      'http://224.0.0.1:11434',
      'http://[fe80::1]:11434',
      'http://attacker.internal.example:11434',
    ];
    for (const value of invalid) assert.throws(() => validateOllamaBaseUrl(value), /ASSISTANT_OLLAMA_URL_INVALID/, value);
  });

  it('rejects unsupported protocols, userinfo, ports, paths, query and fragments', () => {
    const invalid = [
      'ftp://ollama:11434',
      'file://ollama:11434',
      'http://user:pass@ollama:11434',
      'http://ollama:80',
      'http://ollama:11435',
      'http://ollama',
      'http://ollama:11434/admin',
      'http://ollama:11434/?target=http://169.254.169.254',
      'http://ollama:11434/#fragment',
    ];
    for (const value of invalid) assert.throws(() => validateOllamaBaseUrl(value), /ASSISTANT_OLLAMA_URL_INVALID/, value);
  });

  it('marks Ollama unavailable when its configured endpoint fails validation', () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://169.254.169.254:11434';
    assert.equal(assistantProviderStatus().providers.ollama, false);
  });

  it('does not treat a hostname embedded in another URL component as a provider host', () => {
    const deceptiveUrls = [
      'https://ai.api.cloud.yandex.net.attacker.example/',
      'https://attacker.example/ai.api.cloud.yandex.net',
      'https://ai.api.cloud.yandex.net@attacker.example/',
      'https://attacker.example/?next=https://api.deepseek.com',
    ];
    for (const value of deceptiveUrls) {
      const hostname = new URL(value).hostname;
      assert.notEqual(hostname, 'ai.api.cloud.yandex.net');
      assert.notEqual(hostname, 'api.deepseek.com');
    }
  });

  it('does not call unconfigured cloud providers and reports only safe status', () => {
    const status = assistantProviderStatus();
    assert.deepEqual(status.providers, { ollama: false, yandex: false, deepseek: false, gemini: false, anthropic: false, openai: false });
    assert.equal(status.enabled, false);
    assert.equal(JSON.stringify(status).includes('key'), false);
  });

  it('enables cloud providers only when their own .env key is present', () => {
    process.env.DEEPSEEK_API_KEY = 'deepseek-key';
    process.env.GEMINI_API_KEY = 'gemini-key';
    process.env.ANTHROPIC_API_KEY = 'anthropic-key';
    process.env.OPENAI_API_KEY = 'openai-key';
    const status = assistantProviderStatus();
    assert.deepEqual(status.providers, { ollama: false, yandex: false, deepseek: true, gemini: true, anthropic: true, openai: true });
    assert.equal(status.primaryProvider, 'deepseek');
  });

  it('uses Yandex AI Studio with its required headers', async () => {
    process.env.YANDEX_API_KEY = 'yandex-key'; process.env.YANDEX_FOLDER_ID = 'folder';
    let url = ''; let init: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      url = String(input); init = options; return success('Yandex answer');
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'yandex', message: 'Публичный вопрос' });
    const headers = new Headers(init?.headers);
    assert.equal(result.provider, 'yandex');
    assert.equal(url, 'https://ai.api.cloud.yandex.net/v1/chat/completions');
    assert.equal(headers.get('authorization'), 'Api-Key yandex-key');
    assert.equal(headers.get('openai-project'), 'folder');
  });

  it('uses DeepSeek official endpoint', async () => {
    process.env.DEEPSEEK_API_KEY = 'deepseek-key';
    let url = '';
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => { url = String(input); return success('DeepSeek answer'); }) as typeof fetch;
    const result = await answerAssistant({ provider: 'deepseek', message: 'Публичный вопрос' });
    assert.equal(result.provider, 'deepseek');
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
  });

  it('uses Gemini generateContent API and x-goog-api-key header', async () => {
    process.env.GEMINI_API_KEY = 'gemini-key';
    let url = ''; let init: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      url = String(input); init = options;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini answer' }] } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'gemini', message: 'Публичный вопрос' });
    assert.equal(result.provider, 'gemini');
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.equal(new Headers(init?.headers).get('x-goog-api-key'), 'gemini-key');
  });

  it('uses Anthropic Messages API', async () => {
    process.env.ANTHROPIC_API_KEY = 'anthropic-key';
    let url = ''; let init: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      url = String(input); init = options;
      return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Claude answer' }] }), { status: 200 });
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'anthropic', message: 'Публичный вопрос' });
    assert.equal(result.provider, 'anthropic');
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(new Headers(init?.headers).get('x-api-key'), 'anthropic-key');
  });

  it('uses OpenAI Chat Completions API', async () => {
    process.env.OPENAI_API_KEY = 'openai-key';
    let url = ''; let init: RequestInit | undefined;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      url = String(input); init = options; return success('GPT answer');
    }) as typeof fetch;
    const result = await answerAssistant({ provider: 'openai', message: 'Публичный вопрос' });
    assert.equal(result.provider, 'openai');
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer openai-key');
  });

  it('routes personal and closed financial data only to local Ollama', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.YANDEX_API_KEY = 'yandex-key'; process.env.YANDEX_FOLDER_ID = 'folder';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => { calls.push(String(input)); return success('Локальный ответ'); }) as typeof fetch;
    const result = await answerAssistant({ message: 'Проверь задолженность по взносам по участку 200.' });
    assert.equal(result.provider, 'ollama');
    assert.deepEqual(calls, ['http://ollama:11434/v1/chat/completions']);
  });

  it('fails closed for sensitive data when Ollama is not available', async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls += 1; return success('must not be called'); }) as typeof fetch;
    await assert.rejects(() => answerAssistant({ message: 'Проверь задолженность по взносам.' }), /ASSISTANT_SENSITIVE_DATA_LOCAL_ONLY/);
    assert.equal(calls, 0);
  });

  it('blocks explicit cloud-provider selection for sensitive data', async () => {
    process.env.OPENAI_API_KEY = 'openai-key';
    let calls = 0;
    globalThis.fetch = (async () => { calls += 1; return success('must not be called'); }) as typeof fetch;
    await assert.rejects(() => answerAssistant({ provider: 'openai', message: 'Мой телефон +7 999 123-45-67' }), /ASSISTANT_SENSITIVE_DATA_LOCAL_ONLY/);
    assert.equal(calls, 0);
  });

  it('keeps local Ollama as the only destination when private details are in history or context', async () => {
    process.env.OLLAMA_ENABLED = 'true';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.OPENAI_API_KEY = 'openai-key';
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => { calls.push(String(input)); return success('local'); }) as typeof fetch;
    const result = await answerAssistant({ message: 'Что мне делать?', history: [{ role: 'user', content: 'Мой телефон +7 999 123-45-67' }], context: 'Сведения о взносах и задолженности' });
    assert.equal(result.provider, 'ollama');
    assert.deepEqual(calls, ['http://ollama:11434/v1/chat/completions']);
  });

  it('rejects invalid input and returns controlled unavailable for public prompts without configured providers', async () => {
    await assert.rejects(() => answerAssistant({ message: ' ' }), /ASSISTANT_MESSAGE_INVALID/);
    await assert.rejects(() => answerAssistant({ message: 'x'.repeat(4001) }), /ASSISTANT_MESSAGE_INVALID/);
    const result = await answerAssistant({ message: 'Как обратиться в кооператив?' });
    assert.equal(result.provider, 'unavailable');
    assert.match(result.answer, /временно недоступен/);
  });
});

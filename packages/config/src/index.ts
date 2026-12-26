export const SPK_REQUISITES = {
  fullName: 'Садоводческий потребительский кооператив «Хорошово-1»',
  shortName: 'СПК «Хорошово-1»',
  inn: '',
  kpp: '',
  ogrn: '',
  parentMassifCadastral: '50:34:0010510:677',
  baseAreaSotka: 12,
} as const;

export const UNVERIFIED_EMPTY_PLOTS_COUNT = 16;

export const PLOT_LEGAL_STATUSES = [
  'UNKNOWN',
  'OWNERSHIP',
  'LEASE',
  'USER_WITHOUT_RIGHT',
] as const;

export type PlotLegalStatus = (typeof PLOT_LEGAL_STATUSES)[number];

// Server-side OpenAI-compatible secondary AI provider defaults.
export const SECONDARY_AI_PROVIDER_DEFAULTS = {
  DEEPSEEK_BASE_URL: 'https://deepseek.com',
  DEEPSEEK_MODEL: 'deepseek-chat',
  GROQ_BASE_URL: 'https://groq.com',
  GROQ_MODEL: 'llama-3.3-70b-versatile',
  MISTRAL_BASE_URL: 'https://mistral.ai',
  MISTRAL_MODEL: 'mistral-small-latest',
  OLLAMA_MODEL: 'qwen2.5:7b',
} as const;

// Yandex AI Studio model used when no explicit model URI is configured.
export const YANDEX_AI_DEFAULTS = {
  MODEL_URI_SUFFIX: 'yandexgpt-lite/latest',
} as const;

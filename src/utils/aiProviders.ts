export type AiProviderId =
  | 'auto'
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'deepseek'
  | 'anthropic'
  | 'mistral'
  | 'xai'
  | 'together'
  | 'cerebras'
  | 'custom';

export interface AiProviderSpec {
  id: AiProviderId;
  label: string;
  protocol: 'gemini' | 'anthropic' | 'openai_compatible';
  defaultBaseUrl: string;
  defaultExternalModel: string;
  keyHint: string;
  models: Array<{ value: string; label: string }>;
}

export const AI_PROVIDER_SPECS: Record<Exclude<AiProviderId, 'auto'>, AiProviderSpec> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini (AI Studio / Google Cloud)',
    protocol: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultExternalModel: 'gemini-4-hydrogen',
    keyHint: 'Biasanya diawali AIza...',
    models: [
      { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Cepat & Standar)' },
      { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Ringan & Cepat)' },
      { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
      { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
      { value: 'gemini-4-neon', label: 'Gemini 4 Neon (Analisis Mendalam · Paid Key)' },
    ],
  },
  openai: {
    id: 'openai',
    label: 'OpenAI (ChatGPT / GPT-4o)',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultExternalModel: 'gpt-4o-mini',
    keyHint: 'Biasanya diawali sk-... atau sk-proj-...',
    models: [
      { value: 'gpt-4o-mini', label: 'GPT-4o Mini (Cepat & Hemat)' },
      { value: 'gpt-4o', label: 'GPT-4o (Standar Tinggi)' },
      { value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
      { value: 'gpt-4.1', label: 'GPT-4.1' },
    ],
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (Multi-Model Gateway)',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultExternalModel: 'google/gemini-2.5-flash',
    keyHint: 'Biasanya diawali sk-or-v1-...',
    models: [
      { value: 'google/gemini-2.5-flash', label: 'Google: Gemini 2.5 Flash' },
      { value: 'openai/gpt-4o-mini', label: 'OpenAI: GPT-4o Mini' },
      { value: 'anthropic/claude-3.5-sonnet', label: 'Anthropic: Claude 3.5 Sonnet' },
      { value: 'deepseek/deepseek-chat', label: 'DeepSeek: DeepSeek Chat' },
      { value: 'meta-llama/llama-3.3-70b-instruct', label: 'Meta: Llama 3.3 70B' },
    ],
  },
  groq: {
    id: 'groq',
    label: 'Groq (Ultra-Fast Llama / Mixtral)',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultExternalModel: 'llama-3.3-70b-versatile',
    keyHint: 'Biasanya diawali gsk_...',
    models: [
      { value: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
      { value: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
      { value: 'qwen/qwen3-32b', label: 'Qwen 3 32B' },
    ],
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek AI',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultExternalModel: 'deepseek-chat',
    keyHint: 'Biasanya diawali sk-...',
    models: [
      { value: 'deepseek-chat', label: 'DeepSeek Chat (V3)' },
      { value: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)' },
    ],
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultExternalModel: 'claude-3-5-sonnet-latest',
    keyHint: 'Biasanya diawali sk-ant-...',
    models: [
      { value: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet' },
      { value: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku (Cepat)' },
      { value: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
    ],
  },
  mistral: {
    id: 'mistral',
    label: 'Mistral AI',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultExternalModel: 'mistral-small-latest',
    keyHint: 'Kunci API dari console.mistral.ai',
    models: [
      { value: 'mistral-small-latest', label: 'Mistral Small Latest' },
      { value: 'mistral-large-latest', label: 'Mistral Large Latest' },
    ],
  },
  xai: {
    id: 'xai',
    label: 'xAI (Grok)',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultExternalModel: 'grok-2-latest',
    keyHint: 'Biasanya diawali xai-...',
    models: [
      { value: 'grok-2-latest', label: 'Grok 2 Latest' },
      { value: 'grok-3-mini-beta', label: 'Grok 3 Mini' },
    ],
  },
  together: {
    id: 'together',
    label: 'Together AI',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    defaultExternalModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    keyHint: 'Kunci API dari api.together.xyz',
    models: [
      { value: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', label: 'Llama 3.3 70B Instruct Turbo' },
      { value: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 72B Instruct Turbo' },
    ],
  },
  cerebras: {
    id: 'cerebras',
    label: 'Cerebras',
    protocol: 'openai_compatible',
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    defaultExternalModel: 'llama-3.3-70b',
    keyHint: 'Biasanya diawali csk-...',
    models: [
      { value: 'llama-3.3-70b', label: 'Llama 3.3 70B' },
      { value: 'llama3.1-8b', label: 'Llama 3.1 8B' },
    ],
  },
  custom: {
    id: 'custom',
    label: 'Custom Endpoint (OpenAI-Compatible / Qwen / GLM / Lainnya)',
    protocol: 'openai_compatible',
    defaultBaseUrl: '',
    defaultExternalModel: 'gpt-4o-mini',
    keyHint: 'Masukkan API Key dan Base URL HTTPS endpoint Anda',
    models: [
      { value: 'gpt-4o-mini', label: 'gpt-4o-mini' },
      { value: 'qwen-plus', label: 'qwen-plus (Alibaba DashScope)' },
      { value: 'glm-4-flash', label: 'glm-4-flash (Zhipu GLM)' },
      { value: 'moonshot-v1-8k', label: 'moonshot-v1-8k (Kimi)' },
    ],
  },
};

export const AI_PROVIDER_SELECT_OPTIONS: Array<{ value: AiProviderId; label: string }> = [
  { value: 'auto', label: 'Deteksi Otomatis dari API Key (Disarankan)' },
  { value: 'gemini', label: AI_PROVIDER_SPECS.gemini.label },
  { value: 'openai', label: AI_PROVIDER_SPECS.openai.label },
  { value: 'openrouter', label: AI_PROVIDER_SPECS.openrouter.label },
  { value: 'groq', label: AI_PROVIDER_SPECS.groq.label },
  { value: 'deepseek', label: AI_PROVIDER_SPECS.deepseek.label },
  { value: 'anthropic', label: AI_PROVIDER_SPECS.anthropic.label },
  { value: 'mistral', label: AI_PROVIDER_SPECS.mistral.label },
  { value: 'xai', label: AI_PROVIDER_SPECS.xai.label },
  { value: 'together', label: AI_PROVIDER_SPECS.together.label },
  { value: 'cerebras', label: AI_PROVIDER_SPECS.cerebras.label },
  { value: 'custom', label: AI_PROVIDER_SPECS.custom.label },
];

export function detectProviderFromApiKey(
  apiKey: string,
  baseUrl?: string | null
): Exclude<AiProviderId, 'auto'> {
  const key = apiKey.trim();
  const cleanUrl = (baseUrl ?? '').trim().toLowerCase();

  if (cleanUrl) {
    if (cleanUrl.includes('openrouter.ai')) return 'openrouter';
    if (cleanUrl.includes('api.groq.com')) return 'groq';
    if (cleanUrl.includes('deepseek.com')) return 'deepseek';
    if (cleanUrl.includes('anthropic.com')) return 'anthropic';
    if (cleanUrl.includes('mistral.ai')) return 'mistral';
    if (cleanUrl.includes('api.x.ai')) return 'xai';
    if (cleanUrl.includes('together.xyz')) return 'together';
    if (cleanUrl.includes('cerebras.ai')) return 'cerebras';
    if (cleanUrl.includes('generativelanguage.googleapis.com')) return 'gemini';
    if (cleanUrl.includes('api.openai.com')) return 'openai';
    return 'custom';
  }

  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('xai-')) return 'xai';
  if (key.startsWith('csk-')) return 'cerebras';
  return 'openai';
}

export function getPresetModelsForProvider(
  provider: AiProviderId,
  currentModel?: string
): Array<{ value: string; label: string }> {
  const list: Array<{ value: string; label: string }> =
    provider === 'auto'
      ? [
          ...AI_PROVIDER_SPECS.gemini.models,
          ...AI_PROVIDER_SPECS.openai.models.slice(0, 2),
          ...AI_PROVIDER_SPECS.openrouter.models.slice(0, 2),
          ...AI_PROVIDER_SPECS.groq.models.slice(0, 1),
          ...AI_PROVIDER_SPECS.deepseek.models.slice(0, 1),
          ...AI_PROVIDER_SPECS.anthropic.models.slice(0, 1),
        ]
      : [...AI_PROVIDER_SPECS[provider].models];

  const trimmed = currentModel?.trim();
  if (trimmed && !list.some((m) => m.value === trimmed)) {
    list.unshift({ value: trimmed, label: `${trimmed} (Model Kustom)` });
  }
  return list;
}

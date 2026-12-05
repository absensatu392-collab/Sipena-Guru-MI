import { GoogleGenAI, Type, type Schema, type ThinkingLevel } from '@google/genai';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { appSettings } from '../src/db/schema.ts';
import {
  AI_PROVIDER_SPECS,
  detectProviderFromApiKey,
  type AiProviderId,
} from '../src/utils/aiProviders.ts';
import { validateSafeExternalBaseUrl } from './aiUrlSafety.ts';

export interface ResolvedAiConfig {
  apiKey: string;
  provider: Exclude<AiProviderId, 'auto'>;
  providerLabel: string;
  protocol: 'gemini' | 'anthropic' | 'openai_compatible';
  baseUrl: string;
  model: string;
  isCustomKey: boolean;
}

const VALID_PROVIDER_IDS = new Set<string>(Object.keys(AI_PROVIDER_SPECS));

const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

const ACTIVE_GEMINI_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
];

function isServerAliasModel(model: string): boolean {
  return model === 'gemini-4-hydrogen' || model === 'gemini-3.1-flash-lite';
}

function isDeprecatedGeminiModel(model: string): boolean {
  const lower = model.trim().toLowerCase();
  return (
    DEPRECATED_GEMINI_MODELS.has(lower) ||
    lower.startsWith('gemini-1.5-') ||
    lower.startsWith('gemini-2.0-')
  );
}

function resolveTargetModel(
  provider: Exclude<AiProviderId, 'auto'>,
  requestedModel: string | undefined,
  savedModel: string | undefined,
  isCustomKey: boolean
): string {
  const candidate = (requestedModel || savedModel || '').trim();

  if (provider === 'gemini') {
    if (
      !candidate ||
      isDeprecatedGeminiModel(candidate) ||
      (isCustomKey && !candidate.toLowerCase().includes('gemini'))
    ) {
      return AI_PROVIDER_SPECS.gemini.defaultExternalModel;
    }
    return candidate;
  }

  if (provider === 'openrouter') {
    if (!candidate || isServerAliasModel(candidate) || isDeprecatedGeminiModel(candidate)) {
      return AI_PROVIDER_SPECS.openrouter.defaultExternalModel;
    }
    if (candidate.startsWith('gemini-') && !candidate.includes('/')) {
      return `google/${candidate}`;
    }
    return candidate;
  }

  if (!candidate || isServerAliasModel(candidate) || candidate.toLowerCase().startsWith('gemini-')) {
    return AI_PROVIDER_SPECS[provider].defaultExternalModel;
  }

  return candidate;
}

export async function resolveUserAiConfig(params: {
  userId?: string;
  requestedModel?: string;
  overrideApiKey?: string;
  overrideProvider?: string;
  overrideBaseUrl?: string;
}): Promise<ResolvedAiConfig> {
  let savedKey = '';
  let savedProvider = 'auto';
  let savedBaseUrl = '';
  let savedModel = '';

  if (params.userId) {
    try {
      const [setting] = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.userId, params.userId))
        .limit(1);
      if (setting) {
        savedKey = setting.gemini_api_key?.trim() || '';
        savedProvider = setting.ai_provider?.trim() || 'auto';
        savedBaseUrl = setting.ai_base_url?.trim() || '';
        savedModel = setting.ai_model_default?.trim() || '';
      }
    } catch {
      // Fall back to environment defaults if settings lookup fails
    }
  }

  const effectiveKey = params.overrideApiKey !== undefined ? params.overrideApiKey.trim() : savedKey;
  const isCustomKey = effectiveKey.length > 0;

  if (!isCustomKey) {
    const serverKey = process.env.GEMINI_API_KEY?.trim();
    if (!serverKey || serverKey === 'MY_GEMINI_API_KEY') {
      throw new Error(
        'Kunci API AI belum dikonfigurasi. Masukkan Custom API Key Anda di menu Pengaturan atau atur GEMINI_API_KEY di server.'
      );
    }
    const model = resolveTargetModel('gemini', params.requestedModel, savedModel, false);
    return {
      apiKey: serverKey,
      provider: 'gemini',
      providerLabel: 'Google Gemini (Server SIPENA MI)',
      protocol: 'gemini',
      baseUrl: AI_PROVIDER_SPECS.gemini.defaultBaseUrl,
      model,
      isCustomKey: false,
    };
  }

  const rawProvider = (
    params.overrideProvider !== undefined ? params.overrideProvider : savedProvider
  )
    .trim()
    .toLowerCase();
  const rawBaseUrl = (
    params.overrideBaseUrl !== undefined ? params.overrideBaseUrl : savedBaseUrl
  ).trim();

  let provider: Exclude<AiProviderId, 'auto'>;
  if (rawProvider !== 'auto' && VALID_PROVIDER_IDS.has(rawProvider)) {
    provider = rawProvider as Exclude<AiProviderId, 'auto'>;
  } else {
    provider = detectProviderFromApiKey(effectiveKey, rawBaseUrl);
  }

  const spec = AI_PROVIDER_SPECS[provider];
  const baseUrl = rawBaseUrl
    ? validateSafeExternalBaseUrl(rawBaseUrl)
    : spec.defaultBaseUrl;

  if (!baseUrl) {
    throw Object.assign(
      new Error('Provider Custom Endpoint memerlukan Base URL HTTPS (misal: https://api.openai.com/v1).'),
      { statusCode: 400 }
    );
  }

  const model = resolveTargetModel(provider, params.requestedModel, savedModel, true);

  return {
    apiKey: effectiveKey,
    provider,
    providerLabel: spec.label,
    protocol: spec.protocol,
    baseUrl,
    model,
    isCustomKey: true,
  };
}

function schemaToExampleShape(schema: Schema): unknown {
  if (!schema) return 'string';
  if (schema.type === Type.OBJECT) {
    const obj: Record<string, unknown> = {};
    const props = schema.properties ?? {};
    for (const [k, child] of Object.entries(props)) {
      obj[k] = schemaToExampleShape(child);
    }
    return obj;
  }
  if (schema.type === Type.ARRAY) {
    return [schema.items ? schemaToExampleShape(schema.items) : 'string'];
  }
  if (schema.type === Type.INTEGER || schema.type === Type.NUMBER) {
    return 0;
  }
  if (schema.type === Type.BOOLEAN) {
    return true;
  }
  if (schema.enum && schema.enum.length > 0) {
    return schema.enum.join(' | ');
  }
  return 'string';
}

function buildJsonSystemInstruction(systemInstruction: string, schema: Schema): string {
  const shape = JSON.stringify(schemaToExampleShape(schema), null, 2);
  return [
    systemInstruction,
    'WAJIB FORMAT OUTPUT JSON:',
    'Balas HANYA dengan 1 objek JSON yang valid tanpa teks pengantar, tanpa penjelasan di luar JSON, dan tanpa blok markdown ```.',
    `Gunakan struktur dan nama field JSON PERSIS seperti skema berikut:\n${shape}`,
  ].join('\n\n');
}

function extractOpenAiContent(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };
  const content = record.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  return '';
}

function extractErrorDetail(rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // ignore non-json body
  }
  return rawBody.slice(0, 260);
}

async function callOpenAiCompatible(params: {
  config: ResolvedAiConfig;
  systemInstruction: string;
  prompt: string;
  expectJson: boolean;
}): Promise<string> {
  const endpoint = params.config.baseUrl.endsWith('/chat/completions')
    ? params.config.baseUrl
    : `${params.config.baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.config.apiKey}`,
    'Content-Type': 'application/json',
  };
  if (params.config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://sipena-mi.app';
    headers['X-Title'] = 'SIPENA MI';
  }

  const makeBody = (useJsonFormat: boolean) =>
    JSON.stringify({
      model: params.config.model,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.prompt },
      ],
      temperature: 0.4,
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    });

  let res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: makeBody(params.expectJson),
  });

  if (!res.ok && params.expectJson && res.status === 400) {
    const errText = await res.text();
    const lower = errText.toLowerCase();
    if (lower.includes('response_format') || lower.includes('json_object')) {
      res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: makeBody(false),
      });
    } else {
      throw new Error(`HTTP ${res.status}: ${extractErrorDetail(errText)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${extractErrorDetail(errText)}`);
  }

  const data = (await res.json()) as unknown;
  const text = extractOpenAiContent(data);
  if (!text.trim()) {
    throw new Error('Provider AI mengembalikan respons kosong.');
  }
  return text;
}

async function callAnthropic(params: {
  config: ResolvedAiConfig;
  systemInstruction: string;
  prompt: string;
}): Promise<string> {
  const endpoint = params.config.baseUrl.endsWith('/messages')
    ? params.config.baseUrl
    : `${params.config.baseUrl}/messages`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'x-api-key': params.config.apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: params.config.model,
      max_tokens: 8192,
      system: params.systemInstruction,
      messages: [{ role: 'user', content: params.prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${extractErrorDetail(errText)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = (data.content ?? [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text ?? '')
    .join('');

  if (!text.trim()) {
    throw new Error('Anthropic mengembalikan respons kosong.');
  }
  return text;
}

function getErrorLowerMessage(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).toLowerCase();
}

function isGeminiAuthError(lowerMsg: string): boolean {
  return (
    lowerMsg.includes('api_key_invalid') ||
    lowerMsg.includes('invalid_api_key') ||
    lowerMsg.includes('authentication_error') ||
    lowerMsg.includes('permission_denied') ||
    lowerMsg.includes('unauthorized') ||
    lowerMsg.includes('403') ||
    lowerMsg.includes('401')
  );
}

function isGeminiQuotaError(lowerMsg: string): boolean {
  return (
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('insufficient_quota') ||
    lowerMsg.includes('rate_limit') ||
    lowerMsg.includes('rate limit') ||
    lowerMsg.includes('429') ||
    lowerMsg.includes('quota')
  );
}

function isGeminiModelNotFoundError(lowerMsg: string): boolean {
  return (
    lowerMsg.includes('not_found') ||
    lowerMsg.includes('model_not_found') ||
    lowerMsg.includes('404') ||
    lowerMsg.includes('no longer available') ||
    lowerMsg.includes('is not found') ||
    lowerMsg.includes('not supported for generatecontent')
  );
}

function isGeminiTransientError(lowerMsg: string): boolean {
  return (
    lowerMsg.includes('503') ||
    lowerMsg.includes('unavailable') ||
    lowerMsg.includes('high demand') ||
    lowerMsg.includes('overloaded') ||
    lowerMsg.includes('500')
  );
}

function isThinkingUnsupportedError(lowerMsg: string): boolean {
  return (
    (lowerMsg.includes('400') || lowerMsg.includes('invalid_argument')) &&
    lowerMsg.includes('thinking')
  );
}

async function discoverGeminiTextModels(
  ai: GoogleGenAI,
  alreadyTried: Set<string>
): Promise<string[]> {
  try {
    const pager = await ai.models.list({ config: { pageSize: 50 } });
    const candidates: string[] = [];
    for await (const item of pager) {
      const rawName = (item.name || '').replace(/^models\//, '').trim();
      if (!rawName) continue;
      const lower = rawName.toLowerCase();
      if (!lower.startsWith('gemini-')) continue;
      if (isDeprecatedGeminiModel(rawName)) continue;
      if (alreadyTried.has(rawName)) continue;
      if (
        lower.includes('image') ||
        lower.includes('tts') ||
        lower.includes('live') ||
        lower.includes('transcribe') ||
        lower.includes('embedding') ||
        lower.includes('omni') ||
        lower.includes('genie') ||
        lower.includes('lyria') ||
        lower.includes('decision') ||
        lower.includes('antigravity') ||
        lower.includes('deep-research')
      ) {
        continue;
      }
      if (
        Array.isArray(item.supportedActions) &&
        item.supportedActions.length > 0 &&
        !item.supportedActions.includes('generateContent')
      ) {
        continue;
      }
      candidates.push(rawName);
    }
    candidates.sort((a, b) => {
      const score = (name: string) => {
        const l = name.toLowerCase();
        if (l.includes('hydrogen') || l.includes('flash-lite')) return 0;
        if (l.includes('flash')) return 1;
        return 2;
      };
      return score(a) - score(b);
    });
    return candidates.slice(0, 4);
  } catch {
    return [];
  }
}

async function runGeminiWithModelFallback(params: {
  apiKey: string;
  primaryModel: string;
  invoke: (ai: GoogleGenAI, model: string, allowThinking: boolean) => Promise<string>;
}): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const staticCandidates = Array.from(
    new Set(
      [params.primaryModel, ...ACTIVE_GEMINI_FALLBACK_MODELS].filter(
        (m) => m && !isDeprecatedGeminiModel(m)
      )
    )
  );

  const triedModels = new Set<string>();
  let quotaErr: unknown = null;
  let transientErr: unknown = null;
  let notFoundErr: unknown = null;
  let firstErr: unknown = null;

  const attemptModel = async (m: string, allowThinking: boolean): Promise<string | null> => {
    triedModels.add(m);
    try {
      const text = await params.invoke(ai, m, allowThinking);
      if (text.trim()) {
        return text;
      }
      return null;
    } catch (err) {
      const lower = getErrorLowerMessage(err);
      if (allowThinking && isThinkingUnsupportedError(lower)) {
        const retryText = await params.invoke(ai, m, false);
        if (retryText.trim()) {
          return retryText;
        }
        return null;
      }
      throw err;
    }
  };

  for (const m of staticCandidates) {
    try {
      const text = await attemptModel(m, true);
      if (text) {
        return { text, modelUsed: m };
      }
    } catch (err) {
      if (!firstErr) firstErr = err;
      const lower = getErrorLowerMessage(err);
      if (isGeminiAuthError(lower)) {
        throw err;
      }
      if (isGeminiQuotaError(lower)) {
        if (!quotaErr) quotaErr = err;
        continue;
      }
      if (isGeminiTransientError(lower)) {
        if (!transientErr) transientErr = err;
        continue;
      }
      if (isGeminiModelNotFoundError(lower)) {
        if (!notFoundErr) notFoundErr = err;
        continue;
      }
      throw err;
    }
  }

  // If static models were rejected as unavailable/404, discover supported models from the key
  if (notFoundErr && !quotaErr && !transientErr) {
    const discovered = await discoverGeminiTextModels(ai, triedModels);
    for (const m of discovered) {
      try {
        const text = await attemptModel(m, false);
        if (text) {
          return { text, modelUsed: m };
        }
      } catch (err) {
        const lower = getErrorLowerMessage(err);
        if (isGeminiAuthError(lower)) {
          throw err;
        }
        if (isGeminiQuotaError(lower)) {
          if (!quotaErr) quotaErr = err;
          continue;
        }
        if (isGeminiTransientError(lower)) {
          if (!transientErr) transientErr = err;
          continue;
        }
        if (isGeminiModelNotFoundError(lower)) {
          continue;
        }
        throw err;
      }
    }
  }

  throw (
    quotaErr ||
    transientErr ||
    notFoundErr ||
    firstErr ||
    new Error('Gagal menghasilkan respons dari Gemini.')
  );
}

export async function executeStructuredPrompt(params: {
  config: ResolvedAiConfig;
  prompt: string;
  systemInstruction: string;
  schema: Schema;
  thinkingConfig?: { thinkingLevel: ThinkingLevel };
}): Promise<string> {
  if (params.config.protocol === 'gemini') {
    const result = await runGeminiWithModelFallback({
      apiKey: params.config.apiKey,
      primaryModel: params.config.model,
      invoke: async (ai, model, allowThinking) => {
        const supportsThinking =
          allowThinking &&
          params.thinkingConfig &&
          (model.includes('gemini-4') || model.includes('gemini-3') || model.includes('flash') || model.includes('pro'));
        const response = await ai.models.generateContent({
          model,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.schema,
            ...(supportsThinking ? { thinkingConfig: params.thinkingConfig } : {}),
          },
        });
        return response.text ?? '';
      },
    });
    return result.text;
  }

  const jsonSystem = buildJsonSystemInstruction(params.systemInstruction, params.schema);

  if (params.config.protocol === 'anthropic') {
    return callAnthropic({
      config: params.config,
      systemInstruction: jsonSystem,
      prompt: params.prompt,
    });
  }

  return callOpenAiCompatible({
    config: params.config,
    systemInstruction: jsonSystem,
    prompt: params.prompt,
    expectJson: true,
  });
}

export async function executePlainConnectionTest(config: ResolvedAiConfig): Promise<{
  ok: true;
  provider: string;
  providerLabel: string;
  modelUsed: string;
  responseSnippet: string;
}> {
  let text = '';
  let modelUsed = config.model;
  if (config.protocol === 'gemini') {
    const result = await runGeminiWithModelFallback({
      apiKey: config.apiKey,
      primaryModel: config.model,
      invoke: async (ai, model) => {
        const response = await ai.models.generateContent({
          model,
          contents: 'Test connection. Reply with "OK".',
        });
        return response.text ?? '';
      },
    });
    text = result.text;
    modelUsed = result.modelUsed;
  } else if (config.protocol === 'anthropic') {
    text = await callAnthropic({
      config,
      systemInstruction: 'Reply concisely with OK.',
      prompt: 'Test connection. Reply with "OK".',
    });
  } else {
    text = await callOpenAiCompatible({
      config,
      systemInstruction: 'Reply concisely with OK.',
      prompt: 'Test connection. Reply with "OK".',
      expectJson: false,
    });
  }

  if (!text.trim()) {
    throw new Error('API mengembalikan respons kosong.');
  }

  return {
    ok: true,
    provider: config.provider,
    providerLabel: config.providerLabel,
    modelUsed,
    responseSnippet: text.trim().slice(0, 100),
  };
}

export function formatUniversalAiError(err: unknown, providerLabel = 'AI'): Error {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (isGeminiAuthError(lower)) {
    return Object.assign(
      new Error(
        `Autentikasi API Key (${providerLabel}) ditolak atau kunci tidak valid. Periksa kembali API Key dan pilihan Provider di menu Pengaturan.`
      ),
      { statusCode: 401 }
    );
  }
  if (isGeminiQuotaError(lower)) {
    return Object.assign(
      new Error(
        `Batas penggunaan atau kuota API (${providerLabel}) sedang tercapai. Tunggu beberapa saat atau periksa saldo kuota API Key Anda.`
      ),
      { statusCode: 429 }
    );
  }
  if (isGeminiModelNotFoundError(lower)) {
    return Object.assign(
      new Error(
        `Model AI yang dipilih tidak tersedia atau tidak didukung oleh kunci API (${providerLabel}). Pilih model yang sesuai di Pengaturan.`
      ),
      { statusCode: 400 }
    );
  }
  if (lower.includes('timeout') || lower.includes('waktu tunggu')) {
    return Object.assign(
      new Error(
        'Permintaan ke AI melebihi batas waktu tunggu. Coba gunakan tingkat kedalaman Ringkas atau ulangi beberapa saat lagi.'
      ),
      { statusCode: 504 }
    );
  }
  return new Error(`Gagal memproses permintaan ${providerLabel}: ${msg}`);
}

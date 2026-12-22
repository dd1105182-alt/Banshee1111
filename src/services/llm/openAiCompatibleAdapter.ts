import {
  formatCorsErrorMessage,
  performFetch,
  type LlmRequest,
  type LlmResponse,
  type ModelsListResponse,
} from './types.ts';
import type { ApiProfile } from '../../types/index.ts';

interface OpenAiChoice {
  message?: { content?: string | null };
  text?: string;
}

interface OpenAiResponsePayload {
  choices?: OpenAiChoice[];
  error?: { message?: string };
}

interface OpenAiModelsPayload {
  data?: { id?: string }[];
  error?: { message?: string };
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export async function callOpenAiCompatibleAdapter(req: LlmRequest): Promise<LlmResponse> {
  const { profile, messages, useProxy } = req;
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey.trim();

  if (!baseUrl) {
    return { text: '', raw: '', error: 'Не указан Base URL провайдера.' };
  }

  if (!apiKey && profile.preset !== 'custom') {
    return { text: '', raw: '', error: `Не указан API-ключ для профиля «${profile.name}».` };
  }

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (profile.preset === 'openrouter') {
    headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : '';
    headers['X-Title'] = 'Banshee Chronicle';
  }

  const payload = {
    model: profile.modelId.trim(),
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    temperature: req.temperature ?? profile.temperature,
    max_tokens: req.maxTokens ?? profile.maxTokens,
  };

  const result = await performFetch(
    endpoint,
    'POST',
    headers,
    JSON.stringify(payload),
    useProxy,
    45000,
    req.signal,
  );

  if (result.aborted) {
    return {
      text: '',
      raw: result.text,
      status: 499,
      aborted: true,
      error: result.text,
    };
  }

  if (result.isCorsError) {
    return {
      text: '',
      raw: result.text,
      isCorsError: true,
      error: formatCorsErrorMessage(baseUrl),
    };
  }

  if (!result.ok) {
    let message = `Ошибка API (HTTP ${result.status}).`;
    try {
      const parsed = JSON.parse(result.text) as OpenAiResponsePayload;
      if (parsed.error?.message) {
        message = `${parsed.error.message} (HTTP ${result.status})`;
      }
    } catch {
      if (result.text.trim()) {
        message = `${message} ${result.text.slice(0, 180)}`;
      }
    }
    return {
      text: '',
      raw: result.text,
      status: result.status,
      error: message,
    };
  }

  try {
    const parsed = JSON.parse(result.text) as OpenAiResponsePayload;
    const choice = Array.isArray(parsed?.choices) ? parsed.choices[0] : undefined;
    const content = choice?.message?.content ?? choice?.text ?? '';
    const text = typeof content === 'string' ? content.trim() : '';

    if (!text) {
      return {
        text: '',
        raw: result.text,
        status: result.status,
        error: 'Модель вернула пустой ответ.',
      };
    }

    return { text, raw: result.text, status: result.status };
  } catch {
    return {
      text: result.text.trim(),
      raw: result.text,
      status: result.status,
      error: 'Не удалось разобрать JSON-ответ OpenAI-compatible API.',
    };
  }
}

export async function listOpenAiModels(
  profile: ApiProfile,
  useProxy: boolean,
): Promise<ModelsListResponse> {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  if (!baseUrl) {
    return { models: [], error: 'Укажите Base URL для загрузки моделей.' };
  }

  const endpoint = baseUrl.endsWith('/models') ? baseUrl : `${baseUrl}/models`;
  const headers: Record<string, string> = {};
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  const result = await performFetch(endpoint, 'GET', headers, undefined, useProxy);

  if (result.isCorsError) {
    return { models: [], isCorsError: true, error: formatCorsErrorMessage(baseUrl) };
  }

  if (!result.ok) {
    return { models: [], error: `Не удалось получить /models (HTTP ${result.status}).` };
  }

  try {
    const parsed = JSON.parse(result.text) as OpenAiModelsPayload;
    const models = (parsed.data ?? [])
      .map((item) => (typeof item.id === 'string' ? item.id : ''))
      .filter((id) => id.length > 0)
      .sort();
    return { models };
  } catch {
    return { models: [], error: 'Некорректный JSON от эндпоинта /models.' };
  }
}

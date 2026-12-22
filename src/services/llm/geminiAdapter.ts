import {
  formatCorsErrorMessage,
  performFetch,
  type LlmRequest,
  type LlmResponse,
  type ModelsListResponse,
} from './types.ts';
import type { ApiProfile } from '../../types/index.ts';

interface GeminiPart {
  text?: string;
}

interface GeminiCandidate {
  content?: { parts?: GeminiPart[] };
  finishReason?: string;
}

interface GeminiApiPayload {
  candidates?: GeminiCandidate[];
  error?: { message?: string; code?: number };
}

interface GeminiModelsPayload {
  models?: { name?: string }[];
  error?: { message?: string };
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '') || 'https://generativelanguage.googleapis.com/v1beta';
}

export async function callGeminiAdapter(req: LlmRequest): Promise<LlmResponse> {
  const { profile, messages, useProxy } = req;
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey.trim();

  if (!apiKey) {
    return {
      text: '',
      raw: '',
      error: 'Не указан API-ключ для профиля Google Gemini.',
    };
  }

  const modelPath = profile.modelId.trim().replace(/^models\//, '') || 'gemini-2.5-flash';
  const endpoint = `${baseUrl}/models/${encodeURIComponent(modelPath)}:generateContent`;

  const systemParts = messages
    .filter((m) => m.role === 'system')
    .map((m) => ({ text: m.content }));

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const bodyObj: Record<string, unknown> = {
    contents: contents.length > 0 ? contents : [{ role: 'user', parts: [{ text: 'Привет' }] }],
    generationConfig: {
      temperature: req.temperature ?? profile.temperature,
      maxOutputTokens: req.maxTokens ?? profile.maxTokens,
    },
  };

  if (systemParts.length > 0) {
    bodyObj.systemInstruction = { parts: systemParts };
  }

  const result = await performFetch(
    endpoint,
    'POST',
    {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    JSON.stringify(bodyObj),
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
    let message = `Ошибка Google Gemini API (HTTP ${result.status}).`;
    try {
      const parsed = JSON.parse(result.text) as GeminiApiPayload;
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
    const parsed = JSON.parse(result.text) as GeminiApiPayload;
    const candidate = Array.isArray(parsed?.candidates) ? parsed.candidates[0] : undefined;
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const text = parts
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();

    if (!text) {
      return {
        text: '',
        raw: result.text,
        status: result.status,
        error: 'Ответ модели пуст или заблокирован фильтрами.',
      };
    }

    return { text, raw: result.text, status: result.status };
  } catch {
    return {
      text: result.text.trim(),
      raw: result.text,
      status: result.status,
      error: 'Не удалось разобрать JSON-ответ Google Gemini API.',
    };
  }
}

export async function listGeminiModels(
  profile: ApiProfile,
  useProxy: boolean,
): Promise<ModelsListResponse> {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey.trim();
  if (!apiKey) {
    return { models: [], error: 'Укажите API-ключ для загрузки списка моделей.' };
  }

  const endpoint = `${baseUrl}/models`;
  const result = await performFetch(
    endpoint,
    'GET',
    { 'x-goog-api-key': apiKey },
    undefined,
    useProxy,
  );

  if (result.isCorsError) {
    return { models: [], isCorsError: true, error: formatCorsErrorMessage(baseUrl) };
  }

  if (!result.ok) {
    return { models: [], error: `Не удалось получить модели (HTTP ${result.status}).` };
  }

  try {
    const parsed = JSON.parse(result.text) as GeminiModelsPayload;
    const models = (parsed.models ?? [])
      .map((m) => (typeof m.name === 'string' ? m.name.replace(/^models\//, '') : ''))
      .filter((name) => name.length > 0 && name.includes('gemini'))
      .sort();
    return { models };
  } catch {
    return { models: [], error: 'Некорректный JSON при чтении списка моделей.' };
  }
}

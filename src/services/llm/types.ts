import type { ApiProfile, ProviderPreset } from '../../types/index.ts';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  profile: ApiProfile;
  messages: LlmMessage[];
  useProxy: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmResponse {
  text: string;
  raw: string;
  error?: string;
  status?: number;
  isCorsError?: boolean;
  aborted?: boolean;
  usedProfileName?: string;
  usedFallback?: boolean;
  fallbackFrom?: string;
  fallbackReason?: string;
}

export interface ModelsListResponse {
  models: string[];
  error?: string;
  isCorsError?: boolean;
}

export interface ProviderPresetMeta {
  id: ProviderPreset;
  label: string;
  defaultBaseUrl: string;
  defaultModelId: string;
  notes: string;
  adapter: 'gemini' | 'openai';
}

export const PROVIDER_PRESETS: ProviderPresetMeta[] = [
  {
    id: 'gemini',
    label: 'Google Gemini (нативный API)',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModelId: 'gemini-2.5-flash',
    notes: 'Нативный REST API Google AI Studio (generateContent).',
    adapter: 'gemini',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModelId: 'deepseek-chat',
    notes: 'OpenAI-совместимый API DeepSeek (deepseek-chat, deepseek-reasoner).',
    adapter: 'openai',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModelId: 'google/gemini-2.5-flash',
    notes: 'Единый шлюз к десяткам моделей через OpenAI-совместимый формат.',
    adapter: 'openai',
  },
  {
    id: 'groq',
    label: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModelId: 'llama-3.3-70b-versatile',
    notes: 'Сверхбыстрый инференс открытых моделей.',
    adapter: 'openai',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModelId: 'gpt-4o-mini',
    notes: 'Любой OpenAI-совместимый сервер (LM Studio, vLLM, LiteLLM, Together).',
    adapter: 'openai',
  },
];

export function formatCorsErrorMessage(baseUrl: string): string {
  return `Запрос к ${baseUrl} заблокирован политикой CORS браузера или сетью. Включите переключатель «Серверный прокси (обход CORS)» в разделе «Настройки API» и повторите попытку.`;
}

export async function performFetch(
  url: string,
  method: 'GET' | 'POST',
  headers: Record<string, string>,
  body: string | undefined,
  useProxy: boolean,
  timeoutMs = 45000,
  externalSignal?: AbortSignal,
): Promise<{ status: number; ok: boolean; text: string; isCorsError: boolean; aborted?: boolean }> {
  if (externalSignal?.aborted) {
    return {
      status: 499,
      ok: false,
      text: 'Запрос остановлен пользователем.',
      isCorsError: false,
      aborted: true,
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    if (useProxy) {
      const proxyHeaders: Record<string, string> = {
        ...headers,
        'x-target-url': url,
      };
      if (
        method === 'POST' &&
        !proxyHeaders['Content-Type'] &&
        !proxyHeaders['content-type']
      ) {
        proxyHeaders['Content-Type'] = 'application/json';
      }
      const proxyRes = await fetch('/api/llm-proxy', {
        method,
        headers: proxyHeaders,
        body: method === 'POST' ? body : undefined,
        signal: controller.signal,
      });
      const text = await proxyRes.text();
      return { status: proxyRes.status, ok: proxyRes.ok, text, isCorsError: false };
    }

    const res = await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? body : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    return { status: res.status, ok: res.ok, text, isCorsError: false };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (externalSignal?.aborted && !timedOut) {
        return {
          status: 499,
          ok: false,
          text: 'Запрос остановлен пользователем.',
          isCorsError: false,
          aborted: true,
        };
      }
      return {
        status: 408,
        ok: false,
        text: `Превышено время ожидания ответа от сервера (${Math.round(timeoutMs / 1000)} с).`,
        isCorsError: false,
      };
    }
    if (err instanceof TypeError) {
      return { status: 0, ok: false, text: err.message, isCorsError: !useProxy };
    }
    const msg = err instanceof Error ? err.message : 'Неизвестная сетевая ошибка';
    return { status: 0, ok: false, text: msg, isCorsError: false };
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

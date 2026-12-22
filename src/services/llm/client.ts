import type { ApiProfile, ApiSettings } from '../../types/index.ts';
import { callGeminiAdapter, listGeminiModels } from './geminiAdapter.ts';
import { callOpenAiCompatibleAdapter, listOpenAiModels } from './openAiCompatibleAdapter.ts';
import type { LlmMessage, LlmResponse, ModelsListResponse } from './types.ts';

export async function dispatchLlmRequest(
  profile: ApiProfile,
  messages: LlmMessage[],
  useProxy: boolean,
  signal?: AbortSignal,
): Promise<LlmResponse> {
  const response =
    profile.preset === 'gemini'
      ? await callGeminiAdapter({ profile, messages, useProxy, signal })
      : await callOpenAiCompatibleAdapter({ profile, messages, useProxy, signal });

  return {
    ...response,
    usedProfileName: profile.name,
  };
}

export function resolveOrderedProfiles(
  settings: ApiSettings,
  purpose: 'game' | 'gm',
): ApiProfile[] {
  const preferredId =
    purpose === 'gm' && settings.useCustomGmProfile && settings.gmProfileId
      ? settings.gmProfileId
      : settings.activeProfileId;

  const preferred = settings.profiles.find((p) => p.id === preferredId);
  if (!settings.fallbackEnabled) {
    return preferred ? [preferred] : [];
  }

  const others = settings.profiles
    .filter((p) => p.id !== preferredId && p.enabled && (p.apiKey.trim().length > 0 || p.preset === 'custom'))
    .sort((a, b) => a.priority - b.priority);

  return preferred ? [preferred, ...others] : others;
}

export async function sendWithFallback(
  settings: ApiSettings,
  messages: LlmMessage[],
  purpose: 'game' | 'gm',
  signal?: AbortSignal,
): Promise<LlmResponse> {
  const candidates = resolveOrderedProfiles(settings, purpose);
  if (candidates.length === 0) {
    return {
      text: '',
      raw: '',
      error: 'Нет активного профиля API. Настройте ключ в разделе «Настройки API».',
    };
  }

  let lastError: LlmResponse = {
    text: '',
    raw: '',
    error: 'Не удалось выполнить запрос.',
  };
  let firstFailedProfileName: string | undefined;
  let firstFailedReason: string | undefined;

  for (let i = 0; i < candidates.length; i += 1) {
    if (signal?.aborted) {
      return {
        text: '',
        raw: '',
        status: 499,
        aborted: true,
        error: 'Запрос остановлен пользователем.',
      };
    }
    const profile = candidates[i];
    const response = await dispatchLlmRequest(profile, messages, settings.useProxy, signal);
    if (response.aborted) {
      return response;
    }
    if (!response.error) {
      if (i > 0 && firstFailedProfileName) {
        return {
          ...response,
          usedFallback: true,
          fallbackFrom: firstFailedProfileName,
          fallbackReason: firstFailedReason,
        };
      }
      return response;
    }
    if (i === 0) {
      firstFailedProfileName = profile.name;
      firstFailedReason =
        response.status === 429
          ? 'лимит запросов (429)'
          : response.status === 408
            ? 'таймаут (408)'
            : response.status !== undefined && response.status >= 500
              ? `сбой сервера (${response.status})`
              : 'сетевая ошибка';
    }
    lastError = response;
    const canFallback =
      settings.fallbackEnabled &&
      i < candidates.length - 1 &&
      (response.status === 429 ||
        response.status === 408 ||
        (response.status !== undefined && response.status >= 500) ||
        response.status === 0);
    if (!canFallback) {
      break;
    }
  }

  return lastError;
}

export async function fetchProviderModels(
  profile: ApiProfile,
  useProxy: boolean,
): Promise<ModelsListResponse> {
  if (profile.preset === 'gemini') {
    return listGeminiModels(profile, useProxy);
  }
  return listOpenAiModels(profile, useProxy);
}

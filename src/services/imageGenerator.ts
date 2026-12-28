import type {
  ApiSettings,
  Campaign,
  CharacterProfile,
  ImageApiConfig,
  TurnEntry,
  WorldSchema,
} from '../types/index.ts';
import { DEFAULT_ART_STYLE, DEFAULT_NEGATIVE_PROMPT } from './worldPresets.ts';

export const DEFAULT_IMAGE_API_CONFIG: ImageApiConfig = {
  enabled: false,
  provider: 'gemini',
  useActiveKey: true,
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  modelId: 'imagen-3.0-generate-002',
  size: '1024x1024',
};

export function getEffectiveImageApiConfig(apiSettings: ApiSettings): ImageApiConfig {
  return {
    ...DEFAULT_IMAGE_API_CONFIG,
    ...(apiSettings.imageApiConfig ?? {}),
  };
}

function resolveImageApiKey(apiSettings: ApiSettings, cfg: ImageApiConfig): string {
  if (!cfg.useActiveKey && cfg.apiKey.trim()) return cfg.apiKey.trim();
  const active = apiSettings.profiles.find((p) => p.id === apiSettings.activeProfileId);
  if (cfg.provider === 'gemini') {
    const gem = apiSettings.profiles.find((p) => p.preset === 'gemini' && p.apiKey.trim());
    return cfg.apiKey.trim() || gem?.apiKey.trim() || active?.apiKey.trim() || '';
  }
  return cfg.apiKey.trim() || active?.apiKey.trim() || '';
}

export function isImageApiReady(apiSettings: ApiSettings): boolean {
  const cfg = getEffectiveImageApiConfig(apiSettings);
  if (!cfg.enabled) return false;
  return resolveImageApiKey(apiSettings, cfg).length > 0;
}

function formatEquippedOutfit(char: CharacterProfile): string {
  const items = Object.values(char.equipment ?? {})
    .filter((i): i is NonNullable<typeof i> => Boolean(i))
    .map((i) => i.name.trim())
    .filter(Boolean);
  return items.length > 0 ? items.slice(0, 5).join(', ') : '';
}

/**
 * Builds visual prompt strictly filtering out all `isSecret` details.
 */
export function buildCharacterVisualPrompt(
  char: CharacterProfile,
  world: WorldSchema | undefined,
): { prompt: string; negativePrompt: string } {
  const style = world?.artStyle?.trim() || DEFAULT_ART_STYLE;
  const negativePrompt = world?.negativePrompt?.trim() || DEFAULT_NEGATIVE_PROMPT;

  const bits: string[] = [];
  bits.push(char.isPlayer ? 'character portrait of protagonist' : 'character portrait of NPC');
  if (char.name.trim()) bits.push(char.name.trim());
  if (char.gender?.trim()) bits.push(char.gender.trim());
  if (char.species?.trim()) bits.push(char.species.trim());
  if (char.title?.trim()) bits.push(char.title.trim());
  if (char.appearance?.trim()) bits.push(char.appearance.trim());
  if (char.physique?.trim()) bits.push(`build: ${char.physique.trim()}`);
  if (char.appearanceTags?.length) bits.push(char.appearanceTags.slice(0, 6).join(', '));

  const outfit = formatEquippedOutfit(char);
  if (outfit) bits.push(`wearing: ${outfit}`);

  if (char.wound !== 'healthy') {
    const woundMap = {
      scratch: 'minor scratches and dust',
      wound: 'visible bandage and battle wound',
      severe: 'heavily wounded, exhausted expression, torn clothes',
    };
    bits.push(woundMap[char.wound]);
  }
  if (char.pregnancy?.isPregnant) {
    bits.push('visibly pregnant');
  }

  // Strictly skip secret body measurements / secret zones!
  const bm = char.bodyMeasurements;
  if (bm && !bm.isSecret) {
    const visibleZones = (bm.zones ?? [])
      .filter((z) => !z.isSecret && z.value.trim())
      .map((z) => `${z.label}: ${z.value.trim()}`);
    if (visibleZones.length > 0) {
      bits.push(visibleZones.slice(0, 3).join(', '));
    }
  }

  return {
    prompt: `${bits.filter(Boolean).join(', ')}. Style: ${style}`,
    negativePrompt,
  };
}

export function buildSceneVisualPrompt(
  campaign: Campaign,
  world: WorldSchema | undefined,
  turn?: TurnEntry,
): { prompt: string; negativePrompt: string } {
  const style = world?.artStyle?.trim() || DEFAULT_ART_STYLE;
  const negativePrompt = world?.negativePrompt?.trim() || DEFAULT_NEGATIVE_PROMPT;
  const loc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const inScene = campaign.characters
    .filter((c) => c.alive && c.inScene)
    .slice(0, 4)
    .map((c) => `${c.name}${c.appearance ? ` (${c.appearance.slice(0, 60)})` : ''}`)
    .join('; ');

  const hour = campaign.calendar.hour;
  const timeOfDay =
    hour >= 5 && hour < 11
      ? 'morning light'
      : hour >= 11 && hour < 17
        ? 'daylight'
        : hour >= 17 && hour < 21
          ? 'golden sunset dusk'
          : 'dramatic night lighting';

  const snippet = (turn?.text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);

  const parts = [
    loc ? `Setting: ${loc.name} (${loc.description.slice(0, 120)})` : '',
    `Atmosphere: ${timeOfDay}, ${campaign.calendar.weather}`,
    inScene ? `Characters in frame: ${inScene}` : '',
    snippet ? `Scene action: ${snippet}` : '',
    `Style: ${style}`,
  ].filter(Boolean);

  return {
    prompt: parts.join('. '),
    negativePrompt,
  };
}

export interface ImageGenerationResult {
  ok: true;
  dataUrl: string;
  providerLabel: string;
}

export interface ImageGenerationError {
  ok: false;
  error: string;
  needsSetup?: boolean;
}

/**
 * Generates an image via BYOK Gemini/Imagen or OpenAI-compatible `/images/generations`.
 * Respects `apiSettings.useProxy` by routing through `/api/llm-proxy` with `x-target-url`.
 */
export async function generateImageWithApi(
  apiSettings: ApiSettings,
  prompt: string,
  negativePrompt?: string,
  signal?: AbortSignal,
): Promise<ImageGenerationResult | ImageGenerationError> {
  const cfg = getEffectiveImageApiConfig(apiSettings);
  if (!cfg.enabled) {
    return {
      ok: false,
      needsSetup: true,
      error: 'Генерация изображений выключена. Включите её в разделе «API → Генерация изображений».',
    };
  }
  const key = resolveImageApiKey(apiSettings, cfg);
  if (!key) {
    return {
      ok: false,
      needsSetup: true,
      error: 'Не указан API-ключ для генерации изображений. Откройте настройки API или скопируйте готовый промпт.',
    };
  }

  const combinedPrompt = negativePrompt?.trim()
    ? `${prompt.trim()}\nAvoid: ${negativePrompt.trim()}`
    : prompt.trim();

  const sendFetch = async (
    targetUrl: string,
    headers: Record<string, string>,
    body: unknown,
  ): Promise<Response> => {
    if (apiSettings.useProxy) {
      return fetch('/api/llm-proxy', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'x-target-url': targetUrl,
        },
        body: JSON.stringify(body),
        signal,
      });
    }
    return fetch(targetUrl, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });
  };

  try {
    if (cfg.provider === 'gemini') {
      const model = cfg.modelId.trim() || 'imagen-3.0-generate-002';
      const targetUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict`;
      const aspectRatio =
        cfg.size === '1024x1792' ? '9:16' : cfg.size === '1792x1024' ? '16:9' : '1:1';
      const res = await sendFetch(
        targetUrl,
        { 'x-goog-api-key': key },
        {
          instances: [{ prompt: combinedPrompt }],
          parameters: { sampleCount: 1, aspectRatio },
        },
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          error: `Ошибка Gemini/Imagen (HTTP ${res.status}): ${errText.slice(0, 220) || 'проверьте модель и ключ.'}`,
        };
      }
      const data = (await res.json()) as {
        predictions?: { bytesBase64Encoded?: string; mimeType?: string }[];
      };
      const first = data.predictions?.[0];
      if (!first?.bytesBase64Encoded) {
        return { ok: false, error: 'Провайдер не вернул изображение (пустой ответ).' };
      }
      const mime = first.mimeType || 'image/png';
      return {
        ok: true,
        dataUrl: `data:${mime};base64,${first.bytesBase64Encoded}`,
        providerLabel: `Gemini (${model})`,
      };
    }

    // OpenAI-compatible /images/generations endpoint
    const base = (cfg.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const targetUrl = base.endsWith('/images/generations') ? base : `${base}/images/generations`;
    const model = cfg.modelId.trim() || 'gpt-image-1';
    const res = await sendFetch(
      targetUrl,
      { Authorization: `Bearer ${key}` },
      {
        model,
        prompt: combinedPrompt,
        n: 1,
        size: cfg.size,
      },
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Ошибка API картинок (HTTP ${res.status}): ${errText.slice(0, 220) || 'проверьте URL, ключ и модель.'}`,
      };
    }
    const data = (await res.json()) as {
      data?: { b64_json?: string; url?: string }[];
    };
    const item = data.data?.[0];
    if (item?.b64_json) {
      return {
        ok: true,
        dataUrl: `data:image/png;base64,${item.b64_json}`,
        providerLabel: model,
      };
    }
    if (item?.url) {
      return {
        ok: true,
        dataUrl: item.url,
        providerLabel: model,
      };
    }
    return { ok: false, error: 'Ответ OpenAI-compatible endpoint не содержал изображения.' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Сетевая ошибка при генерации изображения.',
    };
  }
}

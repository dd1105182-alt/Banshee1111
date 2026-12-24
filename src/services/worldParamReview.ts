import type {
  ApiSettings,
  CustomWorldParamEntry,
  CustomWorldParamReviewStatus,
  GameDifficulty,
  WorldParamGroup,
  WorldSchema,
} from '../types/index.ts';
import { DIFFICULTY_OPTIONS } from './gameRules.ts';
import { resolveOrderedProfiles, sendWithFallback } from './llm/client.ts';
import { safeJsonParse } from './llm/safeJson.ts';
import type { LlmMessage } from './llm/types.ts';

export const CUSTOM_PARAM_STATUS_META: Record<
  CustomWorldParamReviewStatus,
  { label: string; badgeClass: string }
> = {
  unverified: {
    label: 'Не проверено ИИ',
    badgeClass: 'bg-elevated border-hairline text-muted',
  },
  approved: {
    label: 'Одобрено Ведущим',
    badgeClass: 'bg-ok-soft border-[var(--ok)]/40 text-ok',
  },
  adjusted: {
    label: 'Нужна правка',
    badgeClass: 'bg-warn-soft border-[var(--warn)]/40 text-warn',
  },
  rejected: {
    label: 'Отклонено',
    badgeClass: 'bg-danger-soft border-[var(--danger)]/40 text-danger',
  },
};

export interface CustomParamContext {
  difficulty: GameDifficulty;
  ironMan: boolean;
  lifestyleEnabled: boolean;
  familyTreeEnabled: boolean;
  gachaSystem: boolean;
  antiMetagame: boolean;
}

export interface ParsedCustomParamReview {
  status: 'approved' | 'adjusted' | 'rejected';
  reason: string;
  suggestedName?: string;
  suggestedDescription?: string;
  suggestedBonus?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractJsonBlock(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

export function parseCustomParamReviewResponse(
  rawText: string,
): { review?: ParsedCustomParamReview; error?: string } {
  const candidate = extractJsonBlock(rawText);
  const { value, error } = safeJsonParse<unknown>(candidate, null);
  if (error || !isRecord(value)) {
    return { error: 'Ответ Ведущего не удалось разобрать как JSON.' };
  }

  const rawStatus = value.status;
  if (rawStatus !== 'approved' && rawStatus !== 'adjusted' && rawStatus !== 'rejected') {
    return { error: 'В ответе Ведущего отсутствует корректный статус (approved/adjusted/rejected).' };
  }

  const reason =
    typeof value.reason === 'string' && value.reason.trim()
      ? value.reason.trim()
      : rawStatus === 'approved'
        ? 'Вариант хорошо вписывается в тон и баланс мира.'
        : rawStatus === 'adjusted'
          ? 'Вариант подходит, но требует небольшой балансировки.'
          : 'Вариант нарушает тон, лор или баланс выбранной сложности.';

  const suggestedObj = isRecord(value.suggested)
    ? value.suggested
    : isRecord(value.adjusted)
      ? value.adjusted
      : null;

  return {
    review: {
      status: rawStatus,
      reason,
      suggestedName:
        suggestedObj && typeof suggestedObj.name === 'string' && suggestedObj.name.trim()
          ? suggestedObj.name.trim()
          : undefined,
      suggestedDescription:
        suggestedObj &&
        typeof suggestedObj.description === 'string' &&
        suggestedObj.description.trim()
          ? suggestedObj.description.trim()
          : undefined,
      suggestedBonus:
        suggestedObj && typeof suggestedObj.bonus === 'string'
          ? suggestedObj.bonus.trim()
          : undefined,
    },
  };
}

export function buildCustomParamReviewMessages(
  world: WorldSchema,
  group: WorldParamGroup,
  entry: CustomWorldParamEntry,
  ctx: CustomParamContext,
): LlmMessage[] {
  const diffMeta =
    DIFFICULTY_OPTIONS.find((d) => d.id === (ctx.ironMan ? 'nightmare' : ctx.difficulty)) ??
    DIFFICULTY_OPTIONS[2];

  const activeFlags = [
    ctx.ironMan ? 'Iron Man' : '',
    ctx.lifestyleEnabled ? 'Быт' : '',
    ctx.familyTreeEnabled ? 'Семейное древо' : '',
    ctx.gachaSystem ? 'Гача-система' : '',
    ctx.antiMetagame ? 'Анти-метагейминг' : '',
  ]
    .filter(Boolean)
    .join(', ');

  const systemPrompt = [
    'Ты — строгий, но справедливый ИИ-Ведущий настольной текстовой RPG.',
    'Твоя задача: оценить пользовательский вариант параметра создания персонажа на соответствие лору, тону мира и балансу сложности.',
    'Отвечай ТОЛЬКО одним JSON-объектом без лишнего текста и markdown-пояснений по схеме:',
    '{"status":"approved"|"adjusted"|"rejected","reason":"краткая причина на русском (1–2 предложения)","suggested":{"name":"скорректированное название","description":"скорректированное описание","bonus":"сбалансированный бонус или штраф (или пустая строка)"}}',
    'Если status === "approved", поле suggested можно опустить. Если бонус слишком сильный или противоречит сложности (особенно на Сложной / Кошмарной / Iron Man), верни status: "adjusted" со сбалансированным вариантом или штрафом.',
  ].join('\n');

  const userPrompt = [
    `Мир: ${world.title} (${world.genre}).`,
    world.tone ? `Тон: ${world.tone}.` : '',
    `Описание мира: ${world.description.slice(0, 600)}`,
    `Сложность: ${diffMeta.label}. Активные модули: ${activeFlags || 'базовые'}.`,
    `Группа параметра: ${group.label} (${group.description}).`,
    `Примеры базовых вариантов: ${group.options.map((o) => `${o.label}${o.bonus ? ` [${o.bonus}]` : ''}`).join('; ')}.`,
    '',
    'Пользовательский вариант:',
    `- Название: ${entry.name.trim() || '(не указано)'}`,
    `- Описание: ${entry.description.trim() || '(не указано)'}`,
    `- Модификатор / бонус: ${entry.bonus?.trim() || '(не указан)'}`,
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export async function reviewCustomWorldParamWithGm(
  world: WorldSchema,
  group: WorldParamGroup,
  entry: CustomWorldParamEntry,
  ctx: CustomParamContext,
  apiSettings?: ApiSettings,
  signal?: AbortSignal,
): Promise<CustomWorldParamEntry> {
  const profiles = apiSettings
    ? resolveOrderedProfiles(apiSettings, 'gm').filter(
        (p) => p.enabled && (p.apiKey.trim().length > 0 || p.preset === 'custom'),
      )
    : [];

  if (!apiSettings || profiles.length === 0) {
    return {
      ...entry,
      status: 'unverified',
      reviewReason: 'API-ключ Ведущего не задан — вариант оставлен без ИИ-проверки.',
    };
  }

  try {
    const messages = buildCustomParamReviewMessages(world, group, entry, ctx);
    const res = await sendWithFallback(apiSettings, messages, 'gm', signal);
    if (res.error || !res.text.trim()) {
      return {
        ...entry,
        status: 'unverified',
        reviewReason: res.error
          ? `Не удалось связаться с Ведущим (${res.error}).`
          : 'Модель вернула пустой ответ — помечено как «Не проверено ИИ».',
      };
    }

    const parsed = parseCustomParamReviewResponse(res.text);
    if (parsed.error || !parsed.review) {
      return {
        ...entry,
        status: 'unverified',
        reviewReason: parsed.error ?? 'Не удалось разобрать ответ Ведущего.',
      };
    }

    return {
      ...entry,
      status: parsed.review.status,
      reviewReason: parsed.review.reason,
      suggestedName: parsed.review.suggestedName,
      suggestedDescription: parsed.review.suggestedDescription,
      suggestedBonus: parsed.review.suggestedBonus,
      appliedAdjustment: false,
    };
  } catch (err) {
    return {
      ...entry,
      status: 'unverified',
      reviewReason:
        err instanceof Error
          ? `Ошибка проверки: ${err.message}`
          : 'Запрос к Ведущему не удался — помечено как «Не проверено ИИ».',
    };
  }
}

export function applyGmSuggestedParam(
  entry: CustomWorldParamEntry,
): CustomWorldParamEntry {
  return {
    ...entry,
    name: entry.suggestedName || entry.name,
    description: entry.suggestedDescription || entry.description,
    bonus:
      entry.suggestedBonus !== undefined ? entry.suggestedBonus : entry.bonus,
    status: 'approved',
    reviewReason: 'Правка Ведущего принята.',
    suggestedName: undefined,
    suggestedDescription: undefined,
    suggestedBonus: undefined,
    appliedAdjustment: true,
  };
}

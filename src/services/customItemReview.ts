import type {
  ApiSettings,
  EquipmentSlotKey,
  GmBalanceReview,
  ItemCategory,
  ResourceRecoveryRule,
  TechniqueType,
  WorldSchema,
} from '../types/index.ts';
import { DIFFICULTY_OPTIONS } from './gameRules.ts';
import { resolveOrderedProfiles, sendWithFallback } from './llm/client.ts';
import { safeJsonParse } from './llm/safeJson.ts';
import type { LlmMessage } from './llm/types.ts';
import type { CustomParamContext } from './worldParamReview.ts';

export const TECHNIQUE_TYPE_LABELS: Record<TechniqueType, string> = {
  attack: 'Атака',
  defense: 'Защита',
  support: 'Поддержка',
  passive: 'Пассивный',
  aoe: 'AOE',
};

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  weapon: 'Оружие',
  armor: 'Броня',
  accessory: 'Аксессуар',
  consumable: 'Расходник',
  other: 'Прочее',
};

export const ITEM_CATEGORY_DEFAULT_SLOT: Record<ItemCategory, EquipmentSlotKey> = {
  weapon: 'held',
  armor: 'torso',
  accessory: 'trinkets',
  consumable: 'trinkets',
  other: 'trinkets',
};

export const RESOURCE_RECOVERY_LABELS: Record<ResourceRecoveryRule, string> = {
  manual: 'Вручную',
  turn: 'Каждый ход',
  rest: 'Отдых',
  daily: 'Раз в сутки',
};

export interface ResourceColorOption {
  id: string;
  label: string;
  textClass: string;
  dotClass: string;
}

export const RESOURCE_COLOR_OPTIONS: ResourceColorOption[] = [
  { id: 'accent', label: 'Акцент', textClass: 'text-accent', dotClass: 'bg-[var(--accent)]' },
  { id: 'ok', label: 'Зелёный', textClass: 'text-ok', dotClass: 'bg-[var(--ok)]' },
  { id: 'warn', label: 'Янтарный', textClass: 'text-warn', dotClass: 'bg-[var(--warn)]' },
  { id: 'danger', label: 'Алый', textClass: 'text-danger', dotClass: 'bg-[var(--danger)]' },
  { id: 'primary', label: 'Нейтральный', textClass: 'text-primary', dotClass: 'bg-[var(--text-primary)]' },
];

export const RESOURCE_ICON_OPTIONS: { id: string; label: string }[] = [
  { id: 'none', label: 'Без иконки' },
  { id: 'heart', label: 'Здоровье' },
  { id: 'zap', label: 'Энергия' },
  { id: 'flame', label: 'Огонь / Ярость' },
  { id: 'droplet', label: 'Мана / Кровь' },
  { id: 'shield', label: 'Защита' },
  { id: 'crosshair', label: 'Патроны' },
  { id: 'coins', label: 'Монеты' },
  { id: 'sparkles', label: 'Дух / Воля' },
];

export function getResourceColorMeta(colorId?: string): ResourceColorOption {
  return (
    RESOURCE_COLOR_OPTIONS.find((c) => c.id === colorId) ?? RESOURCE_COLOR_OPTIONS[4]
  );
}

export type CustomEntityKind = 'technique' | 'item' | 'resource';

export interface CustomEntityReviewPayload {
  name: string;
  description: string;
  cost?: string;
  modifier?: string;
  extra?: string;
}

const ENTITY_KIND_LABELS: Record<CustomEntityKind, string> = {
  technique: 'приём / способность',
  item: 'предмет / снаряжение',
  resource: 'пользовательский ресурс / счётчик',
};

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

export function parseGmBalanceReviewResponse(
  rawText: string,
): { review?: GmBalanceReview; error?: string } {
  const candidate = extractJsonBlock(rawText);
  const { value, error } = safeJsonParse<unknown>(candidate, null);
  if (error || !isRecord(value)) {
    return { error: 'Ответ Ведущего не удалось разобрать как JSON.' };
  }

  const rawStatus = value.status;
  if (rawStatus !== 'approved' && rawStatus !== 'adjusted' && rawStatus !== 'rejected') {
    return {
      error: 'В ответе Ведущего отсутствует корректный статус (approved/adjusted/rejected).',
    };
  }

  const reason =
    typeof value.reason === 'string' && value.reason.trim()
      ? value.reason.trim()
      : rawStatus === 'approved'
        ? 'Позиция хорошо вписывается в баланс и тон мира.'
        : rawStatus === 'adjusted'
          ? 'Позиция подходит, но требует небольшой балансировки.'
          : 'Позиция нарушает тон, лор или баланс сложности.';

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
      suggestedModifier:
        suggestedObj && typeof suggestedObj.modifier === 'string'
          ? suggestedObj.modifier.trim()
          : undefined,
      suggestedCost:
        suggestedObj && typeof suggestedObj.cost === 'string'
          ? suggestedObj.cost.trim()
          : undefined,
      appliedAdjustment: false,
    },
  };
}

export function buildCustomEntityReviewMessages(
  kind: CustomEntityKind,
  world: WorldSchema | undefined,
  payload: CustomEntityReviewPayload,
  ctx?: CustomParamContext,
): LlmMessage[] {
  const diffMeta = ctx
    ? DIFFICULTY_OPTIONS.find((d) => d.id === (ctx.ironMan ? 'nightmare' : ctx.difficulty)) ??
      DIFFICULTY_OPTIONS[2]
    : DIFFICULTY_OPTIONS[2];

  const activeFlags = ctx
    ? [
        ctx.ironMan ? 'Iron Man' : '',
        ctx.lifestyleEnabled ? 'Быт' : '',
        ctx.familyTreeEnabled ? 'Семейное древо' : '',
        ctx.gachaSystem ? 'Гача-система' : '',
        ctx.antiMetagame ? 'Анти-метагейминг' : '',
      ]
        .filter(Boolean)
        .join(', ')
    : 'базовые';

  const systemPrompt = [
    'Ты — строгий, но справедливый ИИ-Ведущий текстовой RPG.',
    `Оцени пользовательский объект типа «${ENTITY_KIND_LABELS[kind]}» на соответствие лору и балансу сложности.`,
    'Отвечай ТОЛЬКО одним JSON-объектом без markdown-пояснений:',
    '{"status":"approved"|"adjusted"|"rejected","reason":"краткая причина на русском (1–2 предложения)","suggested":{"name":"...","description":"...","modifier":"...","cost":"..."}}',
    'Если status === "approved", suggested можно опустить. Если объект слишком сильный для выбранной сложности — верни status: "adjusted" со сбалансированной ценой, лимитом или модификатором.',
  ].join('\n');

  const userPrompt = [
    world ? `Мир: ${world.title} (${world.genre}).` : 'Мир: пользовательская кампания.',
    world?.tone ? `Тон: ${world.tone}.` : '',
    world?.description ? `Описание мира: ${world.description.slice(0, 480)}` : '',
    `Сложность: ${diffMeta.label}. Активные модули: ${activeFlags || 'базовые'}.`,
    '',
    `Проверяемый объект (${ENTITY_KIND_LABELS[kind]}):`,
    `- Название: ${payload.name.trim() || '(не указано)'}`,
    `- Описание: ${payload.description.trim() || '(не указано)'}`,
    payload.cost ? `- Стоимость / лимит: ${payload.cost}` : '',
    payload.modifier ? `- Модификатор / эффект: ${payload.modifier}` : '',
    payload.extra ? `- Дополнительно: ${payload.extra}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export async function reviewCustomEntityWithGm(
  kind: CustomEntityKind,
  world: WorldSchema | undefined,
  payload: CustomEntityReviewPayload,
  ctx?: CustomParamContext,
  apiSettings?: ApiSettings,
  signal?: AbortSignal,
): Promise<GmBalanceReview> {
  const profiles = apiSettings
    ? resolveOrderedProfiles(apiSettings, 'gm').filter(
        (p) => p.enabled && (p.apiKey.trim().length > 0 || p.preset === 'custom'),
      )
    : [];

  if (!apiSettings || profiles.length === 0) {
    return {
      status: 'unverified',
      reason: 'API-ключ Ведущего не задан — позиция оставлена без ИИ-проверки.',
    };
  }

  try {
    const messages = buildCustomEntityReviewMessages(kind, world, payload, ctx);
    const res = await sendWithFallback(apiSettings, messages, 'gm', signal);
    if (res.error || !res.text.trim()) {
      return {
        status: 'unverified',
        reason: res.error
          ? `Не удалось связаться с Ведущим (${res.error}).`
          : 'Модель вернула пустой ответ — помечено как «Не проверено ИИ».',
      };
    }

    const parsed = parseGmBalanceReviewResponse(res.text);
    if (parsed.error || !parsed.review) {
      return {
        status: 'unverified',
        reason: parsed.error ?? 'Не удалось разобрать ответ Ведущего.',
      };
    }
    return parsed.review;
  } catch (err) {
    return {
      status: 'unverified',
      reason:
        err instanceof Error
          ? `Ошибка проверки: ${err.message}`
          : 'Запрос к Ведущему не удался — помечено как «Не проверено ИИ».',
    };
  }
}

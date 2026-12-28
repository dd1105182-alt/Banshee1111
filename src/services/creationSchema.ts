import type {
  ApiSettings,
  CharacterProfile,
  CreationOptionDef,
  EquipmentItem,
  StatMasteryTier,
  WorldCreationSchema,
  WorldSchema,
  WorldStatDef,
} from '../types/index.ts';
import {
  DEFAULT_BODY_MEASUREMENT_ZONES,
  DEFAULT_BODY_SENSITIVITY_ZONES,
  sanitizeBodyMeasurements,
  sanitizeBodySensitivity,
} from '../data/fetishCatalog.ts';
import { sendWithFallback } from './llm/client.ts';
import { safeJsonParse } from './llm/safeJson.ts';
import type { LlmMessage } from './llm/types.ts';

export const DEFAULT_STAT_TIERS: StatMasteryTier[] = [
  {
    min: 0,
    max: 5,
    label: 'Новичок',
    description: 'Базовые задатки: частые ошибки под давлением, опора на удачу и осторожность.',
  },
  {
    min: 6,
    max: 15,
    label: 'Любитель',
    description: 'Уверенный прикладной уровень: справляется с типовыми задачами без спешки.',
  },
  {
    min: 16,
    max: 29,
    label: 'Опытный',
    description: 'Закалённая практика: сохраняет хладнокровие в рискованных и спорных ситуациях.',
  },
  {
    min: 30,
    max: 49,
    label: 'Профессионал',
    description: 'Высокое мастерство: читает ситуацию наперёд и решает сложные задачи системно.',
  },
  {
    min: 50,
    max: 999,
    label: 'Легенда',
    description: 'Редчайший предел: имя вызывает уважение или страх, поступки меняют ход событий.',
  },
];

export const PROFILE_ZONES: { id: string; label: string; placeholder: string }[] = [
  ...DEFAULT_BODY_MEASUREMENT_ZONES,
  { id: 'shoulders', label: 'Плечи / спина', placeholder: 'Широкие, подтянутые…' },
  { id: 'chest_profile', label: 'Грудь / торс', placeholder: 'Объём, осанка…' },
  { id: 'hips_profile', label: 'Бёдра / ягодицы', placeholder: 'Пропорции…' },
];

export const RELATION_TRUST_MIN = -100;
export const RELATION_TRUST_MAX = 100;

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function buildDefaultOriginsForWorld(world: WorldSchema): CreationOptionDef[] {
  const s = world.stats;
  const k0 = s[0]?.key;
  const k1 = s[1]?.key;
  const k2 = s[2]?.key;
  const k3 = s[3]?.key;
  const sk0 = world.skills[0]?.key;
  const sk1 = world.skills[1]?.key;
  const sk2 = world.skills[2]?.key;

  const firstParamGroup = world.worldParams[0];
  if (firstParamGroup && firstParamGroup.options.length > 0) {
    return firstParamGroup.options.map((opt, idx) => {
      const targetStat = s[idx % Math.max(1, s.length)]?.key;
      const targetSkill = world.skills[idx % Math.max(1, world.skills.length)]?.key;
      return {
        id: opt.id || `origin_${idx}`,
        name: opt.label,
        description: opt.summary,
        deltaStats: targetStat ? { [targetStat]: 1 } : undefined,
        deltaSkills: targetSkill ? { [targetSkill]: 1 } : undefined,
        tags: [opt.label],
      };
    });
  }

  return [
    {
      id: 'origin_veteran',
      name: 'Закалённый практик',
      description: `Прошёл суровую школу в мире «${world.title}» и привык полагаться на дело.`,
      deltaStats: k0 ? { [k0]: 1 } : undefined,
      deltaSkills: sk0 ? { [sk0]: 1 } : undefined,
      tags: ['Закалённый', 'Ремесло'],
    },
    {
      id: 'origin_wanderer',
      name: 'Вольный путник',
      description: 'Знает тайные тропы, цену тишины и умеет растворяться в толпе.',
      deltaStats: k1 ? { [k1]: 1 } : undefined,
      deltaSkills: sk1 ? { [sk1]: 1 } : undefined,
      tags: ['Путник', 'Наблюдатель'],
    },
    {
      id: 'origin_scholar',
      name: 'Архивариус / Знаток',
      description: 'Владеет старыми записями, слухами и чутьём на скрытые мотивы.',
      deltaStats: (k2 ?? k3) ? { [k2 ?? k3!]: 1 } : undefined,
      deltaSkills: sk2 ? { [sk2]: 1 } : undefined,
      tags: ['Знаток', 'Скептик'],
    },
  ];
}

function buildDefaultCombatStylesForWorld(world: WorldSchema): CreationOptionDef[] {
  const s = world.stats;
  const k0 = s[0]?.key;
  const k1 = s[1]?.key;
  const k2 = s[2]?.key;
  const k3 = s[3]?.key ?? s[0]?.key;
  const sk0 = world.skills[0]?.key;
  const sk1 = world.skills[1]?.key;
  const sk2 = world.skills[2]?.key;
  const sk3 = world.skills[3]?.key;

  return [
    {
      id: 'style_direct',
      name: 'Прямой напор',
      description: 'Решительное давление и сила — ломает сопротивление до того, как враг успеет ответить.',
      deltaStats: k0 ? { [k0]: 1 } : undefined,
      deltaSkills: sk0 ? { [sk0]: 1 } : undefined,
      tags: ['Напор', 'Стойкость'],
      items: [
        {
          id: 'item_style_direct',
          name: 'Обмотки / ремень хвата',
          slot: 'hands',
          description: 'Простая экипировка для уверенного удара и защиты кистей.',
          itemCategory: 'accessory',
          quantity: 1,
          isCustom: true,
        },
      ],
    },
    {
      id: 'style_shadow',
      name: 'Тень и расчёт',
      description: 'Предпочитает обход, скрытность, точный момент и внезапность вместо открытой схватки.',
      deltaStats: k1 ? { [k1]: 1 } : undefined,
      deltaSkills: sk1 ? { [sk1]: 1 } : undefined,
      tags: ['Скрытность', 'Хладнокровие'],
      items: [
        {
          id: 'item_style_shadow',
          name: 'Набор отмычек / игла',
          slot: 'trinkets',
          description: 'Компактный инструмент для тихих дел.',
          itemCategory: 'other',
          quantity: 1,
          isCustom: true,
        },
      ],
    },
    {
      id: 'style_mind',
      name: 'Анализ и подготовка',
      description: 'Ищет слабые места, улики и рычаги давления до первого выстрела или удара.',
      deltaStats: k2 ? { [k2]: 1 } : undefined,
      deltaSkills: sk2 ? { [sk2]: 1 } : undefined,
      tags: ['Тактик', 'Проницательность'],
      items: [
        {
          id: 'item_style_mind',
          name: 'Записная книжка наблюдений',
          slot: 'trinkets',
          description: 'Хранит зарисовки, имена и подозрения.',
          itemCategory: 'other',
          quantity: 1,
          isCustom: true,
        },
      ],
    },
    {
      id: 'style_voice',
      name: 'Слово и влияние',
      description: 'Решает конфликты переговорами, блефом, статусом и умением слушать собеседника.',
      deltaStats: k3 ? { [k3]: 1 } : undefined,
      deltaSkills: sk3 ? { [sk3]: 1 } : undefined,
      tags: ['Дипломат', 'Обаяние'],
    },
  ];
}

function buildDefaultWeaknessesForWorld(world: WorldSchema): CreationOptionDef[] {
  const s = world.stats;
  const k0 = s[0]?.key;
  const k1 = s[1]?.key;
  const k2 = s[2]?.key ?? s[0]?.key;

  return [
    {
      id: 'weak_none',
      name: 'Без особой цены',
      description: 'Сбалансированный старт без выраженной слабости и без дополнительного бонуса.',
      tags: [],
    },
    {
      id: 'weak_old_wound',
      name: 'Старая травма',
      description: 'Напоминает о себе при резких нагрузках, но научила беречь силы и замечать детали.',
      deltaStats:
        k0 && k2 && k0 !== k2
          ? { [k0]: -1, [k2]: 1 }
          : undefined,
      drawback: 'Тяжелее переносит долгие физические испытания.',
      tags: ['Шрам', 'Осторожность'],
    },
    {
      id: 'weak_debt',
      name: 'Опасный долг',
      description: 'За старую услугу кто-то рано или поздно потребует плату — зато двери открываются быстрее.',
      deltaStats:
        k1 && k0 && k1 !== k0
          ? { [k0]: 1 }
          : undefined,
      drawback: 'У влиятельной стороны есть рычаг давления на героя.',
      tags: ['Должник', 'Связи'],
    },
    {
      id: 'weak_pride',
      name: 'Упрямая гордость',
      description: 'Трудно отступить перед вызовом, но воля и присутствие сильнее чужих насмешек.',
      deltaStats:
        k1 && k2 && k1 !== k2
          ? { [k1]: -1, [k2]: 1 }
          : undefined,
      drawback: 'Сложнее промолчать при оскорблении или провокации.',
      tags: ['Гордость'],
    },
  ];
}

export function normalizeStatTiers(tiers: unknown): StatMasteryTier[] {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return DEFAULT_STAT_TIERS.map((t) => ({ ...t }));
  }
  const parsed: StatMasteryTier[] = [];
  for (const item of tiers) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const min = typeof rec.min === 'number' && Number.isFinite(rec.min) ? Math.round(rec.min) : null;
    const max = typeof rec.max === 'number' && Number.isFinite(rec.max) ? Math.round(rec.max) : null;
    const label = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : '';
    const description =
      typeof rec.description === 'string' && rec.description.trim()
        ? rec.description.trim()
        : 'Уровень владения характеристикой.';
    if (min === null || max === null || !label) continue;
    parsed.push({ min, max: Math.max(min, max), label, description });
  }
  if (parsed.length === 0) return DEFAULT_STAT_TIERS.map((t) => ({ ...t }));
  return parsed.sort((a, b) => a.min - b.min);
}

function sanitizeCreationOptionList(
  raw: unknown,
  validStatKeys: Set<string>,
  validSkillKeys: Set<string>,
  fallback: CreationOptionDef[],
): CreationOptionDef[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  const out: CreationOptionDef[] = [];
  raw.forEach((entry, idx) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return;
    const rec = entry as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!name) return;
    const deltaStats: Record<string, number> = {};
    if (typeof rec.deltaStats === 'object' && rec.deltaStats !== null && !Array.isArray(rec.deltaStats)) {
      for (const [k, v] of Object.entries(rec.deltaStats as Record<string, unknown>)) {
        if (validStatKeys.has(k) && typeof v === 'number' && Number.isFinite(v)) {
          deltaStats[k] = clampNumber(Math.round(v), -3, 3);
        }
      }
    }
    const deltaSkills: Record<string, number> = {};
    if (typeof rec.deltaSkills === 'object' && rec.deltaSkills !== null && !Array.isArray(rec.deltaSkills)) {
      for (const [k, v] of Object.entries(rec.deltaSkills as Record<string, unknown>)) {
        if (validSkillKeys.has(k) && typeof v === 'number' && Number.isFinite(v)) {
          deltaSkills[k] = clampNumber(Math.round(v), -3, 3);
        }
      }
    }
    const tags = Array.isArray(rec.tags)
      ? rec.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 6)
      : undefined;
    const items = Array.isArray(rec.items)
      ? (rec.items.filter(
          (it): it is EquipmentItem =>
            typeof it === 'object' &&
            it !== null &&
            typeof (it as Record<string, unknown>).name === 'string',
        ) as EquipmentItem[])
      : undefined;
    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `opt_${idx}_${Date.now()}`,
      name,
      description: typeof rec.description === 'string' ? rec.description.trim() : '',
      deltaStats: Object.keys(deltaStats).length > 0 ? deltaStats : undefined,
      deltaSkills: Object.keys(deltaSkills).length > 0 ? deltaSkills : undefined,
      tags: tags && tags.length > 0 ? tags : undefined,
      items: items && items.length > 0 ? items : undefined,
      drawback: typeof rec.drawback === 'string' && rec.drawback.trim() ? rec.drawback.trim() : undefined,
      isCustom: typeof rec.isCustom === 'boolean' ? rec.isCustom : undefined,
    });
  });
  return out.length > 0 ? out : fallback;
}

export function buildDefaultCreationSchema(world: WorldSchema): WorldCreationSchema {
  return {
    stats: world.stats.map((s) => ({ ...s })),
    statTiers: DEFAULT_STAT_TIERS.map((t) => ({ ...t })),
    skills: world.skills.map((sk) => ({ ...sk })),
    origins: buildDefaultOriginsForWorld(world),
    combatStyles: buildDefaultCombatStylesForWorld(world),
    weaknesses: buildDefaultWeaknessesForWorld(world),
    profileZones: PROFILE_ZONES.map((z) => ({ ...z })),
  };
}

export function sanitizeCreationSchema(raw: unknown, world: WorldSchema): WorldCreationSchema {
  const defaults = buildDefaultCreationSchema(world);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return defaults;
  const rec = raw as Record<string, unknown>;
  const validStatKeys = new Set(world.stats.map((s) => s.key));
  const validSkillKeys = new Set(world.skills.map((sk) => sk.key));

  const profileZones = Array.isArray(rec.profileZones)
    ? rec.profileZones
        .filter((z): z is Record<string, unknown> => typeof z === 'object' && z !== null && !Array.isArray(z))
        .map((z, idx) => ({
          id: typeof z.id === 'string' && z.id.trim() ? z.id.trim() : `zone_${idx}`,
          label: typeof z.label === 'string' && z.label.trim() ? z.label.trim() : `Зона ${idx + 1}`,
          placeholder: typeof z.placeholder === 'string' ? z.placeholder : undefined,
        }))
    : defaults.profileZones;

  return {
    stats: defaults.stats,
    statTiers: normalizeStatTiers(rec.statTiers),
    skills: defaults.skills,
    origins: sanitizeCreationOptionList(rec.origins, validStatKeys, validSkillKeys, defaults.origins),
    combatStyles: sanitizeCreationOptionList(rec.combatStyles, validStatKeys, validSkillKeys, defaults.combatStyles),
    weaknesses: sanitizeCreationOptionList(rec.weaknesses, validStatKeys, validSkillKeys, defaults.weaknesses),
    profileZones: profileZones.length > 0 ? profileZones : defaults.profileZones,
  };
}

export function getEffectiveCreationSchema(world: WorldSchema): WorldCreationSchema {
  return world.creationSchema
    ? sanitizeCreationSchema(world.creationSchema, world)
    : buildDefaultCreationSchema(world);
}

export interface StatMasteryInfo {
  tier: StatMasteryTier;
  nextTier: StatMasteryTier | null;
  progressPct: number;
  pointsToNext: number;
  formatted: string;
}

/**
 * Resolves a numeric stat value against mastery tiers and produces UI progress + prompt string.
 * Format: "Название: число (Ранг — описание)"
 */
export function getStatMasteryInfo(
  statName: string,
  value: number,
  tiers: StatMasteryTier[] = DEFAULT_STAT_TIERS,
): StatMasteryInfo {
  const sorted = [...(tiers.length > 0 ? tiers : DEFAULT_STAT_TIERS)].sort((a, b) => a.min - b.min);
  const safeValue = Number.isFinite(value) ? Math.round(value) : 0;

  let activeIdx = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    if (safeValue >= sorted[i].min) activeIdx = i;
  }
  const tier = sorted[activeIdx];
  const nextTier = activeIdx + 1 < sorted.length ? sorted[activeIdx + 1] : null;

  let progressPct = 100;
  let pointsToNext = 0;
  if (nextTier) {
    const span = Math.max(1, nextTier.min - tier.min);
    progressPct = clampNumber(Math.round(((safeValue - tier.min) / span) * 100), 0, 100);
    pointsToNext = Math.max(0, nextTier.min - safeValue);
  }

  return {
    tier,
    nextTier,
    progressPct,
    pointsToNext,
    formatted: `${statName}: ${safeValue} (${tier.label} — ${tier.description})`,
  };
}

/**
 * Formats stats using the world's mastery tiers for LLM system prompts.
 */
export function formatStatsWithTiersForPrompt(
  stats: Record<string, number>,
  schema: WorldCreationSchema,
): string {
  const defsByKey = new Map<string, WorldStatDef>(schema.stats.map((s) => [s.key, s]));
  const entries = Object.entries(stats);
  if (entries.length === 0) return '';
  return entries
    .map(([key, value]) => {
      const def = defsByKey.get(key);
      const name = def?.name ?? key;
      return getStatMasteryInfo(name, value, schema.statTiers).formatted;
    })
    .join('; ');
}

/**
 * Asymmetric reputation/trust delta:
 * - Trust is easy to lose (negative deltas amplified ×1.5)
 * - Trust is slow to earn (positive deltas dampened ×0.5, min +1 if rawDelta > 0)
 */
export function applyAsymmetricTrustDelta(currentTrust: number, rawDelta: number): number {
  const base = Number.isFinite(currentTrust) ? currentTrust : 0;
  if (!Number.isFinite(rawDelta) || rawDelta === 0) {
    return clampNumber(Math.round(base), RELATION_TRUST_MIN, RELATION_TRUST_MAX);
  }
  const adjusted =
    rawDelta < 0
      ? Math.min(-1, Math.round(rawDelta * 1.5))
      : Math.max(1, Math.round(rawDelta * 0.5));
  return clampNumber(Math.round(base + adjusted), RELATION_TRUST_MIN, RELATION_TRUST_MAX);
}

export function describeTrustScore(trust: number | undefined): string {
  const v = clampNumber(Math.round(trust ?? 0), RELATION_TRUST_MIN, RELATION_TRUST_MAX);
  if (v <= -70) return 'Лютая вражда';
  if (v <= -35) return 'Неприязнь';
  if (v <= -10) return 'Настороженность';
  if (v < 15) return 'Нейтрально';
  if (v < 45) return 'Приязнь';
  if (v < 75) return 'Доверие';
  return 'Глубокая верность';
}

export interface ProgressionResult {
  character: CharacterProfile;
  notices: string[];
  changed: boolean;
}

/**
 * Gradual action-based growth for character stats & skills.
 * Reaching XP threshold raises the stat/skill by +1 (respecting world min/max) and logs tier-up notices.
 */
export function applyActionProgression(
  character: CharacterProfile,
  statKeys: string[],
  skillKeys: string[],
  schema: WorldCreationSchema,
  xpGain = 1,
): ProgressionResult {
  const XP_PER_STAT_POINT = 3;
  const XP_PER_SKILL_POINT = 2;

  const statDefs = new Map(schema.stats.map((s) => [s.key, s]));
  const skillDefs = new Map(schema.skills.map((s) => [s.key, s]));

  const nextStats = { ...character.stats };
  const nextSkills = { ...character.skills };
  const nextXp: Record<string, number> = { ...(character.progressionXp ?? {}) };
  const notices: string[] = [];
  let changed = false;

  for (const key of Array.from(new Set(statKeys))) {
    const def = statDefs.get(key);
    if (!def) continue;
    const currentVal = nextStats[key] ?? def.defaultValue;
    if (currentVal >= def.max) continue;
    const xpKey = `stat:${key}`;
    const totalXp = (nextXp[xpKey] ?? 0) + Math.max(1, Math.round(xpGain));
    if (totalXp >= XP_PER_STAT_POINT) {
      const oldTier = getStatMasteryInfo(def.name, currentVal, schema.statTiers).tier;
      const newVal = clampNumber(currentVal + 1, def.min, def.max);
      const newTier = getStatMasteryInfo(def.name, newVal, schema.statTiers).tier;
      nextStats[key] = newVal;
      nextXp[xpKey] = totalXp - XP_PER_STAT_POINT;
      changed = true;
      notices.push(
        newTier.label !== oldTier.label
          ? `Рост: ${def.name} ${currentVal} → ${newVal} (новый ранг: ${newTier.label}!)`
          : `Рост: ${def.name} ${currentVal} → ${newVal}`,
      );
    } else {
      nextXp[xpKey] = totalXp;
      changed = true;
    }
  }

  for (const key of Array.from(new Set(skillKeys))) {
    const def = skillDefs.get(key);
    if (!def) continue;
    const currentVal = nextSkills[key] ?? 0;
    if (currentVal >= 10) continue;
    const xpKey = `skill:${key}`;
    const totalXp = (nextXp[xpKey] ?? 0) + Math.max(1, Math.round(xpGain));
    if (totalXp >= XP_PER_SKILL_POINT) {
      const newVal = clampNumber(currentVal + 1, 0, 10);
      nextSkills[key] = newVal;
      nextXp[xpKey] = totalXp - XP_PER_SKILL_POINT;
      changed = true;
      notices.push(`Навык «${def.name}» вырос: ${currentVal} → ${newVal}`);
    } else {
      nextXp[xpKey] = totalXp;
      changed = true;
    }
  }

  if (!changed) return { character, notices, changed: false };
  return {
    character: {
      ...character,
      stats: nextStats,
      skills: nextSkills,
      progressionXp: nextXp,
    },
    notices,
    changed: true,
  };
}

function hasLiveKey(settings: ApiSettings | undefined): boolean {
  if (!settings) return false;
  const activeId =
    settings.useCustomGmProfile && settings.gmProfileId
      ? settings.gmProfileId
      : settings.activeProfileId;
  const active = settings.profiles.find((p) => p.id === activeId);
  if (active && (active.apiKey.trim().length > 0 || active.preset === 'custom')) return true;
  if (!settings.fallbackEnabled) return false;
  return settings.profiles.some((p) => p.enabled && p.apiKey.trim().length > 0);
}

export type BuilderChoiceCategory = 'origins' | 'combatStyles' | 'weaknesses';

export function buildLocalExtraChoices(
  world: WorldSchema,
  category: BuilderChoiceCategory,
  existingNames: string[],
): CreationOptionDef[] {
  const schema = getEffectiveCreationSchema(world);
  const stats = schema.stats;
  const skills = schema.skills;
  const pickStat = (i: number) => stats[i % Math.max(1, stats.length)]?.key;
  const pickSkill = (i: number) => skills[i % Math.max(1, skills.length)]?.key;

  const pools: Record<BuilderChoiceCategory, CreationOptionDef[]> = {
    origins: [
      {
        id: makeId('orig_gen'),
        name: 'Изгнанник из круга',
        description: `Покинул прежний дом в мире «${world.title}», унеся с собой пару неудобных тайн.`,
        deltaStats: pickStat(0) ? { [pickStat(0)!]: 1 } : undefined,
        deltaSkills: pickSkill(1) ? { [pickSkill(1)!]: 1 } : undefined,
        tags: ['Изгнанник', 'Тайна'],
        isCustom: true,
      },
      {
        id: makeId('orig_gen'),
        name: 'Охотник за реликвиями',
        description: 'Ищет забытые вещи и следы старых событий — знает, куда не стоит совать руки.',
        deltaStats: pickStat(2) ? { [pickStat(2)!]: 1 } : undefined,
        deltaSkills: pickSkill(2) ? { [pickSkill(2)!]: 1 } : undefined,
        tags: ['Искатель', 'Реликвии'],
        isCustom: true,
      },
      {
        id: makeId('orig_gen'),
        name: 'Наёмный посредник',
        description: 'Сводит нужных людей за долю и помнит, кто кому должен услугу.',
        deltaStats: pickStat(3) ? { [pickStat(3)!]: 1 } : undefined,
        deltaSkills: pickSkill(3) ? { [pickSkill(3)!]: 1 } : undefined,
        tags: ['Посредник', 'Связи'],
        isCustom: true,
      },
    ],
    combatStyles: [
      {
        id: makeId('style_gen'),
        name: 'Ловушки и уловки',
        description: 'Выигрывает время и пространство, обращая окружение против противника.',
        deltaStats: pickStat(1) ? { [pickStat(1)!]: 1 } : undefined,
        deltaSkills: pickSkill(1) ? { [pickSkill(1)!]: 1 } : undefined,
        tags: ['Ловушки', 'Смекалка'],
        isCustom: true,
      },
      {
        id: makeId('style_gen'),
        name: 'Глухая оборона',
        description: 'Ждёт ошибки соперника, держит дистанцию и наносит редкий решающий удар.',
        deltaStats: pickStat(0) ? { [pickStat(0)!]: 1 } : undefined,
        deltaSkills: pickSkill(0) ? { [pickSkill(0)!]: 1 } : undefined,
        tags: ['Оборона', 'Выдержка'],
        isCustom: true,
      },
      {
        id: makeId('style_gen'),
        name: 'Блеф и давление',
        description: 'Сбивает врага с толку уверенным тоном, намёками и контролем темпа сцены.',
        deltaStats: pickStat(3) ? { [pickStat(3)!]: 1 } : undefined,
        deltaSkills: pickSkill(3) ? { [pickSkill(3)!]: 1 } : undefined,
        tags: ['Блеф', 'Риск'],
        isCustom: true,
      },
    ],
    weaknesses: [
      {
        id: makeId('weak_gen'),
        name: 'Бессонница и кошмары',
        description: 'Реже отдыхает спокойно, но слышит каждый шорох раньше остальных.',
        deltaStats:
          pickStat(0) && pickStat(2) && pickStat(0) !== pickStat(2)
            ? { [pickStat(0)!]: -1, [pickStat(2)!]: 1 }
            : undefined,
        drawback: 'Трудно полностью восстановить силы без безопасного ночлега.',
        tags: ['Чуткий сон'],
        isCustom: true,
      },
      {
        id: makeId('weak_gen'),
        name: 'Приметная внешность',
        description: 'Легко запоминается свидетелям, но притягивает внимание в диалогах.',
        deltaStats: pickStat(3) ? { [pickStat(3)!]: 1 } : undefined,
        drawback: 'Сложнее затеряться в толпе и скрыть следы.',
        tags: ['Приметный'],
        isCustom: true,
      },
      {
        id: makeId('weak_gen'),
        name: 'Дурная слава',
        description: 'О герое уже шепчутся, что открывает путь к подполью и отпугивает добропорядочных.',
        deltaStats: pickStat(1) ? { [pickStat(1)!]: 1 } : undefined,
        drawback: 'Начальное доверие законопослушных NPC ниже обычного.',
        tags: ['Молва'],
        isCustom: true,
      },
    ],
  };

  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  return pools[category].map((item, idx) =>
    taken.has(item.name.toLowerCase()) ? { ...item, name: `${item.name} #${idx + 1}` } : item,
  );
}

/**
 * Generates 3 new builder options for the selected step using the user's BYOK LLM
 * with strict JSON validation (clamping deltaStats strictly to existing world stat keys).
 */
export async function generateBuilderChoicesWithAi(
  world: WorldSchema,
  category: BuilderChoiceCategory,
  existingChoices: CreationOptionDef[],
  apiSettings?: ApiSettings,
  signal?: AbortSignal,
): Promise<{ options: CreationOptionDef[]; usedLiveModel: boolean; warning?: string }> {
  const schema = getEffectiveCreationSchema(world);
  const validStatKeys = new Set(schema.stats.map((s) => s.key));
  const validSkillKeys = new Set(schema.skills.map((s) => s.key));
  const existingNames = existingChoices.map((c) => c.name);
  const fallback = buildLocalExtraChoices(world, category, existingNames);

  if (!apiSettings || !hasLiveKey(apiSettings)) {
    return {
      options: fallback,
      usedLiveModel: false,
      warning: 'API-ключ не задан — добавлены локальные варианты под этот мир.',
    };
  }

  const categoryLabel =
    category === 'origins'
      ? 'предысторий (Origins/архетипов)'
      : category === 'combatStyles'
        ? 'боевых / игровых стилей решения проблем'
        : 'слабостей / цен персонажа';

  const statsList = schema.stats.map((s) => `${s.key} (${s.name})`).join(', ');
  const skillsList = schema.skills.map((s) => `${s.key} (${s.name})`).join(', ');

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content: [
        `Придумай РОВНО 3 новых варианта ${categoryLabel} для мира «${world.title}» (${world.genre}).`,
        `Допустимые ключи характеристик (deltaStats): ${statsList}. Сдвиг каждого стата от -1 до +2 (суммарно не больше +2).`,
        `Допустимые ключи навыков (deltaSkills): ${skillsList}. Сдвиг от -1 до +2.`,
        `Не повторяй уже существующие: ${existingNames.join(', ') || 'нет'}.`,
        'Верни ТОЛЬКО JSON-массив из 3 объектов:',
        '[{"name":"...","description":"1-2 предложения","deltaStats":{"key":1},"deltaSkills":{"key":1},"tags":["тег"],"drawback":"только для слабостей"}]',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Сеттинг: ${world.description.slice(0, 600)}`,
    },
  ];

  try {
    const res = await sendWithFallback(apiSettings, messages, 'gm', signal);
    if (res.error || !res.text) {
      return {
        options: fallback,
        usedLiveModel: false,
        warning: res.error ?? 'Модель вернула пустой ответ — показаны локальные варианты.',
      };
    }
    const match = res.text.match(/\[[\s\S]*\]/);
    if (!match) {
      return {
        options: fallback,
        usedLiveModel: false,
        warning: 'Ответ модели не содержал JSON-массив — показаны локальные варианты.',
      };
    }
    const parsed = safeJsonParse<unknown[]>(match[0], []);
    if (!Array.isArray(parsed.value) || parsed.value.length === 0) {
      return {
        options: fallback,
        usedLiveModel: false,
        warning: 'Не удалось разобрать варианты от модели — показаны локальные варианты.',
      };
    }
    const validated: CreationOptionDef[] = [];
    parsed.value.slice(0, 3).forEach((entry, idx) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return;
      const rec = entry as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      if (!name) return;
      const deltaStats: Record<string, number> = {};
      if (typeof rec.deltaStats === 'object' && rec.deltaStats !== null && !Array.isArray(rec.deltaStats)) {
        for (const [k, v] of Object.entries(rec.deltaStats as Record<string, unknown>)) {
          if (validStatKeys.has(k) && typeof v === 'number' && Number.isFinite(v)) {
            deltaStats[k] = clampNumber(Math.round(v), -2, 2);
          }
        }
      }
      const deltaSkills: Record<string, number> = {};
      if (typeof rec.deltaSkills === 'object' && rec.deltaSkills !== null && !Array.isArray(rec.deltaSkills)) {
        for (const [k, v] of Object.entries(rec.deltaSkills as Record<string, unknown>)) {
          if (validSkillKeys.has(k) && typeof v === 'number' && Number.isFinite(v)) {
            deltaSkills[k] = clampNumber(Math.round(v), -1, 2);
          }
        }
      }
      const tags = Array.isArray(rec.tags)
        ? rec.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 4)
        : [];
      validated.push({
        id: makeId(`ai_${category}_${idx}`),
        name,
        description: typeof rec.description === 'string' ? rec.description.trim() : '',
        deltaStats: Object.keys(deltaStats).length > 0 ? deltaStats : undefined,
        deltaSkills: Object.keys(deltaSkills).length > 0 ? deltaSkills : undefined,
        tags: tags.length > 0 ? tags : undefined,
        drawback: typeof rec.drawback === 'string' && rec.drawback.trim() ? rec.drawback.trim() : undefined,
        isCustom: true,
      });
    });

    if (validated.length === 0) {
      return {
        options: fallback,
        usedLiveModel: false,
        warning: 'Варианты модели не прошли проверку схемы мира — показаны локальные варианты.',
      };
    }
    return { options: validated, usedLiveModel: true };
  } catch {
    return {
      options: fallback,
      usedLiveModel: false,
      warning: 'Ошибка запроса — показаны локальные варианты.',
    };
  }
}

/**
 * Autofills a newly spawned NPC sheet strictly according to the current world's creationSchema.
 */
export function buildFullNpcFromSchema(
  world: WorldSchema | undefined,
  rawNpc: Partial<CharacterProfile> & { name: string },
  options?: { locationId?: string; defaultTrust?: number },
): CharacterProfile {
  const schema = world ? getEffectiveCreationSchema(world) : null;
  const stats: Record<string, number> = {};
  if (schema) {
    for (const s of schema.stats) {
      const incoming = rawNpc.stats?.[s.key];
      stats[s.key] =
        typeof incoming === 'number' && Number.isFinite(incoming)
          ? clampNumber(Math.round(incoming), s.min, s.max)
          : s.defaultValue;
    }
  } else if (rawNpc.stats) {
    Object.assign(stats, rawNpc.stats);
  }

  const skills: Record<string, number> = {};
  if (schema) {
    for (const sk of schema.skills) {
      const incoming = rawNpc.skills?.[sk.key];
      skills[sk.key] =
        typeof incoming === 'number' && Number.isFinite(incoming)
          ? clampNumber(Math.round(incoming), 0, 10)
          : 0;
    }
  } else if (rawNpc.skills) {
    Object.assign(skills, rawNpc.skills);
  }

  const bodySensitivity =
    sanitizeBodySensitivity(rawNpc.bodySensitivity) ??
    DEFAULT_BODY_SENSITIVITY_ZONES.map((z) => ({ ...z }));

  const bodyMeasurements = sanitizeBodyMeasurements(rawNpc.bodyMeasurements) ?? {
    chest: '',
    glutesHips: '',
    intimate: '',
    intimateNote: '',
    isSecret: true,
    zones: (schema?.profileZones ?? DEFAULT_BODY_MEASUREMENT_ZONES).slice(0, 5).map((z) => ({
      id: z.id,
      label: z.label,
      value: '',
      isSecret: false,
    })),
  };

  const defaultResources =
    rawNpc.resources && rawNpc.resources.length > 0
      ? rawNpc.resources
      : (world?.resources ?? []).map((r) => ({
          key: r.key,
          name: r.name,
          value: r.initial,
          min: r.min,
          max: r.max,
          unit: r.unit,
          recoveryRule: 'manual' as const,
        }));

  return {
    id: rawNpc.id ?? makeId('npc'),
    name: rawNpc.name,
    title: rawNpc.title || 'Житель мира',
    isPlayer: false,
    role: 'npc',
    inParty: Boolean(rawNpc.inParty),
    inScene: rawNpc.inScene !== false,
    portraitUrl: rawNpc.portraitUrl ?? '',
    bio: rawNpc.bio || 'Появился по ходу истории.',
    personality: rawNpc.personality || 'Осторожный, оценивает незнакомцев по поступкам.',
    appearance: rawNpc.appearance || 'Одет по погоде и достатку, держится настороженно.',
    wound: rawNpc.wound ?? 'healthy',
    worldParams: rawNpc.worldParams ?? {},
    stats,
    skills,
    equipment: rawNpc.equipment ?? {},
    inventory: rawNpc.inventory ?? [],
    resources: defaultResources,
    techniques: rawNpc.techniques ?? [],
    effects: rawNpc.effects ?? [],
    relationship: rawNpc.relationship || 'Нейтральный (0)',
    notes: rawNpc.notes ?? '',
    locationId: rawNpc.locationId ?? options?.locationId,
    alive: rawNpc.alive !== false,
    importance: rawNpc.importance ?? 'secondary',
    gender: rawNpc.gender,
    species: rawNpc.species,
    attractiveness: rawNpc.attractiveness ?? 50,
    opennessStyle: rawNpc.opennessStyle ?? 30,
    bodySensitivity,
    bodyMeasurements,
    sexualHistorySecret: rawNpc.sexualHistorySecret ?? true,
    relations: rawNpc.relations ?? [],
    manualOverrides: rawNpc.manualOverrides,
    progressionXp: rawNpc.progressionXp,
  };
}

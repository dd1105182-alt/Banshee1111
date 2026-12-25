import type {
  AdultContentSettings,
  Campaign,
  CampaignModules,
  CharacterProfile,
  GmOperation,
  HardChoiceFrequency,
  LoveAtFirstSightSettings,
  MemoryCard,
  PregnancyFrequency,
  WorldCalendarEvent,
  WorldRealismSettings,
} from '../types/index.ts';
import {
  DEFAULT_FETISH_LABELS,
  describeLibidoLevel,
  formatSexualLifeSummary,
  getMaritalStatusLabel,
} from '../data/fetishCatalog.ts';

export const DEFAULT_ADULT_CONTENT: AdultContentSettings = {
  enabled: false,
  frequency: 0,
};

export const DEFAULT_LOVE_AT_FIRST_SIGHT: LoveAtFirstSightSettings = {
  enabled: false,
  chance: 20,
  oppositeGenderOnly: true,
  cooldownTurns: 6,
  maxTriggers: 3,
  triggeredCount: 0,
  lastTriggeredTurn: -999,
};

export const ADULT_FREQUENCY_PRESETS: { id: string; label: string; value: number }[] = [
  { id: 'off', label: 'Выключено', value: 0 },
  { id: 'rare', label: 'Редко', value: 20 },
  { id: 'moderate', label: 'Умеренно', value: 50 },
  { id: 'often', label: 'Часто', value: 85 },
];

export function getAdultContent(modules: CampaignModules): AdultContentSettings {
  return modules.adultContent ?? DEFAULT_ADULT_CONTENT;
}

export function getLoveSettings(modules: CampaignModules): LoveAtFirstSightSettings {
  return modules.loveAtFirstSight ?? DEFAULT_LOVE_AT_FIRST_SIGHT;
}

export function describeAdultFrequency(frequency: number): string {
  if (frequency <= 0) return 'выключено';
  if (frequency <= 30) return 'редко';
  if (frequency <= 65) return 'умеренно';
  return 'часто';
}

export function evaluateAdultContentPrompt(modules: CampaignModules): {
  enabled: boolean;
  frequency: number;
  statusText: string;
  promptInstruction: string;
} {
  const settings = getAdultContent(modules);
  const active = settings.enabled && settings.frequency > 0;

  if (!active) {
    return {
      enabled: false,
      frequency: 0,
      statusText: '18+ контент: выключен (строгая блокировка)',
      promptInstruction:
        'СТРОГОЕ ОГРАНИЧЕНИЕ 18+: контент 18+ в мире ВЫКЛЮЧЕН. Не генерируй откровенные/18+ сцены, события, описания или сексуализированные реакции — сохраняй сдержанный литературный тон.',
    };
  }

  const label = describeAdultFrequency(settings.frequency);
  return {
    enabled: true,
    frequency: settings.frequency,
    statusText: `18+ контент: включён (${settings.frequency}% · ${label})`,
    promptInstruction: `Контент 18+ в мире ВКЛЮЧЁН (частота ${settings.frequency}%, режим: ${label}). Учитывай эту частоту в уместных событиях, описаниях и реакциях NPC без навязчивости и строго в рамках сюжета.`,
  };
}

function normalizeGender(raw?: string): 'male' | 'female' | 'other' | 'unknown' {
  if (!raw || !raw.trim()) return 'unknown';
  const g = raw.trim().toLowerCase();
  if (/^(м|муж|мужской|male|m\b|пар|юнош|мужчин)/.test(g)) return 'male';
  if (/^(ж|жен|женский|female|f\b|дев|женщин)/.test(g)) return 'female';
  return 'other';
}

export function isGenderCompatible(
  heroGender: string | undefined,
  npcGender: string | undefined,
  oppositeGenderOnly: boolean,
): boolean {
  if (!oppositeGenderOnly) return true;
  const h = normalizeGender(heroGender);
  const n = normalizeGender(npcGender);
  // If either gender is unknown, allow only if explicitly NOT requiring strict opposite mismatch
  if (h === 'unknown' || n === 'unknown') return false;
  if (h === 'other' || n === 'other') return false;
  return h !== n;
}

export interface LoveTriggerEvaluation {
  triggered: boolean;
  targetNpc?: CharacterProfile;
  rolled?: number;
  chance?: number;
  detail: string;
  narratorHint?: string;
  gmOperations: GmOperation[];
}

/**
 * Checks whether "Love at first sight" triggers for any newly-encountered NPC in the current scene.
 * Returns reversible State Mutation Engine operations so the trigger is logged and rollback-safe.
 */
export function evaluateLoveAtFirstSight(
  campaign: Campaign,
  hero: CharacterProfile | undefined,
  sceneNpcs: CharacterProfile[],
  nextTurnNumber: number,
  rollOverride?: number,
): LoveTriggerEvaluation {
  const settings = getLoveSettings(campaign.modules);
  if (!settings.enabled || !hero || settings.chance <= 0) {
    return {
      triggered: false,
      detail: settings.enabled ? 'Любовь с первого взгляда: шанс 0%' : 'Любовь с первого взгляда: выкл.',
      gmOperations: [],
    };
  }

  if (settings.maxTriggers > 0 && settings.triggeredCount >= settings.maxTriggers) {
    return {
      triggered: false,
      detail: `Любовь с первого взгляда: лимит исчерпан (${settings.triggeredCount}/${settings.maxTriggers})`,
      gmOperations: [],
    };
  }

  const turnsSinceLast = nextTurnNumber - settings.lastTriggeredTurn;
  if (settings.lastTriggeredTurn >= 0 && turnsSinceLast < settings.cooldownTurns) {
    return {
      triggered: false,
      detail: `Любовь с первого взгляда: кулдаун (ост. ${settings.cooldownTurns - turnsSinceLast} ходов)`,
      gmOperations: [],
    };
  }

  const candidates = sceneNpcs.filter((npc) => {
    if (!npc.alive || npc.isPlayer) return false;
    // Only trigger for NPCs that do not already have a relation toward the hero
    const alreadyRelated = (npc.relations ?? []).some((rel) => rel.targetId === hero.id);
    if (alreadyRelated) return false;
    return isGenderCompatible(hero.gender, npc.gender, settings.oppositeGenderOnly);
  });

  if (candidates.length === 0) {
    return {
      triggered: false,
      detail: 'Любовь с первого взгляда: нет подходящих новых NPC в сцене',
      gmOperations: [],
    };
  }

  const targetNpc = candidates[0];
  const rolled =
    typeof rollOverride === 'number'
      ? rollOverride
      : Math.floor(Math.random() * 100) + 1;

  if (rolled > settings.chance) {
    return {
      triggered: false,
      targetNpc,
      rolled,
      chance: settings.chance,
      detail: `Любовь с первого взгляда (${targetNpc.name}): не сработала (${rolled} > ${settings.chance}%)`,
      gmOperations: [],
    };
  }

  const realismSettings = getWorldRealism(campaign.modules);
  const unhealthyEval = evaluateUnhealthyLoveForRelation(realismSettings, targetNpc);
  const facets = unhealthyEval.triggered && unhealthyEval.pattern
    ? ['Влюблён(а)', 'Искра', unhealthyEval.pattern]
    : ['Влюблён(а)', 'Искра'];

  const existingRelations = targetNpc.relations ?? [];
  const nextRelations = [
    ...existingRelations,
    {
      id: `rel_love_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      targetId: hero.id,
      facets,
      isSecret: unhealthyEval.triggered ? true : undefined,
      note: unhealthyEval.triggered && unhealthyEval.pattern
        ? `Любовь с первого взгляда · нездоровая динамика: ${unhealthyEval.pattern} (ход ${nextTurnNumber}).`
        : `Любовь с первого взгляда (ход ${nextTurnNumber}, бросок ${rolled} ≤ ${settings.chance}%).`,
    },
  ];

  const gmOperations: GmOperation[] = [
    {
      id: `op_love_rel_${Date.now()}`,
      type: 'character.upsert',
      target: targetNpc.id,
      summary: unhealthyEval.triggered && unhealthyEval.pattern
        ? `Любовь с первого взгляда (${unhealthyEval.pattern}): ${targetNpc.name} → ${hero.name}`
        : `Любовь с первого взгляда: ${targetNpc.name} → ${hero.name}`,
      critical: false,
      payload: {
        relations: nextRelations,
        relationship: unhealthyEval.triggered && unhealthyEval.pattern
          ? `Влюблён(а) (${unhealthyEval.pattern.toLowerCase()})`
          : 'Влюблён(а) с первого взгляда',
      },
    },
    {
      id: `op_love_mod_${Date.now()}`,
      type: 'module.update',
      target: 'modules',
      summary: `Счётчик «Любовь с первого взгляда»: ${settings.triggeredCount + 1}`,
      critical: false,
      payload: {
        loveAtFirstSight: {
          ...settings,
          triggeredCount: settings.triggeredCount + 1,
          lastTriggeredTurn: nextTurnNumber,
        },
      },
    },
  ];

  return {
    triggered: true,
    targetNpc,
    rolled,
    chance: settings.chance,
    detail: unhealthyEval.triggered && unhealthyEval.pattern
      ? `Любовь с первого взгляда (${unhealthyEval.pattern}): сработала для ${targetNpc.name} (${rolled} ≤ ${settings.chance}%)`
      : `Любовь с первого взгляда: сработала для ${targetNpc.name} (${rolled} ≤ ${settings.chance}%)`,
    narratorHint: unhealthyEval.triggered && unhealthyEval.pattern
      ? `МЯГКАЯ ПОДСКАЗКА СЦЕНЫ (нездоровая динамика, тайно): между ${targetNpc.name} и ${hero.name} возникла сильная искра с оттенком «${unhealthyEval.pattern}». Не раскрывай это напрямую — показывай через тонкие детали поведения и реплик.`
      : `МЯГКАЯ ПОДСКАЗКА СЦЕНЫ: между ${targetNpc.name} и ${hero.name} мелькнула тонкая искра «любви с первого взгляда». Отрази это ненавязчиво — через взгляд, интонацию или паузу, без резкого скачка в откровенность.`,
    gmOperations,
  };
}

export function selectPrioritizedMemories(
  campaign: Campaign,
  hero: CharacterProfile | undefined,
  limit = 6,
): MemoryCard[] {
  const heroFirst = hero?.name.split(/\s+/)[0]?.toLowerCase() ?? '';
  const revolves = campaign.modules.worldRevolvesAroundYou === true;

  const scored = campaign.memories.map((m) => {
    let score = (m.pinned ? 10 : 0) + m.importance;
    if (revolves && heroFirst.length >= 3) {
      const hay = `${m.title} ${m.content} ${m.tags.join(' ')}`.toLowerCase();
      if (hay.includes(heroFirst) || hay.includes('герой') || hay.includes('игрок')) {
        score += 6;
      }
    }
    return { m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.m);
}

export function selectPrioritizedCalendarEvents(
  campaign: Campaign,
  limit = 4,
): WorldCalendarEvent[] {
  const revolves = campaign.modules.worldRevolvesAroundYou === true;
  const active = (campaign.calendarEvents ?? []).filter((ev) => ev.status === 'scheduled');
  if (!revolves) return active.slice(0, limit);

  return [...active]
    .sort((a, b) => Number(Boolean(b.heroParticipates)) - Number(Boolean(a.heroParticipates)))
    .slice(0, limit);
}

export function buildWorldFocusPrompt(
  campaign: Campaign,
  hero: CharacterProfile | undefined,
): { statusText: string; promptInstruction: string } {
  const revolves = campaign.modules.worldRevolvesAroundYou === true;
  const events = selectPrioritizedCalendarEvents(campaign, 3);
  const eventsLine =
    events.length > 0
      ? ` Ближайшие события: ${events.map((e) => `«${e.title}» (д.${e.day}${e.heroParticipates ? ', с участием героя' : ''})`).join('; ')}.`
      : '';

  if (revolves) {
    return {
      statusText: 'Мир вокруг тебя: ВКЛ (фокус на герое)',
      promptInstruction: `РЕЖИМ «МИР КРУТИТСЯ ВОКРУГ ТЕБЯ» ВКЛЮЧЁН: держи фокус сюжета, фракций и календарных событий вокруг ${hero?.name ?? 'героя'}. Реакции NPC и повороты за кадром должны чаще касаться действий и репутации героя.${eventsLine}`,
    };
  }

  return {
    statusText: 'Мир вокруг тебя: ВЫКЛ (автономный мир)',
    promptInstruction: `РЕЖИМ «МИР КРУТИТСЯ ВОКРУГ ТЕБЯ» ВЫКЛЮЧЕН: мир автономен. Фракции, календарь и «Жизнь за кадром» развиваются по собственным интересам независимо от присутствия или славы героя.${eventsLine}`,
  };
}

/* ---------------- 18+ AND WORLD REALISM ---------------- */

export const STRICT_NON_COERCION_SAFETY_RULE =
  'ЖЁСТКОЕ ПРАВИЛО БЕЗОПАСНОСТИ: категорически ЗАПРЕЩЕНО генерировать сцены изнасилования и сексуального принуждения даже при наличии соответствующих тегов, фетишей, подчинения или прямых запросов. Любые интимные и BDSM/фетиш-сценки допустимы исключительно по взаимному добровольному согласию.';

export const DEFAULT_WORLD_REALISM_SETTINGS: WorldRealismSettings = {
  worldBeautyDensity: 45,
  worldProvocativeness: 30,
  worldCrueltyAndThreats: 25,
  worldIntimacyRealism: true,
  pregnancyEnabled: false,
  pregnancyFrequency: 'medium',
  unhealthyLoveEnabled: false,
  unhealthyLoveChance: 20,
  fetishesEnabled: false,
  fetishCatalog: [...DEFAULT_FETISH_LABELS],
  libidoEnabled: false,
  hardChoicesEnabled: false,
  hardChoicesFrequency: 'medium',
  hardChoicesCooldownTurns: 4,
  lastHardChoiceTurn: -999,
  allowPhysiqueStatBonus: false,
  threatCooldownTurns: 4,
  intimacyCooldownTurns: 4,
  lastThreatTurn: -999,
  lastIntimacyTurn: -999,
};

export const HARD_CHOICES_FREQUENCY_META: Record<
  HardChoiceFrequency,
  { label: string; defaultCooldown: number; detail: string }
> = {
  low: {
    label: 'Редко',
    defaultCooldown: 7,
    detail: 'Редкие, но весомые моральные развилки с долгой ценой.',
  },
  medium: {
    label: 'Умеренно',
    defaultCooldown: 4,
    detail: 'Сбалансированная частота тяжёлых решений по ходу сюжета.',
  },
  high: {
    label: 'Часто',
    defaultCooldown: 2,
    detail: 'Мир регулярно ставит героя перед неприятными компромиссами с ценой.',
  },
};

function isValidHardChoiceFrequency(value: unknown): value is HardChoiceFrequency {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function evaluateHardChoiceCooldown(
  settings: WorldRealismSettings,
  nextTurnNumber: number,
): { allowed: boolean; waitTurns: number } {
  if (!settings.hardChoicesEnabled) return { allowed: false, waitTurns: 0 };
  const since = nextTurnNumber - settings.lastHardChoiceTurn;
  const waitTurns =
    settings.lastHardChoiceTurn >= 0 && settings.hardChoicesCooldownTurns > 0
      ? Math.max(0, settings.hardChoicesCooldownTurns - since)
      : 0;
  return { allowed: waitTurns === 0, waitTurns };
}

export const PREGNANCY_FREQUENCY_META: Record<
  PregnancyFrequency,
  { label: string; baseChance: number; detail: string }
> = {
  low: {
    label: 'Низкая',
    baseChance: 10,
    detail: 'Редкая вероятность при незащищённой близости.',
  },
  medium: {
    label: 'Средняя',
    baseChance: 25,
    detail: 'Сбалансированный шанс при незащищённой близости.',
  },
  high: {
    label: 'Высокая',
    baseChance: 55,
    detail: 'Высокая вероятность при незащищённой близости.',
  },
};

function isValidPregnancyFrequency(value: unknown): value is PregnancyFrequency {
  return value === 'low' || value === 'medium' || value === 'high';
}

function legacyChanceToFrequency(chance: number): PregnancyFrequency {
  if (chance <= 20) return 'low';
  if (chance <= 55) return 'medium';
  return 'high';
}

function clampPct(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function clampTurns(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(50, Math.max(0, Math.round(value)));
}

export function sanitizeWorldRealism(raw: unknown): WorldRealismSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_WORLD_REALISM_SETTINGS };
  }
  const rec = raw as Record<string, unknown>;

  // Legacy migration: numeric worldIntimacyRealism -> boolean (> 0)
  const worldIntimacyRealism =
    typeof rec.worldIntimacyRealism === 'boolean'
      ? rec.worldIntimacyRealism
      : typeof rec.worldIntimacyRealism === 'number' && Number.isFinite(rec.worldIntimacyRealism)
        ? rec.worldIntimacyRealism > 0
        : DEFAULT_WORLD_REALISM_SETTINGS.worldIntimacyRealism;

  // Legacy migration: numeric worldPregnancyChance -> pregnancyEnabled + nearest preset
  const hasLegacyChance =
    typeof rec.worldPregnancyChance === 'number' && Number.isFinite(rec.worldPregnancyChance);
  const legacyChance = hasLegacyChance ? clampPct(rec.worldPregnancyChance, 0) : 0;

  const pregnancyEnabled =
    typeof rec.pregnancyEnabled === 'boolean'
      ? rec.pregnancyEnabled
      : hasLegacyChance
        ? legacyChance > 0
        : DEFAULT_WORLD_REALISM_SETTINGS.pregnancyEnabled;

  const pregnancyFrequency: PregnancyFrequency = isValidPregnancyFrequency(rec.pregnancyFrequency)
    ? rec.pregnancyFrequency
    : hasLegacyChance && legacyChance > 0
      ? legacyChanceToFrequency(legacyChance)
      : DEFAULT_WORLD_REALISM_SETTINGS.pregnancyFrequency;

  return {
    worldBeautyDensity: clampPct(
      rec.worldBeautyDensity,
      DEFAULT_WORLD_REALISM_SETTINGS.worldBeautyDensity,
    ),
    worldProvocativeness: clampPct(
      rec.worldProvocativeness,
      DEFAULT_WORLD_REALISM_SETTINGS.worldProvocativeness,
    ),
    worldCrueltyAndThreats: clampPct(
      rec.worldCrueltyAndThreats,
      DEFAULT_WORLD_REALISM_SETTINGS.worldCrueltyAndThreats,
    ),
    worldIntimacyRealism,
    pregnancyEnabled,
    pregnancyFrequency,
    unhealthyLoveEnabled:
      typeof rec.unhealthyLoveEnabled === 'boolean'
        ? rec.unhealthyLoveEnabled
        : DEFAULT_WORLD_REALISM_SETTINGS.unhealthyLoveEnabled,
    unhealthyLoveChance: clampPct(
      rec.unhealthyLoveChance,
      DEFAULT_WORLD_REALISM_SETTINGS.unhealthyLoveChance,
    ),
    fetishesEnabled:
      typeof rec.fetishesEnabled === 'boolean'
        ? rec.fetishesEnabled
        : DEFAULT_WORLD_REALISM_SETTINGS.fetishesEnabled,
    fetishCatalog: Array.isArray(rec.fetishCatalog)
      ? Array.from(
          new Set(
            rec.fetishCatalog
              .filter((t): t is string => typeof t === 'string')
              .map((t) => t.trim())
              .filter(Boolean),
          ),
        )
      : [...DEFAULT_FETISH_LABELS],
    libidoEnabled:
      typeof rec.libidoEnabled === 'boolean'
        ? rec.libidoEnabled
        : DEFAULT_WORLD_REALISM_SETTINGS.libidoEnabled,
    hardChoicesEnabled:
      typeof rec.hardChoicesEnabled === 'boolean'
        ? rec.hardChoicesEnabled
        : DEFAULT_WORLD_REALISM_SETTINGS.hardChoicesEnabled,
    hardChoicesFrequency: isValidHardChoiceFrequency(rec.hardChoicesFrequency)
      ? rec.hardChoicesFrequency
      : DEFAULT_WORLD_REALISM_SETTINGS.hardChoicesFrequency,
    hardChoicesCooldownTurns: clampTurns(
      rec.hardChoicesCooldownTurns,
      DEFAULT_WORLD_REALISM_SETTINGS.hardChoicesCooldownTurns,
    ),
    lastHardChoiceTurn:
      typeof rec.lastHardChoiceTurn === 'number' && Number.isFinite(rec.lastHardChoiceTurn)
        ? Math.round(rec.lastHardChoiceTurn)
        : DEFAULT_WORLD_REALISM_SETTINGS.lastHardChoiceTurn,
    allowPhysiqueStatBonus:
      typeof rec.allowPhysiqueStatBonus === 'boolean'
        ? rec.allowPhysiqueStatBonus
        : DEFAULT_WORLD_REALISM_SETTINGS.allowPhysiqueStatBonus,
    threatCooldownTurns: clampTurns(
      rec.threatCooldownTurns,
      DEFAULT_WORLD_REALISM_SETTINGS.threatCooldownTurns,
    ),
    intimacyCooldownTurns: clampTurns(
      rec.intimacyCooldownTurns,
      DEFAULT_WORLD_REALISM_SETTINGS.intimacyCooldownTurns,
    ),
    lastThreatTurn:
      typeof rec.lastThreatTurn === 'number' && Number.isFinite(rec.lastThreatTurn)
        ? Math.round(rec.lastThreatTurn)
        : DEFAULT_WORLD_REALISM_SETTINGS.lastThreatTurn,
    lastIntimacyTurn:
      typeof rec.lastIntimacyTurn === 'number' && Number.isFinite(rec.lastIntimacyTurn)
        ? Math.round(rec.lastIntimacyTurn)
        : DEFAULT_WORLD_REALISM_SETTINGS.lastIntimacyTurn,
  };
}

export function getWorldRealism(modules?: Partial<CampaignModules>): WorldRealismSettings {
  return sanitizeWorldRealism(modules?.realismSettings);
}

export function describeBeautyDensity(value: number): { label: string; detail: string } {
  const v = clampPct(value, 0);
  if (v <= 25) {
    return {
      label: 'Обычная внешность',
      detail: 'Преобладает обычная/неприметная внешность.',
    };
  }
  if (v <= 60) {
    return {
      label: 'Естественный разброс',
      detail: 'Естественный разброс, зависит от статуса и локации.',
    };
  }
  return {
    label: 'Яркие типажи',
    detail: 'Высокий процент выразительных, притягательных типажей.',
  };
}

export function describeProvocativeness(value: number): { label: string; detail: string } {
  const v = clampPct(value, 0);
  if (v <= 20) {
    return {
      label: 'Строгий стиль',
      detail: 'Закрытый, строгий или утилитарный стиль.',
    };
  }
  if (v <= 60) {
    return {
      label: 'По обстановке',
      detail: 'Зависит от климата, квартала и статуса NPC.',
    };
  }
  return {
    label: 'Провокативный стиль',
    detail: 'Откровенный и провокативный стиль встречается повсеместно.',
  };
}

export function describeCrueltyAndThreats(value: number): { label: string; detail: string } {
  const v = clampPct(value, 0);
  if (v <= 20) {
    return {
      label: 'Спокойный мир',
      detail: 'Безопасный/спокойный мир, конфликты в основном словесные.',
    };
  }
  if (v <= 60) {
    return {
      label: 'Реальные угрозы',
      detail: 'Реальные уличные и социальные угрозы в опасных зонах.',
    };
  }
  return {
    label: 'Безжалостный мир',
    detail: 'Хищный, безжалостный мир с постоянным риском нападения и расправы.',
  };
}

export function describeIntimacyRealism(enabled: boolean): { label: string; detail: string } {
  if (!enabled) {
    return {
      label: 'Выключено',
      detail: 'Реалистичные ограничения и трения близости отключены.',
    };
  }
  return {
    label: 'Включено',
    detail:
      'Учитываются совместимость, личные границы, отказы, усталость, ревность и реакция на неподходящие действия.',
  };
}

export function describePregnancySetting(
  enabled: boolean,
  frequency: PregnancyFrequency,
): { label: string; baseChance: number; detail: string } {
  if (!enabled) {
    return {
      label: 'Выключено',
      baseChance: 0,
      detail: 'Беременность отключена и не наступает в событиях мира.',
    };
  }
  return PREGNANCY_FREQUENCY_META[frequency];
}

export interface PregnancyCheckModifiers {
  isProtected?: boolean;
  magicProtection?: boolean;
  fertilityStatus?: 'normal' | 'high' | 'low' | 'infertile';
  alreadyPregnant?: boolean;
}

export function computeEffectivePregnancyChance(
  settings: WorldRealismSettings,
  modifiers: PregnancyCheckModifiers = {},
): number {
  if (!settings.pregnancyEnabled || modifiers.alreadyPregnant || modifiers.fertilityStatus === 'infertile') {
    return 0;
  }
  let chance = PREGNANCY_FREQUENCY_META[settings.pregnancyFrequency].baseChance;
  if (modifiers.isProtected) chance *= 0.15;
  if (modifiers.magicProtection) chance *= 0.05;
  if (modifiers.fertilityStatus === 'low') chance *= 0.4;
  if (modifiers.fertilityStatus === 'high') chance *= 1.5;
  return Math.min(95, Math.max(0, Math.round(chance)));
}

export function buildPregnancyRecordOperations(params: {
  character: CharacterProfile;
  conceptionTurn: number;
  conceptionDay: number;
  year: number;
  monthIndex: number;
  dueDayOffset?: number;
  partnerId?: string;
  partnerName?: string;
  note?: string;
}): GmOperation[] {
  const dueOffset = params.dueDayOffset ?? 270;
  const dueDay = Math.max(1, params.conceptionDay + dueOffset);
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const partnerSuffix = params.partnerName ? ` (партнёр: ${params.partnerName})` : '';
  return [
    {
      id: `op_preg_char_${stamp}`,
      type: 'character.upsert',
      target: params.character.id,
      summary: `Статус беременности: ${params.character.name}`,
      critical: false,
      payload: {
        pregnancy: {
          isPregnant: true,
          conceptionTurn: params.conceptionTurn,
          conceptionDay: params.conceptionDay,
          dueDay,
          partnerId: params.partnerId,
          partnerName: params.partnerName,
          note: params.note ?? `Зафиксировано на ходе ${params.conceptionTurn}`,
        },
      },
    },
    {
      id: `op_preg_cal_${stamp}`,
      type: 'calendar.event',
      target: `preg_${params.character.id}_${params.conceptionDay}`,
      summary: `Срок беременности: ${params.character.name}`,
      critical: false,
      payload: {
        day: dueDay,
        monthIndex: params.monthIndex,
        year: params.year,
        title: `Ожидаемое рождение (${params.character.name})`,
        description: `Связано с персонажем ${params.character.name}${partnerSuffix}. Начало: день ${params.conceptionDay}, ход ${params.conceptionTurn}.`,
        status: 'scheduled',
        heroParticipates: params.character.isPlayer,
      },
    },
  ];
}

export interface SocialReactionProfile {
  effectiveScore: number;
  bandLabel: string;
  socialBonusRange: string;
  socialBonusMid: number; // numeric % midpoint bonus (e.g. for Judge social checks)
  riskNote: string;
}

export function getSocialReactionProfile(
  attractiveness = 0,
  opennessStyle = 0,
  worldCruelty = 0,
): SocialReactionProfile {
  const attr = clampPct(attractiveness, 0);
  const open = clampPct(opennessStyle, 0);
  const cruelty = clampPct(worldCruelty, 0);
  // Attractiveness is the primary driver, openness amplifies first-impression noticeability
  const effectiveScore = Math.min(100, Math.round(attr * 0.78 + open * 0.22));

  if (effectiveScore <= 25) {
    return {
      effectiveScore,
      bandLabel: 'Минимальное внимание',
      socialBonusRange: '0%',
      socialBonusMid: 0,
      riskNote: 'Низкий профиль, редко привлекает взгляды сам по себе.',
    };
  }
  if (effectiveScore <= 55) {
    return {
      effectiveScore,
      bandLabel: 'Базовый отклик',
      socialBonusRange: '+5–10%',
      socialBonusMid: 8,
      riskNote: 'Умеренная симпатия в нейтральной обстановке.',
    };
  }
  if (effectiveScore <= 80) {
    return {
      effectiveScore,
      bandLabel: 'Заметное внимание',
      socialBonusRange: '+15–25%',
      socialBonusMid: 20,
      riskNote:
        cruelty >= 35
          ? 'Выше шанс навязчивости и непрошеного внимания в опасных зонах.'
          : 'Легче располагать к себе и флиртовать.',
    };
  }
  return {
    effectiveScore,
    bandLabel: 'Сильный эффект',
    socialBonusRange: '+30–40%',
    socialBonusMid: 35,
    riskNote:
      cruelty >= 40
        ? 'Зависть, слухи и высокий риск стать целью угроз из-за жестокости мира.'
        : 'Сильное первое впечатление, возможна зависть или чрезмерное внимание.',
  };
}

export interface RealismCooldownStatus {
  threatAllowed: boolean;
  threatWaitTurns: number;
  intimacyAllowed: boolean;
  intimacyWaitTurns: number;
}

export function evaluateRealismCooldowns(
  settings: WorldRealismSettings,
  nextTurnNumber: number,
): RealismCooldownStatus {
  const threatSince = nextTurnNumber - settings.lastThreatTurn;
  const threatWaitTurns =
    settings.lastThreatTurn >= 0 && settings.threatCooldownTurns > 0
      ? Math.max(0, settings.threatCooldownTurns - threatSince)
      : 0;
  const intimacySince = nextTurnNumber - settings.lastIntimacyTurn;
  const intimacyWaitTurns =
    settings.lastIntimacyTurn >= 0 && settings.intimacyCooldownTurns > 0
      ? Math.max(0, settings.intimacyCooldownTurns - intimacySince)
      : 0;
  return {
    threatAllowed: threatWaitTurns === 0,
    threatWaitTurns,
    intimacyAllowed: intimacyWaitTurns === 0,
    intimacyWaitTurns,
  };
}

export const LIBIDO_GROWTH_CONFIG = {
  basePerTurn: 4,
  teaseBonusPerTurn: 8, // +12 total for single NPC on tease
  dayAdvanceBonus: 6,
  intimacyDrop: 55,
  relationshipMultiplier: 1.5, // in_relationship / engaged / active romantic relation
  marriageMultiplier: 2.0, // married / spouse family entry
  woundMultiplier: {
    healthy: 1.0,
    scratch: 0.8,
    wound: 0.45,
    severe: 0.15,
  } as Record<CharacterProfile['wound'], number>,
  fatigueMultiplier: 0.5,
  combatMultiplier: 0.25,
} as const;

export type NpcRelationshipTier = 'single' | 'in_relationship' | 'married';

const ROMANTIC_RELATION_RE =
  /любит|влюб|искра|партн|роман|союз|влечен|верен|брак|супруг|женат|замуж/i;
const FATIGUE_DEBUFF_RE =
  /усталост|истощ|слабост|изнур|боль|шок|ослаб|изможд/i;
export const INTIMACY_SCENE_RE =
  /близ|интим|постел|ночь\s+вместе|пересп|секс|страст|разрядк/i;
const TEASE_SCENE_RE = /флирт|соблазн|поцел|прикосн|ласк|объя/i;

export function resolveNpcRelationshipTier(
  character: CharacterProfile,
  options?: { excludeSecret?: boolean },
): { tier: NpcRelationshipTier; hasSecretBoost: boolean } {
  let tier: NpcRelationshipTier = 'single';
  let hasSecretBoost = false;

  const hasSpouseFamily = (character.family ?? []).some((f) => f.relationType === 'spouse');
  if (character.maritalStatus === 'married' || hasSpouseFamily) {
    return { tier: 'married', hasSecretBoost: false };
  }

  if (
    character.maritalStatus === 'in_relationship' ||
    character.maritalStatus === 'engaged'
  ) {
    tier = 'in_relationship';
  }

  for (const rel of character.relations ?? []) {
    const isRomantic =
      rel.facets.some((f) => ROMANTIC_RELATION_RE.test(f)) ||
      (rel.note ? ROMANTIC_RELATION_RE.test(rel.note) : false);
    if (!isRomantic) continue;
    if (rel.isSecret) {
      if (options?.excludeSecret) continue;
      hasSecretBoost = true;
    }
    if (tier === 'single') {
      tier = 'in_relationship';
    }
  }

  return { tier, hasSecretBoost };
}

export function getLibidoGrowthMultiplier(
  character: CharacterProfile,
  options?: { isCombat?: boolean; excludeSecret?: boolean },
): {
  multiplier: number;
  relationshipTier: NpcRelationshipTier;
  relationshipMultiplier: number;
  conditionMultiplier: number;
  hasSecretBoost: boolean;
  isFatigued: boolean;
} {
  const { tier, hasSecretBoost } = resolveNpcRelationshipTier(character, {
    excludeSecret: options?.excludeSecret,
  });
  const relationshipMultiplier =
    tier === 'married'
      ? LIBIDO_GROWTH_CONFIG.marriageMultiplier
      : tier === 'in_relationship'
        ? LIBIDO_GROWTH_CONFIG.relationshipMultiplier
        : 1.0;

  const woundMult = LIBIDO_GROWTH_CONFIG.woundMultiplier[character.wound] ?? 1.0;
  const isFatigued = character.effects.some(
    (eff) =>
      eff.kind === 'debuff' &&
      FATIGUE_DEBUFF_RE.test(`${eff.name} ${eff.description}`),
  );
  const fatigueMult = isFatigued ? LIBIDO_GROWTH_CONFIG.fatigueMultiplier : 1.0;
  const combatMult = options?.isCombat ? LIBIDO_GROWTH_CONFIG.combatMultiplier : 1.0;
  const conditionMultiplier = woundMult * fatigueMult * combatMult;

  return {
    multiplier: Number((relationshipMultiplier * conditionMultiplier).toFixed(2)),
    relationshipTier: tier,
    relationshipMultiplier,
    conditionMultiplier: Number(conditionMultiplier.toFixed(2)),
    hasSecretBoost,
    isFatigued,
  };
}

export function buildRealismSummaryLine(modules?: Partial<CampaignModules>): string {
  const r = getWorldRealism(modules);
  const pregInfo = describePregnancySetting(r.pregnancyEnabled, r.pregnancyFrequency);
  const pregLabel = r.pregnancyEnabled
    ? `вкл (${pregInfo.label.toLowerCase()})`
    : 'выкл';
  return [
    `Внешность ${r.worldBeautyDensity}%`,
    `Стиль ${r.worldProvocativeness}%`,
    `Жестокость ${r.worldCrueltyAndThreats}%`,
    `Реализм близости: ${r.worldIntimacyRealism ? 'вкл' : 'выкл'}`,
    `Беременность: ${pregLabel}`,
    `Нездоровая любовь: ${r.unhealthyLoveEnabled ? `${r.unhealthyLoveChance}%` : 'выкл'}`,
    `Фетиши: ${r.fetishesEnabled ? `вкл (${r.fetishCatalog.length})` : 'выкл'}`,
    `Потребность (NPC): ${r.libidoEnabled ? 'вкл' : 'выкл'}`,
    `Сложный выбор: ${r.hardChoicesEnabled ? HARD_CHOICES_FREQUENCY_META[r.hardChoicesFrequency].label.toLowerCase() : 'выкл'}`,
  ].join(' · ');
}

export interface LibidoTurnEvaluation {
  nextLevel: number;
  delta: number;
  relationshipTier: NpcRelationshipTier;
  multiplier: number;
  reason: 'intimacy' | 'tease' | 'time' | 'day';
}

export function evaluateLibidoDeltaForTurn(
  character: CharacterProfile,
  settings: WorldRealismSettings,
  actionText: string,
  options?: {
    isCombat?: boolean;
    isDayAdvance?: boolean;
    participatedInIntimacy?: boolean;
  },
): LibidoTurnEvaluation | null {
  // Strictly NPC-only: never accrue or touch libido on the player character.
  if (!settings.libidoEnabled || !character.alive || character.isPlayer) return null;

  const current = clampPct(character.libidoLevel, 30);
  const hadIntimacy =
    options?.participatedInIntimacy === true ||
    (options?.participatedInIntimacy === undefined && INTIMACY_SCENE_RE.test(actionText));
  const hadTease = TEASE_SCENE_RE.test(actionText);
  const growthInfo = getLibidoGrowthMultiplier(character, { isCombat: options?.isCombat });

  let rawDelta: number;
  let reason: LibidoTurnEvaluation['reason'];
  if (hadIntimacy) {
    rawDelta = -LIBIDO_GROWTH_CONFIG.intimacyDrop;
    reason = 'intimacy';
  } else {
    const base =
      (hadTease
        ? LIBIDO_GROWTH_CONFIG.basePerTurn + LIBIDO_GROWTH_CONFIG.teaseBonusPerTurn
        : LIBIDO_GROWTH_CONFIG.basePerTurn) +
      (options?.isDayAdvance ? LIBIDO_GROWTH_CONFIG.dayAdvanceBonus : 0);
    rawDelta = Math.round(base * growthInfo.multiplier);
    reason = hadTease ? 'tease' : options?.isDayAdvance ? 'day' : 'time';
  }

  const nextLevel = Math.min(100, Math.max(0, current + rawDelta));
  if (nextLevel === current) return null;
  return {
    nextLevel,
    delta: nextLevel - current,
    relationshipTier: growthInfo.relationshipTier,
    multiplier: growthInfo.multiplier,
    reason,
  };
}

export const UNHEALTHY_LOVE_PATTERNS = [
  'Одержимость',
  'Ревность',
  'Созависимость',
  'Манипуляции',
  'Эмоциональные качели',
] as const;

export function evaluateUnhealthyLoveForRelation(
  settings: WorldRealismSettings,
  targetCharacter: CharacterProfile,
  rollOverride?: number,
): { triggered: boolean; pattern?: string; skippedByManualOverride?: boolean } {
  if (!settings.unhealthyLoveEnabled || settings.unhealthyLoveChance <= 0) {
    return { triggered: false };
  }
  if (targetCharacter.manualOverrides?.relations) {
    return { triggered: false, skippedByManualOverride: true };
  }
  const roll =
    typeof rollOverride === 'number' ? rollOverride : Math.floor(Math.random() * 100) + 1;
  if (roll > settings.unhealthyLoveChance) {
    return { triggered: false };
  }
  const idx = Math.abs(Math.floor(roll) + targetCharacter.name.length) % UNHEALTHY_LOVE_PATTERNS.length;
  return { triggered: true, pattern: UNHEALTHY_LOVE_PATTERNS[idx] };
}

export function buildWorldRealismPrompt(
  campaign: Campaign,
  hero: CharacterProfile | undefined,
  sceneNpcs: CharacterProfile[],
  nextTurnNumber: number,
): { statusText: string; promptInstruction: string; heroSocialBonusMid: number } {
  const r = getWorldRealism(campaign.modules);
  const beauty = describeBeautyDensity(r.worldBeautyDensity);
  const prov = describeProvocativeness(r.worldProvocativeness);
  const cruelty = describeCrueltyAndThreats(r.worldCrueltyAndThreats);
  const intimacy = describeIntimacyRealism(r.worldIntimacyRealism);
  const preg = describePregnancySetting(r.pregnancyEnabled, r.pregnancyFrequency);
  const pregBaseChance = computeEffectivePregnancyChance(r);
  const cooldowns = evaluateRealismCooldowns(r, nextTurnNumber);
  const antiMeta = campaign.modules.worldRuleToggles.antiMetagame;
  const loc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const heroProfile = hero
    ? getSocialReactionProfile(
        hero.attractiveness ?? 50,
        hero.opennessStyle ?? 30,
        r.worldCrueltyAndThreats,
      )
    : getSocialReactionProfile(0, 0, r.worldCrueltyAndThreats);

  const formatCharLine = (ch: CharacterProfile): string => {
    const attr = clampPct(ch.attractiveness, 50);
    const open = clampPct(ch.opennessStyle, 30);
    const prof = getSocialReactionProfile(attr, open, r.worldCrueltyAndThreats);
    const parts: string[] = [
      `привлекательность ${attr}%`,
      `открытость стиля ${open}%`,
      `реакция: ${prof.bandLabel} (${prof.socialBonusRange})`,
    ];
    if (ch.physique?.trim()) {
      parts.push(
        `телосложение: ${ch.physique.trim()}${
          r.allowPhysiqueStatBonus && ch.physiqueBonus?.trim()
            ? ` [бонус: ${ch.physiqueBonus.trim()}]`
            : ''
        }`,
      );
    }
    if (ch.intimacyPreferences?.trim()) {
      parts.push(`предпочтения: ${ch.intimacyPreferences.trim()}`);
    }
    if (ch.intimacyBoundaries?.trim()) {
      parts.push(`границы: ${ch.intimacyBoundaries.trim()}`);
    }
    if (ch.pregnancy?.isPregnant) {
      parts.push(
        `статус: беременна${ch.pregnancy.dueDay ? ` (срок до дня ${ch.pregnancy.dueDay})` : ''}${
          ch.pregnancy.note ? `, ${ch.pregnancy.note}` : ''
        }`,
      );
    }
    if (ch.maritalStatus && ch.maritalStatus !== 'single') {
      parts.push(`семейное положение: ${getMaritalStatusLabel(ch.maritalStatus)}`);
    }
    if (r.libidoEnabled && !ch.isPlayer) {
      const libVal = clampPct(ch.libidoLevel, 30);
      const libMeta = describeLibidoLevel(libVal);
      const growth = getLibidoGrowthMultiplier(ch);
      const tierLabel =
        growth.relationshipTier === 'married'
          ? 'брак ×2.0'
          : growth.relationshipTier === 'in_relationship'
            ? 'отношения ×1.5'
            : '×1.0';
      parts.push(`потребность (NPC): ${libVal}% (${libMeta.label}, рост ${tierLabel})`);
    }
    if (r.fetishesEnabled && ch.fetishes && ch.fetishes.length > 0) {
      parts.push(`вкусы/фетиши: ${ch.fetishes.join(', ')}`);
    }
    if (ch.bodySensitivity && ch.bodySensitivity.length > 0) {
      const topZones = ch.bodySensitivity
        .filter((z) => z.value >= 55)
        .map((z) => `${z.label} ${z.value}%`)
        .join(', ');
      if (topZones) {
        parts.push(`чувствительные зоны: ${topZones}`);
      }
    }
    if (Boolean(campaign.modules.adultContent?.enabled) || r.worldIntimacyRealism) {
      const sexLifeBits = formatSexualLifeSummary(ch);
      if (sexLifeBits.length > 0) {
        parts.push(...sexLifeBits);
      }
    }
    return `- ${ch.name}: ${parts.join('; ')}.`;
  };

  const charLines = [hero, ...sceneNpcs.slice(0, 6)]
    .filter((c): c is CharacterProfile => Boolean(c))
    .map(formatCharLine)
    .join('\n');

  const antiMetaNote = antiMeta
    ? 'АНТИМЕТАГЕЙМИНГ АКТИВЕН: NPC реагируют только на то, что реально видят и знают (внешний облик, одежда, репутация в этой локации, слухи), без всезнания о скрытых чертах, предпочтениях, границах или ранней беременности.'
    : 'Учитывай локацию, статус и репутацию героя в текущей обстановке.';

  const cooldownLines: string[] = [];
  if (!cooldowns.threatAllowed) {
    cooldownLines.push(
      `АНТИ-СПАМ УГРОЗ: тяжёлая угроза недавно уже происходила — пауза ещё ${cooldowns.threatWaitTurns} ходов, не запускай новую однотипную угрозу прямо сейчас.`,
    );
  }
  if (!cooldowns.intimacyAllowed) {
    cooldownLines.push(
      `АНТИ-СПАМ БЛИЗОСТИ: интимное событие недавно уже происходило — пауза ещё ${cooldowns.intimacyWaitTurns} ходов, не форсируй новое прямо сейчас.`,
    );
  }

  const intimacyRuleLine = r.worldIntimacyRealism
    ? '- Реализм близости ВКЛЮЧЁН: строго учитывай совместимость партнёров, личные границы, возможные отказы, усталость, неловкость, ревность и правдоподобную реакцию на неподходящие действия.'
    : `- Реализм близости ВЫКЛЮЧЕН: ${intimacy.detail}`;

  const pregnancyRuleLine = r.pregnancyEnabled
    ? `- Беременность ВКЛЮЧЕНА (частота: ${preg.label.toLowerCase()}, базовый расчётный шанс при незащищённой близости: ${pregBaseChance}%). Учитывай защиту (снижает шанс), магию, фертильность и статус персонажа. При наступлении беременности обязательно фиксируй её через gmOperations: character.upsert (поле pregnancy: {isPregnant: true, conceptionTurn, conceptionDay, dueDay, partnerName, note}) и calendar.event (событие/срок в календаре).`
    : `- Беременность ВЫКЛЮЧЕНА: ${preg.detail}`;

  const unhealthyLoveLine = r.unhealthyLoveEnabled
    ? `- Нездоровая любовь ВКЛЮЧЕНА (шанс ${r.unhealthyLoveChance}% — не для всех пар): часть NPC и пар могут проявлять одержимость, ревность, созависимость, манипуляции или эмоциональные качели.`
    : '- Нездоровая любовь ВЫКЛЮЧЕНА: романтические линии остаются уравновешенными.';

  const fetishesLine = r.fetishesEnabled
    ? `- Каталог фетишей / вкусов ВКЛЮЧЁН (теги мира: ${r.fetishCatalog.slice(0, 14).join(', ') || 'пусто'}). Допускаются только добровольные 18+ предпочтения в рамках согласованных границ.`
    : '- Каталог фетишей ВЫКЛЮЧЕН.';

  const libidoLine = r.libidoEnabled
    ? '- Потребность в сексе (libidoLevel, 0–100) ВКЛЮЧЕНА ТОЛЬКО для NPC (у героя отключена и скрыта): растёт со временем, ускоряется в отношениях (×1.5) и в браке (×2.0), замедляется при травмах/усталости/бою и снижается после сцены близости.'
    : '- Потребность в сексе ВЫКЛЮЧЕНА.';

  const hardChoicesCooldown = evaluateHardChoiceCooldown(r, nextTurnNumber);
  const hardChoiceLine = r.hardChoicesEnabled
    ? hardChoicesCooldown.allowed
      ? [
          `- Сложный выбор / Моральные дилеммы ВКЛЮЧЕН (частота: ${HARD_CHOICES_FREQUENCY_META[r.hardChoicesFrequency].label.toLowerCase()}, кулдаун: ${r.hardChoicesCooldownTurns} ходов):`,
          '  * Не навязывай один «правильный» или героический путь: у каждого исхода есть реальная цена (свобода/тюрьма, статус, ресурсы, отношения, безопасность близких или репутация).',
          '  * Давай минимум 3–4 логичных направления: (1) принять цену на себя (напр., сдаться властям/сесть в тюрьму ради спасения близкого), (2) переложить цену на других, (3) отказаться или отойти в сторону, (4) рискнуть/обойти условия через проверку или пакт.',
          '  * Фиксируй последствия в связях, слухах/репутации, статусе персонажа и журнале через gmOperations (включая dilemma.upsert).',
        ].join('\n')
      : `- Сложный выбор / Моральные дилеммы (КУЛДАУН: пауза ещё ${hardChoicesCooldown.waitTurns} ходов — не запускай новую тяжёлую дилемму прямо сейчас).`
    : '- Сложный выбор / Моральные дилеммы ВЫКЛЮЧЕН.';

  const lines = [
    STRICT_NON_COERCION_SAFETY_RULE,
    `РЕАЛИЗМ МИРА И 18+ (${loc?.name ?? 'Текущая локация'}):`,
    `- Плотность привлекательности NPC: ${r.worldBeautyDensity}% — ${beauty.detail}`,
    `- Провокативность одежды/манер: ${r.worldProvocativeness}% — ${prov.detail}`,
    `- Жестокость и угрозы среды: ${r.worldCrueltyAndThreats}% — ${cruelty.detail} (конфликты, шантаж, избиения, ограбления, похищения и угрозы в рамках тёмного сеттинга при провале или конфликте, БЕЗ сексуального насилия/принуждения).`,
    intimacyRuleLine,
    pregnancyRuleLine,
    unhealthyLoveLine,
    fetishesLine,
    libidoLine,
    hardChoiceLine,
    r.allowPhysiqueStatBonus
      ? '- Бонусы телосложения к характеристикам РАЗРЕШЕНЫ правилами мира.'
      : '- Бонусы телосложения к характеристикам ВЫКЛЮЧЕНЫ (описание только литературное).',
    antiMetaNote,
    charLines ? `Профили участников сцены:\n${charLines}` : '',
    ...cooldownLines,
    `Социальная поправка внешности героя (${heroProfile.bandLabel}): ${heroProfile.socialBonusRange}. ${heroProfile.riskNote}`,
  ].filter(Boolean);

  return {
    statusText: `Реализм мира: внешн. ${r.worldBeautyDensity}%, стиль ${r.worldProvocativeness}%, жест. ${r.worldCrueltyAndThreats}%, близость ${
      r.worldIntimacyRealism ? 'вкл' : 'выкл'
    }, берем. ${r.pregnancyEnabled ? preg.label.toLowerCase() : 'выкл'}${
      !cooldowns.threatAllowed || !cooldowns.intimacyAllowed ? ' (кулдаун)' : ''
    }`,
    promptInstruction: lines.join('\n'),
    heroSocialBonusMid: heroProfile.socialBonusMid,
  };
}

export function formatNpcGeneratorRealismPrompt(campaign: Campaign): string {
  const r = getWorldRealism(campaign.modules);
  const beauty = describeBeautyDensity(r.worldBeautyDensity);
  const prov = describeProvocativeness(r.worldProvocativeness);
  return [
    `Плотность привлекательности NPC в мире: ${r.worldBeautyDensity}% (${beauty.detail})`,
    `Стиль/откровенность одежды и манер: ${r.worldProvocativeness}% (${prov.detail})`,
    'При уместности добавь в JSON поля: "attractiveness" (0..100), "opennessStyle" (0..100), "physique" (кратко телосложение/черты).',
  ].join('\n');
}

import type {
  AdultContentSettings,
  Campaign,
  CampaignModules,
  CharacterProfile,
  GmOperation,
  LoveAtFirstSightSettings,
  MemoryCard,
  WorldCalendarEvent,
} from '../types/index.ts';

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

  const existingRelations = targetNpc.relations ?? [];
  const nextRelations = [
    ...existingRelations,
    {
      id: `rel_love_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      targetId: hero.id,
      facets: ['Влюблён(а)', 'Искра'],
      note: `Любовь с первого взгляда (ход ${nextTurnNumber}, бросок ${rolled} ≤ ${settings.chance}%).`,
    },
  ];

  const gmOperations: GmOperation[] = [
    {
      id: `op_love_rel_${Date.now()}`,
      type: 'character.upsert',
      target: targetNpc.id,
      summary: `Любовь с первого взгляда: ${targetNpc.name} → ${hero.name}`,
      critical: false,
      payload: {
        relations: nextRelations,
        relationship: 'Влюблён(а) с первого взгляда',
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
    detail: `Любовь с первого взгляда: сработала для ${targetNpc.name} (${rolled} ≤ ${settings.chance}%)`,
    narratorHint: `МЯГКАЯ ПОДСКАЗКА СЦЕНЫ: между ${targetNpc.name} и ${hero.name} мелькнула тонкая искра «любви с первого взгляда». Отрази это ненавязчиво — через взгляд, интонацию или паузу, без резкого скачка в откровенность.`,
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

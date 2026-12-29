import type {
  Campaign,
  CharacterProfile,
  CharacterRelation,
  NpcRomanceState,
  ReadingSettings,
  RomanceLevel,
  RomanceStage,
  RomanceUpdate,
} from '../types/index.ts';
import { RELATION_TAG_OPTIONS } from '../data/relationTags.ts';
import { getMaritalStatusLabel } from '../data/fetishCatalog.ts';
import { PROFILE_ZONES } from './creationSchema.ts';

export const ROMANCE_STAGE_ORDER: RomanceStage[] = [
  'none',
  'curious',
  'flirting',
  'affectionate',
  'intimate_ready',
];

export const ROMANCE_STAGE_LABELS: Record<RomanceStage, string> = {
  none: 'Нет',
  curious: 'Любопытство',
  flirting: 'Флирт',
  affectionate: 'Привязанность',
  intimate_ready: 'Готовность к близости',
};

export const ROMANCE_MODE_LABELS: Record<RomanceLevel, string> = {
  off: 'Выключено',
  medium: 'Средне',
  on: 'Включено',
};

export const ROMANCE_MODE_DESCRIPTIONS: Record<RomanceLevel, string> = {
  off: 'Откровенные сцены остаются за кадром, NPC не инициируют физическую эскалацию.',
  medium: 'Романтика и сближение возможны, но рассказчик почти не тянет сцену к интиму первым.',
  on: 'При подходящем контексте и отношениях рассказчик и NPC могут открыто развивать романтику и проявлять инициативу.',
};

const ROMANTIC_TAG_SET = new Set(
  RELATION_TAG_OPTIONS.filter((t) => t.tone === 'romantic').map((t) => t.label.toLowerCase()),
);
const POSITIVE_TAG_SET = new Set(
  RELATION_TAG_OPTIONS.filter((t) => t.tone === 'positive').map((t) => t.label.toLowerCase()),
);
const NEGATIVE_TAG_SET = new Set(
  RELATION_TAG_OPTIONS.filter((t) => t.tone === 'negative').map((t) => t.label.toLowerCase()),
);

const SOFT_CONTACT_ZONES = ['рука', 'плечи', 'щёки', 'шея', 'талия'];
const INTIMATE_CONTACT_ZONES = ['талия', 'бёдра', 'грудь'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isValidRomanceStage(value: unknown): value is RomanceStage {
  return (
    value === 'none' ||
    value === 'curious' ||
    value === 'flirting' ||
    value === 'affectionate' ||
    value === 'intimate_ready'
  );
}

export function getEffectiveRomanceMode(reading?: Pick<ReadingSettings, 'romanceLevel' | 'romanceScenesMode'>): RomanceLevel {
  const mode = reading?.romanceScenesMode ?? reading?.romanceLevel;
  if (mode === 'off' || mode === 'medium' || mode === 'on') return mode;
  return 'off';
}

export function getRomanceStageIndex(stage: RomanceStage): number {
  return ROMANCE_STAGE_ORDER.indexOf(stage);
}

function getHeroRelation(npc: CharacterProfile, heroId?: string): CharacterRelation | undefined {
  if (!heroId || !npc.relations) return undefined;
  return npc.relations.find((r) => r.targetId === heroId);
}

export function isNpcRelationsLocked(npc: CharacterProfile, heroId?: string): boolean {
  if (npc.manualOverrides?.lockRelations) return true;
  if (npc.romanceState?.locked) return true;
  const rel = getHeroRelation(npc, heroId);
  if (rel?.locked) return true;
  return false;
}

export function computeRelationScores(
  npc: CharacterProfile,
  heroId?: string,
): { affection: number; trust: number; romanticTagBoost: number; negativeTagPenalty: number } {
  const rel = getHeroRelation(npc, heroId);
  const trust = clamp(Math.round(rel?.trust ?? 0), -100, 100);
  let romanticTagBoost = 0;
  let positiveTagBoost = 0;
  let negativeTagPenalty = 0;

  for (const facet of rel?.facets ?? []) {
    const key = facet.trim().toLowerCase();
    if (ROMANTIC_TAG_SET.has(key)) romanticTagBoost += 22;
    else if (POSITIVE_TAG_SET.has(key)) positiveTagBoost += 12;
    else if (NEGATIVE_TAG_SET.has(key)) negativeTagPenalty += 20;
  }

  const baseFromTrust = trust >= 0 ? trust * 0.65 : trust * 0.4;
  const affection = clamp(
    Math.round(Math.max(0, baseFromTrust) + romanticTagBoost + positiveTagBoost - negativeTagPenalty),
    0,
    100,
  );
  return { affection, trust, romanticTagBoost, negativeTagPenalty };
}

export function computeDefaultInitiativeLevel(npc: CharacterProfile, heroId?: string): number {
  const personality = `${npc.personality} ${npc.speechStyle ?? ''}`.toLowerCase();
  let score = 38;
  if (/смел|дерзк|уверен|прям|настойчив|инициатив|флирт|страст/.test(personality)) score += 22;
  if (/застенч|скромн|робк|сдержан|холод|закрыт|осторож/.test(personality)) score -= 18;
  if (typeof npc.opennessStyle === 'number' && Number.isFinite(npc.opennessStyle)) {
    score += Math.round((npc.opennessStyle - 50) * 0.25);
  }
  if (typeof npc.libidoLevel === 'number' && Number.isFinite(npc.libidoLevel)) {
    score += Math.round((npc.libidoLevel - 50) * 0.2);
  }
  if (npc.intimacyBoundaries?.trim()) {
    score -= 10;
  }
  if (npc.maritalStatus === 'married' || npc.maritalStatus === 'engaged') {
    score -= 12;
  }
  if (isNpcRelationsLocked(npc, heroId)) {
    score = Math.min(score, 25);
  }
  return clamp(Math.round(score), 0, 100);
}

export function createDefaultNpcRomanceState(
  npc: CharacterProfile,
  heroId?: string,
): NpcRomanceState {
  const scores = computeRelationScores(npc, heroId);
  const initialAttraction = clamp(
    Math.round(
      scores.romanticTagBoost > 0
        ? Math.max(scores.affection, 35 + Math.round(scores.romanticTagBoost * 0.8))
        : Math.max(0, Math.round(scores.affection * 0.5)),
    ),
    0,
    100,
  );
  let stage: RomanceStage = 'none';
  if (scores.romanticTagBoost >= 40 && scores.trust >= 40) stage = 'affectionate';
  else if (scores.romanticTagBoost >= 22 && scores.trust >= 15) stage = 'flirting';
  else if (initialAttraction >= 25 && scores.trust >= 0) stage = 'curious';

  return {
    attraction: initialAttraction,
    affection: scores.affection,
    trust: scores.trust,
    autonomousCrush: scores.negativeTagPenalty === 0 && !npc.romanceState?.disabled,
    initiativeLevel: computeDefaultInitiativeLevel(npc, heroId),
    stage,
    locked: Boolean(npc.manualOverrides?.lockRelations),
    disabled: false,
  };
}

export function sanitizeNpcRomanceState(
  raw: unknown,
  npc?: CharacterProfile,
  heroId?: string,
): NpcRomanceState | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const fallback = npc
    ? createDefaultNpcRomanceState(npc, heroId)
    : {
        attraction: 0,
        affection: 0,
        trust: 0,
        autonomousCrush: true,
        initiativeLevel: 35,
        stage: 'none' as RomanceStage,
        locked: false,
        disabled: false,
      };
  return {
    attraction:
      typeof r.attraction === 'number' && Number.isFinite(r.attraction)
        ? clamp(Math.round(r.attraction), 0, 100)
        : fallback.attraction,
    affection:
      typeof r.affection === 'number' && Number.isFinite(r.affection)
        ? clamp(Math.round(r.affection), 0, 100)
        : fallback.affection,
    trust:
      typeof r.trust === 'number' && Number.isFinite(r.trust)
        ? clamp(Math.round(r.trust), -100, 100)
        : fallback.trust,
    autonomousCrush: typeof r.autonomousCrush === 'boolean' ? r.autonomousCrush : fallback.autonomousCrush,
    initiativeLevel:
      typeof r.initiativeLevel === 'number' && Number.isFinite(r.initiativeLevel)
        ? clamp(Math.round(r.initiativeLevel), 0, 100)
        : fallback.initiativeLevel,
    stage: isValidRomanceStage(r.stage) ? r.stage : fallback.stage,
    locked: typeof r.locked === 'boolean' ? r.locked : fallback.locked,
    disabled: typeof r.disabled === 'boolean' ? r.disabled : fallback.disabled,
    lastInitiativeTurn:
      typeof r.lastInitiativeTurn === 'number' && Number.isFinite(r.lastInitiativeTurn)
        ? Math.max(0, Math.round(r.lastInitiativeTurn))
        : undefined,
    lastInitiativeAction:
      typeof r.lastInitiativeAction === 'string' && r.lastInitiativeAction.trim()
        ? r.lastInitiativeAction.trim()
        : undefined,
    lastReason:
      typeof r.lastReason === 'string' && r.lastReason.trim() ? r.lastReason.trim() : undefined,
  };
}

export function getEffectiveNpcRomanceState(
  npc: CharacterProfile,
  heroId?: string,
): NpcRomanceState {
  const base = npc.romanceState ?? createDefaultNpcRomanceState(npc, heroId);
  const scores = computeRelationScores(npc, heroId);
  return {
    ...base,
    affection: Math.max(base.affection, scores.affection) - Math.min(0, Math.round(scores.negativeTagPenalty * 0.25)),
    trust: npc.relations?.some((r) => r.targetId === heroId) ? scores.trust : base.trust,
  };
}

export function getAllowedContactZones(
  npc: CharacterProfile,
  mode: RomanceLevel,
  hideSecret = true,
): string[] {
  if (mode === 'off' || npc.romanceState?.disabled) return [];
  const state = npc.romanceState;
  const stageIdx = getRomanceStageIndex(state?.stage ?? 'none');
  if (mode === 'medium') {
    if (stageIdx < 1) return [];
    return stageIdx >= 3 ? SOFT_CONTACT_ZONES : ['рука', 'плечи', 'щёки'];
  }
  // mode === 'on'
  const zones = new Set<string>(SOFT_CONTACT_ZONES);
  if (stageIdx >= 2) {
    for (const z of INTIMATE_CONTACT_ZONES) zones.add(z);
  }
  for (const pZone of PROFILE_ZONES) {
    const labelLower = pZone.label.toLowerCase();
    const isSensitive =
      /интим|пахов|грудь|бёдра|ягодиц|талия/.test(labelLower);
    if (isSensitive && stageIdx < 2) continue;
    if (stageIdx >= 3 && /талия|бёдра|грудь|плечи|спина|шея/.test(labelLower)) {
      zones.add(labelLower);
    }
  }
  const secretLabels = new Set(
    (npc.bodyMeasurements?.zones ?? [])
      .filter((z) => z.isSecret)
      .map((z) => z.label.trim().toLowerCase()),
  );
  if (hideSecret && npc.bodyMeasurements?.isSecret) {
    return Array.from(zones).filter((z) => !/интим|грудь|бёдра|ягодиц/.test(z));
  }
  if (hideSecret && secretLabels.size > 0) {
    return Array.from(zones).filter((z) => !secretLabels.has(z.toLowerCase()));
  }
  return Array.from(zones);
}

export function getVisibleMarkersForRomance(
  npc: CharacterProfile,
  hideSecret = true,
): string[] {
  const markers: string[] = [];
  const eqNames = Object.values(npc.equipment ?? {})
    .filter((item): item is NonNullable<typeof item> => Boolean(item?.name?.trim()))
    .map((item) => item.name.trim());
  if (eqNames.length > 0) {
    markers.push(`одежда: ${eqNames.slice(0, 3).join(', ')}`);
  }
  if (typeof npc.opennessStyle === 'number' && npc.opennessStyle >= 65) {
    markers.push(`открытый стиль (${npc.opennessStyle}/100)`);
  } else if (typeof npc.opennessStyle === 'number' && npc.opennessStyle <= 25) {
    markers.push(`закрытый стиль (${npc.opennessStyle}/100)`);
  }
  if (npc.pregnancy?.isPregnant) {
    markers.push('беременность');
  }
  if (npc.maritalStatus && npc.maritalStatus !== 'single') {
    markers.push(`статус: ${getMaritalStatusLabel(npc.maritalStatus)}`);
  }
  if (npc.effects.length > 0) {
    markers.push(`состояния: ${npc.effects.slice(0, 3).map((e) => e.name).join(', ')}`);
  }
  if (!hideSecret && npc.bodyMeasurements && !npc.bodyMeasurements.isSecret) {
    const publicZones = (npc.bodyMeasurements.zones ?? [])
      .filter((z) => z.value.trim())
      .slice(0, 3)
      .map((z) => `${z.label}: ${z.value.trim()}`);
    if (publicZones.length > 0) {
      markers.push(`заметки тела: ${publicZones.join(', ')}`);
    }
  } else if (hideSecret && npc.bodyMeasurements && !npc.bodyMeasurements.isSecret) {
    const visibleZones = (npc.bodyMeasurements.zones ?? [])
      .filter((z) => !z.isSecret && z.value.trim())
      .slice(0, 2)
      .map((z) => `${z.label}: ${z.value.trim()}`);
    if (visibleZones.length > 0) {
      markers.push(`заметные черты: ${visibleZones.join(', ')}`);
    }
  }
  return markers;
}

export function buildRomancePromptContext(
  campaign: Campaign,
  reading: ReadingSettings,
  sceneNpcs: CharacterProfile[],
  hero: CharacterProfile | undefined,
  options?: { hideSecret?: boolean },
): {
  mode: RomanceLevel;
  promptBlock: string;
  includedNpcIds: string[];
} {
  const mode = getEffectiveRomanceMode(reading);
  const hideSecret = options?.hideSecret ?? true;

  const modeDirective =
    mode === 'off'
      ? 'РЕЖИМ «РОМАНТИЧЕСКИЕ СЦЕНЫ»: off (Выключено). Откровенные сцены остаются за кадром, NPC не инициируют физическую эскалацию.'
      : mode === 'medium'
        ? 'РЕЖИМ «РОМАНТИЧЕСКИЕ СЦЕНЫ»: medium (Средне). Романтика, симпатия и сдержанное сближение допустимы, но рассказчик почти не тянет сцену к интиму первым.'
        : 'РЕЖИМ «РОМАНТИЧЕСКИЕ СЦЕНЫ»: on (Включено). При подходящем контексте, доверии и отношениях рассказчик и NPC могут открыто развивать романтику, проявлять инициативу и предлагать сближение (включая объятия, поцелуи и касания допустимых зон).';

  const includedNpcIds: string[] = [];
  const lines: string[] = [];

  for (const npc of sceneNpcs) {
    const state = getEffectiveNpcRomanceState(npc, hero?.id);
    const locked = isNpcRelationsLocked(npc, hero?.id);
    const rel = getHeroRelation(npc, hero?.id);
    const relIsSecret = Boolean(rel?.isSecret);

    // Strictly hide secret relation details unless private mode disables hiding
    const visibleFacets =
      hideSecret && relIsSecret
        ? []
        : (rel?.facets ?? []).filter((f) => f.trim().length > 0);
    const markers = getVisibleMarkersForRomance(npc, hideSecret);
    const zones = getAllowedContactZones(npc, mode, hideSecret);

    includedNpcIds.push(npc.id);
    const parts: string[] = [
      `id=${npc.id}`,
      `stage=${state.stage} (${ROMANCE_STAGE_LABELS[state.stage]})`,
      `attraction=${state.attraction}/100`,
      `affection=${state.affection}/100`,
      `trust=${state.trust}`,
      `initiative=${state.initiativeLevel}/100`,
      `autonomousCrush=${state.autonomousCrush ? 'yes' : 'no'}`,
    ];
    if (state.disabled) parts.push('[РОМАНТИКА ЗАПРЕЩЕНА]');
    if (locked) parts.push('[lockRelations: НЕ менять связи и romanceState автоматически]');
    if (visibleFacets.length > 0) parts.push(`теги: ${visibleFacets.join(', ')}`);
    if (npc.intimacyBoundaries?.trim() && !(hideSecret && relIsSecret)) {
      parts.push(`границы: ${npc.intimacyBoundaries.trim()}`);
    }
    if (markers.length > 0) parts.push(`маркеры: ${markers.join('; ')}`);
    if (zones.length > 0 && !state.disabled) {
      parts.push(`допустимые зоны контакта: ${zones.join(', ')}`);
    }
    lines.push(`- ${npc.name}: ${parts.join(' | ')}`);
  }

  const rules = [
    modeDirective,
    lines.length > 0
      ? `РОМАНТИЧЕСКОЕ СОСТОЯНИЕ NPC В СЦЕНЕ (isSecret ${hideSecret ? 'скрыты' : 'доступны'}):\n${lines.join('\n')}`
      : 'В текущей сцене нет NPC для романтической динамики.',
    'ПРАВИЛА РОМАНТИКИ И ИНИЦИАТИВЫ:',
    '- Учитывай асимметричную репутацию: грубость, обман или срыв резко откатывают attraction и stage назад; рост идёт постепенно.',
    '- Не инициируй романтику для NPC с пометкой [РОМАНТИКА ЗАПРЕЩЕНА] или в режиме off.',
    '- При уместной динамике можешь опционально вернуть поле "romanceUpdates": [{"npcId":"id_npc","attractionDelta":5,"newStage":"flirting","initiativeAction":"краткое действие","reason":"почему"}].',
  ];

  return {
    mode,
    promptBlock: rules.join('\n'),
    includedNpcIds,
  };
}

export function evaluateAutonomousCrushChance(
  npc: CharacterProfile,
  hero: CharacterProfile | undefined,
  mode: RomanceLevel,
  turnNumber: number,
): { triggered: boolean; delta: number; reason: string } {
  if (!hero || mode === 'off' || npc.isPlayer || !npc.alive || !npc.inScene) {
    return { triggered: false, delta: 0, reason: '' };
  }
  const state = getEffectiveNpcRomanceState(npc, hero.id);
  if (state.disabled || !state.autonomousCrush || isNpcRelationsLocked(npc, hero.id)) {
    return { triggered: false, delta: 0, reason: '' };
  }
  if (state.stage !== 'none' && state.stage !== 'curious') {
    return { triggered: false, delta: 0, reason: '' };
  }
  if (state.lastInitiativeTurn !== undefined && turnNumber - state.lastInitiativeTurn < 5) {
    return { triggered: false, delta: 0, reason: '' };
  }
  if (state.trust < -10) {
    return { triggered: false, delta: 0, reason: '' };
  }
  const heroCharisma = hero.stats.presence ?? hero.stats.charisma ?? 5;
  const heroAttractiveness = hero.attractiveness ?? 50;
  const chance = clamp(
    Math.round(3 + (heroAttractiveness - 50) * 0.1 + (heroCharisma - 5) * 0.8 + state.initiativeLevel * 0.05),
    1,
    mode === 'on' ? 14 : 7,
  );
  const roll = Math.floor(Math.random() * 100) + 1;
  if (roll <= chance) {
    return {
      triggered: true,
      delta: mode === 'on' ? 12 : 8,
      reason: `Спонтанная симпатия (шанс ${chance}%, бросок ${roll})`,
    };
  }
  return { triggered: false, delta: 0, reason: '' };
}

/**
 * Applies structured romanceUpdates from the narrator safely:
 * - Honors disabled / locked / lockRelations flags
 * - Enforces asymmetric regression on negative deltas
 * - Caps maximum forward step in `medium` mode to keep pacing restrained
 */
export function applyRomanceUpdatesToCharacters(
  characters: CharacterProfile[],
  updates: RomanceUpdate[] | undefined,
  options: {
    heroId?: string;
    mode: RomanceLevel;
    turnNumber: number;
  },
): {
  nextCharacters: CharacterProfile[];
  appliedDeltas: string[];
  appliedUpdates: RomanceUpdate[];
} {
  if (!updates || updates.length === 0) {
    return { nextCharacters: characters, appliedDeltas: [], appliedUpdates: [] };
  }
  const appliedDeltas: string[] = [];
  const appliedUpdates: RomanceUpdate[] = [];
  const byId = new Map<string, RomanceUpdate[]>();

  for (const upd of updates) {
    const key = upd.npcId.trim();
    if (!key) continue;
    const list = byId.get(key) ?? [];
    list.push(upd);
    byId.set(key, list);
  }

  const nextCharacters = characters.map((char) => {
    if (char.isPlayer || !char.alive) return char;
    const matching = byId.get(char.id) ?? byId.get(char.name);
    if (!matching || matching.length === 0) return char;

    const current = getEffectiveNpcRomanceState(char, options.heroId);
    if (current.disabled || isNpcRelationsLocked(char, options.heroId)) {
      return char;
    }

    let attraction = current.attraction;
    let affection = current.affection;
    let trust = current.trust;
    let stage = current.stage;
    let lastInitiativeAction = current.lastInitiativeAction;
    let lastReason = current.lastReason;
    let changed = false;

    for (const upd of matching) {
      if (typeof upd.attractionDelta === 'number' && Number.isFinite(upd.attractionDelta)) {
        const rawDelta = Math.round(upd.attractionDelta);
        // Asymmetric reputation: losses hit harder, gains build gradually
        const adjusted =
          rawDelta < 0
            ? Math.round(rawDelta * 1.4)
            : options.mode === 'off'
              ? 0
              : Math.min(rawDelta, options.mode === 'medium' ? 8 : 18);
        if (adjusted !== 0) {
          attraction = clamp(attraction + adjusted, 0, 100);
          affection = clamp(affection + Math.round(adjusted * 0.5), 0, 100);
          trust = clamp(trust + Math.round(adjusted * (adjusted < 0 ? 0.6 : 0.3)), -100, 100);
          changed = true;
          if (adjusted <= -12) {
            const backIdx = Math.max(0, getRomanceStageIndex(stage) - 1);
            stage = ROMANCE_STAGE_ORDER[backIdx];
          }
        }
      }

      if (upd.newStage && isValidRomanceStage(upd.newStage)) {
        const curIdx = getRomanceStageIndex(stage);
        const reqIdx = getRomanceStageIndex(upd.newStage);
        if (reqIdx < curIdx) {
          // Regression is always allowed
          stage = upd.newStage;
          changed = true;
        } else if (reqIdx > curIdx && options.mode !== 'off') {
          const maxAllowedIdx = options.mode === 'medium' ? Math.min(3, curIdx + 1) : Math.min(4, curIdx + 1);
          const nextIdx = Math.min(reqIdx, maxAllowedIdx);
          if (nextIdx !== curIdx) {
            stage = ROMANCE_STAGE_ORDER[nextIdx];
            changed = true;
          }
        }
      }

      if (upd.initiativeAction?.trim() && options.mode !== 'off') {
        lastInitiativeAction = upd.initiativeAction.trim();
        changed = true;
      }
      if (upd.reason?.trim()) {
        lastReason = upd.reason.trim();
      }
    }

    if (!changed) return char;

    const nextState: NpcRomanceState = {
      ...current,
      attraction,
      affection,
      trust,
      stage,
      lastInitiativeTurn: options.turnNumber,
      lastInitiativeAction,
      lastReason,
    };

    const nextRelations =
      options.heroId && char.relations?.some((r) => r.targetId === options.heroId && !r.locked)
        ? char.relations.map((r) =>
            r.targetId === options.heroId && !r.locked ? { ...r, trust } : r,
          )
        : char.relations;

    appliedDeltas.push(
      `романтика ${char.name}: ${ROMANCE_STAGE_LABELS[stage]} (${attraction}/100)`,
    );
    appliedUpdates.push({
      npcId: char.id,
      attractionDelta: attraction - current.attraction,
      newStage: stage,
      initiativeAction: lastInitiativeAction,
      reason: lastReason,
    });

    return {
      ...char,
      romanceState: nextState,
      relations: nextRelations,
    };
  });

  return { nextCharacters, appliedDeltas, appliedUpdates };
}

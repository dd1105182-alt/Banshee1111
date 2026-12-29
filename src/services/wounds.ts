import type {
  CharacterProfile,
  QuestRecord,
  WoundEntry,
  WoundSlots,
  WoundStage,
} from '../types/index.ts';

export type ActiveWoundTier = Exclude<WoundStage, 'healthy'>;

export interface WoundTierConfig {
  id: ActiveWoundTier;
  label: string;
  maxSlots: number;
  perSlotPenalty: number;
  maxPenalty: number;
  overflowHint: string;
}

export const WOUND_SLOT_CONFIG: Record<ActiveWoundTier, WoundTierConfig> = {
  scratch: {
    id: 'scratch',
    label: 'Царапина',
    maxSlots: 3,
    perSlotPenalty: -5,
    maxPenalty: -15,
    overflowHint: 'При 3/3 следующая царапина переходит в ранение.',
  },
  wound: {
    id: 'wound',
    label: 'Ранение',
    maxSlots: 2,
    perSlotPenalty: -10,
    maxPenalty: -20,
    overflowHint: 'При 2/2 следующее ранение переходит в тяжёлое.',
  },
  severe: {
    id: 'severe',
    label: 'Тяжёлое',
    maxSlots: 1,
    perSlotPenalty: -30,
    maxPenalty: -30,
    overflowHint: 'При занятом слоте персонаж оказывается при смерти.',
  },
};

export const WOUND_TIERS: ActiveWoundTier[] = ['scratch', 'wound', 'severe'];

export function createEmptyWoundSlots(): WoundSlots {
  return { scratch: 0, wound: 0, severe: 0 };
}

export function clampWoundSlots(slots: Partial<WoundSlots> | undefined): WoundSlots {
  const clamp = (val: unknown, max: number) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(0, Math.min(max, Math.round(val)))
      : 0;
  return {
    scratch: clamp(slots?.scratch, WOUND_SLOT_CONFIG.scratch.maxSlots),
    wound: clamp(slots?.wound, WOUND_SLOT_CONFIG.wound.maxSlots),
    severe: clamp(slots?.severe, WOUND_SLOT_CONFIG.severe.maxSlots),
  };
}

export function parseLegacyWoundStage(raw: unknown): WoundStage {
  if (typeof raw !== 'string') return 'healthy';
  const norm = raw.trim().toLowerCase();
  if (norm === 'severe' || norm === 'тяжёлое' || norm === 'тяжелое' || norm === 'тяжёлая' || norm === 'при смерти') {
    return 'severe';
  }
  if (norm === 'wound' || norm === 'ранение' || norm === 'рана') {
    return 'wound';
  }
  if (norm === 'scratch' || norm === 'царапина') {
    return 'scratch';
  }
  return 'healthy';
}

export function deriveWoundStageFromSlots(slots: WoundSlots): WoundStage {
  if (slots.severe > 0) return 'severe';
  if (slots.wound > 0) return 'wound';
  if (slots.scratch > 0) return 'scratch';
  return 'healthy';
}

export function computeWoundTierPenalty(slots: WoundSlots, tier: ActiveWoundTier): number {
  const cfg = WOUND_SLOT_CONFIG[tier];
  const count = Math.max(0, Math.min(cfg.maxSlots, slots[tier]));
  return count * cfg.perSlotPenalty;
}

export function computeTotalWoundPenalty(slots: WoundSlots): number {
  return (
    computeWoundTierPenalty(slots, 'scratch') +
    computeWoundTierPenalty(slots, 'wound') +
    computeWoundTierPenalty(slots, 'severe')
  );
}

/**
 * Cascading slot insertion:
 * - scratch (3/3 full) -> escalates to wound
 * - wound (2/2 full) -> escalates to severe
 * - severe (1/1 full) -> nearDeath = true (critical state)
 */
export function applyWoundWithCascade(
  current: WoundSlots,
  severity: ActiveWoundTier,
): {
  nextSlots: WoundSlots;
  appliedSeverity: ActiveWoundTier;
  cascadedFrom?: ActiveWoundTier;
  nearDeath: boolean;
  note: string;
} {
  const slots = clampWoundSlots(current);
  let target: ActiveWoundTier = severity;
  let cascadedFrom: ActiveWoundTier | undefined;

  if (target === 'scratch') {
    if (slots.scratch < WOUND_SLOT_CONFIG.scratch.maxSlots) {
      slots.scratch += 1;
      return {
        nextSlots: slots,
        appliedSeverity: 'scratch',
        nearDeath: slots.severe > 0,
        note: `Заполнен слот «Царапина» (${slots.scratch}/${WOUND_SLOT_CONFIG.scratch.maxSlots}).`,
      };
    }
    cascadedFrom = 'scratch';
    target = 'wound';
  }

  if (target === 'wound') {
    if (slots.wound < WOUND_SLOT_CONFIG.wound.maxSlots) {
      slots.wound += 1;
      return {
        nextSlots: slots,
        appliedSeverity: 'wound',
        cascadedFrom,
        nearDeath: slots.severe > 0,
        note: cascadedFrom
          ? `Переполнение царапин (3/3) → перенесено в «Ранение» (${slots.wound}/${WOUND_SLOT_CONFIG.wound.maxSlots}).`
          : `Заполнен слот «Ранение» (${slots.wound}/${WOUND_SLOT_CONFIG.wound.maxSlots}).`,
      };
    }
    cascadedFrom = cascadedFrom ?? 'wound';
    target = 'severe';
  }

  if (slots.severe < WOUND_SLOT_CONFIG.severe.maxSlots) {
    slots.severe += 1;
    return {
      nextSlots: slots,
      appliedSeverity: 'severe',
      cascadedFrom,
      nearDeath: true,
      note: cascadedFrom
        ? 'Переполнение слотов → перенесено в «Тяжёлое» (1/1). Персонаж при смерти!'
        : 'Заполнен слот «Тяжёлое» (1/1). Персонаж при смерти!',
    };
  }

  return {
    nextSlots: slots,
    appliedSeverity: 'severe',
    cascadedFrom: cascadedFrom ?? 'severe',
    nearDeath: true,
    note: 'Слот «Тяжёлое» уже занят — персонаж в критическом состоянии (При смерти).',
  };
}

export function removeWoundSlot(current: WoundSlots, tier: ActiveWoundTier): WoundSlots {
  const slots = clampWoundSlots(current);
  slots[tier] = Math.max(0, slots[tier] - 1);
  return slots;
}

export function getEffectiveWoundSlots(character: Pick<CharacterProfile, 'wound' | 'woundSlots' | 'wounds'> | undefined): WoundSlots {
  if (!character) return createEmptyWoundSlots();
  if (character.woundSlots) {
    return clampWoundSlots(character.woundSlots);
  }
  return migrateWoundSlots(undefined, character.wound, character.wounds).slots;
}

export function migrateWoundSlots(
  rawSlots: unknown,
  rawWound: unknown,
  rawWounds?: WoundEntry[],
): { slots: WoundSlots; stage: WoundStage; nearDeath: boolean } {
  if (rawSlots && typeof rawSlots === 'object' && !Array.isArray(rawSlots)) {
    const slots = clampWoundSlots(rawSlots as Partial<WoundSlots>);
    const stage = deriveWoundStageFromSlots(slots);
    return { slots, stage, nearDeath: slots.severe > 0 };
  }

  let slots = createEmptyWoundSlots();
  const activeEntries = (rawWounds ?? []).filter((w) => !w.healed);
  if (activeEntries.length > 0) {
    for (const entry of activeEntries) {
      slots = applyWoundWithCascade(slots, entry.severity).nextSlots;
    }
  } else {
    const legacyStage = parseLegacyWoundStage(rawWound);
    if (legacyStage === 'scratch') slots.scratch = 1;
    else if (legacyStage === 'wound') slots.wound = 1;
    else if (legacyStage === 'severe') slots.severe = 1;
  }

  const stage = deriveWoundStageFromSlots(slots);
  return { slots, stage, nearDeath: slots.severe > 0 };
}

export function getWoundStatusSummary(
  character: Pick<CharacterProfile, 'alive' | 'wound' | 'woundSlots' | 'wounds' | 'nearDeath'>,
): { label: string; totalPenalty: number; tone: 'ok' | 'warn' | 'danger' } {
  if (!character.alive) {
    return { label: 'Погиб', totalPenalty: 0, tone: 'danger' };
  }
  const slots = getEffectiveWoundSlots(character);
  const totalPenalty = computeTotalWoundPenalty(slots);
  if (slots.severe > 0 || character.nearDeath) {
    return {
      label: `При смерти (${totalPenalty})`,
      totalPenalty,
      tone: 'danger',
    };
  }
  if (totalPenalty === 0) {
    return { label: 'Цел и невредим', totalPenalty: 0, tone: 'ok' };
  }
  return {
    label: `Штраф ${totalPenalty} к D100`,
    totalPenalty,
    tone: totalPenalty <= -20 ? 'danger' : 'warn',
  };
}

const RAW_QUEST_ID_RE = /^q_\d+_[a-z0-9]+$/i;

export function isRawQuestId(value: string): boolean {
  return RAW_QUEST_ID_RE.test(value.trim());
}

export function getReadableQuestTitle(
  quest: Pick<QuestRecord, 'id' | 'title' | 'progress' | 'description'>,
): string {
  const title = (quest.title ?? '').trim();
  if (title && !isRawQuestId(title) && title !== quest.id) {
    return title;
  }
  const progress = (quest.progress ?? '').trim();
  if (progress && !isRawQuestId(progress) && progress !== 'Новое задание.') {
    return progress.length > 64 ? `${progress.slice(0, 61)}…` : progress;
  }
  const desc = (quest.description ?? '').trim();
  if (desc && !isRawQuestId(desc)) {
    return desc.length > 64 ? `${desc.slice(0, 61)}…` : desc;
  }
  return 'Активное задание';
}

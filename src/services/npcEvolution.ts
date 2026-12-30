import type {
  CalendarState,
  Campaign,
  CharacterChronologyEntry,
  CharacterEvolutionRevertSnapshot,
  CharacterProfile,
  CodexStage,
  EquipmentItem,
  EvolutionSource,
  InventoryItem,
  NpcMilestone,
  OffscreenEvent,
  WorldSchema,
} from '../types/index.ts';
import {
  abilityEntryToTechnique,
  sanitizeAbilityList,
} from './abilitiesAndBlueprint.ts';
import {
  inventoryItemToEquipmentItem,
  sanitizeInventoryList,
} from './inventoryItems.ts';

export const EVOLUTION_SOURCE_LABELS: Record<EvolutionSource, string> = {
  canon_milestone: 'canon_milestone',
  time_skip: 'time_skip',
  ai_recap: 'ai_recap',
};

export const EVOLUTION_SOURCE_RU_LABELS: Record<EvolutionSource, string> = {
  canon_milestone: 'Канонная веха',
  time_skip: 'Таймскип',
  ai_recap: 'Сводка ИИ',
};

export interface NpcEvolutionAiUpdate {
  characterId?: string;
  characterName?: string;
  newTitle?: string;
  newStatus?: string;
  addAbilities?: unknown[];
  removeAbilityNames?: string[];
  addInventory?: unknown[];
  removeInventoryNames?: string[];
  note?: string;
  isSecret?: boolean;
}

export interface NpcEvolutionResult {
  updated: Campaign;
  changesCount: number;
  ageChanges: string[];
  milestoneChanges: string[];
  inventoryChanges: string[];
  skippedLocked: string[];
  skippedDiverged: string[];
  notices: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatCalendarLabel(
  calendar: CalendarState,
  world?: WorldSchema,
): string {
  const months = world?.months ?? [];
  const monthName =
    months.length > 0
      ? months[((calendar.monthIndex % months.length) + months.length) % months.length]
      : `Месяц ${calendar.monthIndex + 1}`;
  return `${calendar.day} ${monthName}, ${calendar.year} г.`;
}

/**
 * Normalizes day/month/year overflows when advancing campaign calendar time.
 */
export function normalizeCalendarState(
  calendar: CalendarState,
  monthsPerYear = 12,
  daysPerMonth = 30,
): CalendarState {
  const safeMonths = Math.max(1, Math.round(monthsPerYear));
  const safeDays = Math.max(1, Math.round(daysPerMonth));

  let minute = Math.round(calendar.minute ?? 0);
  let hour = Math.round(calendar.hour);
  let day = Math.round(calendar.day);
  let monthIndex = Math.round(calendar.monthIndex);
  let year = Math.round(calendar.year);

  if (minute >= 60 || minute < 0) {
    const extraHours = Math.floor(minute / 60);
    hour += extraHours;
    minute = ((minute % 60) + 60) % 60;
  }

  if (hour >= 24 || hour < 0) {
    const extraDays = Math.floor(hour / 24);
    day += extraDays;
    hour = ((hour % 24) + 24) % 24;
  }

  if (day > safeDays) {
    const extraMonths = Math.floor((day - 1) / safeDays);
    monthIndex += extraMonths;
    day = ((day - 1) % safeDays) + 1;
  } else if (day < 1) {
    const backMonths = Math.ceil((1 - day) / safeDays);
    monthIndex -= backMonths;
    day += backMonths * safeDays;
  }

  if (monthIndex >= safeMonths || monthIndex < 0) {
    const extraYears = Math.floor(monthIndex / safeMonths);
    year += extraYears;
    monthIndex = ((monthIndex % safeMonths) + safeMonths) % safeMonths;
  }

  return {
    ...calendar,
    year,
    monthIndex,
    day,
    hour,
    minute: calendar.minute !== undefined ? minute : undefined,
  };
}

export function advanceCampaignCalendar(
  calendar: CalendarState,
  delta: { years?: number; months?: number; days?: number; hours?: number },
  world?: WorldSchema,
  daysPerMonth = 30,
): CalendarState {
  const monthsPerYear = Math.max(1, world?.months.length ?? 12);
  return normalizeCalendarState(
    {
      ...calendar,
      year: calendar.year + Math.round(delta.years ?? 0),
      monthIndex: calendar.monthIndex + Math.round(delta.months ?? 0),
      day: calendar.day + Math.round(delta.days ?? 0),
      hour: calendar.hour + Math.round(delta.hours ?? 0),
    },
    monthsPerYear,
    daysPerMonth,
  );
}

/**
 * Extracts a numeric year from a freeform birthDate string like "14 Пепла, 1082 год".
 */
export function parseBirthYearFromText(birthDate?: string): number | undefined {
  if (!birthDate || !birthDate.trim()) return undefined;
  const text = birthDate.trim();
  const explicitYear = text.match(/(-?\d{1,5})\s*(?:год(?:а|у)?|г\.)/i);
  if (explicitYear) {
    const val = Number(explicitYear[1]);
    return Number.isFinite(val) ? Math.round(val) : undefined;
  }
  const allNumbers = text.match(/-?\d{1,5}/g);
  if (!allNumbers || allNumbers.length === 0) return undefined;
  const last = Number(allNumbers[allNumbers.length - 1]);
  return Number.isFinite(last) ? Math.round(last) : undefined;
}

/**
 * Dynamically calculates a character's current age from birthYear, birthDate, or ageAtStart + startYear.
 */
export function computeCharacterCurrentAge(
  character: Pick<
    CharacterProfile,
    'birthYear' | 'birthMonthIndex' | 'birthDay' | 'birthDate' | 'ageAtStart' | 'startYear' | 'age'
  >,
  calendar: Pick<CalendarState, 'year' | 'monthIndex' | 'day'>,
  world?: Pick<WorldSchema, 'startingYear'>,
): number | undefined {
  const explicitBirthYear =
    typeof character.birthYear === 'number' && Number.isFinite(character.birthYear)
      ? Math.round(character.birthYear)
      : parseBirthYearFromText(character.birthDate);

  if (explicitBirthYear !== undefined) {
    let age = calendar.year - explicitBirthYear;
    if (
      typeof character.birthMonthIndex === 'number' &&
      Number.isFinite(character.birthMonthIndex)
    ) {
      if (calendar.monthIndex < character.birthMonthIndex) {
        age -= 1;
      } else if (
        calendar.monthIndex === character.birthMonthIndex &&
        typeof character.birthDay === 'number' &&
        Number.isFinite(character.birthDay) &&
        calendar.day < character.birthDay
      ) {
        age -= 1;
      }
    }
    return Math.max(0, age);
  }

  if (typeof character.ageAtStart === 'number' && Number.isFinite(character.ageAtStart)) {
    const anchorYear =
      typeof character.startYear === 'number' && Number.isFinite(character.startYear)
        ? character.startYear
        : typeof world?.startingYear === 'number' && Number.isFinite(world.startingYear)
          ? world.startingYear
          : calendar.year;
    return Math.max(0, Math.round(character.ageAtStart + (calendar.year - anchorYear)));
  }

  if (typeof character.age === 'number' && Number.isFinite(character.age)) {
    return Math.max(0, Math.round(character.age));
  }
  return undefined;
}

export function sanitizeNpcMilestones(raw: unknown): NpcMilestone[] {
  if (!Array.isArray(raw)) return [];
  const result: NpcMilestone[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '';
    if (!title) continue;

    const stageRaw = item.stage;
    const stage: CodexStage | undefined =
      stageRaw === 'early' ||
      stageRaw === 'mid' ||
      stageRaw === 'late' ||
      stageRaw === 'manga' ||
      stageRaw === 'ln'
        ? stageRaw
        : undefined;

    const addAbilities = sanitizeAbilityList(item.addAbilities);
    const removeAbilityNames = Array.isArray(item.removeAbilityNames)
      ? item.removeAbilityNames
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .map((n) => n.trim())
      : undefined;

    let inventoryDelta: NpcMilestone['inventoryDelta'];
    if (isRecord(item.inventoryDelta)) {
      const add = sanitizeInventoryList(item.inventoryDelta.add);
      const removeNames = Array.isArray(item.inventoryDelta.removeNames)
        ? item.inventoryDelta.removeNames
            .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
            .map((n) => n.trim())
        : [];
      if (add.length > 0 || removeNames.length > 0) {
        inventoryDelta = {
          add: add.length > 0 ? add : undefined,
          removeNames: removeNames.length > 0 ? removeNames : undefined,
        };
      }
    }

    const statDeltas: Record<string, number> | undefined = isRecord(item.statDeltas)
      ? (() => {
          const clean: Record<string, number> = {};
          for (const [k, v] of Object.entries(item.statDeltas)) {
            if (typeof v === 'number' && Number.isFinite(v) && v !== 0 && k.trim()) {
              clean[k.trim()] = Math.round(v * 100) / 100;
            }
          }
          return Object.keys(clean).length > 0 ? clean : undefined;
        })()
      : undefined;

    result.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : `ms_${i}_${makeId('m')}`,
      title,
      triggerYear:
        typeof item.triggerYear === 'number' && Number.isFinite(item.triggerYear)
          ? Math.round(item.triggerYear)
          : undefined,
      triggerMonthIndex:
        typeof item.triggerMonthIndex === 'number' && Number.isFinite(item.triggerMonthIndex)
          ? Math.max(0, Math.round(item.triggerMonthIndex))
          : undefined,
      triggerDay:
        typeof item.triggerDay === 'number' && Number.isFinite(item.triggerDay)
          ? clamp(Math.round(item.triggerDay), 1, 31)
          : undefined,
      dateOrder:
        typeof item.dateOrder === 'number' && Number.isFinite(item.dateOrder)
          ? Math.round(item.dateOrder)
          : undefined,
      canonWeight:
        typeof item.canonWeight === 'number' && Number.isFinite(item.canonWeight)
          ? clamp(item.canonWeight, 0, 1)
          : 0.9,
      stage,
      newTitle:
        typeof item.newTitle === 'string' && item.newTitle.trim()
          ? item.newTitle.trim()
          : undefined,
      newStatus:
        typeof item.newStatus === 'string' && item.newStatus.trim()
          ? item.newStatus.trim()
          : undefined,
      addAbilities: addAbilities.length > 0 ? addAbilities : undefined,
      removeAbilityNames:
        removeAbilityNames && removeAbilityNames.length > 0 ? removeAbilityNames : undefined,
      inventoryDelta,
      statDeltas,
      note:
        typeof item.note === 'string' && item.note.trim() ? item.note.trim() : undefined,
      isSecret: item.isSecret === true,
    });
  }
  return result;
}

export function sanitizeEvolutionSource(raw: unknown): EvolutionSource | undefined {
  if (raw === 'canon_milestone' || raw === 'time_skip' || raw === 'ai_recap') {
    return raw;
  }
  return undefined;
}

export function isManualProtectedItem(item: EquipmentItem): boolean {
  return item.isCustom === true || item.gmReview?.status === 'approved';
}

export function isNpcEvolutionLocked(character: CharacterProfile): boolean {
  return Boolean(
    character.manualOverrides?.lockEvolution || character.manualOverrides?.lockMilestones,
  );
}

function toDateComparable(
  year: number,
  monthIndex: number,
  day: number,
  monthsPerYear: number,
): number {
  return (year * Math.max(1, monthsPerYear) + monthIndex) * 32 + day;
}

export function isMilestoneDue(
  milestone: NpcMilestone,
  calendar: CalendarState,
  monthsPerYear: number,
): boolean {
  if (typeof milestone.triggerYear === 'number' && Number.isFinite(milestone.triggerYear)) {
    const dueMonth = milestone.triggerMonthIndex ?? 0;
    const dueDay = milestone.triggerDay ?? 1;
    const dueScore = toDateComparable(milestone.triggerYear, dueMonth, dueDay, monthsPerYear);
    const nowScore = toDateComparable(
      calendar.year,
      calendar.monthIndex,
      calendar.day,
      monthsPerYear,
    );
    return nowScore >= dueScore;
  }
  if (typeof milestone.triggerMonthIndex === 'number' && Number.isFinite(milestone.triggerMonthIndex)) {
    const dueDay = milestone.triggerDay ?? 1;
    return (
      calendar.monthIndex > milestone.triggerMonthIndex ||
      (calendar.monthIndex === milestone.triggerMonthIndex && calendar.day >= dueDay)
    );
  }
  if (typeof milestone.dateOrder === 'number' && Number.isFinite(milestone.dateOrder)) {
    const currentOrder = calendar.year * 100 + calendar.monthIndex * 10 + Math.floor(calendar.day / 10);
    return currentOrder >= milestone.dateOrder;
  }
  return false;
}

export function computeEffectiveMilestoneProbability(
  canonWeight: number,
  divergence: number,
): number {
  const baseWeight = clamp(canonWeight, 0, 1);
  const divFactor = 1 - clamp(divergence, 0, 100) / 110;
  return clamp(baseWeight * divFactor, 0, 1);
}

function createRevertSnapshot(character: CharacterProfile): CharacterEvolutionRevertSnapshot {
  return {
    title: character.title,
    notes: character.notes,
    age: character.age,
    techniques: character.techniques.map((t) => ({ ...t })),
    inventory: character.inventory.map((i) => ({ ...i })),
    stats: { ...character.stats },
    appliedMilestoneIds: character.appliedMilestoneIds
      ? [...character.appliedMilestoneIds]
      : undefined,
  };
}

function applySafeInventoryDelta(
  existing: EquipmentItem[],
  addList: InventoryItem[] | undefined,
  removeNames: string[] | undefined,
): {
  nextInventory: EquipmentItem[];
  added: string[];
  removed: string[];
  skippedProtected: string[];
} {
  let nextInventory = existing.map((i) => ({ ...i }));
  const added: string[] = [];
  const removed: string[] = [];
  const skippedProtected: string[] = [];

  if (removeNames && removeNames.length > 0) {
    const removeSet = new Set(removeNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
    nextInventory = nextInventory.filter((item) => {
      const lower = item.name.trim().toLowerCase();
      if (!removeSet.has(lower)) return true;
      if (isManualProtectedItem(item)) {
        skippedProtected.push(item.name);
        return true;
      }
      removed.push(item.name);
      return false;
    });
  }

  if (addList && addList.length > 0) {
    const existingKeys = new Set(
      nextInventory.map((it) => it.name.trim().toLowerCase()),
    );
    const existingIds = new Set(nextInventory.map((it) => it.id));
    for (const rawItem of addList) {
      const lower = rawItem.name.trim().toLowerCase();
      if (existingKeys.has(lower) || existingIds.has(rawItem.id)) continue;
      const eq = inventoryItemToEquipmentItem(rawItem);
      // Mark auto-evolved items as non-manual so future milestones can still swap them safely
      eq.isCustom = false;
      nextInventory.push(eq);
      existingKeys.add(lower);
      existingIds.add(eq.id);
      added.push(eq.name);
    }
  }

  return { nextInventory, added, removed, skippedProtected };
}

function collectMilestonesForCharacter(
  character: CharacterProfile,
  world?: WorldSchema,
): NpcMilestone[] {
  const byId = new Map<string, NpcMilestone>();
  for (const ms of character.npcMilestones ?? []) {
    byId.set(ms.id, ms);
  }
  if (world?.codexCharacters && world.codexCharacters.length > 0) {
    const matchedCodex = world.codexCharacters.find(
      (c) =>
        (character.codexId && c.id === character.codexId) ||
        c.name.trim().toLowerCase() === character.name.trim().toLowerCase(),
    );
    for (const ms of matchedCodex?.npcMilestones ?? []) {
      if (!byId.has(ms.id)) byId.set(ms.id, ms);
    }
  }
  return Array.from(byId.values());
}

/**
 * Runs automatic NPC evolution over campaign time:
 * 1. Recalculates dynamic age from birthYear / birthDate / ageAtStart + startYear.
 * 2. Evaluates due canon milestones (respecting lockEvolution, lockRelations, divergence & canonWeight).
 * 3. Applies optional inventory updates (skipping items marked as manual/isCustom).
 * 4. Logs every auto-change with source (`canon_milestone` | `time_skip` | `ai_recap`) and revertSnapshot.
 */
export function evolveCampaignNpcs(
  campaign: Campaign,
  world: WorldSchema | undefined,
  options?: {
    source?: EvolutionSource;
    allowInventoryUpdate?: boolean;
    aiRecapUpdates?: NpcEvolutionAiUpdate[];
    turnNumber?: number;
    previousCalendar?: CalendarState;
    forceMilestones?: boolean;
    minCanonHoldProbability?: number;
  },
): NpcEvolutionResult {
  const monthsPerYear = Math.max(1, world?.months.length ?? 12);
  const turnNumber = options?.turnNumber ?? campaign.turnCount;
  const baseSource: EvolutionSource = options?.source ?? 'time_skip';
  const allowInventoryUpdate = options?.allowInventoryUpdate ?? false;
  const divergence = clamp(campaign.divergence ?? 5, 0, 100);
  const minHold = options?.minCanonHoldProbability ?? 0.25;
  const dateLabel = formatCalendarLabel(campaign.calendar, world);

  const ageChanges: string[] = [];
  const milestoneChanges: string[] = [];
  const inventoryChanges: string[] = [];
  const skippedLocked: string[] = [];
  const skippedDiverged: string[] = [];
  const notices: string[] = [];
  const newOffscreen: OffscreenEvent[] = [];

  const yearChanged = options?.previousCalendar
    ? campaign.calendar.year !== options.previousCalendar.year
    : false;
  const shouldAllowInventory = allowInventoryUpdate || yearChanged;

  const nextCharacters: CharacterProfile[] = campaign.characters.map((orig) => {
    let char = orig;
    let charChanged = false;
    const addedChrono: CharacterChronologyEntry[] = [];

    // 1. Dynamic Age Calculation (works for player & NPCs, skipped if locked)
    const computedAge = computeCharacterCurrentAge(char, campaign.calendar, world);
    if (
      computedAge !== undefined &&
      char.age !== computedAge &&
      !isNpcEvolutionLocked(char)
    ) {
      const prevAge = char.age;
      const snap = createRevertSnapshot(char);
      char = {
        ...char,
        age: computedAge,
        startYear: char.startYear ?? world?.startingYear ?? campaign.calendar.year,
      };
      charChanged = true;
      // Record chronology entry when age actually progresses (not merely initial hydration from undefined)
      if (typeof prevAge === 'number' && prevAge !== computedAge) {
        const entryId = makeId('chr_age');
        const noteText = `Возраст обновлён: ${prevAge} → ${computedAge} лет.`;
        addedChrono.push({
          id: entryId,
          dateLabel,
          note: noteText,
          source: EVOLUTION_SOURCE_LABELS.time_skip,
          evolutionSource: 'time_skip',
          reason: `Переход календарного времени (${dateLabel})`,
          revertSnapshot: snap,
        });
        newOffscreen.push({
          id: makeId('oe_age'),
          turnNumber,
          factionName: 'Время мира',
          summary: `${char.name}: ${noteText}`,
          impact: 'Автоматический пересчёт возраста.',
          source: 'time_skip',
          characterId: char.id,
          chronologyEntryId: entryId,
        });
        ageChanges.push(`${char.name}: ${prevAge} → ${computedAge}`);
      }
    }

    // Milestones & AI recap apply to NPCs only
    if (char.isPlayer) {
      if (!charChanged) return orig;
      return addedChrono.length > 0
        ? { ...char, chronology: [...addedChrono, ...(char.chronology ?? [])] }
        : char;
    }

    const locked = isNpcEvolutionLocked(char);
    const milestones = collectMilestonesForCharacter(char, world);
    const appliedSet = new Set(char.appliedMilestoneIds ?? []);

    // 2. Canon Milestones
    for (const ms of milestones) {
      if (appliedSet.has(ms.id)) continue;
      if (!isMilestoneDue(ms, campaign.calendar, monthsPerYear)) continue;
      if (locked) {
        skippedLocked.push(`${char.name}: «${ms.title}» (заблокировано вручную)`);
        continue;
      }

      const holdProb = computeEffectiveMilestoneProbability(ms.canonWeight, divergence);
      if (!options?.forceMilestones && holdProb < minHold) {
        skippedDiverged.push(
          `${char.name}: «${ms.title}» пропущено (расхождение с каноном ${divergence}/100, шанс ${Math.round(holdProb * 100)}%)`,
        );
        continue;
      }

      const snap = createRevertSnapshot(char);
      const summaryParts: string[] = [];
      let nextTitle = char.title;
      let nextNotes = char.notes;
      let nextTechniques = char.techniques;
      let nextInventory = char.inventory;
      const nextStats = { ...char.stats };

      if (ms.newTitle && ms.newTitle !== char.title) {
        nextTitle = ms.newTitle;
        summaryParts.push(`титул → «${ms.newTitle}»`);
      }

      if (ms.newStatus) {
        const statusLine = `Статус (${dateLabel}): ${ms.newStatus}`;
        nextNotes = [char.notes?.trim() ?? '', statusLine].filter(Boolean).join('\n');
        summaryParts.push(`статус → «${ms.newStatus}»`);
      }

      if (ms.removeAbilityNames && ms.removeAbilityNames.length > 0) {
        const removeSet = new Set(ms.removeAbilityNames.map((n) => n.toLowerCase()));
        const beforeLen = nextTechniques.length;
        nextTechniques = nextTechniques.filter((t) => !removeSet.has(t.name.toLowerCase()));
        if (nextTechniques.length < beforeLen) {
          summaryParts.push(`утрачено способностей: ${beforeLen - nextTechniques.length}`);
        }
      }

      if (ms.addAbilities && ms.addAbilities.length > 0) {
        const existingNames = new Set(nextTechniques.map((t) => t.name.toLowerCase()));
        const addedNames: string[] = [];
        for (const ab of ms.addAbilities) {
          if (existingNames.has(ab.name.toLowerCase())) continue;
          nextTechniques = [...nextTechniques, abilityEntryToTechnique(ab)];
          existingNames.add(ab.name.toLowerCase());
          addedNames.push(ab.name);
        }
        if (addedNames.length > 0) {
          summaryParts.push(`новые способности: ${addedNames.join(', ')}`);
        }
      }

      if (ms.statDeltas) {
        const statParts: string[] = [];
        for (const [key, delta] of Object.entries(ms.statDeltas)) {
          const prevVal = nextStats[key] ?? 0;
          nextStats[key] = prevVal + delta;
          statParts.push(`${key} ${delta > 0 ? `+${delta}` : delta}`);
        }
        if (statParts.length > 0) {
          summaryParts.push(`характеристики: ${statParts.join(', ')}`);
        }
      }

      if (shouldAllowInventory && ms.inventoryDelta) {
        const invRes = applySafeInventoryDelta(
          nextInventory,
          ms.inventoryDelta.add,
          ms.inventoryDelta.removeNames,
        );
        nextInventory = invRes.nextInventory;
        if (invRes.added.length > 0) {
          summaryParts.push(`+предметы: ${invRes.added.join(', ')}`);
          inventoryChanges.push(`${char.name}: +${invRes.added.join(', ')}`);
        }
        if (invRes.removed.length > 0) {
          summaryParts.push(`-предметы: ${invRes.removed.join(', ')}`);
          inventoryChanges.push(`${char.name}: -${invRes.removed.join(', ')}`);
        }
        if (invRes.skippedProtected.length > 0) {
          summaryParts.push(`защищены (ручные): ${invRes.skippedProtected.join(', ')}`);
        }
      }

      appliedSet.add(ms.id);
      const entryId = makeId('chr_ms');
      const details = summaryParts.length > 0 ? summaryParts.join('; ') : ms.note ?? 'веха отмечена';
      const secretPrefix = ms.isSecret ? '[СЕКРЕТ] ' : '';
      const noteText = `${secretPrefix}Канонная веха «${ms.title}»: ${details}.`;

      char = {
        ...char,
        title: nextTitle,
        notes: nextNotes,
        techniques: nextTechniques,
        inventory: nextInventory,
        stats: nextStats,
        appliedMilestoneIds: Array.from(appliedSet),
      };
      charChanged = true;

      addedChrono.push({
        id: entryId,
        dateLabel,
        note: noteText,
        source: EVOLUTION_SOURCE_LABELS.canon_milestone,
        evolutionSource: 'canon_milestone',
        milestoneId: ms.id,
        reason: `canonWeight=${Math.round(ms.canonWeight * 100)}%, divergence=${divergence}/100${char.manualOverrides?.lockRelations ? ' · lockRelations сохранён' : ''}`,
        revertSnapshot: snap,
      });

      newOffscreen.push({
        id: makeId('oe_ms'),
        turnNumber,
        factionName: 'Канонная веха',
        summary: ms.isSecret
          ? `${char.name}: произошла скрытая веха развития.`
          : `${char.name}: «${ms.title}» (${details}).`,
        impact: `Источник: canon_milestone (шанс канона ~${Math.round(holdProb * 100)}%).`,
        source: 'canon_milestone',
        characterId: char.id,
        chronologyEntryId: entryId,
        milestoneId: ms.id,
      });
      milestoneChanges.push(`${char.name}: «${ms.title}»`);
    }

    // 3. Optional AI Recap Updates ("что произошло с другими NPC")
    const matchingRecaps = (options?.aiRecapUpdates ?? []).filter(
      (u) =>
        (u.characterId && u.characterId === char.id) ||
        (u.characterName &&
          u.characterName.trim().toLowerCase() === char.name.trim().toLowerCase()),
    );
    for (const recap of matchingRecaps) {
      if (locked) {
        skippedLocked.push(`${char.name}: сводка ИИ (заблокировано вручную)`);
        continue;
      }
      const snap = createRevertSnapshot(char);
      const summaryParts: string[] = [];
      let nextTitle = char.title;
      let nextNotes = char.notes;
      let nextTechniques = char.techniques;
      let nextInventory = char.inventory;

      if (recap.newTitle?.trim() && recap.newTitle.trim() !== char.title) {
        nextTitle = recap.newTitle.trim();
        summaryParts.push(`титул → «${nextTitle}»`);
      }
      if (recap.newStatus?.trim()) {
        nextNotes = [char.notes?.trim() ?? '', `Сводка (${dateLabel}): ${recap.newStatus.trim()}`]
          .filter(Boolean)
          .join('\n');
        summaryParts.push(`статус → «${recap.newStatus.trim()}»`);
      }
      if (recap.addAbilities && recap.addAbilities.length > 0) {
        const parsedAb = sanitizeAbilityList(recap.addAbilities);
        const existingNames = new Set(nextTechniques.map((t) => t.name.toLowerCase()));
        const addedNames: string[] = [];
        for (const ab of parsedAb) {
          if (existingNames.has(ab.name.toLowerCase())) continue;
          nextTechniques = [...nextTechniques, abilityEntryToTechnique(ab)];
          existingNames.add(ab.name.toLowerCase());
          addedNames.push(ab.name);
        }
        if (addedNames.length > 0) summaryParts.push(`+способности: ${addedNames.join(', ')}`);
      }
      if (recap.removeAbilityNames && recap.removeAbilityNames.length > 0) {
        const removeSet = new Set(recap.removeAbilityNames.map((n) => n.toLowerCase()));
        nextTechniques = nextTechniques.filter((t) => !removeSet.has(t.name.toLowerCase()));
      }
      if (shouldAllowInventory) {
        const addInv = sanitizeInventoryList(recap.addInventory);
        if (addInv.length > 0 || (recap.removeInventoryNames?.length ?? 0) > 0) {
          const invRes = applySafeInventoryDelta(
            nextInventory,
            addInv,
            recap.removeInventoryNames,
          );
          nextInventory = invRes.nextInventory;
          if (invRes.added.length > 0) {
            summaryParts.push(`+предметы: ${invRes.added.join(', ')}`);
            inventoryChanges.push(`${char.name}: +${invRes.added.join(', ')}`);
          }
          if (invRes.removed.length > 0) {
            summaryParts.push(`-предметы: ${invRes.removed.join(', ')}`);
            inventoryChanges.push(`${char.name}: -${invRes.removed.join(', ')}`);
          }
          if (invRes.skippedProtected.length > 0) {
            summaryParts.push(`защищены (ручные): ${invRes.skippedProtected.join(', ')}`);
          }
        }
      }

      if (summaryParts.length === 0 && !recap.note?.trim()) continue;
      const entryId = makeId('chr_recap');
      const noteText = `${recap.isSecret ? '[СЕКРЕТ] ' : ''}${recap.note?.trim() || 'Развитие за кадром'}${summaryParts.length > 0 ? ` (${summaryParts.join('; ')})` : ''}.`;

      char = {
        ...char,
        title: nextTitle,
        notes: nextNotes,
        techniques: nextTechniques,
        inventory: nextInventory,
      };
      charChanged = true;

      addedChrono.push({
        id: entryId,
        dateLabel,
        note: noteText,
        source: EVOLUTION_SOURCE_LABELS.ai_recap,
        evolutionSource: 'ai_recap',
        reason: `Сводка за кадром (${baseSource})`,
        revertSnapshot: snap,
      });

      newOffscreen.push({
        id: makeId('oe_recap'),
        turnNumber,
        factionName: 'Сводка NPC',
        summary: recap.isSecret
          ? `${char.name}: скрытое изменение за кадром.`
          : `${char.name}: ${noteText}`,
        impact: 'Источник: ai_recap.',
        source: 'ai_recap',
        characterId: char.id,
        chronologyEntryId: entryId,
      });
    }

    if (!charChanged) return orig;
    return addedChrono.length > 0
      ? { ...char, chronology: [...addedChrono, ...(char.chronology ?? [])] }
      : char;
  });

  const changesCount =
    ageChanges.length + milestoneChanges.length + newOffscreen.filter((e) => e.source === 'ai_recap').length;

  if (ageChanges.length > 0) notices.push(`Возраст обновлён: ${ageChanges.join(', ')}.`);
  if (milestoneChanges.length > 0) notices.push(`Вехи NPC: ${milestoneChanges.join(', ')}.`);
  if (skippedLocked.length > 0) notices.push(`Пропущено (блок): ${skippedLocked.join('; ')}.`);
  if (skippedDiverged.length > 0) notices.push(`Пропущено (канон): ${skippedDiverged.join('; ')}.`);

  const updated: Campaign = {
    ...campaign,
    characters: nextCharacters,
    offscreenEvents:
      newOffscreen.length > 0
        ? [...newOffscreen, ...(campaign.offscreenEvents ?? [])].slice(0, 60)
        : campaign.offscreenEvents,
  };

  return {
    updated,
    changesCount,
    ageChanges,
    milestoneChanges,
    inventoryChanges,
    skippedLocked,
    skippedDiverged,
    notices,
  };
}

/**
 * Reverts a specific auto-evolution chronology entry using its stored revertSnapshot.
 */
export function revertCharacterChronologyEntry(
  campaign: Campaign,
  characterId: string,
  entryId: string,
): { updated: Campaign; reverted: boolean; notice: string } {
  const target = campaign.characters.find((c) => c.id === characterId);
  if (!target) {
    return { updated: campaign, reverted: false, notice: 'Персонаж не найден.' };
  }
  const entry = (target.chronology ?? []).find((e) => e.id === entryId);
  if (!entry || !entry.revertSnapshot) {
    return {
      updated: campaign,
      reverted: false,
      notice: 'Для этой записи нет снимка для отката.',
    };
  }
  if (entry.reverted) {
    return {
      updated: campaign,
      reverted: false,
      notice: 'Это изменение уже откачено.',
    };
  }

  const snap = entry.revertSnapshot;
  const nextCharacters = campaign.characters.map((ch) => {
    if (ch.id !== characterId) return ch;
    return {
      ...ch,
      title: snap.title !== undefined ? snap.title : ch.title,
      notes: snap.notes !== undefined ? snap.notes : ch.notes,
      age: snap.age !== undefined ? snap.age : ch.age,
      techniques: snap.techniques ? snap.techniques.map((t) => ({ ...t })) : ch.techniques,
      inventory: snap.inventory ? snap.inventory.map((i) => ({ ...i })) : ch.inventory,
      stats: snap.stats ? { ...snap.stats } : ch.stats,
      appliedMilestoneIds: snap.appliedMilestoneIds
        ? [...snap.appliedMilestoneIds]
        : ch.appliedMilestoneIds,
      chronology: (ch.chronology ?? []).map((e) =>
        e.id === entryId ? { ...e, reverted: true } : e,
      ),
    };
  });

  const nextOffscreen = (campaign.offscreenEvents ?? []).map((oe) =>
    oe.chronologyEntryId === entryId ? { ...oe, reverted: true } : oe,
  );

  return {
    updated: {
      ...campaign,
      characters: nextCharacters,
      offscreenEvents: nextOffscreen,
    },
    reverted: true,
    notice: `Откачено изменение «${entry.note.slice(0, 60)}» для ${target.name}.`,
  };
}

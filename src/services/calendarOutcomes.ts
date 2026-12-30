import type {
  CalendarEvent,
  CalendarOutcome,
  CalendarOutcomeKind,
  CalendarOutcomeOperation,
  CalendarOutcomeTarget,
  Campaign,
  CharacterChronologyEntry,
  CharacterProfile,
  CharacterProgressUpdate,
  EquipmentItem,
  StatusEffect,
  WorldSchema,
} from '../types/index.ts';
import {
  abilityEntryToTechnique,
  sanitizeAbilityEntry,
  techniqueToAbilityEntry,
} from './abilitiesAndBlueprint.ts';

export const CALENDAR_OUTCOME_KIND_LABELS: Record<CalendarOutcomeKind, string> = {
  stat: 'Характеристика',
  title: 'Титул',
  ability: 'Способность',
  item: 'Предмет',
  effect: 'Эффект',
  reputation: 'Репутация',
  custom: 'Своё поле',
};

export const CALENDAR_OUTCOME_SHORT_LABELS: Record<CalendarOutcomeKind, string> = {
  stat: 'Стат',
  title: 'Титул',
  ability: 'Способность',
  item: 'Предмет',
  effect: 'Эффект',
  reputation: 'Репутация',
  custom: 'Поле',
};

export const CALENDAR_OUTCOME_OP_LABELS: Record<CalendarOutcomeOperation, string> = {
  add: 'Добавить (+)',
  set: 'Задать (=)',
  remove: 'Убрать (−)',
};

const VALID_KINDS = new Set<CalendarOutcomeKind>([
  'stat',
  'title',
  'ability',
  'item',
  'effect',
  'reputation',
  'custom',
]);

const VALID_OPS = new Set<CalendarOutcomeOperation>(['add', 'set', 'remove']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createEmptyCalendarOutcome(defaultStatKey = ''): CalendarOutcome {
  return {
    id: makeId('out'),
    target: 'player',
    kind: 'stat',
    key: defaultStatKey,
    operation: 'add',
    value: 1,
    conditionLabel: '',
    applied: false,
  };
}

export function normalizeOutcomeTarget(raw: unknown): CalendarOutcomeTarget {
  if (raw === 'player' || raw === 'party') return raw;
  if (isRecord(raw) && typeof raw.npcId === 'string' && raw.npcId.trim()) {
    return { npcId: raw.npcId.trim() };
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed === 'hero' || trimmed === 'герой' || trimmed === 'player') return 'player';
    if (trimmed === 'party' || trimmed === 'группа') return 'party';
    return { npcId: trimmed };
  }
  return 'player';
}

export function sanitizeCalendarOutcome(raw: unknown, idx = 0): CalendarOutcome | null {
  if (!isRecord(raw)) return null;
  const kindRaw = typeof raw.kind === 'string' ? raw.kind : 'stat';
  const kind: CalendarOutcomeKind = VALID_KINDS.has(kindRaw as CalendarOutcomeKind)
    ? (kindRaw as CalendarOutcomeKind)
    : 'custom';
  const opRaw = typeof raw.operation === 'string' ? raw.operation : 'add';
  const operation: CalendarOutcomeOperation = VALID_OPS.has(opRaw as CalendarOutcomeOperation)
    ? (opRaw as CalendarOutcomeOperation)
    : 'add';
  const key = typeof raw.key === 'string' ? raw.key.trim() : '';

  let value: CalendarOutcome['value'] = '';
  if (typeof raw.value === 'number' && Number.isFinite(raw.value)) {
    value = raw.value;
  } else if (typeof raw.value === 'string') {
    value = raw.value;
  } else if (isRecord(raw.value)) {
    value = { ...raw.value };
  }

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `out_${idx}_${makeId('o')}`,
    target: normalizeOutcomeTarget(raw.target),
    kind,
    key,
    operation,
    value,
    conditionLabel:
      typeof raw.conditionLabel === 'string' && raw.conditionLabel.trim()
        ? raw.conditionLabel.trim()
        : undefined,
    applied: raw.applied === true,
    appliedAtDate:
      typeof raw.appliedAtDate === 'string' && raw.appliedAtDate.trim()
        ? raw.appliedAtDate.trim()
        : undefined,
    appliedTurn:
      typeof raw.appliedTurn === 'number' && Number.isFinite(raw.appliedTurn)
        ? Math.max(0, Math.round(raw.appliedTurn))
        : undefined,
  };
}

export function sanitizeCalendarOutcomes(raw: unknown): CalendarOutcome[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CalendarOutcome[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = sanitizeCalendarOutcome(raw[i], i);
    if (!item) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function isSameTargetNpc(target: CalendarOutcomeTarget): string | null {
  if (typeof target === 'object' && target !== null && 'npcId' in target) {
    return target.npcId;
  }
  return null;
}

export function formatCalendarOutcomeTarget(
  target: CalendarOutcomeTarget,
  npcNamesById?: Record<string, string>,
): string {
  if (target === 'player') return 'Герой';
  if (target === 'party') return 'Вся группа';
  return npcNamesById?.[target.npcId] ?? target.npcId;
}

export function formatOutcomeValueShort(value: CalendarOutcome['value']): string {
  if (typeof value === 'number') {
    return value >= 0 ? `+${value}` : String(value);
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (isRecord(value) && typeof value.name === 'string' && value.name.trim()) {
    return value.name.trim();
  }
  return 'объект';
}

export function formatCalendarOutcomeBadge(
  outcome: CalendarOutcome,
  labels?: {
    statLabels?: Record<string, string>;
    abilityLabels?: Record<string, string>;
    factionLabels?: Record<string, string>;
    npcLabels?: Record<string, string>;
  },
): string {
  const shortKind = CALENDAR_OUTCOME_SHORT_LABELS[outcome.kind];
  const valStr =
    typeof outcome.value === 'number'
      ? outcome.operation === 'set'
        ? `= ${outcome.value}`
        : outcome.operation === 'remove'
          ? `−${Math.abs(outcome.value)}`
          : outcome.value >= 0
            ? `+${outcome.value}`
            : `${outcome.value}`
      : formatOutcomeValueShort(outcome.value);

  if (outcome.kind === 'stat') {
    const statName = labels?.statLabels?.[outcome.key] ?? outcome.key;
    return statName ? `${shortKind}: ${statName} ${valStr}` : `${shortKind} ${valStr}`;
  }
  if (outcome.kind === 'ability') {
    const abName =
      labels?.abilityLabels?.[outcome.key] ??
      (formatOutcomeValueShort(outcome.value) !== '' ? formatOutcomeValueShort(outcome.value) : outcome.key);
    const prefix = outcome.operation === 'remove' ? '− ' : '';
    return `${shortKind}: ${prefix}${abName}`;
  }
  if (outcome.kind === 'reputation') {
    const facName = labels?.factionLabels?.[outcome.key] ?? outcome.key;
    return facName ? `${shortKind} (${facName}) ${valStr}` : `${shortKind} ${valStr}`;
  }
  if (outcome.kind === 'title') {
    return `${shortKind}: ${valStr || outcome.key}`;
  }
  if (outcome.kind === 'item') {
    const itemName = valStr || outcome.key;
    const prefix = outcome.operation === 'remove' ? '− ' : '';
    return `${shortKind}: ${prefix}${itemName}`;
  }
  if (outcome.kind === 'effect') {
    const effName = valStr || outcome.key;
    const prefix = outcome.operation === 'remove' ? '− ' : '';
    return `${shortKind}: ${prefix}${effName}`;
  }
  return outcome.key ? `${outcome.key}: ${valStr}` : `${shortKind}: ${valStr}`;
}

export function formatOutcomesForPrompt(
  ev: CalendarEvent,
  options?: { onlyUnapplied?: boolean; npcLabels?: Record<string, string> },
): string {
  const outcomes = (ev.outcomes ?? []).filter((o) =>
    options?.onlyUnapplied === false ? true : !o.applied,
  );
  if (outcomes.length === 0) return '';
  return outcomes
    .map((o) => {
      const targetStr = formatCalendarOutcomeTarget(o.target, options?.npcLabels);
      const condStr = o.conditionLabel ? ` | условие: ${o.conditionLabel}` : '';
      const valStr =
        typeof o.value === 'object' ? JSON.stringify(o.value) : String(o.value);
      return `    * [id: ${o.id}] ${targetStr} → ${CALENDAR_OUTCOME_SHORT_LABELS[o.kind]} ${o.key ? `(${o.key}) ` : ''}${o.operation} ${valStr}${condStr}`;
    })
    .join('\n');
}

function appendChronology(
  char: CharacterProfile,
  dateLabel: string,
  note: string,
  source: string,
  reason: string,
): CharacterProfile {
  const entry: CharacterChronologyEntry = {
    id: makeId('chr_cal'),
    dateLabel,
    note,
    source,
    reason,
  };
  return {
    ...char,
    chronology: [entry, ...(char.chronology ?? [])],
  };
}

function toNumber(val: CalendarOutcome['value'], fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(',', '.');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toStringValue(val: CalendarOutcome['value']): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (isRecord(val) && typeof val.name === 'string') return val.name.trim();
  return '';
}

function buildEquipmentItemFromOutcome(outcome: CalendarOutcome): EquipmentItem {
  if (isRecord(outcome.value)) {
    const name =
      typeof outcome.value.name === 'string' && outcome.value.name.trim()
        ? outcome.value.name.trim()
        : outcome.key || 'Награда';
    const qty =
      typeof outcome.value.quantity === 'number' && Number.isFinite(outcome.value.quantity)
        ? Math.max(1, Math.round(outcome.value.quantity))
        : 1;
    const slotRaw = outcome.value.slot;
    const slot: EquipmentItem['slot'] =
      slotRaw === 'head' ||
      slotRaw === 'trinkets' ||
      slotRaw === 'outer' ||
      slotRaw === 'torso' ||
      slotRaw === 'hands' ||
      slotRaw === 'under' ||
      slotRaw === 'legs' ||
      slotRaw === 'feet' ||
      slotRaw === 'held'
        ? slotRaw
        : 'held';
    return {
      id: typeof outcome.value.id === 'string' && outcome.value.id.trim() ? outcome.value.id.trim() : makeId('item_cal'),
      name,
      slot,
      description:
        typeof outcome.value.description === 'string' ? outcome.value.description.trim() : '',
      quantity: qty,
      modifier:
        typeof outcome.value.modifier === 'string' && outcome.value.modifier.trim()
          ? outcome.value.modifier.trim()
          : undefined,
      isCustom: true,
    };
  }
  const name = toStringValue(outcome.value) || outcome.key || 'Награда';
  return {
    id: makeId('item_cal'),
    name,
    slot: 'held',
    description: '',
    quantity: 1,
    isCustom: true,
  };
}

function resolveStatKey(char: CharacterProfile, rawKey: string, world?: WorldSchema): string {
  const clean = rawKey.trim();
  if (!clean) return clean;
  const lower = clean.toLowerCase();
  if (char.stats[clean] !== undefined) return clean;
  const byExisting = Object.keys(char.stats).find((k) => k.toLowerCase() === lower);
  if (byExisting) return byExisting;
  const schemaMatch = world?.creationSchema?.stats.find(
    (s) => s.key.toLowerCase() === lower || s.name.toLowerCase() === lower,
  );
  if (schemaMatch) return schemaMatch.key;
  return clean;
}

function getTargetCharacterIndices(
  characters: CharacterProfile[],
  target: CalendarOutcomeTarget,
): number[] {
  if (target === 'player') {
    const idx = characters.findIndex((c) => c.isPlayer);
    return idx >= 0 ? [idx] : characters.length > 0 ? [0] : [];
  }
  if (target === 'party') {
    const indices = characters
      .map((c, idx) => (c.alive && (c.isPlayer || c.inParty) ? idx : -1))
      .filter((i) => i >= 0);
    return indices.length > 0 ? indices : characters.length > 0 ? [0] : [];
  }
  const npcIdLower = target.npcId.trim().toLowerCase();
  const idx = characters.findIndex(
    (c) =>
      c.id.toLowerCase() === npcIdLower ||
      (c.codexId && c.codexId.toLowerCase() === npcIdLower) ||
      c.name.toLowerCase() === npcIdLower,
  );
  return idx >= 0 ? [idx] : [];
}

function isFieldLocked(char: CharacterProfile, outcome: CalendarOutcome): boolean {
  const locks = char.manualOverrides;
  if (!locks) return false;
  if (outcome.kind === 'reputation' && locks.lockRelations) return true;
  if (locks[outcome.kind]) return true;
  if (outcome.key && (locks[outcome.key] || locks[`${outcome.kind}.${outcome.key}`])) return true;
  return false;
}

export function formatCampaignDateLabel(campaign: Campaign, world?: WorldSchema): string {
  const months = world?.months?.length ? world.months : ['Месяц 1'];
  const monthName = months[campaign.calendar.monthIndex % months.length] ?? months[0];
  const hh = String(campaign.calendar.hour).padStart(2, '0');
  const mm = String(campaign.calendar.minute ?? 0).padStart(2, '0');
  return `${campaign.calendar.day} ${monthName}, ${campaign.calendar.year} г. · ${hh}:${mm}`;
}

export interface SingleOutcomeApplyResult {
  updated: Campaign;
  applied: boolean;
  deltaText?: string;
  skippedReason?: string;
}

export function applySingleOutcomeToCampaign(
  campaign: Campaign,
  outcome: CalendarOutcome,
  meta: {
    world?: WorldSchema;
    source: string;
    reason: string;
    dateLabel: string;
    turnNumber?: number;
  },
): SingleOutcomeApplyResult {
  if (outcome.applied) {
    return { updated: campaign, applied: false, skippedReason: 'Уже выдано ранее.' };
  }

  // Handle reputation at campaign faction level while still checking target character locks
  if (outcome.kind === 'reputation') {
    if (campaign.manualOverrides?.factions || campaign.manualOverrides?.reputation) {
      return {
        updated: campaign,
        applied: false,
        skippedReason: 'Репутация защищена ручной блокировкой.',
      };
    }
    const targetKey = outcome.key.trim().toLowerCase();
    const facIdx = campaign.factions.findIndex(
      (f) => f.id.toLowerCase() === targetKey || f.name.toLowerCase() === targetKey,
    );
    if (facIdx < 0) {
      return {
        updated: campaign,
        applied: false,
        skippedReason: `Фракция «${outcome.key}» не найдена.`,
      };
    }
    const fac = campaign.factions[facIdx];
    const currentRep = fac.playerReputation ?? 0;
    const numericVal = toNumber(outcome.value, 0);
    const nextRep = Math.max(
      -100,
      Math.min(
        100,
        outcome.operation === 'set'
          ? Math.round(numericVal)
          : outcome.operation === 'remove'
            ? Math.round(currentRep - Math.abs(numericVal))
            : Math.round(currentRep + numericVal),
      ),
    );
    const nextFactions = campaign.factions.map((f, idx) =>
      idx === facIdx ? { ...f, playerReputation: nextRep } : f,
    );
    const deltaText = `Репутация «${fac.name}»: ${currentRep} → ${nextRep}`;
    const heroIndices = getTargetCharacterIndices(campaign.characters, outcome.target);
    const nextCharacters = campaign.characters.map((c, idx) =>
      heroIndices.includes(idx)
        ? appendChronology(c, meta.dateLabel, deltaText, meta.source, meta.reason)
        : c,
    );
    return {
      updated: { ...campaign, factions: nextFactions, characters: nextCharacters },
      applied: true,
      deltaText,
    };
  }

  const targetIndices = getTargetCharacterIndices(campaign.characters, outcome.target);
  if (targetIndices.length === 0) {
    return {
      updated: campaign,
      applied: false,
      skippedReason: `Цель «${formatCalendarOutcomeTarget(outcome.target)}» не найдена в кампании.`,
    };
  }

  const nextCharacters: CharacterProfile[] = campaign.characters.map((c) => ({
    ...c,
    stats: { ...c.stats },
    worldParams: { ...c.worldParams },
    inventory: c.inventory.map((i) => ({ ...i })),
    techniques: c.techniques.map((t) => ({ ...t })),
    effects: c.effects.map((e) => ({ ...e })),
    chronology: c.chronology ? [...c.chronology] : [],
  }));

  const appliedNotes: string[] = [];
  const skippedReasons: string[] = [];

  for (const charIdx of targetIndices) {
    let char = nextCharacters[charIdx];
    if (isFieldLocked(char, outcome)) {
      skippedReasons.push(`${char.name}: поле «${outcome.key || outcome.kind}» заблокировано.`);
      continue;
    }

    let changeSummary = '';

    if (outcome.kind === 'stat') {
      const statKey = resolveStatKey(char, outcome.key, meta.world);
      if (!statKey) {
        skippedReasons.push(`${char.name}: не указан ключ характеристики.`);
        continue;
      }
      const statDef = meta.world?.creationSchema?.stats.find((s) => s.key === statKey);
      const statLabel = statDef?.name ?? statKey;
      const prev = char.stats[statKey] ?? statDef?.defaultValue ?? 0;
      const num = toNumber(outcome.value, 0);
      const rawNext =
        outcome.operation === 'set'
          ? num
          : outcome.operation === 'remove'
            ? prev - Math.abs(num)
            : prev + num;
      const next = statDef
        ? Math.max(statDef.min, Math.min(statDef.max, Math.round(rawNext)))
        : Math.round(rawNext);
      char.stats[statKey] = next;
      changeSummary = `Характеристика «${statLabel}»: ${prev} → ${next}`;
    } else if (outcome.kind === 'title') {
      const valStr = toStringValue(outcome.value) || outcome.key;
      if (outcome.operation === 'remove') {
        if (!valStr || char.title === valStr) {
          char.title = '';
        } else {
          char.title = char.title
            .split(/\s*·\s*/)
            .filter((part) => part.trim().toLowerCase() !== valStr.toLowerCase())
            .join(' · ');
        }
        changeSummary = `Титул снят: «${valStr || 'текущий'}»`;
      } else if (outcome.operation === 'add' && char.title.trim()) {
        if (!char.title.toLowerCase().includes(valStr.toLowerCase())) {
          char.title = `${char.title.trim()} · ${valStr}`;
        }
        changeSummary = `Титул добавлен: «${valStr}»`;
      } else {
        char.title = valStr;
        changeSummary = `Новый титул: «${valStr}»`;
      }
    } else if (outcome.kind === 'ability') {
      const catalog = [
        ...(meta.world?.characterBlueprint?.abilityCatalog ?? []),
        ...(meta.world?.techniques ?? []).map((t, idx) => techniqueToAbilityEntry(t, idx)),
      ];
      const keyLower = outcome.key.trim().toLowerCase();
      const valName = toStringValue(outcome.value).toLowerCase();
      const catalogMatch = catalog.find(
        (ab) =>
          (keyLower && (ab.id.toLowerCase() === keyLower || ab.name.toLowerCase() === keyLower)) ||
          (valName && (ab.id.toLowerCase() === valName || ab.name.toLowerCase() === valName)),
      );
      if (outcome.operation === 'remove') {
        const before = char.techniques.length;
        char.techniques = char.techniques.filter(
          (t) =>
            !(
              (keyLower && (t.id.toLowerCase() === keyLower || t.name.toLowerCase() === keyLower)) ||
              (valName && (t.id.toLowerCase() === valName || t.name.toLowerCase() === valName))
            ),
        );
        if (char.techniques.length !== before) {
          changeSummary = `Способность удалена: «${catalogMatch?.name ?? (toStringValue(outcome.value) || outcome.key)}»`;
        }
      } else {
        const parsedEntry = isRecord(outcome.value)
          ? sanitizeAbilityEntry(outcome.value)
          : catalogMatch ??
            sanitizeAbilityEntry({
              id: outcome.key || makeId('ab_cal'),
              name: toStringValue(outcome.value) || outcome.key || 'Новая способность',
              kind: 'active',
              effectSummary: `Получено из события (${meta.reason}).`,
            });
        if (parsedEntry) {
          const tech = abilityEntryToTechnique(parsedEntry);
          const existingIdx = char.techniques.findIndex(
            (t) =>
              t.id.toLowerCase() === tech.id.toLowerCase() ||
              t.name.toLowerCase() === tech.name.toLowerCase(),
          );
          if (existingIdx >= 0) {
            if (outcome.operation === 'set') {
              char.techniques[existingIdx] = tech;
            }
          } else {
            char.techniques.push(tech);
          }
          changeSummary = `Способность получена: «${tech.name}»`;
        }
      }
    } else if (outcome.kind === 'item') {
      const item = buildEquipmentItemFromOutcome(outcome);
      const existingIdx = char.inventory.findIndex(
        (i) => i.name.toLowerCase() === item.name.toLowerCase(),
      );
      if (outcome.operation === 'remove') {
        if (existingIdx >= 0) {
          const existing = char.inventory[existingIdx];
          const nextQty = (existing.quantity ?? 1) - (item.quantity ?? 1);
          if (nextQty <= 0) {
            char.inventory.splice(existingIdx, 1);
          } else {
            char.inventory[existingIdx] = { ...existing, quantity: nextQty };
          }
          changeSummary = `Предмет изъят: «${item.name}»`;
        }
      } else if (existingIdx >= 0 && outcome.operation === 'add') {
        const existing = char.inventory[existingIdx];
        char.inventory[existingIdx] = {
          ...existing,
          quantity: (existing.quantity ?? 1) + (item.quantity ?? 1),
        };
        changeSummary = `Предмет добавлен: «${item.name}» (+${item.quantity ?? 1})`;
      } else if (existingIdx >= 0 && outcome.operation === 'set') {
        char.inventory[existingIdx] = item;
        changeSummary = `Предмет обновлён: «${item.name}»`;
      } else {
        char.inventory.push(item);
        changeSummary = `Предмет получен: «${item.name}»`;
      }
    } else if (outcome.kind === 'effect') {
      const nameStr = toStringValue(outcome.value) || outcome.key || 'Эффект';
      const existingIdx = char.effects.findIndex(
        (e) => e.name.toLowerCase() === nameStr.toLowerCase(),
      );
      if (outcome.operation === 'remove') {
        if (existingIdx >= 0) {
          char.effects.splice(existingIdx, 1);
          changeSummary = `Эффект снят: «${nameStr}»`;
        }
      } else {
        const eff: StatusEffect = isRecord(outcome.value)
          ? {
              id:
                typeof outcome.value.id === 'string' && outcome.value.id.trim()
                  ? outcome.value.id.trim()
                  : makeId('eff_cal'),
              name: nameStr,
              kind: outcome.value.kind === 'debuff' ? 'debuff' : 'buff',
              duration:
                typeof outcome.value.duration === 'string' && outcome.value.duration.trim()
                  ? outcome.value.duration.trim()
                  : 'До отдыха',
              description:
                typeof outcome.value.description === 'string'
                  ? outcome.value.description.trim()
                  : `Источник: ${meta.reason}`,
            }
          : {
              id: makeId('eff_cal'),
              name: nameStr,
              kind: 'buff',
              duration: 'До отдыха',
              description: `Источник: ${meta.reason}`,
            };
        if (existingIdx >= 0) {
          char.effects[existingIdx] = eff;
        } else {
          char.effects.push(eff);
        }
        changeSummary = `Эффект наложен: «${eff.name}»`;
      }
    } else if (outcome.kind === 'custom') {
      const fieldKey = outcome.key.trim();
      if (!fieldKey) {
        skippedReasons.push(`${char.name}: не указано название поля.`);
        continue;
      }
      const valStr = toStringValue(outcome.value);
      if (outcome.operation === 'remove') {
        delete char.worldParams[fieldKey];
        changeSummary = `Поле «${fieldKey}» очищено`;
      } else if (outcome.operation === 'add' && char.worldParams[fieldKey]) {
        const prevNum = Number(char.worldParams[fieldKey]);
        const addNum = Number(valStr);
        if (Number.isFinite(prevNum) && Number.isFinite(addNum) && valStr !== '') {
          char.worldParams[fieldKey] = String(prevNum + addNum);
        } else {
          char.worldParams[fieldKey] = `${char.worldParams[fieldKey]}; ${valStr}`;
        }
        changeSummary = `Поле «${fieldKey}»: → ${char.worldParams[fieldKey]}`;
      } else {
        char.worldParams[fieldKey] = valStr;
        changeSummary = `Поле «${fieldKey}»: «${valStr}»`;
      }
    }

    if (changeSummary) {
      char = appendChronology(char, meta.dateLabel, changeSummary, meta.source, meta.reason);
      nextCharacters[charIdx] = char;
      appliedNotes.push(`${char.name}: ${changeSummary}`);
    }
  }

  if (appliedNotes.length === 0) {
    return {
      updated: campaign,
      applied: false,
      skippedReason: skippedReasons.join(' ') || 'Изменение не применилось.',
    };
  }

  return {
    updated: { ...campaign, characters: nextCharacters },
    applied: true,
    deltaText: appliedNotes.join(' | '),
    skippedReason: skippedReasons.length > 0 ? skippedReasons.join(' ') : undefined,
  };
}

export interface EventOutcomesApplyResult {
  updated: Campaign;
  appliedDeltas: string[];
  appliedIds: string[];
  skipped: string[];
}

export function applyCalendarEventOutcomes(
  campaign: Campaign,
  eventId: string,
  options?: {
    world?: WorldSchema;
    outcomeIds?: string[];
    turnNumber?: number;
    sourceLabel?: string;
    forceAll?: boolean;
  },
): EventOutcomesApplyResult {
  const events = campaign.calendarEvents ?? [];
  const evIdx = events.findIndex((e) => e.id === eventId);
  if (evIdx < 0) {
    return { updated: campaign, appliedDeltas: [], appliedIds: [], skipped: ['Событие не найдено.'] };
  }

  const ev = events[evIdx];
  const outcomes = ev.outcomes ?? [];
  if (outcomes.length === 0) {
    return { updated: campaign, appliedDeltas: [], appliedIds: [], skipped: [] };
  }

  const dateLabel = formatCampaignDateLabel(campaign, options?.world);
  const sourceLabel = options?.sourceLabel ?? `Календарь: «${ev.title}»`;
  const idFilter =
    options?.outcomeIds && !options?.forceAll ? new Set(options.outcomeIds) : null;

  let workingCampaign = campaign;
  const appliedDeltas: string[] = [];
  const appliedIds: string[] = [];
  const skipped: string[] = [];
  const newLogEntries: string[] = [];

  const nextOutcomes = outcomes.map((outcome) => {
    if (outcome.applied) return outcome;
    if (idFilter && !idFilter.has(outcome.id)) return outcome;

    const reason = outcome.conditionLabel
      ? `Событие «${ev.title}» (${outcome.conditionLabel})`
      : `Событие «${ev.title}»`;
    const res = applySingleOutcomeToCampaign(workingCampaign, outcome, {
      world: options?.world,
      source: sourceLabel,
      reason,
      dateLabel,
      turnNumber: options?.turnNumber,
    });
    if (res.applied) {
      workingCampaign = res.updated;
      appliedIds.push(outcome.id);
      if (res.deltaText) {
        appliedDeltas.push(res.deltaText);
        newLogEntries.push(`[${dateLabel}] (${sourceLabel}) ${res.deltaText}`);
      }
      return {
        ...outcome,
        applied: true,
        appliedAtDate: dateLabel,
        appliedTurn: options?.turnNumber,
      };
    }
    if (res.skippedReason) {
      skipped.push(res.skippedReason);
    }
    return outcome;
  });

  if (appliedIds.length === 0) {
    return { updated: campaign, appliedDeltas, appliedIds, skipped };
  }

  const nextEvents = (workingCampaign.calendarEvents ?? []).map((item) =>
    item.id === eventId
      ? {
          ...item,
          outcomes: nextOutcomes,
          outcomeLog: [...newLogEntries, ...(item.outcomeLog ?? [])],
        }
      : item,
  );

  return {
    updated: {
      ...workingCampaign,
      calendarEvents: nextEvents,
    },
    appliedDeltas,
    appliedIds,
    skipped,
  };
}

export function applyCharacterProgressUpdates(
  campaign: Campaign,
  updates: CharacterProgressUpdate[],
  meta: {
    world?: WorldSchema;
    turnNumber: number;
    dateLabel: string;
  },
): { updated: Campaign; appliedDeltas: string[]; skipped: string[] } {
  if (updates.length === 0) {
    return { updated: campaign, appliedDeltas: [], skipped: [] };
  }

  let working = campaign;
  const appliedDeltas: string[] = [];
  const skipped: string[] = [];

  for (let i = 0; i < updates.length; i += 1) {
    const upd = updates[i];
    let target: CalendarOutcomeTarget = upd.target ?? 'player';
    if (!upd.target && upd.targetName) {
      const lower = upd.targetName.trim().toLowerCase();
      if (lower === 'hero' || lower === 'герой' || lower === 'player') {
        target = 'player';
      } else if (lower === 'party' || lower === 'группа') {
        target = 'party';
      } else {
        const npcMatch = working.characters.find(
          (c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower,
        );
        target = npcMatch ? { npcId: npcMatch.id } : { npcId: upd.targetName.trim() };
      }
    }

    const transientOutcome: CalendarOutcome = {
      id: `dyn_${meta.turnNumber}_${i}`,
      target,
      kind: upd.kind,
      key: upd.key,
      operation: upd.operation,
      value: upd.value,
      applied: false,
    };

    const res = applySingleOutcomeToCampaign(working, transientOutcome, {
      world: meta.world,
      source: `Сюжет · ход ${meta.turnNumber}`,
      reason: upd.reason ?? 'Динамическая прокачка по ходу сцены',
      dateLabel: meta.dateLabel,
      turnNumber: meta.turnNumber,
    });
    if (res.applied) {
      working = res.updated;
      if (res.deltaText) appliedDeltas.push(res.deltaText);
    } else if (res.skippedReason) {
      skipped.push(res.skippedReason);
    }
  }

  return { updated: working, appliedDeltas, skipped };
}

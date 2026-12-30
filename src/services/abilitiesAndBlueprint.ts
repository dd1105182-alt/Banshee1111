import type {
  AbilityActivation,
  AbilityEntry,
  AbilityKind,
  AbilityResourceCost,
  AbilityUpdate,
  CharacterBlueprint,
  CharacterFieldVisibility,
  CharacterProfile,
  WorldSchema,
  WorldTechniqueDef,
} from '../types/index.ts';
import { buildDefaultCreationSchema, sanitizeCreationSchema } from './creationSchema.ts';

export const ABILITY_KIND_LABELS: Record<AbilityKind, string> = {
  active: 'Активная',
  passive: 'Пассивная',
  technique: 'Техника',
  domain: 'Домен',
  vow: 'Клятва',
};

export const ABILITY_COST_MODE_LABELS: Record<AbilityResourceCost['mode'], string> = {
  onActivate: 'за активацию',
  perTurn: 'за ход',
};

export const DEFAULT_FIELD_VISIBILITY: CharacterFieldVisibility = {
  visibleFields: [
    'name',
    'title',
    'species',
    'appearance',
    'personality',
    'bio',
    'stats',
    'skills',
    'woundSlots',
    'inventory',
    'abilities',
    'relations',
  ],
  secretFields: ['hiddenGoals', 'bodyMeasurements.secret', 'relations.secret', 'abilities.secret'],
  respectIsSecret: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeAbilityKind(raw: unknown, categoryHint?: string): AbilityKind {
  if (
    raw === 'active' ||
    raw === 'passive' ||
    raw === 'technique' ||
    raw === 'domain' ||
    raw === 'vow'
  ) {
    return raw;
  }
  const hint = (categoryHint ?? '').toLowerCase();
  if (hint.includes('пассив')) return 'passive';
  if (hint.includes('домен') || hint.includes('территор')) return 'domain';
  if (hint.includes('клятв') || hint.includes('обет')) return 'vow';
  if (hint.includes('техник') || hint.includes('приём')) return 'technique';
  return 'active';
}

function parseCostString(rawCost: string): AbilityResourceCost | undefined {
  const clean = rawCost.trim();
  if (!clean || clean === '—' || clean === '-') return undefined;
  const match = clean.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (match) {
    const amount = Math.max(0, Number(match[1]) || 0);
    const rest = match[2].trim();
    const isPerTurn = /ход|turn/i.test(rest);
    const resource = rest.replace(/за\s+ход|\/\s*ход|per\s*turn/gi, '').trim() || 'Ресурс';
    return { resource, amount, mode: isPerTurn ? 'perTurn' : 'onActivate' };
  }
  return { resource: clean, amount: 1, mode: 'onActivate' };
}

export function formatAbilityCost(cost?: AbilityResourceCost): string {
  if (!cost || (!cost.resource.trim() && cost.amount === 0)) return '—';
  const modeLabel = cost.mode === 'perTurn' ? ' / ход' : '';
  return `${cost.amount} ${cost.resource.trim()}${modeLabel}`.trim();
}

export function sanitizeAbilityEntry(raw: unknown, idx = 0): AbilityEntry | null {
  if (typeof raw === 'string') {
    const name = raw.trim();
    if (!name) return null;
    return {
      id: `ab_legacy_${idx}_${makeId('a')}`,
      name,
      kind: 'technique',
      effectSummary: 'Перенесено из текстового списка способностей.',
    };
  }
  if (!isRecord(raw) || typeof raw.name !== 'string' || !raw.name.trim()) return null;
  const name = raw.name.trim();
  const category = typeof raw.category === 'string' ? raw.category : undefined;
  const school =
    typeof raw.school === 'string' && raw.school.trim()
      ? raw.school.trim()
      : category && category.trim()
        ? category.trim()
        : undefined;

  let resourceCost: AbilityResourceCost | undefined;
  if (isRecord(raw.resourceCost) && typeof raw.resourceCost.resource === 'string') {
    resourceCost = {
      resource: raw.resourceCost.resource.trim() || 'Ресурс',
      amount:
        typeof raw.resourceCost.amount === 'number' && Number.isFinite(raw.resourceCost.amount)
          ? Math.max(0, raw.resourceCost.amount)
          : 1,
      mode: raw.resourceCost.mode === 'perTurn' ? 'perTurn' : 'onActivate',
    };
  } else if (typeof raw.cost === 'string') {
    resourceCost = parseCostString(raw.cost);
  }

  let activation: AbilityActivation | undefined;
  if (isRecord(raw.activation)) {
    const act: AbilityActivation = {};
    if (typeof raw.activation.trigger === 'string' && raw.activation.trigger.trim()) {
      act.trigger = raw.activation.trigger.trim();
    }
    if (typeof raw.activation.range === 'string' && raw.activation.range.trim()) {
      act.range = raw.activation.range.trim();
    }
    if (typeof raw.activation.cooldown === 'string' && raw.activation.cooldown.trim()) {
      act.cooldown = raw.activation.cooldown.trim();
    }
    if (typeof raw.activation.checkStat === 'string' && raw.activation.checkStat.trim()) {
      act.checkStat = raw.activation.checkStat.trim();
    }
    if (Object.keys(act).length > 0) activation = act;
  } else {
    const act: AbilityActivation = {};
    if (typeof raw.checkStat === 'string' && raw.checkStat.trim()) {
      act.checkStat = raw.checkStat.trim();
    }
    if (typeof raw.cooldownType === 'string' && raw.cooldownType !== 'none') {
      act.cooldown =
        raw.cooldownType === 'turns' && typeof raw.cooldownTurns === 'number'
          ? `${raw.cooldownTurns} ход.`
          : raw.cooldownType;
    }
    if (Object.keys(act).length > 0) activation = act;
  }

  const effectSummary =
    typeof raw.effectSummary === 'string' && raw.effectSummary.trim()
      ? raw.effectSummary.trim()
      : typeof raw.judgeEffect === 'string' && raw.judgeEffect.trim()
        ? raw.judgeEffect.trim()
        : typeof raw.description === 'string' && raw.description.trim()
          ? raw.description.trim()
          : 'Эффект способности не задан.';

  const entry: AbilityEntry = {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `ab_${idx}_${makeId('a')}`,
    name,
    kind: normalizeAbilityKind(raw.kind ?? raw.techniqueType, category),
    tier: typeof raw.tier === 'string' && raw.tier.trim() ? raw.tier.trim() : undefined,
    school,
    resourceCost,
    activation,
    effectSummary,
    drawbacks:
      typeof raw.drawbacks === 'string' && raw.drawbacks.trim()
        ? raw.drawbacks.trim()
        : undefined,
    isSecret: raw.isSecret === true,
    cooldownRemaining:
      typeof raw.cooldownRemaining === 'number' && Number.isFinite(raw.cooldownRemaining)
        ? Math.max(0, Math.round(raw.cooldownRemaining))
        : undefined,
  };
  return entry;
}

export function sanitizeAbilityList(raw: unknown): AbilityEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: AbilityEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = sanitizeAbilityEntry(raw[i], i);
    if (!entry) continue;
    const key = entry.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

export function techniqueToAbilityEntry(tech: WorldTechniqueDef, idx = 0): AbilityEntry {
  return (
    sanitizeAbilityEntry(tech, idx) ?? {
      id: tech.id || `ab_${idx}`,
      name: tech.name,
      kind: normalizeAbilityKind(tech.kind, tech.category),
      school: tech.school ?? tech.category,
      effectSummary: tech.effectSummary ?? tech.description ?? '',
      resourceCost: tech.resourceCost ?? parseCostString(tech.cost),
      activation: tech.activation,
      drawbacks: tech.drawbacks,
      tier: tech.tier,
      isSecret: tech.isSecret,
      cooldownRemaining: tech.cooldownRemaining,
    }
  );
}

export function abilityEntryToTechnique(entry: AbilityEntry): WorldTechniqueDef {
  const cost = formatAbilityCost(entry.resourceCost);
  return {
    id: entry.id,
    name: entry.name,
    category: entry.school || ABILITY_KIND_LABELS[entry.kind],
    cost,
    description: entry.effectSummary,
    judgeEffect: entry.effectSummary,
    checkStat: entry.activation?.checkStat,
    techniqueType: entry.kind === 'passive' ? 'passive' : 'attack',
    cooldownRemaining: entry.cooldownRemaining,
    kind: entry.kind,
    tier: entry.tier,
    school: entry.school,
    resourceCost: entry.resourceCost,
    activation: entry.activation,
    effectSummary: entry.effectSummary,
    drawbacks: entry.drawbacks,
    isSecret: entry.isSecret,
  };
}

export function createEmptyAbilityEntry(defaultResource = 'Энергия'): AbilityEntry {
  return {
    id: makeId('ab'),
    name: 'Новая способность',
    kind: 'active',
    tier: 'Ранг 1',
    school: '',
    resourceCost: { resource: defaultResource, amount: 1, mode: 'onActivate' },
    activation: { trigger: 'Активное действие', range: 'Ближний бой', cooldown: '—', checkStat: '' },
    effectSummary: '',
    drawbacks: '',
    isSecret: false,
  };
}

export function exportAbilitiesAsJson(entries: AbilityEntry[], slug = 'abilities'): void {
  const safeSlug =
    slug
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'abilities';
  const payload =
    entries.length === 1
      ? {
          kind: 'banshee_ability',
          exportedAt: new Date().toISOString(),
          ability: entries[0],
        }
      : {
          kind: 'banshee_abilities',
          exportedAt: new Date().toISOString(),
          abilities: entries,
        };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = entries.length === 1 ? `ability-${safeSlug}.json` : `abilities-${safeSlug}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importAbilitiesFromJson(
  rawText: string,
): { entries: AbilityEntry[]; error?: string } {
  try {
    const parsed: unknown = JSON.parse(rawText);
    let listCandidate: unknown[] = [];
    if (Array.isArray(parsed)) {
      listCandidate = parsed;
    } else if (isRecord(parsed)) {
      if (Array.isArray(parsed.abilities)) {
        listCandidate = parsed.abilities;
      } else if (isRecord(parsed.ability)) {
        listCandidate = [parsed.ability];
      } else if (typeof parsed.name === 'string') {
        listCandidate = [parsed];
      }
    }
    const entries = sanitizeAbilityList(listCandidate).map((e, idx) => ({
      ...e,
      id: makeId(`ab_imp_${idx}`),
    }));
    if (entries.length === 0) {
      return { entries: [], error: 'JSON не содержит валидных способностей (ожидается поле name).' };
    }
    return { entries };
  } catch {
    return { entries: [], error: 'Ошибка синтаксиса JSON.' };
  }
}

export function buildCharacterBlueprint(
  world: WorldSchema,
  rawBlueprint?: unknown,
): { blueprint: CharacterBlueprint; migrated: boolean; log: string[] } {
  const log: string[] = [];
  let migrated = false;
  const bp = isRecord(rawBlueprint) ? rawBlueprint : null;

  if (!bp) {
    migrated = true;
    log.push('characterBlueprint отсутствовал — собран автоматически из данных мира.');
  }

  const creationSchema =
    bp && isRecord(bp.creationSchema)
      ? sanitizeCreationSchema(bp.creationSchema, world)
      : world.creationSchema
        ? sanitizeCreationSchema(world.creationSchema, world)
        : buildDefaultCreationSchema(world);

  const fromWorldTechs = (world.techniques ?? []).map((t, i) => techniqueToAbilityEntry(t, i));
  const fromBpCatalog =
    bp && Array.isArray(bp.abilityCatalog) ? sanitizeAbilityList(bp.abilityCatalog) : [];
  if (bp && !Array.isArray(bp.abilityCatalog)) {
    migrated = true;
    log.push('abilityCatalog отсутствовал в characterBlueprint — перенесён из techniques.');
  }

  const mergedCatalog: AbilityEntry[] = [];
  const seenIds = new Set<string>();
  for (const item of [...fromBpCatalog, ...fromWorldTechs]) {
    const idKey = item.id.toLowerCase();
    if (seenIds.has(idKey)) continue;
    seenIds.add(idKey);
    mergedCatalog.push(item);
  }

  const fieldVisibility: CharacterFieldVisibility =
    bp && isRecord(bp.fieldVisibility)
      ? {
          visibleFields: Array.isArray(bp.fieldVisibility.visibleFields)
            ? bp.fieldVisibility.visibleFields.filter(
                (f): f is string => typeof f === 'string' && f.trim().length > 0,
              )
            : [...DEFAULT_FIELD_VISIBILITY.visibleFields],
          secretFields: Array.isArray(bp.fieldVisibility.secretFields)
            ? bp.fieldVisibility.secretFields.filter(
                (f): f is string => typeof f === 'string' && f.trim().length > 0,
              )
            : [...DEFAULT_FIELD_VISIBILITY.secretFields],
          respectIsSecret:
            typeof bp.fieldVisibility.respectIsSecret === 'boolean'
              ? bp.fieldVisibility.respectIsSecret
              : true,
        }
      : {
          visibleFields: [...DEFAULT_FIELD_VISIBILITY.visibleFields],
          secretFields: [...DEFAULT_FIELD_VISIBILITY.secretFields],
          respectIsSecret: true,
        };

  const starterSheet: Partial<CharacterProfile> | undefined =
    bp && isRecord(bp.starterSheet)
      ? (bp.starterSheet as Partial<CharacterProfile>)
      : world.characterBlueprint?.starterSheet;

  return {
    blueprint: {
      creationSchema,
      starterSheet,
      abilityCatalog: mergedCatalog,
      fieldVisibility,
    },
    migrated,
    log,
  };
}

export function syncWorldWithBlueprint(world: WorldSchema): WorldSchema {
  const { blueprint } = buildCharacterBlueprint(world, world.characterBlueprint);
  const techniques = blueprint.abilityCatalog.map(abilityEntryToTechnique);
  return {
    ...world,
    creationSchema: blueprint.creationSchema,
    techniques,
    characterBlueprint: blueprint,
  };
}

/**
 * Formats active/equipped abilities of a character compactly for the turn system prompt.
 * Hides entries with isSecret === true unless hideSecret is explicitly false.
 */
export function formatAbilitiesForPrompt(
  character: CharacterProfile,
  options?: { hideSecret?: boolean; maxItems?: number },
): string {
  const hideSecret = options?.hideSecret ?? true;
  const maxItems = options?.maxItems ?? 8;
  const entries = (character.techniques ?? [])
    .map((t, idx) => techniqueToAbilityEntry(t, idx))
    .filter((ab) => !(hideSecret && ab.isSecret))
    .slice(0, maxItems);

  if (entries.length === 0) return '';
  return entries
    .map((ab) => {
      const meta = [ABILITY_KIND_LABELS[ab.kind], ab.tier].filter(Boolean).join(', ');
      const costStr = formatAbilityCost(ab.resourceCost);
      const cdStr =
        ab.cooldownRemaining && ab.cooldownRemaining > 0 ? ` · кд ${ab.cooldownRemaining}` : '';
      const drawbackStr = ab.drawbacks ? ` | побочка: ${ab.drawbacks}` : '';
      return `- ${ab.name} [${meta}] (${costStr}${cdStr}): ${ab.effectSummary}${drawbackStr}`;
    })
    .join('\n');
}

export function applyAbilityUpdatesToCharacters(
  characters: CharacterProfile[],
  updates: AbilityUpdate[],
  options?: { heroId?: string },
): {
  nextCharacters: CharacterProfile[];
  appliedDeltas: string[];
  appliedUpdates: AbilityUpdate[];
} {
  if (updates.length === 0) {
    return { nextCharacters: characters, appliedDeltas: [], appliedUpdates: [] };
  }
  const appliedDeltas: string[] = [];
  const appliedUpdates: AbilityUpdate[] = [];
  let nextCharacters = characters.map((c) => ({
    ...c,
    techniques: c.techniques.map((t) => ({ ...t })),
    resources: c.resources.map((r) => ({ ...r })),
    effects: c.effects.map((e) => ({ ...e })),
  }));

  for (const upd of updates) {
    const targetLower = (upd.targetName ?? '').trim().toLowerCase();
    const charIdx = nextCharacters.findIndex((c) => {
      if (!targetLower || targetLower === 'hero' || targetLower === 'герой' || targetLower === 'player') {
        return options?.heroId ? c.id === options.heroId : c.isPlayer;
      }
      return c.id.toLowerCase() === targetLower || c.name.toLowerCase() === targetLower;
    });
    if (charIdx < 0) continue;

    const char = nextCharacters[charIdx];
    const idLower = (upd.abilityId ?? '').trim().toLowerCase();
    const nameLower = (upd.abilityName ?? '').trim().toLowerCase();
    const techIdx = char.techniques.findIndex(
      (t) =>
        (idLower && t.id.toLowerCase() === idLower) ||
        (nameLower && t.name.toLowerCase() === nameLower),
    );
    if (techIdx < 0) continue;

    const tech = char.techniques[techIdx];
    const changedParts: string[] = [];

    if (typeof upd.resourceSpend === 'number' && Number.isFinite(upd.resourceSpend) && upd.resourceSpend > 0) {
      const targetResName = tech.resourceCost?.resource?.toLowerCase();
      const resIdx = targetResName
        ? char.resources.findIndex(
            (r) => r.name.toLowerCase().includes(targetResName) || r.key.toLowerCase() === targetResName,
          )
        : 0;
      if (resIdx >= 0) {
        const res = char.resources[resIdx];
        const nextVal = Math.max(res.min, res.value - Math.round(upd.resourceSpend));
        char.resources[resIdx] = { ...res, value: nextVal };
        changedParts.push(`${res.name} −${Math.round(upd.resourceSpend)} → ${nextVal}`);
      }
    }

    if (typeof upd.cooldownRemaining === 'number' && Number.isFinite(upd.cooldownRemaining)) {
      const cd = Math.max(0, Math.round(upd.cooldownRemaining));
      tech.cooldownRemaining = cd;
      changedParts.push(`кд=${cd}`);
    }

    if (upd.newTier && upd.newTier.trim()) {
      tech.tier = upd.newTier.trim();
      changedParts.push(`тир→${tech.tier}`);
    }

    if (upd.awakened) {
      tech.tier = tech.tier ? `${tech.tier} (пробужд.)` : 'Пробуждённый';
      changedParts.push('пробуждено');
    }

    if (upd.sideEffect && upd.sideEffect.trim()) {
      const effName = upd.sideEffect.trim();
      char.effects.push({
        id: makeId('eff_ab'),
        name: effName,
        kind: 'debuff',
        duration: '2 хода',
        description: `Побочный эффект способности «${tech.name}»${upd.reason ? `: ${upd.reason}` : ''}.`,
      });
      changedParts.push(`побочка: ${effName}`);
    }

    if (changedParts.length > 0) {
      char.techniques[techIdx] = tech;
      nextCharacters[charIdx] = char;
      appliedDeltas.push(`Способность «${tech.name}» (${char.name}): ${changedParts.join(', ')}`);
      appliedUpdates.push(upd);
    }
  }

  return { nextCharacters, appliedDeltas, appliedUpdates };
}

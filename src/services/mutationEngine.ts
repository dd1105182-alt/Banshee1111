import type {
  AbilityCooldownType,
  AgentInstruction,
  Campaign,
  CampaignModules,
  CharacterProfile,
  CompressionLevel,
  DamageModifier,
  EquipmentSlotKey,
  GmAuditEntry,
  GmControlMode,
  GmLastPacketReport,
  GmMutationSnapshot,
  GmOperation,
  GmOperationType,
  GmPendingBatch,
  InstructionLifecycle,
  InstructionTargetAgent,
  LocationRoom,
  LocationStorage,
  ManualOverrideConflict,
  MoralDilemmaConsequence,
  MoralDilemmaDirectionType,
  MoralDilemmaRecord,
  OffscreenEvent,
  PactPenaltySeverity,
  PactRecord,
  PactStatus,
  PregnancyStatus,
  RejectedGmOperation,
  RumorRecord,
  WorldCalendarEvent,
  WorldSchema,
  WorldTechniqueDef,
  WoundStage,
} from '../types/index.ts';
import { sanitizeWorldRealism } from './worldSwitches.ts';
import { sanitizeRumorReliability } from './rumors.ts';
import { isRawQuestId } from './wounds.ts';
import { normalizeCalendarState } from './npcEvolution.ts';
import {
  sanitizeBodyMeasurements,
  sanitizeBodySensitivity,
  sanitizeIsVirgin,
  sanitizeMaritalStatus,
  sanitizePartnersCount,
} from '../data/fetishCatalog.ts';
import {
  applyAsymmetricTrustDelta,
  buildFullNpcFromSchema,
} from './creationSchema.ts';
import {
  findCodexCharacterMatch,
  instantiateCharacterFromCodex,
  syncCanonNpcOnEncounter,
} from './canonTimeline.ts';

const ALLOWED_OP_TYPES = new Set<GmOperationType>([
  'character.upsert',
  'character.archive',
  'character.ability',
  'character.effect',
  'character.inventory',
  'character.resource',
  'quest.upsert',
  'quest.archive',
  'faction.upsert',
  'calendar.update',
  'calendar.event',
  'memory.upsert',
  'memory.delete',
  'lore.upsert',
  'map.move',
  'map.location',
  'scene.update',
  'module.update',
  'template.upsert',
  'abilityCatalog.upsert',
  'effectCatalog.upsert',
  'offscreen.upsert',
  'pact.upsert',
  'romance.update',
  'rumor.upsert',
  'rumor.delete',
  'dilemma.upsert',
  'dilemma.delete',
]);

const FORBIDDEN_KEYS = new Set<string>([
  'apiSettings',
  'apiKey',
  'api_key',
  'apikey',
  'profiles',
  'baseUrl',
  'useProxy',
  'gmProfileId',
  'allowMockFallback',
  'security',
  'auth',
  'token',
  'secret',
  'password',
  'routes',
  'src/',
  'server.ts',
  'package.json',
  '__proto__',
  'constructor',
  'prototype',
]);

const FORBIDDEN_PATH_TOKENS = [
  'apisettings',
  'apikey',
  'api_key',
  'baseurl',
  'useproxy',
  'gmprofileid',
  'allowmockfallback',
  'security',
  'auth',
  'token',
  'secret',
  'password',
  'routes',
  'src/',
  'server.ts',
  'package.json',
  '__proto__',
  'constructor',
  'prototype',
  '.env',
];

const VALID_EQUIPMENT_SLOTS = new Set<EquipmentSlotKey>([
  'head',
  'trinkets',
  'outer',
  'torso',
  'hands',
  'under',
  'legs',
  'feet',
  'held',
]);

const VALID_COOLDOWN_TYPES = new Set<AbilityCooldownType>(['none', 'combat', 'scene', 'day', 'turns']);
const VALID_INSTRUCTION_AGENTS = new Set<InstructionTargetAgent>(['judge', 'narrator', 'wounds', 'states']);
const VALID_INSTRUCTION_LIFECYCLES = new Set<InstructionLifecycle>([
  'equipped',
  'inventory',
  'effect',
  'until_hit',
  'combat_end',
]);

const MAX_AUDIT_ENTRIES = 80;
const MAX_AUDIT_SNAPSHOTS = 12;

const CRITICAL_OP_TYPES = new Set<GmOperationType>([
  'character.archive',
  'quest.archive',
  'memory.delete',
  'module.update',
]);

export const GM_CONTROL_MODE_LABELS: Record<GmControlMode, string> = {
  auto: 'Авто',
  confirm_critical: 'Подтверждать критичные',
  suggest_only: 'Только предлагать',
};

export const GM_OPERATIONS_PROMPT_SPEC = [
  'Для прямых правок игрового состояния добавь в JSON поле "gmOperations": [...] (также поддерживаются ключи "operations" / "actions").',
  'Допустимые типы операций: character.upsert, character.archive, character.ability, character.effect, character.inventory, character.resource, quest.upsert, quest.archive, faction.upsert, calendar.update, calendar.event, memory.upsert, memory.delete, lore.upsert, map.move, map.location, scene.update, module.update, template.upsert, abilityCatalog.upsert, effectCatalog.upsert, offscreen.upsert, pact.upsert, romance.update, rumor.upsert, rumor.delete.',
  'Формат элемента: {"type": "...", "target": "имя или id", "summary": "краткое описание", "payload": {...}}.',
  'Примеры:',
  '- Инвентарь (по id или name; поддерживает action: add|update|remove|equip|unequip и quantity/delta): {"type":"character.inventory","target":"hero","summary":"-1 Зелье","payload":{"action":"remove","id":"item_1","name":"Зелье лечения","quantity":1}}.',
  '- Персонаж (race/species, title, stats, skills, resources, notes, bio): {"type":"character.upsert","target":"hero","summary":"Раса и HP","payload":{"race":"Эльф","stats":{"strength":5},"resources":{"hp":8},"notes":"Новая заметка"}}.',
  '- Квест/журнал/NPC/локация: quest.upsert, memory.upsert, character.upsert (новый NPC), map.location.',
  'ЗАПРЕЩЕНО изменять API-ключи (BYOK), профили провайдеров, настройки прокси/безопасности, маршруты и код приложения (src/, server.ts, package.json) — такие операции отклоняются.',
].join('\n');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function hasForbiddenPath(value: string): string | null {
  const lower = value.toLowerCase();
  for (const token of FORBIDDEN_PATH_TOKENS) {
    if (lower.includes(token)) {
      return token;
    }
  }
  return null;
}

function hasForbiddenKey(value: unknown, depth = 0): string | null {
  if (depth > 6 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = hasForbiddenKey(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k) || FORBIDDEN_KEYS.has(k.toLowerCase())) {
      return k;
    }
    const nested = hasForbiddenKey(v, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function sanitizeDamageModifiers(value: unknown): DamageModifier[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: DamageModifier[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const damageType = typeof entry.damageType === 'string' ? entry.damageType.trim() : '';
    const mode = entry.mode === 'shift' || entry.mode === 'multiplier' ? entry.mode : null;
    const val = typeof entry.value === 'number' && Number.isFinite(entry.value) ? entry.value : null;
    if (!damageType || !mode || val === null) continue;
    result.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : makeId('dmod'),
      damageType,
      mode,
      value: val,
    });
  }
  return result;
}

function sanitizeInstructions(value: unknown, fallbackSource?: string): AgentInstruction[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: AgentInstruction[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const instruction = typeof entry.instruction === 'string' ? entry.instruction.trim() : '';
    const targetAgent =
      typeof entry.targetAgent === 'string' && VALID_INSTRUCTION_AGENTS.has(entry.targetAgent as InstructionTargetAgent)
        ? (entry.targetAgent as InstructionTargetAgent)
        : 'narrator';
    const lifecycle =
      typeof entry.lifecycle === 'string' && VALID_INSTRUCTION_LIFECYCLES.has(entry.lifecycle as InstructionLifecycle)
        ? (entry.lifecycle as InstructionLifecycle)
        : 'effect';
    if (!instruction) continue;
    result.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : makeId('inst'),
      targetAgent,
      instruction,
      lifecycle,
      remainingUses:
        typeof entry.remainingUses === 'number' && Number.isFinite(entry.remainingUses)
          ? Math.max(0, Math.round(entry.remainingUses))
          : undefined,
      sourceName:
        typeof entry.sourceName === 'string' && entry.sourceName.trim()
          ? entry.sourceName.trim()
          : fallbackSource,
    });
  }
  return result;
}

function sanitizeRooms(value: unknown): LocationRoom[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: LocationRoom[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name) continue;
    result.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : makeId('room'),
      name,
      description: typeof entry.description === 'string' ? entry.description : '',
    });
  }
  return result;
}

function sanitizeStorages(value: unknown): LocationStorage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: LocationStorage[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name) continue;
    result.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : makeId('stor'),
      name,
      description: typeof entry.description === 'string' ? entry.description : '',
      contents: typeof entry.contents === 'string' ? entry.contents : '',
      upkeepResource: typeof entry.upkeepResource === 'string' ? entry.upkeepResource : undefined,
      upkeepCost:
        typeof entry.upkeepCost === 'number' && Number.isFinite(entry.upkeepCost)
          ? Math.max(0, entry.upkeepCost)
          : undefined,
    });
  }
  return result;
}

function buildOperationPath(op: GmOperation): string {
  const target = op.target || 'game';
  switch (op.type) {
    case 'character.upsert':
    case 'character.archive':
      return `characters.${target}`;
    case 'character.ability':
      return `characters.${target}.techniques`;
    case 'character.effect':
      return `characters.${target}.effects`;
    case 'character.inventory':
      return `characters.${target}.inventory`;
    case 'character.resource':
      return `characters.${target}.resources`;
    case 'quest.upsert':
    case 'quest.archive':
      return `quests.${target}`;
    case 'faction.upsert':
      return `factions.${target}`;
    case 'calendar.update':
      return 'calendar';
    case 'calendar.event':
      return `calendarEvents.${target}`;
    case 'memory.upsert':
    case 'memory.delete':
      return `memories.${target}`;
    case 'lore.upsert':
      return `lore.${target}`;
    case 'map.move':
      return `characters.${target}.locationId`;
    case 'map.location':
      return `locations.${target}`;
    case 'scene.update':
      return typeof op.payload.weather === 'string' ? 'scene.weather' : 'scene';
    case 'module.update':
      return `modules.${target}`;
    case 'template.upsert':
      return `characterTemplates.${target}`;
    case 'abilityCatalog.upsert':
      return `abilityCatalog.${target}`;
    case 'effectCatalog.upsert':
      return `effectCatalog.${target}`;
    case 'offscreen.upsert':
      return `offscreenEvents.${target}`;
    case 'pact.upsert':
      return `pacts.${target}`;
    case 'romance.update':
      return 'romancePreferences';
    case 'rumor.upsert':
    case 'rumor.delete':
      return `rumors.${target}`;
    case 'dilemma.upsert':
    case 'dilemma.delete':
      return `dilemmas.${target}`;
  }
}

function trimAuditSnapshots(entries: GmAuditEntry[]): GmAuditEntry[] {
  let kept = 0;
  return entries.slice(0, MAX_AUDIT_ENTRIES).map((entry) => {
    if (!entry.snapshotJson) return entry;
    if (kept < MAX_AUDIT_SNAPSHOTS) {
      kept += 1;
      return entry;
    }
    const { snapshotJson: _drop, ...rest } = entry;
    void _drop;
    return rest;
  });
}

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return true;
  if (
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('vbscript:') ||
    trimmed.startsWith('data:text/')
  ) {
    return false;
  }
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  );
}

function toWound(val: unknown): WoundStage | undefined {
  if (val === 'healthy' || val === 'scratch' || val === 'wound' || val === 'severe') {
    return val;
  }
  return undefined;
}

function toCompression(val: unknown): CompressionLevel | undefined {
  if (val === 'none' || val === 'gentle' || val === 'dense' || val === 'hard') {
    return val;
  }
  return undefined;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value).slice(0, 260);
  } catch {
    return '[не удалось сериализовать]';
  }
}

function buildSnapshotPayload(campaign: Campaign): string {
  const slice = {
    currentLocationId: campaign.currentLocationId,
    calendar: campaign.calendar,
    calendarEvents: campaign.calendarEvents ?? [],
    sceneAtmosphere: campaign.sceneAtmosphere,
    backdropUrl: campaign.backdropUrl,
    characters: campaign.characters,
    quests: campaign.quests,
    factions: campaign.factions,
    offscreenEvents: campaign.offscreenEvents ?? [],
    memories: campaign.memories,
    lore: campaign.lore,
    locations: campaign.locations,
    modules: campaign.modules,
    characterTemplates: campaign.characterTemplates ?? [],
    abilityCatalog: campaign.abilityCatalog ?? [],
    effectCatalog: campaign.effectCatalog ?? [],
    romancePreferences: campaign.romancePreferences,
    rumors: campaign.rumors ?? [],
    dilemmas: campaign.dilemmas ?? [],
    manualOverrides: campaign.manualOverrides ?? {},
    manualOverrideConflicts: campaign.manualOverrideConflicts ?? [],
    pacts: campaign.pacts ?? [],
    pactViolations: campaign.pactViolations ?? [],
  };
  return JSON.stringify(slice);
}

function restoreSnapshotSlice(campaign: Campaign, stateJson: string): Campaign | null {
  try {
    const parsed = JSON.parse(stateJson) as Partial<Campaign>;
    return {
      ...campaign,
      currentLocationId: parsed.currentLocationId ?? campaign.currentLocationId,
      calendar: parsed.calendar ?? campaign.calendar,
      calendarEvents: parsed.calendarEvents ?? campaign.calendarEvents,
      sceneAtmosphere: parsed.sceneAtmosphere ?? campaign.sceneAtmosphere,
      backdropUrl: parsed.backdropUrl ?? campaign.backdropUrl,
      characters: parsed.characters ?? campaign.characters,
      quests: parsed.quests ?? campaign.quests,
      factions: parsed.factions ?? campaign.factions,
      offscreenEvents: parsed.offscreenEvents ?? campaign.offscreenEvents,
      memories: parsed.memories ?? campaign.memories,
      lore: parsed.lore ?? campaign.lore,
      locations: parsed.locations ?? campaign.locations,
      modules: parsed.modules ?? campaign.modules,
      characterTemplates: parsed.characterTemplates ?? campaign.characterTemplates,
      abilityCatalog: parsed.abilityCatalog ?? campaign.abilityCatalog,
      effectCatalog: parsed.effectCatalog ?? campaign.effectCatalog,
      romancePreferences: parsed.romancePreferences ?? campaign.romancePreferences,
      rumors: parsed.rumors ?? campaign.rumors,
      dilemmas: parsed.dilemmas ?? campaign.dilemmas,
      manualOverrides: parsed.manualOverrides ?? campaign.manualOverrides,
      manualOverrideConflicts: parsed.manualOverrideConflicts ?? campaign.manualOverrideConflicts,
      pacts: parsed.pacts ?? campaign.pacts,
      pactViolations: parsed.pactViolations ?? campaign.pactViolations,
    };
  } catch {
    return null;
  }
}

export function validateGmOperations(rawPacket: unknown): {
  valid: GmOperation[];
  rejected: RejectedGmOperation[];
  rawPacketText: string;
} {
  const rawPacketText = (() => {
    try {
      return JSON.stringify(rawPacket, null, 2);
    } catch {
      return String(rawPacket);
    }
  })();

  if (!Array.isArray(rawPacket)) {
    return {
      valid: [],
      rejected: rawPacket === undefined
        ? []
        : [
            {
              id: makeId('rej'),
              rawType: typeof rawPacket,
              reason: 'Ожидался массив операций gmOperations.',
              rawJson: rawPacketText.slice(0, 240),
            },
          ],
      rawPacketText,
    };
  }

  const valid: GmOperation[] = [];
  const rejected: RejectedGmOperation[] = [];

  for (const item of rawPacket) {
    if (!isRecord(item)) {
      rejected.push({
        id: makeId('rej'),
        rawType: typeof item,
        reason: 'Операция должна быть JSON-объектом.',
        rawJson: safeStringify(item),
      });
      continue;
    }

    const forbidden = hasForbiddenKey(item);
    if (forbidden) {
      rejected.push({
        id: makeId('rej'),
        rawType: typeof item.type === 'string' ? item.type : 'unknown',
        reason: `Запрещённое поле безопасности/BYOK: «${forbidden}».`,
        rawJson: safeStringify(item),
      });
      continue;
    }

    const rawType = typeof item.type === 'string' ? item.type.trim() : '';
    if (!ALLOWED_OP_TYPES.has(rawType as GmOperationType)) {
      rejected.push({
        id: makeId('rej'),
        rawType: rawType || 'empty',
        reason: `Неподдерживаемый тип операции «${rawType || 'пусто'}».`,
        rawJson: safeStringify(item),
      });
      continue;
    }

    const payload = isRecord(item.payload) ? item.payload : {};
    const target = typeof item.target === 'string' && item.target.trim() ? item.target.trim() : 'game';

    const forbiddenTarget = hasForbiddenPath(target);
    const forbiddenPayloadPath =
      typeof payload.path === 'string' ? hasForbiddenPath(payload.path) : null;
    const forbiddenPath = forbiddenTarget ?? forbiddenPayloadPath;
    if (forbiddenPath) {
      rejected.push({
        id: makeId('rej'),
        rawType,
        reason: `Запрещённый путь безопасности/BYOK/кода: «${forbiddenPath}».`,
        rawJson: safeStringify(item),
      });
      continue;
    }

    const summary =
      typeof item.summary === 'string' && item.summary.trim()
        ? item.summary.trim().slice(0, 140)
        : `Операция ${rawType} (${target})`;

    // Additional URL safety check on backdrop/portrait mutations
    if (
      (rawType === 'scene.update' && typeof payload.backdropUrl === 'string' && !isSafeImageUrl(payload.backdropUrl)) ||
      (rawType === 'character.upsert' && typeof payload.portraitUrl === 'string' && !isSafeImageUrl(payload.portraitUrl))
    ) {
      rejected.push({
        id: makeId('rej'),
        rawType,
        reason: 'Небезопасный URL изображения (разрешены http/https, относительные пути и data:image).',
        rawJson: safeStringify(item),
      });
      continue;
    }

    const opType = rawType as GmOperationType;
    valid.push({
      id: makeId('op'),
      type: opType,
      target,
      summary,
      critical: CRITICAL_OP_TYPES.has(opType),
      payload,
    });
  }

  if (valid.length >= 4) {
    for (const op of valid) {
      op.critical = true;
    }
  }

  return { valid, rejected, rawPacketText };
}

function findCharacter(characters: CharacterProfile[], target: string): CharacterProfile | undefined {
  const lower = target.toLowerCase();
  if (lower === 'hero' || lower === 'player' || lower === 'герой') {
    return characters.find((c) => c.isPlayer);
  }
  return characters.find((c) => c.id === target || c.name.toLowerCase() === lower);
}

function applySingleOperation(
  campaign: Campaign,
  op: GmOperation,
  world?: WorldSchema,
): { next: Campaign; before: string; after: string } {
  const p = op.payload;
  const now = new Date().toISOString();

  switch (op.type) {
    case 'character.upsert': {
      const existing = findCharacter(campaign.characters, op.target);
      if (existing) {
        const nextWound = toWound(p.wound) ?? existing.wound;
        const nextStats = isRecord(p.stats)
          ? {
              ...existing.stats,
              ...Object.fromEntries(
                Object.entries(p.stats).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])),
              ),
            }
          : existing.stats;
        const nextSkills = isRecord(p.skills)
          ? {
              ...existing.skills,
              ...Object.fromEntries(
                Object.entries(p.skills).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])),
              ),
            }
          : existing.skills;
        const nextResources = isRecord(p.resources)
          ? existing.resources.map((res) => {
              const incoming =
                (p.resources as Record<string, unknown>)[res.key] ??
                (p.resources as Record<string, unknown>)[res.name];
              if (typeof incoming === 'number' && Number.isFinite(incoming)) {
                return { ...res, value: Math.min(res.max, Math.max(res.min, Math.round(incoming))) };
              }
              return res;
            })
          : existing.resources;
        const updated: CharacterProfile = {
          ...existing,
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : existing.name,
          title: typeof p.title === 'string' ? p.title : existing.title,
          bio: typeof p.bio === 'string' ? p.bio : existing.bio,
          personality: typeof p.personality === 'string' ? p.personality : existing.personality,
          appearance: typeof p.appearance === 'string' ? p.appearance : existing.appearance,
          relationship: typeof p.relationship === 'string' ? p.relationship : existing.relationship,
          notes: typeof p.notes === 'string' ? p.notes : existing.notes,
          wound: nextWound,
          stats: nextStats,
          skills: nextSkills,
          resources: nextResources,
          alive: typeof p.alive === 'boolean' ? p.alive : existing.alive,
          inScene: typeof p.inScene === 'boolean' ? p.inScene : existing.inScene,
          inParty: typeof p.inParty === 'boolean' ? p.inParty : existing.inParty,
          locationId: typeof p.locationId === 'string' ? p.locationId : existing.locationId,
          importance:
            p.importance === 'background' || p.importance === 'secondary' || p.importance === 'key'
              ? p.importance
              : existing.importance,
          gender: typeof p.gender === 'string' ? p.gender : existing.gender,
          birthDate: typeof p.birthDate === 'string' ? p.birthDate : existing.birthDate,
          species:
            typeof p.species === 'string'
              ? p.species
              : typeof p.race === 'string'
                ? p.race
                : existing.species,
          subspecies: typeof p.subspecies === 'string' ? p.subspecies : existing.subspecies,
          count: typeof p.count === 'number' && Number.isFinite(p.count) ? Math.max(1, Math.round(p.count)) : existing.count,
          speechStyle: typeof p.speechStyle === 'string' ? p.speechStyle : existing.speechStyle,
          hiddenGoals: typeof p.hiddenGoals === 'string' ? p.hiddenGoals : existing.hiddenGoals,
          appearanceTags: Array.isArray(p.appearanceTags)
            ? p.appearanceTags.filter((t): t is string => typeof t === 'string')
            : existing.appearanceTags,
          attractiveness:
            typeof p.attractiveness === 'number' && Number.isFinite(p.attractiveness)
              ? Math.min(100, Math.max(0, Math.round(p.attractiveness)))
              : existing.attractiveness,
          opennessStyle:
            typeof p.opennessStyle === 'number' && Number.isFinite(p.opennessStyle)
              ? Math.min(100, Math.max(0, Math.round(p.opennessStyle)))
              : existing.opennessStyle,
          physique: typeof p.physique === 'string' ? p.physique : existing.physique,
          physiqueBonus:
            typeof p.physiqueBonus === 'string' ? p.physiqueBonus : existing.physiqueBonus,
          intimacyPreferences:
            typeof p.intimacyPreferences === 'string'
              ? p.intimacyPreferences
              : existing.intimacyPreferences,
          intimacyBoundaries:
            typeof p.intimacyBoundaries === 'string'
              ? p.intimacyBoundaries
              : existing.intimacyBoundaries,
          pregnancy: isRecord(p.pregnancy)
            ? ({
                isPregnant:
                  typeof p.pregnancy.isPregnant === 'boolean'
                    ? p.pregnancy.isPregnant
                    : existing.pregnancy?.isPregnant ?? false,
                conceptionTurn:
                  typeof p.pregnancy.conceptionTurn === 'number' &&
                  Number.isFinite(p.pregnancy.conceptionTurn)
                    ? Math.round(p.pregnancy.conceptionTurn)
                    : existing.pregnancy?.conceptionTurn,
                conceptionDay:
                  typeof p.pregnancy.conceptionDay === 'number' &&
                  Number.isFinite(p.pregnancy.conceptionDay)
                    ? Math.max(1, Math.round(p.pregnancy.conceptionDay))
                    : existing.pregnancy?.conceptionDay,
                dueDay:
                  typeof p.pregnancy.dueDay === 'number' && Number.isFinite(p.pregnancy.dueDay)
                    ? Math.max(1, Math.round(p.pregnancy.dueDay))
                    : existing.pregnancy?.dueDay,
                partnerId:
                  typeof p.pregnancy.partnerId === 'string'
                    ? p.pregnancy.partnerId
                    : existing.pregnancy?.partnerId,
                partnerName:
                  typeof p.pregnancy.partnerName === 'string'
                    ? p.pregnancy.partnerName
                    : existing.pregnancy?.partnerName,
                note:
                  typeof p.pregnancy.note === 'string'
                    ? p.pregnancy.note
                    : existing.pregnancy?.note,
              } satisfies PregnancyStatus)
            : existing.pregnancy,
          maritalStatus:
            p.maritalStatus !== undefined
              ? sanitizeMaritalStatus(p.maritalStatus) ?? existing.maritalStatus
              : existing.maritalStatus,
          libidoLevel: existing.isPlayer
            ? undefined
            : typeof p.libidoLevel === 'number' && Number.isFinite(p.libidoLevel)
              ? Math.min(100, Math.max(0, Math.round(p.libidoLevel)))
              : typeof p.sexDrive === 'number' && Number.isFinite(p.sexDrive)
                ? Math.min(100, Math.max(0, Math.round(p.sexDrive)))
                : existing.libidoLevel,
          fetishes: Array.isArray(p.fetishes)
            ? p.fetishes.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
            : existing.fetishes,
          bodySensitivity:
            p.bodySensitivity !== undefined
              ? sanitizeBodySensitivity(p.bodySensitivity) ?? existing.bodySensitivity
              : existing.bodySensitivity,
          isVirgin:
            p.isVirgin !== undefined
              ? p.isVirgin === null
                ? undefined
                : sanitizeIsVirgin(p.isVirgin) ?? existing.isVirgin
              : existing.isVirgin,
          partnersCount:
            p.partnersCount !== undefined
              ? p.partnersCount === null
                ? undefined
                : sanitizePartnersCount(p.partnersCount) ?? existing.partnersCount
              : existing.partnersCount,
          sexualHistoryNote:
            p.sexualHistoryNote !== undefined
              ? typeof p.sexualHistoryNote === 'string'
                ? p.sexualHistoryNote.trim() || undefined
                : p.sexualHistoryNote === null
                  ? undefined
                  : existing.sexualHistoryNote
              : existing.sexualHistoryNote,
          sexualHistorySecret:
            p.sexualHistorySecret !== undefined
              ? typeof p.sexualHistorySecret === 'boolean'
                ? p.sexualHistorySecret
                : existing.sexualHistorySecret
              : existing.sexualHistorySecret,
          bodyMeasurements:
            p.bodyMeasurements !== undefined
              ? p.bodyMeasurements === null
                ? undefined
                : sanitizeBodyMeasurements(p.bodyMeasurements) ?? existing.bodyMeasurements
              : existing.bodyMeasurements,
          relations: Array.isArray(p.relations)
            ? (() => {
                const prevList = existing.relations ?? [];
                const merged = [...prevList];
                for (const rawRel of p.relations) {
                  if (!isRecord(rawRel) || typeof rawRel.targetId !== 'string') continue;
                  const targetId = rawRel.targetId.trim();
                  if (!targetId) continue;
                  const idx = merged.findIndex((r) => r.targetId === targetId);
                  if (idx >= 0 && merged[idx].locked) {
                    // Protected by manual lock — never auto-overwrite
                    continue;
                  }
                  const prevTrust = idx >= 0 ? (merged[idx].trust ?? 0) : 0;
                  const nextTrust =
                    typeof rawRel.trustDelta === 'number' && Number.isFinite(rawRel.trustDelta)
                      ? applyAsymmetricTrustDelta(prevTrust, rawRel.trustDelta)
                      : typeof rawRel.trust === 'number' && Number.isFinite(rawRel.trust)
                        ? applyAsymmetricTrustDelta(
                            prevTrust,
                            rawRel.trust - prevTrust,
                          )
                        : prevTrust;
                  const facets = Array.isArray(rawRel.facets)
                    ? rawRel.facets
                        .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
                        .slice(0, 3)
                    : idx >= 0
                      ? merged[idx].facets
                      : ['Знаком'];
                  const nextRel = {
                    id: idx >= 0 ? merged[idx].id : (typeof rawRel.id === 'string' ? rawRel.id : makeId('rel')),
                    targetId,
                    facets,
                    note: typeof rawRel.note === 'string' ? rawRel.note : idx >= 0 ? merged[idx].note : undefined,
                    isSecret: typeof rawRel.isSecret === 'boolean' ? rawRel.isSecret : idx >= 0 ? merged[idx].isSecret : undefined,
                    trust: nextTrust,
                    locked: idx >= 0 ? merged[idx].locked : false,
                  };
                  if (idx >= 0) merged[idx] = nextRel;
                  else merged.push(nextRel);
                }
                return merged;
              })()
            : existing.relations,
          schedule: Array.isArray(p.schedule)
            ? (p.schedule as CharacterProfile['schedule'])
            : existing.schedule,
          goals: Array.isArray(p.goals)
            ? (p.goals as CharacterProfile['goals'])
            : existing.goals,
          wounds: Array.isArray(p.wounds)
            ? (p.wounds as CharacterProfile['wounds'])
            : existing.wounds,
          family: Array.isArray(p.family)
            ? (p.family
                .filter(isRecord)
                .filter((entry) => typeof entry.targetId === 'string')
                .map((entry, fIdx) => {
                  const rt = entry.relationType;
                  const relationType =
                    rt === 'parent' || rt === 'spouse' || rt === 'child' || rt === 'sibling'
                      ? rt
                      : 'sibling';
                  return {
                    id: typeof entry.id === 'string' ? entry.id : makeId(`fam_${fIdx}`),
                    targetId: String(entry.targetId),
                    relationType,
                    note: typeof entry.note === 'string' ? entry.note : undefined,
                    autoGenerated: typeof entry.autoGenerated === 'boolean' ? entry.autoGenerated : true,
                  };
                }))
            : existing.family,
        };
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) => (c.id === existing.id ? updated : c)),
          },
          before: `${existing.name}: рана=${existing.wound}, alive=${existing.alive}`,
          after: `${updated.name}: рана=${updated.wound}, alive=${updated.alive}`,
        };
      }

      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : op.target;
      const codexMatch =
        findCodexCharacterMatch(world, op.target) ?? findCodexCharacterMatch(world, name);
      if (codexMatch) {
        const existingCanon = campaign.characters.find(
          (c) =>
            c.codexId === codexMatch.id ||
            c.name.toLowerCase() === codexMatch.name.toLowerCase(),
        );
        const nextDiscovered = Array.from(
          new Set([...(campaign.discoveredCodexIds ?? []), codexMatch.id]),
        );
        if (existingCanon) {
          const synced: CharacterProfile = {
            ...syncCanonNpcOnEncounter(existingCanon, codexMatch),
            inScene: typeof p.inScene === 'boolean' ? p.inScene : true,
            wound: toWound(p.wound) ?? existingCanon.wound,
            locationId:
              typeof p.locationId === 'string' ? p.locationId : existingCanon.locationId,
            relationship:
              typeof p.relationship === 'string' ? p.relationship : existingCanon.relationship,
          };
          return {
            next: {
              ...campaign,
              discoveredCodexIds: nextDiscovered,
              characters: campaign.characters.map((c) => (c.id === existingCanon.id ? synced : c)),
            },
            before: `${existingCanon.name}: в сцене=${existingCanon.inScene}`,
            after: `${synced.name}: возвращён из канона (в сцене=${synced.inScene})`,
          };
        }
        const fromCodex = instantiateCharacterFromCodex(codexMatch, campaign, world);
        const instantiated: CharacterProfile = {
          ...fromCodex,
          inScene: typeof p.inScene === 'boolean' ? p.inScene : true,
          inParty: typeof p.inParty === 'boolean' ? p.inParty : fromCodex.inParty,
          wound: toWound(p.wound) ?? fromCodex.wound,
          locationId:
            typeof p.locationId === 'string' ? p.locationId : fromCodex.locationId,
          relationship:
            typeof p.relationship === 'string' ? p.relationship : fromCodex.relationship,
        };
        return {
          next: {
            ...campaign,
            discoveredCodexIds: nextDiscovered,
            characters: [...campaign.characters, instantiated],
          },
          before: 'отсутствовал в кампании',
          after: `${instantiated.name} (введён из кодекса мира)`,
        };
      }

      const newStats = isRecord(p.stats)
        ? Object.fromEntries(
            Object.entries(p.stats).filter(
              (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]),
            ),
          )
        : {};
      const newSkills = isRecord(p.skills)
        ? Object.fromEntries(
            Object.entries(p.skills).filter(
              (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]),
            ),
          )
        : {};
      const baseNpc = buildFullNpcFromSchema(world, {
        id: makeId('npc'),
        name,
        title: typeof p.title === 'string' ? p.title : 'Персонаж мира',
        inParty: Boolean(p.inParty),
        inScene: p.inScene !== false,
        portraitUrl: typeof p.portraitUrl === 'string' ? p.portraitUrl : '',
        bio: typeof p.bio === 'string' ? p.bio : 'Добавлен Ведущим.',
        personality: typeof p.personality === 'string' ? p.personality : '',
        appearance: typeof p.appearance === 'string' ? p.appearance : '',
        wound: toWound(p.wound) ?? 'healthy',
        stats: newStats,
        skills: newSkills,
        relationship: typeof p.relationship === 'string' ? p.relationship : 'Нейтральный (0)',
        notes: typeof p.notes === 'string' ? p.notes : '',
        locationId: typeof p.locationId === 'string' ? p.locationId : campaign.currentLocationId,
        alive: typeof p.alive === 'boolean' ? p.alive : true,
      }, { locationId: campaign.currentLocationId });
      const newNpc: CharacterProfile = {
        ...baseNpc,
        importance:
          p.importance === 'background' || p.importance === 'secondary' || p.importance === 'key'
            ? p.importance
            : baseNpc.importance,
        gender: typeof p.gender === 'string' ? p.gender : undefined,
        birthDate: typeof p.birthDate === 'string' ? p.birthDate : undefined,
        species:
          typeof p.species === 'string'
            ? p.species
            : typeof p.race === 'string'
              ? p.race
              : undefined,
        subspecies: typeof p.subspecies === 'string' ? p.subspecies : undefined,
        count:
          typeof p.count === 'number' && Number.isFinite(p.count)
            ? Math.max(1, Math.round(p.count))
            : undefined,
        speechStyle: typeof p.speechStyle === 'string' ? p.speechStyle : undefined,
        hiddenGoals: typeof p.hiddenGoals === 'string' ? p.hiddenGoals : undefined,
        appearanceTags: Array.isArray(p.appearanceTags)
          ? p.appearanceTags.filter((t): t is string => typeof t === 'string')
          : undefined,
        attractiveness:
          typeof p.attractiveness === 'number' && Number.isFinite(p.attractiveness)
            ? Math.min(100, Math.max(0, Math.round(p.attractiveness)))
            : baseNpc.attractiveness,
        opennessStyle:
          typeof p.opennessStyle === 'number' && Number.isFinite(p.opennessStyle)
            ? Math.min(100, Math.max(0, Math.round(p.opennessStyle)))
            : baseNpc.opennessStyle,
        physique: typeof p.physique === 'string' ? p.physique : undefined,
        physiqueBonus: typeof p.physiqueBonus === 'string' ? p.physiqueBonus : undefined,
        intimacyPreferences:
          typeof p.intimacyPreferences === 'string' ? p.intimacyPreferences : undefined,
        intimacyBoundaries:
          typeof p.intimacyBoundaries === 'string' ? p.intimacyBoundaries : undefined,
        pregnancy: isRecord(p.pregnancy)
          ? ({
              isPregnant: Boolean(p.pregnancy.isPregnant),
              conceptionTurn:
                typeof p.pregnancy.conceptionTurn === 'number' &&
                Number.isFinite(p.pregnancy.conceptionTurn)
                  ? Math.round(p.pregnancy.conceptionTurn)
                  : undefined,
              conceptionDay:
                typeof p.pregnancy.conceptionDay === 'number' &&
                Number.isFinite(p.pregnancy.conceptionDay)
                  ? Math.max(1, Math.round(p.pregnancy.conceptionDay))
                  : undefined,
              dueDay:
                typeof p.pregnancy.dueDay === 'number' && Number.isFinite(p.pregnancy.dueDay)
                  ? Math.max(1, Math.round(p.pregnancy.dueDay))
                  : undefined,
              partnerId: typeof p.pregnancy.partnerId === 'string' ? p.pregnancy.partnerId : undefined,
              partnerName:
                typeof p.pregnancy.partnerName === 'string' ? p.pregnancy.partnerName : undefined,
              note: typeof p.pregnancy.note === 'string' ? p.pregnancy.note : undefined,
            } satisfies PregnancyStatus)
          : undefined,
        maritalStatus: sanitizeMaritalStatus(p.maritalStatus),
        libidoLevel:
          typeof p.libidoLevel === 'number' && Number.isFinite(p.libidoLevel)
            ? Math.min(100, Math.max(0, Math.round(p.libidoLevel)))
            : undefined,
        fetishes: Array.isArray(p.fetishes)
          ? p.fetishes.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
          : undefined,
        bodySensitivity: sanitizeBodySensitivity(p.bodySensitivity) ?? baseNpc.bodySensitivity,
        isVirgin: sanitizeIsVirgin(p.isVirgin),
        partnersCount: sanitizePartnersCount(p.partnersCount),
        sexualHistoryNote:
          typeof p.sexualHistoryNote === 'string' && p.sexualHistoryNote.trim()
            ? p.sexualHistoryNote.trim()
            : undefined,
        sexualHistorySecret:
          typeof p.sexualHistorySecret === 'boolean'
            ? p.sexualHistorySecret
            : baseNpc.sexualHistorySecret,
        bodyMeasurements: sanitizeBodyMeasurements(p.bodyMeasurements) ?? baseNpc.bodyMeasurements,
        relations: Array.isArray(p.relations)
          ? (p.relations as CharacterProfile['relations'])
          : baseNpc.relations,
        family: Array.isArray(p.family)
          ? (p.family
              .filter(isRecord)
              .filter((entry) => typeof entry.targetId === 'string')
              .map((entry, fIdx) => {
                const rt = entry.relationType;
                const relationType =
                  rt === 'parent' || rt === 'spouse' || rt === 'child' || rt === 'sibling'
                    ? rt
                    : 'sibling';
                return {
                  id: typeof entry.id === 'string' ? entry.id : makeId(`fam_${fIdx}`),
                  targetId: String(entry.targetId),
                  relationType,
                  note: typeof entry.note === 'string' ? entry.note : undefined,
                  autoGenerated: typeof entry.autoGenerated === 'boolean' ? entry.autoGenerated : true,
                };
              }))
          : undefined,
        schedule: Array.isArray(p.schedule)
          ? (p.schedule as CharacterProfile['schedule'])
          : undefined,
        goals: Array.isArray(p.goals) ? (p.goals as CharacterProfile['goals']) : undefined,
        wounds: Array.isArray(p.wounds) ? (p.wounds as CharacterProfile['wounds']) : undefined,
      };
      return {
        next: { ...campaign, characters: [...campaign.characters, newNpc] },
        before: 'отсутствовал',
        after: `создан NPC «${newNpc.name}»`,
      };
    }

    case 'character.archive': {
      const existing = findCharacter(campaign.characters, op.target);
      if (!existing) {
        return { next: campaign, before: 'не найден', after: 'без изменений' };
      }
      return {
        next: {
          ...campaign,
          characters: campaign.characters.map((c) =>
            c.id === existing.id ? { ...c, alive: false, inScene: false } : c,
          ),
        },
        before: `${existing.name}: в игре`,
        after: `${existing.name}: снят с доски`,
      };
    }

    case 'character.resource': {
      const existing = findCharacter(campaign.characters, op.target) ?? campaign.characters.find((c) => c.isPlayer);
      const resKey = typeof p.key === 'string' ? p.key : '';
      if (!existing || !resKey) {
        return { next: campaign, before: '—', after: 'без изменений' };
      }
      const res = existing.resources.find((r) => r.key === resKey);
      if (!res) {
        return { next: campaign, before: `${resKey}: не найден`, after: 'без изменений' };
      }
      const nextValue =
        typeof p.set === 'number' && Number.isFinite(p.set)
          ? Math.min(Math.max(p.set, res.min), res.max)
          : typeof p.delta === 'number' && Number.isFinite(p.delta)
            ? Math.min(Math.max(res.value + p.delta, res.min), res.max)
            : res.value;
      return {
        next: {
          ...campaign,
          characters: campaign.characters.map((c) =>
            c.id === existing.id
              ? {
                  ...c,
                  resources: c.resources.map((r) => (r.key === resKey ? { ...r, value: nextValue } : r)),
                }
              : c,
          ),
        },
        before: `${res.name}: ${res.value}/${res.max}`,
        after: `${res.name}: ${nextValue}/${res.max}`,
      };
    }

    case 'character.ability': {
      const existing = findCharacter(campaign.characters, op.target) ?? campaign.characters.find((c) => c.isPlayer);
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      if (!existing || !name) {
        return { next: campaign, before: '—', after: 'без изменений' };
      }
      if (p.action === 'remove') {
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === existing.id
                ? { ...c, techniques: c.techniques.filter((t) => t.name.toLowerCase() !== name.toLowerCase()) }
                : c,
            ),
          },
          before: `умение «${name}»`,
          after: 'удалено',
        };
      }
      const existingTech = existing.techniques.find((t) => t.name.toLowerCase() === name.toLowerCase());
      const cooldownType =
        typeof p.cooldownType === 'string' && VALID_COOLDOWN_TYPES.has(p.cooldownType as AbilityCooldownType)
          ? (p.cooldownType as AbilityCooldownType)
          : existingTech?.cooldownType;
      const techDef: WorldTechniqueDef = {
        id: existingTech?.id ?? makeId('tech'),
        name,
        category: typeof p.category === 'string' ? p.category : existingTech?.category ?? 'Навык',
        cost: typeof p.cost === 'string' ? p.cost : existingTech?.cost ?? '1 фокус',
        description: typeof p.description === 'string' ? p.description : existingTech?.description ?? name,
        judgeEffect: typeof p.judgeEffect === 'string' ? p.judgeEffect : existingTech?.judgeEffect,
        narratorNote: typeof p.narratorNote === 'string' ? p.narratorNote : existingTech?.narratorNote,
        shortLine: typeof p.shortLine === 'string' ? p.shortLine : existingTech?.shortLine,
        checkStat: typeof p.checkStat === 'string' ? p.checkStat : existingTech?.checkStat,
        checkSkill: typeof p.checkSkill === 'string' ? p.checkSkill : existingTech?.checkSkill,
        rollBonus: typeof p.rollBonus === 'string' ? p.rollBonus : existingTech?.rollBonus,
        sceneBonus: typeof p.sceneBonus === 'string' ? p.sceneBonus : existingTech?.sceneBonus,
        isCustom: existingTech?.isCustom ?? true,
        cooldownType,
        cooldownTurns:
          typeof p.cooldownTurns === 'number' && Number.isFinite(p.cooldownTurns)
            ? Math.max(0, Math.round(p.cooldownTurns))
            : existingTech?.cooldownTurns,
        cooldownRemaining:
          typeof p.cooldownRemaining === 'number' && Number.isFinite(p.cooldownRemaining)
            ? Math.max(0, Math.round(p.cooldownRemaining))
            : existingTech?.cooldownRemaining,
        instantEffect: typeof p.instantEffect === 'boolean' ? p.instantEffect : existingTech?.instantEffect,
        instantEffectName:
          typeof p.instantEffectName === 'string' ? p.instantEffectName : existingTech?.instantEffectName,
        isAoe: typeof p.isAoe === 'boolean' ? p.isAoe : existingTech?.isAoe,
      };
      return {
        next: {
          ...campaign,
          characters: campaign.characters.map((c) =>
            c.id === existing.id
              ? {
                  ...c,
                  techniques: existingTech
                    ? c.techniques.map((t) => (t.id === existingTech.id ? techDef : t))
                    : [...c.techniques, techDef],
                }
              : c,
          ),
        },
        before: existingTech ? `умение «${existingTech.name}»` : `${existing.techniques.length} умений`,
        after: existingTech ? `обновлено «${name}»` : `добавлено «${name}»`,
      };
    }

    case 'character.effect': {
      const existing = findCharacter(campaign.characters, op.target) ?? campaign.characters.find((c) => c.isPlayer);
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      if (!existing || !name) {
        return { next: campaign, before: '—', after: 'без изменений' };
      }
      if (p.action === 'remove') {
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === existing.id
                ? { ...c, effects: c.effects.filter((e) => e.name.toLowerCase() !== name.toLowerCase()) }
                : c,
            ),
          },
          before: `эффект «${name}»`,
          after: 'снят',
        };
      }
      const existingEff = existing.effects.find((e) => e.name.toLowerCase() === name.toLowerCase());
      const ef = {
        id: existingEff?.id ?? makeId('ef'),
        name,
        kind: (p.kind === 'buff' ? 'buff' : p.kind === 'debuff' ? 'debuff' : existingEff?.kind ?? 'debuff') as
          | 'buff'
          | 'debuff',
        duration: typeof p.duration === 'string' ? p.duration : existingEff?.duration ?? 'До отдыха',
        description: typeof p.description === 'string' ? p.description : existingEff?.description ?? '',
        skillMod: typeof p.skillMod === 'string' ? p.skillMod : existingEff?.skillMod,
        ignoreWoundPenalty:
          p.ignoreWoundPenalty === 'none' || p.ignoreWoundPenalty === 'partial' || p.ignoreWoundPenalty === 'full'
            ? p.ignoreWoundPenalty
            : existingEff?.ignoreWoundPenalty,
        ignoreWoundScope:
          p.ignoreWoundScope === 'roll' || p.ignoreWoundScope === 'scene'
            ? p.ignoreWoundScope
            : existingEff?.ignoreWoundScope,
        instructions: sanitizeInstructions(p.instructions, name) ?? existingEff?.instructions,
      };
      return {
        next: {
          ...campaign,
          characters: campaign.characters.map((c) =>
            c.id === existing.id
              ? {
                  ...c,
                  effects: existingEff
                    ? c.effects.map((e) => (e.id === existingEff.id ? ef : e))
                    : [...c.effects, ef],
                }
              : c,
          ),
        },
        before: existingEff ? `эффект «${existingEff.name}»` : `${existing.effects.length} эффектов`,
        after: existingEff ? `обновлён «${name}»` : `добавлен «${name}»`,
      };
    }

    case 'character.inventory': {
      const existing = findCharacter(campaign.characters, op.target) ?? campaign.characters.find((c) => c.isPlayer);
      if (!existing) {
        return { next: campaign, before: '—', after: 'персонаж не найден' };
      }
      const itemId = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : '';
      const rawName = typeof p.name === 'string' ? p.name.trim() : '';
      const matchesItem = (it: { id: string; name: string }): boolean => {
        if (itemId && it.id === itemId) return true;
        if (rawName && it.name.toLowerCase() === rawName.toLowerCase()) return true;
        return false;
      };
      const existingInv = existing.inventory.find(matchesItem);
      const existingEqEntry = Object.entries(existing.equipment).find(([, eq]) => eq && matchesItem(eq));
      const baseItem = existingInv ?? existingEqEntry?.[1];
      const name = rawName || baseItem?.name || '';
      if (!name) {
        return { next: campaign, before: '—', after: 'без изменений (не указан предмет)' };
      }
      const rawQty =
        typeof p.quantity === 'number' && Number.isFinite(p.quantity) ? Math.round(p.quantity) : undefined;
      const rawDelta =
        typeof p.delta === 'number' && Number.isFinite(p.delta) ? Math.round(p.delta) : undefined;

      if (p.action === 'remove') {
        if (!baseItem) {
          return { next: campaign, before: `«${name}» не найден`, after: 'без изменений' };
        }
        const curQty = Math.max(1, baseItem.quantity ?? 1);
        const removeAmount =
          rawDelta !== undefined && rawDelta < 0
            ? Math.abs(rawDelta)
            : rawQty !== undefined && rawQty > 0
              ? rawQty
              : curQty;
        const remainingQty = curQty - removeAmount;
        if (remainingQty > 0) {
          const decremented = { ...baseItem, quantity: remainingQty };
          return {
            next: {
              ...campaign,
              characters: campaign.characters.map((c) =>
                c.id === existing.id
                  ? {
                      ...c,
                      inventory: existingInv
                        ? c.inventory.map((i) => (i.id === existingInv.id ? decremented : i))
                        : c.inventory,
                      equipment: existingEqEntry
                        ? { ...c.equipment, [existingEqEntry[0]]: decremented }
                        : c.equipment,
                    }
                  : c,
              ),
            },
            before: `«${baseItem.name}» ×${curQty}`,
            after: `×${remainingQty} (-${removeAmount})`,
          };
        }
        const nextEquip = { ...existing.equipment };
        for (const [k, eq] of Object.entries(nextEquip)) {
          if (eq && eq.id === baseItem.id) {
            delete nextEquip[k as EquipmentSlotKey];
          }
        }
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === existing.id
                ? {
                    ...c,
                    equipment: nextEquip,
                    inventory: c.inventory.filter((i) => i.id !== baseItem.id),
                  }
                : c,
            ),
          },
          before: `«${baseItem.name}» ×${curQty}`,
          after: 'удалён',
        };
      }

      if (p.action === 'unequip' || p.equip === false) {
        if (!existingEqEntry) {
          return { next: campaign, before: `«${name}» не надет`, after: 'без изменений' };
        }
        const [slotKey, eqItem] = existingEqEntry;
        const nextEquip = { ...existing.equipment };
        delete nextEquip[slotKey as EquipmentSlotKey];
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === existing.id
                ? {
                    ...c,
                    equipment: nextEquip,
                    inventory: eqItem ? [...c.inventory, eqItem] : c.inventory,
                  }
                : c,
            ),
          },
          before: `надето «${name}» (${slotKey})`,
          after: `снято в инвентарь`,
        };
      }

      const prevQty = baseItem ? Math.max(1, baseItem.quantity ?? 1) : 0;
      const computedQty =
        rawDelta !== undefined
          ? prevQty + rawDelta
          : rawQty !== undefined
            ? rawQty
            : baseItem
              ? prevQty
              : 1;
      if (baseItem && computedQty <= 0) {
        const nextEquip = { ...existing.equipment };
        if (existingEqEntry) delete nextEquip[existingEqEntry[0] as EquipmentSlotKey];
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === existing.id
                ? {
                    ...c,
                    equipment: nextEquip,
                    inventory: c.inventory.filter((i) => i.id !== baseItem.id),
                  }
                : c,
            ),
          },
          before: `«${baseItem.name}» ×${prevQty}`,
          after: 'удалён',
        };
      }

      const slot: EquipmentSlotKey =
        typeof p.slot === 'string' && VALID_EQUIPMENT_SLOTS.has(p.slot as EquipmentSlotKey)
          ? (p.slot as EquipmentSlotKey)
          : baseItem?.slot ?? 'held';
      const nextQty = Math.max(1, computedQty);
      const item = {
        id: baseItem?.id ?? (itemId || makeId('item')),
        name,
        slot,
        quantity: nextQty,
        weight:
          typeof p.weight === 'number' && Number.isFinite(p.weight) && p.weight >= 0
            ? p.weight
            : baseItem?.weight,
        description: typeof p.description === 'string' ? p.description : baseItem?.description ?? 'Получено по сюжету.',
        modifier: typeof p.modifier === 'string' ? p.modifier : baseItem?.modifier,
        damageModifiers: sanitizeDamageModifiers(p.damageModifiers) ?? baseItem?.damageModifiers,
        instructions: sanitizeInstructions(p.instructions, name) ?? baseItem?.instructions,
        isCustom: baseItem?.isCustom ?? true,
      };
      const shouldEquip = p.equip === true || p.action === 'equip';
      if (shouldEquip) {
        const prevInSlot = existing.equipment[slot];
        const nextEquip = { ...existing.equipment, [slot]: item };
        const nextInv = existing.inventory.filter((i) => i.id !== item.id);
        if (prevInSlot && prevInSlot.id !== item.id) {
          nextInv.push(prevInSlot);
        }
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === existing.id ? { ...c, equipment: nextEquip, inventory: nextInv } : c,
            ),
          },
          before: prevInSlot ? `в слоте ${slot}: «${prevInSlot.name}»` : `слот ${slot} пуст`,
          after: `экипировано «${name}» (${slot})`,
        };
      }
      return {
        next: {
          ...campaign,
          characters: campaign.characters.map((c) =>
            c.id === existing.id
              ? {
                  ...c,
                  inventory: existingInv
                    ? c.inventory.map((i) => (i.id === existingInv.id ? item : i))
                    : existingEqEntry
                      ? c.inventory
                      : [...c.inventory, item],
                  equipment: existingEqEntry
                    ? { ...c.equipment, [existingEqEntry[0]]: item }
                    : c.equipment,
                }
              : c,
          ),
        },
        before: baseItem ? `«${baseItem.name}» ×${prevQty}` : `${existing.inventory.length} предм.`,
        after: baseItem ? `обновлён «${name}» ×${nextQty}` : `добавлен «${name}» ×${nextQty}`,
      };
    }

    case 'quest.upsert': {
      const providedTitle =
        typeof p.title === 'string' && p.title.trim() && !isRawQuestId(p.title.trim())
          ? p.title.trim()
          : '';
      const targetIsRawId = isRawQuestId(op.target);
      const existing = campaign.quests.find(
        (q) =>
          q.id === op.target ||
          (providedTitle ? q.title.toLowerCase() === providedTitle.toLowerCase() : false) ||
          (!targetIsRawId && q.title.toLowerCase() === op.target.toLowerCase()),
      );
      const status =
        p.status === 'active' || p.status === 'completed' || p.status === 'failed'
          ? p.status
          : existing?.status ?? 'active';
      if (existing) {
        const nextTitle = providedTitle || existing.title;
        return {
          next: {
            ...campaign,
            quests: campaign.quests.map((q) =>
              q.id === existing.id
                ? {
                    ...q,
                    title: nextTitle,
                    status,
                    progress: typeof p.progress === 'string' ? p.progress : q.progress,
                    description: typeof p.description === 'string' ? p.description : q.description,
                  }
                : q,
            ),
          },
          before: `${existing.title}: ${existing.status}`,
          after: `${nextTitle}: ${status}`,
        };
      }
      const fallbackText =
        (typeof p.progress === 'string' && p.progress.trim()) ||
        (typeof p.description === 'string' && p.description.trim()) ||
        '';
      const newTitle =
        providedTitle ||
        (!targetIsRawId && op.target.trim() ? op.target.trim() : '') ||
        (fallbackText
          ? fallbackText.length > 64
            ? `${fallbackText.slice(0, 61).trim()}…`
            : fallbackText
          : 'Новое задание');
      return {
        next: {
          ...campaign,
          quests: [
            {
              id: makeId('q'),
              title: newTitle,
              status,
              description: typeof p.description === 'string' ? p.description : '',
              progress: typeof p.progress === 'string' ? p.progress : 'Новое задание.',
            },
            ...campaign.quests,
          ],
        },
        before: 'отсутствовало',
        after: `создано задание «${newTitle}»`,
      };
    }

    case 'quest.archive': {
      const existing = campaign.quests.find(
        (q) => q.id === op.target || q.title.toLowerCase() === op.target.toLowerCase(),
      );
      if (!existing) {
        return { next: campaign, before: 'не найдено', after: 'без изменений' };
      }
      const status = p.status === 'failed' ? 'failed' : 'completed';
      return {
        next: {
          ...campaign,
          quests: campaign.quests.map((q) => (q.id === existing.id ? { ...q, status } : q)),
        },
        before: `${existing.title}: ${existing.status}`,
        after: `${existing.title}: ${status}`,
      };
    }

    case 'faction.upsert': {
      const existing = campaign.factions.find(
        (f) => f.id === op.target || f.name.toLowerCase() === op.target.toLowerCase(),
      );
      if (existing) {
        const influence =
          typeof p.influence === 'number' && Number.isFinite(p.influence)
            ? Math.min(Math.max(Math.round(p.influence), 0), 100)
            : existing.influence;
        const attitude =
          typeof p.attitude === 'number' && Number.isFinite(p.attitude)
            ? Math.min(Math.max(Math.round(p.attitude), -100), 100)
            : existing.attitude;
        return {
          next: {
            ...campaign,
            factions: campaign.factions.map((f) =>
              f.id === existing.id
                ? {
                    ...f,
                    influence,
                    attitude,
                    goal: typeof p.goal === 'string' ? p.goal : f.goal,
                    status: typeof p.status === 'string' ? p.status : f.status,
                    locationId: typeof p.locationId === 'string' ? p.locationId : f.locationId,
                  }
                : f,
            ),
          },
          before: `${existing.name}: ${existing.influence}% / ${existing.attitude}`,
          after: `${existing.name}: ${influence}% / ${attitude}`,
        };
      }
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : op.target;
      const nextFac = {
        id: makeId('fac'),
        name,
        summary: typeof p.summary === 'string' ? p.summary : 'Новая сила в мире.',
        attitude: typeof p.attitude === 'number' ? Math.min(Math.max(Math.round(p.attitude), -100), 100) : 0,
        influence: typeof p.influence === 'number' ? Math.min(Math.max(Math.round(p.influence), 0), 100) : 30,
        goal: typeof p.goal === 'string' ? p.goal : '',
        status: typeof p.status === 'string' ? p.status : 'Действует в тени.',
        locationId: typeof p.locationId === 'string' ? p.locationId : campaign.currentLocationId,
      };
      return {
        next: { ...campaign, factions: [...campaign.factions, nextFac] },
        before: 'отсутствовала',
        after: `добавлена фракция «${name}»`,
      };
    }

    case 'calendar.update': {
      const addHours = typeof p.addHours === 'number' && Number.isFinite(p.addHours) ? p.addHours : 0;
      const addDays = typeof p.addDays === 'number' && Number.isFinite(p.addDays) ? p.addDays : 0;
      const addMonths = typeof p.addMonths === 'number' && Number.isFinite(p.addMonths) ? p.addMonths : 0;
      const addYears = typeof p.addYears === 'number' && Number.isFinite(p.addYears) ? p.addYears : 0;
      const baseYear =
        typeof p.year === 'number' && Number.isFinite(p.year) ? p.year : campaign.calendar.year;
      const baseMonth =
        typeof p.monthIndex === 'number' && Number.isFinite(p.monthIndex)
          ? p.monthIndex
          : campaign.calendar.monthIndex;
      const baseDay =
        typeof p.day === 'number' && Number.isFinite(p.day) ? p.day : campaign.calendar.day;
      const baseHour =
        typeof p.hour === 'number' && Number.isFinite(p.hour) ? p.hour : campaign.calendar.hour;
      const nextMinute =
        typeof p.minute === 'number' && Number.isFinite(p.minute)
          ? Math.min(Math.max(Math.round(p.minute), 0), 59)
          : campaign.calendar.minute ?? 0;
      const nextWeather = typeof p.weather === 'string' ? p.weather : campaign.calendar.weather;
      const monthsPerYear = Math.max(1, world?.months.length ?? 12);
      const nextCal = normalizeCalendarState(
        {
          ...campaign.calendar,
          year: baseYear + addYears,
          monthIndex: baseMonth + addMonths,
          day: baseDay + addDays,
          hour: baseHour + addHours,
          minute: nextMinute,
          weather: nextWeather,
          seasonNote: typeof p.seasonNote === 'string' ? p.seasonNote : campaign.calendar.seasonNote,
        },
        monthsPerYear,
        30,
      );
      return {
        next: {
          ...campaign,
          calendar: nextCal,
        },
        before: `День ${campaign.calendar.day}, ${campaign.calendar.year} г., ${campaign.calendar.hour}:${String(campaign.calendar.minute ?? 0).padStart(2, '0')}`,
        after: `День ${nextCal.day}, ${nextCal.year} г., ${nextCal.hour}:${String(nextCal.minute ?? 0).padStart(2, '0')}`,
      };
    }

    case 'calendar.event': {
      const list = campaign.calendarEvents ?? [];
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : op.target;
      const existing = list.find(
        (e) => e.id === op.target || e.title.toLowerCase() === title.toLowerCase(),
      );
      const recurrence: WorldCalendarEvent['recurrence'] =
        p.recurrence === 'once' ||
        p.recurrence === 'none' ||
        p.recurrence === 'daily' ||
        p.recurrence === 'weekly' ||
        p.recurrence === 'monthly' ||
        p.recurrence === 'yearly' ||
        p.recurrence === 'custom'
          ? p.recurrence
          : existing?.recurrence ?? 'once';
      const reminder =
        typeof p.reminder === 'string' && p.reminder.trim()
          ? p.reminder.trim()
          : existing?.reminder;
      const conditions =
        typeof p.conditions === 'string' && p.conditions.trim()
          ? p.conditions.trim()
          : typeof p.checkCondition === 'string' && p.checkCondition.trim()
            ? p.checkCondition.trim()
            : existing?.conditions ?? existing?.checkCondition;
      const playerInvolved =
        typeof p.playerInvolved === 'boolean'
          ? p.playerInvolved
          : typeof p.heroParticipates === 'boolean'
            ? p.heroParticipates
            : existing?.playerInvolved ?? existing?.heroParticipates;
      const ev: WorldCalendarEvent = {
        id: existing?.id ?? makeId('cev'),
        day: typeof p.day === 'number' && Number.isFinite(p.day) ? Math.max(1, p.day) : existing?.day ?? campaign.calendar.day,
        monthIndex:
          typeof p.monthIndex === 'number' && Number.isFinite(p.monthIndex)
            ? Math.max(0, Math.round(p.monthIndex))
            : existing?.monthIndex ?? campaign.calendar.monthIndex,
        year:
          typeof p.year === 'number' && Number.isFinite(p.year)
            ? Math.round(p.year)
            : existing?.year ?? campaign.calendar.year,
        hour:
          typeof p.hour === 'number' && Number.isFinite(p.hour)
            ? Math.min(Math.max(Math.round(p.hour), 0), 23)
            : existing?.hour,
        minute:
          typeof p.minute === 'number' && Number.isFinite(p.minute)
            ? Math.min(Math.max(Math.round(p.minute), 0), 59)
            : existing?.minute,
        title,
        description:
          typeof p.description === 'string'
            ? p.description
            : reminder ?? existing?.description ?? '',
        reminder,
        adaptRule:
          typeof p.adaptRule === 'string' && p.adaptRule.trim()
            ? p.adaptRule.trim()
            : existing?.adaptRule,
        conditions,
        checkCondition: conditions,
        factionName: typeof p.factionName === 'string' ? p.factionName : existing?.factionName,
        status: (p.status === 'done' || p.status === 'archived' || p.status === 'scheduled'
          ? p.status
          : existing?.status ?? 'scheduled') as 'scheduled' | 'done' | 'archived',
        recurrence,
        customPeriodDays:
          typeof p.customPeriodDays === 'number' && Number.isFinite(p.customPeriodDays)
            ? Math.max(1, Math.round(p.customPeriodDays))
            : existing?.customPeriodDays,
        heroParticipates: playerInvolved,
        playerInvolved,
        source: existing?.source ?? (p.source === 'world' || p.source === 'manual' ? p.source : 'ai'),
        canonWeight:
          typeof p.canonWeight === 'number' && Number.isFinite(p.canonWeight)
            ? Math.max(0, Math.min(1, p.canonWeight))
            : existing?.canonWeight ?? 0.9,
        arc: typeof p.arc === 'string' && p.arc.trim() ? p.arc.trim() : existing?.arc,
        spoilerArc:
          typeof p.spoilerArc === 'string' && p.spoilerArc.trim()
            ? p.spoilerArc.trim()
            : existing?.spoilerArc,
        participants: Array.isArray(p.participants)
          ? p.participants.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          : existing?.participants,
      };
      return {
        next: {
          ...campaign,
          calendarEvents: existing ? list.map((e) => (e.id === existing.id ? ev : e)) : [ev, ...list],
        },
        before: existing ? `событие «${existing.title}»` : `${list.length} событий`,
        after: existing ? `обновлено «${title}»` : `добавлено «${title}»`,
      };
    }

    case 'memory.upsert': {
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : op.target;
      const content = typeof p.content === 'string' && p.content.trim() ? p.content.trim() : '';
      if (!content) {
        return { next: campaign, before: '—', after: 'пустая карточка отклонена' };
      }
      const existing = campaign.memories.find(
        (m) => m.id === op.target || m.title.toLowerCase() === title.toLowerCase(),
      );
      if (existing) {
        return {
          next: {
            ...campaign,
            memories: campaign.memories.map((m) =>
              m.id === existing.id
                ? {
                    ...m,
                    content,
                    pinned: typeof p.pinned === 'boolean' ? p.pinned : m.pinned,
                    updatedAt: now,
                  }
                : m,
            ),
          },
          before: existing.content.slice(0, 60),
          after: content.slice(0, 60),
        };
      }
      return {
        next: {
          ...campaign,
          memories: [
            {
              id: makeId('mem'),
              title,
              content,
              compression: campaign.modules.compressionLevel,
              importance: (typeof p.importance === 'number' && p.importance >= 1 && p.importance <= 5
                ? Math.round(p.importance)
                : 4) as 1 | 2 | 3 | 4 | 5,
              turnRange: `Ход ${campaign.turnCount}`,
              tags: ['ведущий'],
              pinned: Boolean(p.pinned),
              updatedAt: now,
            },
            ...campaign.memories,
          ],
        },
        before: 'отсутствовала',
        after: `новая память «${title}»`,
      };
    }

    case 'memory.delete': {
      const targetMem = campaign.memories.find(
        (m) => m.id === op.target || m.title.toLowerCase() === op.target.toLowerCase(),
      );
      if (!targetMem) {
        return { next: campaign, before: 'не найдена', after: 'без изменений' };
      }
      return {
        next: {
          ...campaign,
          memories: campaign.memories.filter((m) => m.id !== targetMem.id),
        },
        before: targetMem.title,
        after: 'удалена',
      };
    }

    case 'lore.upsert': {
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : op.target;
      const existing = campaign.lore.find(
        (l) => l.id === op.target || l.title.toLowerCase() === title.toLowerCase(),
      );
      if (existing) {
        return {
          next: {
            ...campaign,
            lore: campaign.lore.map((l) =>
              l.id === existing.id
                ? {
                    ...l,
                    content: typeof p.content === 'string' ? p.content : l.content,
                    known: typeof p.known === 'boolean' ? p.known : l.known,
                  }
                : l,
            ),
          },
          before: `${existing.title}: known=${existing.known}`,
          after: `${existing.title}: known=${typeof p.known === 'boolean' ? p.known : existing.known}`,
        };
      }
      const content = typeof p.content === 'string' ? p.content : '';
      return {
        next: {
          ...campaign,
          lore: [
            ...campaign.lore,
            {
              id: makeId('lore'),
              title,
              category: typeof p.category === 'string' ? p.category : 'Сведения',
              content,
              known: p.known !== false,
            },
          ],
        },
        before: 'отсутствовала',
        after: `добавлен лор «${title}»`,
      };
    }

    case 'map.move': {
      const locationId = typeof p.locationId === 'string' ? p.locationId : '';
      const targetLoc = campaign.locations.find(
        (l) => l.id === locationId || l.name.toLowerCase() === locationId.toLowerCase(),
      );
      if (!targetLoc) {
        return { next: campaign, before: 'локация не найдена', after: 'без изменений' };
      }
      const char = findCharacter(campaign.characters, op.target);
      if (char?.isPlayer || op.target === 'hero') {
        return {
          next: {
            ...campaign,
            currentLocationId: targetLoc.id,
            sceneAtmosphere: targetLoc.atmosphere,
            locations: campaign.locations.map((l) => (l.id === targetLoc.id ? { ...l, discovered: true } : l)),
            characters: campaign.characters.map((c) =>
              c.isPlayer ? { ...c, locationId: targetLoc.id } : c,
            ),
          },
          before: campaign.currentLocationId,
          after: targetLoc.name,
        };
      }
      if (char) {
        return {
          next: {
            ...campaign,
            characters: campaign.characters.map((c) =>
              c.id === char.id
                ? { ...c, locationId: targetLoc.id, inScene: targetLoc.id === campaign.currentLocationId }
                : c,
            ),
          },
          before: char.locationId ?? 'неизвестно',
          after: `${char.name} → ${targetLoc.name}`,
        };
      }
      return { next: campaign, before: '—', after: 'без изменений' };
    }

    case 'map.location': {
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : op.target;
      const existing = campaign.locations.find(
        (l) => l.id === op.target || l.name.toLowerCase() === name.toLowerCase(),
      );
      const nextRooms = sanitizeRooms(p.rooms);
      const nextStorages = sanitizeStorages(p.storages);
      if (existing) {
        return {
          next: {
            ...campaign,
            locations: campaign.locations.map((l) =>
              l.id === existing.id
                ? {
                    ...l,
                    discovered: typeof p.discovered === 'boolean' ? p.discovered : l.discovered,
                    atmosphere: typeof p.atmosphere === 'string' ? p.atmosphere : l.atmosphere,
                    description: typeof p.description === 'string' ? p.description : l.description,
                    ownerId: typeof p.ownerId === 'string' ? p.ownerId : l.ownerId,
                    rooms: nextRooms ?? l.rooms,
                    storages: nextStorages ?? l.storages,
                  }
                : l,
            ),
          },
          before: `${existing.name}: discovered=${existing.discovered}`,
          after: `${existing.name}: обновлено`,
        };
      }
      return {
        next: {
          ...campaign,
          locations: [
            ...campaign.locations,
            {
              id: makeId('loc'),
              name,
              region: typeof p.region === 'string' ? p.region : 'Мир кампании',
              description: typeof p.description === 'string' ? p.description : '',
              atmosphere: typeof p.atmosphere === 'string' ? p.atmosphere : '',
              x: typeof p.x === 'number' ? Math.min(Math.max(p.x, 8), 92) : 50,
              y: typeof p.y === 'number' ? Math.min(Math.max(p.y, 12), 88) : 50,
              discovered: p.discovered !== false,
              connections: campaign.currentLocationId ? [campaign.currentLocationId] : [],
              ownerId: typeof p.ownerId === 'string' ? p.ownerId : undefined,
              rooms: nextRooms,
              storages: nextStorages,
            },
          ],
        },
        before: 'отсутствовала',
        after: `новая локация «${name}»`,
      };
    }

    case 'scene.update': {
      const nextAtmos = typeof p.sceneAtmosphere === 'string' ? p.sceneAtmosphere : campaign.sceneAtmosphere;
      const nextBackdrop =
        typeof p.backdropUrl === 'string' && isSafeImageUrl(p.backdropUrl)
          ? p.backdropUrl
          : campaign.backdropUrl;
      const nextWeather = typeof p.weather === 'string' ? p.weather : campaign.calendar.weather;
      return {
        next: {
          ...campaign,
          sceneAtmosphere: nextAtmos,
          backdropUrl: nextBackdrop,
          calendar: {
            ...campaign.calendar,
            weather: nextWeather,
          },
        },
        before: `${campaign.sceneAtmosphere.slice(0, 40)} / ${campaign.calendar.weather}`,
        after: `${nextAtmos.slice(0, 40)} / ${nextWeather}`,
      };
    }

    case 'module.update': {
      const cur = campaign.modules;
      const nextToggles: CampaignModules['worldRuleToggles'] = { ...cur.worldRuleToggles };
      if (isRecord(p.worldRuleToggles)) {
        const t = p.worldRuleToggles;
        if (typeof t.antiMetagame === 'boolean') nextToggles.antiMetagame = t.antiMetagame;
        if (typeof t.gachaSystem === 'boolean') nextToggles.gachaSystem = t.gachaSystem;
        if (typeof t.hardcoreWounds === 'boolean') nextToggles.hardcoreWounds = t.hardcoreWounds;
        if (typeof t.slowTravel === 'boolean') nextToggles.slowTravel = t.slowTravel;
        if (typeof t.scarceResources === 'boolean') nextToggles.scarceResources = t.scarceResources;
        if (typeof t.dynamicFactions === 'boolean') nextToggles.dynamicFactions = t.dynamicFactions;
        if (typeof t.dynamicReputation === 'boolean') nextToggles.dynamicReputation = t.dynamicReputation;
      }
      const prevAdult = cur.adultContent ?? { enabled: false, frequency: 0 };
      const nextAdult = isRecord(p.adultContent)
        ? {
            enabled:
              typeof p.adultContent.enabled === 'boolean'
                ? p.adultContent.enabled
                : prevAdult.enabled,
            frequency:
              typeof p.adultContent.frequency === 'number' && Number.isFinite(p.adultContent.frequency)
                ? Math.min(Math.max(Math.round(p.adultContent.frequency), 0), 100)
                : prevAdult.frequency,
          }
        : prevAdult;

      const prevLove = cur.loveAtFirstSight ?? {
        enabled: false,
        chance: 20,
        oppositeGenderOnly: true,
        cooldownTurns: 6,
        maxTriggers: 3,
        triggeredCount: 0,
        lastTriggeredTurn: -999,
      };
      const nextLove = isRecord(p.loveAtFirstSight)
        ? {
            enabled:
              typeof p.loveAtFirstSight.enabled === 'boolean'
                ? p.loveAtFirstSight.enabled
                : prevLove.enabled,
            chance:
              typeof p.loveAtFirstSight.chance === 'number' && Number.isFinite(p.loveAtFirstSight.chance)
                ? Math.min(Math.max(Math.round(p.loveAtFirstSight.chance), 0), 100)
                : prevLove.chance,
            oppositeGenderOnly:
              typeof p.loveAtFirstSight.oppositeGenderOnly === 'boolean'
                ? p.loveAtFirstSight.oppositeGenderOnly
                : prevLove.oppositeGenderOnly,
            cooldownTurns:
              typeof p.loveAtFirstSight.cooldownTurns === 'number' && Number.isFinite(p.loveAtFirstSight.cooldownTurns)
                ? Math.min(Math.max(Math.round(p.loveAtFirstSight.cooldownTurns), 0), 100)
                : prevLove.cooldownTurns,
            maxTriggers:
              typeof p.loveAtFirstSight.maxTriggers === 'number' && Number.isFinite(p.loveAtFirstSight.maxTriggers)
                ? Math.min(Math.max(Math.round(p.loveAtFirstSight.maxTriggers), 0), 50)
                : prevLove.maxTriggers,
            triggeredCount:
              typeof p.loveAtFirstSight.triggeredCount === 'number' && Number.isFinite(p.loveAtFirstSight.triggeredCount)
                ? Math.max(0, Math.round(p.loveAtFirstSight.triggeredCount))
                : prevLove.triggeredCount,
            lastTriggeredTurn:
              typeof p.loveAtFirstSight.lastTriggeredTurn === 'number' && Number.isFinite(p.loveAtFirstSight.lastTriggeredTurn)
                ? Math.round(p.loveAtFirstSight.lastTriggeredTurn)
                : prevLove.lastTriggeredTurn,
          }
        : prevLove;

      const nextWorldRevolves =
        typeof p.worldRevolvesAroundYou === 'boolean'
          ? p.worldRevolvesAroundYou
          : cur.worldRevolvesAroundYou ?? false;

      const diffRaw = p.difficulty;
      const requestedDiff: CampaignModules['difficulty'] =
        diffRaw === 'no_rules' ||
        diffRaw === 'easy' ||
        diffRaw === 'medium' ||
        diffRaw === 'hard' ||
        diffRaw === 'nightmare'
          ? diffRaw
          : cur.difficulty ?? 'medium';
      // Iron Man cannot be turned ON after campaign start; disabling it locks it out permanently.
      const nextIronMan =
        cur.ironMan && p.ironMan === false ? false : Boolean(cur.ironMan);
      const nextIronManLockedOut =
        Boolean(cur.ironManLockedOut) || (Boolean(cur.ironMan) && p.ironMan === false);

      const nextModules: CampaignModules = {
        difficulty: nextIronMan ? 'nightmare' : requestedDiff,
        ironMan: nextIronMan,
        ironManLockedOut: nextIronManLockedOut,
        lifestyleEnabled:
          typeof p.lifestyleEnabled === 'boolean'
            ? p.lifestyleEnabled
            : cur.lifestyleEnabled ?? false,
        familyTreeEnabled:
          typeof p.familyTreeEnabled === 'boolean'
            ? p.familyTreeEnabled
            : cur.familyTreeEnabled ?? false,
        relayEnabled: typeof p.relayEnabled === 'boolean' ? p.relayEnabled : cur.relayEnabled,
        mercyEnabled: typeof p.mercyEnabled === 'boolean' ? p.mercyEnabled : cur.mercyEnabled,
        mercyChance:
          typeof p.mercyChance === 'number' && Number.isFinite(p.mercyChance)
            ? Math.min(Math.max(Math.round(p.mercyChance), 5), 90)
            : cur.mercyChance,
        mercyUsedCount:
          typeof p.mercyUsedCount === 'number' && Number.isFinite(p.mercyUsedCount)
            ? Math.max(0, Math.round(p.mercyUsedCount))
            : cur.mercyUsedCount ?? 0,
        gachaSetupPending:
          typeof p.gachaSetupPending === 'boolean'
            ? p.gachaSetupPending
            : cur.gachaSetupPending ?? false,
        compressionLevel: toCompression(p.compressionLevel) ?? cur.compressionLevel,
        worldRuleToggles: nextToggles,
        customPromptNote:
          typeof p.customPromptNote === 'string' ? p.customPromptNote : cur.customPromptNote,
        adultContent: nextAdult,
        loveAtFirstSight: nextLove,
        worldRevolvesAroundYou: nextWorldRevolves,
        realismSettings: isRecord(p.realismSettings)
          ? sanitizeWorldRealism({
              ...sanitizeWorldRealism(cur.realismSettings),
              ...p.realismSettings,
            })
          : cur.realismSettings,
      };
      return {
        next: { ...campaign, modules: nextModules },
        before: `Сложность=${cur.difficulty ?? 'medium'}, IronMan=${cur.ironMan ? 'вкл' : 'выкл'}, Пощада=${cur.mercyEnabled ? `${cur.mercyChance}%` : 'выкл'}, Быт=${cur.lifestyleEnabled ? 'вкл' : 'выкл'}, Семья=${cur.familyTreeEnabled ? 'вкл' : 'выкл'}`,
        after: `Сложность=${nextModules.difficulty}, IronMan=${nextIronMan ? 'вкл' : 'выкл'}, Пощада=${nextModules.mercyEnabled ? `${nextModules.mercyChance}%` : 'выкл'}, Быт=${nextModules.lifestyleEnabled ? 'вкл' : 'выкл'}, Семья=${nextModules.familyTreeEnabled ? 'вкл' : 'выкл'}`,
      };
    }

    case 'template.upsert': {
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : op.target;
      const list = campaign.characterTemplates ?? [];
      const existing = list.find((t) => t.id === op.target || t.name.toLowerCase() === name.toLowerCase());
      const tpl = {
        id: existing?.id ?? makeId('tpl'),
        name,
        title: typeof p.title === 'string' ? p.title : existing?.title ?? 'Шаблон NPC',
        species: typeof p.species === 'string' ? p.species : existing?.species,
        bio: typeof p.bio === 'string' ? p.bio : existing?.bio,
        personality: typeof p.personality === 'string' ? p.personality : existing?.personality,
        stats: isRecord(p.stats)
          ? Object.fromEntries(
              Object.entries(p.stats).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])),
            )
          : existing?.stats,
        skills: isRecord(p.skills)
          ? Object.fromEntries(
              Object.entries(p.skills).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])),
            )
          : existing?.skills,
      };
      return {
        next: {
          ...campaign,
          characterTemplates: existing
            ? list.map((t) => (t.id === existing.id ? tpl : t))
            : [...list, tpl],
        },
        before: existing ? `шаблон «${existing.name}»` : 'отсутствовал',
        after: `шаблон «${tpl.name}»`,
      };
    }

    case 'effectCatalog.upsert': {
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : op.target;
      const list = campaign.effectCatalog ?? [];
      const existing = list.find((e) => e.id === op.target || e.name.toLowerCase() === name.toLowerCase());
      const item = {
        id: existing?.id ?? makeId('cat_eff'),
        name,
        kind: (p.kind === 'buff' ? 'buff' : 'debuff') as 'buff' | 'debuff',
        duration: typeof p.duration === 'string' ? p.duration : existing?.duration ?? '1 сцена',
        description: typeof p.description === 'string' ? p.description : existing?.description ?? '',
        skillMod: typeof p.skillMod === 'string' ? p.skillMod : existing?.skillMod,
        ignoreWoundPenalty:
          p.ignoreWoundPenalty === 'none' || p.ignoreWoundPenalty === 'partial' || p.ignoreWoundPenalty === 'full'
            ? p.ignoreWoundPenalty
            : existing?.ignoreWoundPenalty,
        ignoreWoundScope:
          p.ignoreWoundScope === 'roll' || p.ignoreWoundScope === 'scene'
            ? p.ignoreWoundScope
            : existing?.ignoreWoundScope,
      };
      return {
        next: {
          ...campaign,
          effectCatalog: existing
            ? list.map((e) => (e.id === existing.id ? item : e))
            : [...list, item],
        },
        before: existing ? `эффект каталога «${existing.name}»` : 'отсутствовал',
        after: `эффект каталога «${item.name}»`,
      };
    }

    case 'abilityCatalog.upsert': {
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : op.target;
      const list = campaign.abilityCatalog ?? [];
      if (p.action === 'remove') {
        return {
          next: {
            ...campaign,
            abilityCatalog: list.filter(
              (a) => a.id !== op.target && a.name.toLowerCase() !== name.toLowerCase(),
            ),
          },
          before: `умение каталога «${name}»`,
          after: 'удалено',
        };
      }
      const existing = list.find((a) => a.id === op.target || a.name.toLowerCase() === name.toLowerCase());
      const cooldownType =
        typeof p.cooldownType === 'string' && VALID_COOLDOWN_TYPES.has(p.cooldownType as AbilityCooldownType)
          ? (p.cooldownType as AbilityCooldownType)
          : existing?.cooldownType;
      const item: WorldTechniqueDef = {
        id: existing?.id ?? makeId('cat_ab'),
        name,
        category: typeof p.category === 'string' ? p.category : existing?.category ?? 'Навык',
        cost: typeof p.cost === 'string' ? p.cost : existing?.cost ?? '1 фокус',
        description: typeof p.description === 'string' ? p.description : existing?.description ?? name,
        judgeEffect: typeof p.judgeEffect === 'string' ? p.judgeEffect : existing?.judgeEffect,
        narratorNote: typeof p.narratorNote === 'string' ? p.narratorNote : existing?.narratorNote,
        shortLine: typeof p.shortLine === 'string' ? p.shortLine : existing?.shortLine,
        checkStat: typeof p.checkStat === 'string' ? p.checkStat : existing?.checkStat,
        checkSkill: typeof p.checkSkill === 'string' ? p.checkSkill : existing?.checkSkill,
        rollBonus: typeof p.rollBonus === 'string' ? p.rollBonus : existing?.rollBonus,
        sceneBonus: typeof p.sceneBonus === 'string' ? p.sceneBonus : existing?.sceneBonus,
        isCustom: true,
        cooldownType,
        cooldownTurns:
          typeof p.cooldownTurns === 'number' && Number.isFinite(p.cooldownTurns)
            ? Math.max(0, Math.round(p.cooldownTurns))
            : existing?.cooldownTurns,
        cooldownRemaining:
          typeof p.cooldownRemaining === 'number' && Number.isFinite(p.cooldownRemaining)
            ? Math.max(0, Math.round(p.cooldownRemaining))
            : existing?.cooldownRemaining,
        instantEffect: typeof p.instantEffect === 'boolean' ? p.instantEffect : existing?.instantEffect,
        instantEffectName:
          typeof p.instantEffectName === 'string' ? p.instantEffectName : existing?.instantEffectName,
        isAoe: typeof p.isAoe === 'boolean' ? p.isAoe : existing?.isAoe,
      };
      return {
        next: {
          ...campaign,
          abilityCatalog: existing
            ? list.map((a) => (a.id === existing.id ? item : a))
            : [...list, item],
        },
        before: existing ? `умение каталога «${existing.name}»` : 'отсутствовало',
        after: `умение каталога «${item.name}»`,
      };
    }

    case 'offscreen.upsert': {
      const list = campaign.offscreenEvents ?? [];
      const factionName =
        typeof p.factionName === 'string' && p.factionName.trim() ? p.factionName.trim() : op.target;
      if (p.action === 'remove') {
        return {
          next: {
            ...campaign,
            offscreenEvents: list.filter((e) => e.id !== op.target),
          },
          before: `событие за кадром «${op.target}»`,
          after: 'удалено',
        };
      }
      const existing = list.find((e) => e.id === op.target);
      const ev: OffscreenEvent = {
        id: existing?.id ?? makeId('off'),
        turnNumber:
          typeof p.turnNumber === 'number' && Number.isFinite(p.turnNumber)
            ? Math.max(0, Math.round(p.turnNumber))
            : existing?.turnNumber ?? campaign.turnCount,
        factionName,
        summary: typeof p.summary === 'string' ? p.summary : existing?.summary ?? op.summary,
        impact: typeof p.impact === 'string' ? p.impact : existing?.impact ?? 'Обновлён расклад сил.',
      };
      return {
        next: {
          ...campaign,
          offscreenEvents: existing ? list.map((e) => (e.id === existing.id ? ev : e)) : [ev, ...list],
        },
        before: existing ? `за кадром: ${existing.factionName}` : `${list.length} событий за кадром`,
        after: `за кадром: ${ev.factionName}`,
      };
    }

    case 'pact.upsert': {
      const list = campaign.pacts ?? [];
      const existing = list.find(
        (item) =>
          item.id === op.target ||
          (typeof p.title === 'string' && item.title.toLowerCase() === p.title.trim().toLowerCase()),
      );
      if (p.action === 'remove') {
        if (!existing) return { next: campaign, before: 'не найден', after: 'без изменений' };
        return {
          next: { ...campaign, pacts: list.filter((item) => item.id !== existing.id) },
          before: `пакт «${existing.title}» (${existing.status})`,
          after: 'удалён',
        };
      }
      const validStatuses: PactStatus[] = [
        'draft',
        'evaluating',
        'counteroffer',
        'active',
        'fulfilled',
        'violated',
        'rejected',
      ];
      const nextStatus: PactStatus =
        typeof p.status === 'string' && validStatuses.includes(p.status as PactStatus)
          ? (p.status as PactStatus)
          : existing?.status ?? 'draft';
      const validSeverities: PactPenaltySeverity[] = [
        'death',
        'critical_maim',
        'worse_than_death',
        'ruin',
      ];
      const nextSeverity: PactPenaltySeverity =
        typeof p.penaltySeverity === 'string' &&
        validSeverities.includes(p.penaltySeverity as PactPenaltySeverity)
          ? (p.penaltySeverity as PactPenaltySeverity)
          : existing?.penaltySeverity ?? 'critical_maim';
      const nextPact: PactRecord = {
        id: existing?.id ?? (typeof p.id === 'string' && p.id.trim() ? p.id.trim() : makeId('pact')),
        title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : existing?.title ?? op.target,
        partyType:
          p.partyType === 'self' || p.partyType === 'familiar' || p.partyType === 'npc' || p.partyType === 'entity'
            ? p.partyType
            : existing?.partyType ?? 'entity',
        partyName: typeof p.partyName === 'string' ? p.partyName : existing?.partyName ?? 'Неизвестная сила',
        partyCharacterId:
          typeof p.partyCharacterId === 'string' ? p.partyCharacterId : existing?.partyCharacterId,
        costs: Array.isArray(p.costs) ? (p.costs as PactRecord['costs']) : existing?.costs ?? [],
        rewards: Array.isArray(p.rewards) ? (p.rewards as PactRecord['rewards']) : existing?.rewards ?? [],
        conditions: typeof p.conditions === 'string' ? p.conditions : existing?.conditions ?? '',
        penaltyHidden: typeof p.penaltyHidden === 'boolean' ? p.penaltyHidden : existing?.penaltyHidden ?? false,
        penaltySeverity: nextSeverity,
        penaltyDescription:
          typeof p.penaltyDescription === 'string' ? p.penaltyDescription : existing?.penaltyDescription ?? '',
        status: nextStatus,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        activatedAtTurn:
          typeof p.activatedAtTurn === 'number' && Number.isFinite(p.activatedAtTurn)
            ? p.activatedAtTurn
            : existing?.activatedAtTurn,
        verdict: isRecord(p.verdict)
          ? (p.verdict as unknown as PactRecord['verdict'])
          : existing?.verdict,
        counterOffer: isRecord(p.counterOffer)
          ? (p.counterOffer as unknown as PactRecord['counterOffer'])
          : existing?.counterOffer,
        violationKeywords: Array.isArray(p.violationKeywords)
          ? p.violationKeywords.filter((k): k is string => typeof k === 'string')
          : existing?.violationKeywords,
      };
      return {
        next: {
          ...campaign,
          pacts: existing
            ? list.map((item) => (item.id === existing.id ? nextPact : item))
            : [nextPact, ...list],
        },
        before: existing ? `пакт «${existing.title}»: ${existing.status}` : 'отсутствовал',
        after: `пакт «${nextPact.title}»: ${nextPact.status}`,
      };
    }

    case 'romance.update': {
      const prev = campaign.romancePreferences ?? { level: 'medium' as const };
      const level =
        p.level === 'off' || p.level === 'medium' || p.level === 'on' ? p.level : prev.level;
      const next = {
        level,
        boundaries: typeof p.boundaries === 'string' ? p.boundaries : prev.boundaries,
        tropes: Array.isArray(p.tropes)
          ? p.tropes.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : prev.tropes,
      };
      return {
        next: { ...campaign, romancePreferences: next },
        before: `романтика: ${prev.level}`,
        after: `романтика: ${next.level}`,
      };
    }

    case 'rumor.upsert': {
      const list = campaign.rumors ?? [];
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : op.target;
      const existing = list.find(
        (r) => r.id === op.target || r.title.toLowerCase() === title.toLowerCase(),
      );
      const nextRumor: RumorRecord = {
        id: existing?.id ?? makeId('rum'),
        title,
        content: typeof p.content === 'string' ? p.content : existing?.content ?? '',
        zoneOrFaction:
          typeof p.zoneOrFaction === 'string' && p.zoneOrFaction.trim()
            ? p.zoneOrFaction.trim()
            : existing?.zoneOrFaction ?? 'Общая молва',
        locationId:
          typeof p.locationId === 'string'
            ? p.locationId
            : existing?.locationId ?? campaign.currentLocationId,
        knownLocationIds: Array.isArray(p.knownLocationIds)
          ? p.knownLocationIds.filter((id): id is string => typeof id === 'string')
          : existing?.knownLocationIds ?? [campaign.currentLocationId],
        witnesses: Array.isArray(p.witnesses)
          ? p.witnesses.filter((w): w is string => typeof w === 'string')
          : existing?.witnesses ?? [],
        reliability:
          p.reliability !== undefined
            ? sanitizeRumorReliability(p.reliability)
            : existing?.reliability ?? 'medium',
        isHidden: typeof p.isHidden === 'boolean' ? p.isHidden : existing?.isHidden ?? false,
        sourceTurn:
          typeof p.sourceTurn === 'number' && Number.isFinite(p.sourceTurn)
            ? Math.round(p.sourceTurn)
            : existing?.sourceTurn ?? campaign.turnCount,
        updatedAt: new Date().toISOString(),
      };
      const nextList = existing
        ? list.map((r) => (r.id === existing.id ? nextRumor : r))
        : [nextRumor, ...list];
      const mask = Boolean(campaign.modules.ironMan && nextRumor.isHidden);
      return {
        next: { ...campaign, rumors: nextList },
        before: existing
          ? mask
            ? 'скрытый слух (обновление)'
            : `слух «${existing.title}» (${existing.reliability})`
          : 'отсутствовал',
        after: mask
          ? 'скрытый слух зафиксирован'
          : `слух «${nextRumor.title}» (${nextRumor.reliability})`,
      };
    }

    case 'rumor.delete': {
      const list = campaign.rumors ?? [];
      const existing = list.find(
        (r) => r.id === op.target || r.title.toLowerCase() === op.target.toLowerCase(),
      );
      if (!existing) {
        return { next: campaign, before: 'не найден', after: 'без изменений' };
      }
      const mask = Boolean(campaign.modules.ironMan && existing.isHidden);
      return {
        next: { ...campaign, rumors: list.filter((r) => r.id !== existing.id) },
        before: mask ? 'скрытый слух' : `слух «${existing.title}»`,
        after: 'удалён',
      };
    }

    case 'dilemma.upsert': {
      const list = campaign.dilemmas ?? [];
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : op.target;
      const existing = list.find(
        (d) => d.id === op.target || d.title.toLowerCase() === title.toLowerCase(),
      );
      const validDir = (v: unknown): MoralDilemmaDirectionType | undefined =>
        v === 'self_sacrifice' || v === 'shift_cost' || v === 'refuse' || v === 'risk_bypass'
          ? v
          : undefined;
      const validCat = (v: unknown): MoralDilemmaConsequence['category'] =>
        v === 'freedom' ||
        v === 'status' ||
        v === 'resource' ||
        v === 'relation' ||
        v === 'safety' ||
        v === 'reputation'
          ? v
          : 'other';
      const consequences: MoralDilemmaConsequence[] = Array.isArray(p.consequences)
        ? p.consequences
            .filter(isRecord)
            .map((c, cIdx) => ({
              id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : makeId(`dcons_${cIdx}`),
              label: typeof c.label === 'string' && c.label.trim() ? c.label.trim() : 'Последствие',
              category: validCat(c.category),
              detail: typeof c.detail === 'string' ? c.detail : '',
              active: typeof c.active === 'boolean' ? c.active : true,
              rolledBack: typeof c.rolledBack === 'boolean' ? c.rolledBack : undefined,
            }))
        : existing?.consequences ?? [];
      const nextStatus: MoralDilemmaRecord['status'] =
        p.status === 'open' || p.status === 'resolved' || p.status === 'rolled_back'
          ? p.status
          : existing?.status ?? 'open';
      const nextDilemma: MoralDilemmaRecord = {
        id: existing?.id ?? makeId('dil'),
        title,
        promptSummary:
          typeof p.promptSummary === 'string'
            ? p.promptSummary
            : typeof p.summary === 'string'
              ? p.summary
              : existing?.promptSummary ?? '',
        chosenDirection: validDir(p.chosenDirection) ?? existing?.chosenDirection,
        chosenDirectionLabel:
          typeof p.chosenDirectionLabel === 'string'
            ? p.chosenDirectionLabel
            : existing?.chosenDirectionLabel,
        status: nextStatus,
        turnNumber:
          typeof p.turnNumber === 'number' && Number.isFinite(p.turnNumber)
            ? Math.round(p.turnNumber)
            : existing?.turnNumber ?? campaign.turnCount,
        consequences,
        isHidden: typeof p.isHidden === 'boolean' ? p.isHidden : existing?.isHidden ?? false,
        updatedAt: new Date().toISOString(),
      };
      const nextList = existing
        ? list.map((d) => (d.id === existing.id ? nextDilemma : d))
        : [nextDilemma, ...list];
      // Update lastHardChoiceTurn cooldown marker when a new dilemma is recorded
      const nextModules = !existing && campaign.modules.realismSettings
        ? {
            ...campaign.modules,
            realismSettings: {
              ...sanitizeWorldRealism(campaign.modules.realismSettings),
              lastHardChoiceTurn: nextDilemma.turnNumber,
            },
          }
        : campaign.modules;
      const mask = Boolean(campaign.modules.ironMan && nextDilemma.isHidden);
      return {
        next: { ...campaign, dilemmas: nextList, modules: nextModules },
        before: existing
          ? mask
            ? 'скрытая дилемма'
            : `дилемма «${existing.title}» (${existing.status})`
          : 'отсутствовала',
        after: mask
          ? 'скрытая дилемма зафиксирована'
          : `дилемма «${nextDilemma.title}» (${nextDilemma.status})`,
      };
    }

    case 'dilemma.delete': {
      const list = campaign.dilemmas ?? [];
      const existing = list.find(
        (d) => d.id === op.target || d.title.toLowerCase() === op.target.toLowerCase(),
      );
      if (!existing) {
        return { next: campaign, before: 'не найдена', after: 'без изменений' };
      }
      return {
        next: { ...campaign, dilemmas: list.filter((d) => d.id !== existing.id) },
        before: `дилемма «${existing.title}»`,
        after: 'удалена',
      };
    }
  }
}

const CHAR_LOCK_LABELS: Record<string, string> = {
  libidoLevel: 'Потребность в сексе (NPC)',
  maritalStatus: 'Семейное положение',
  relations: 'Связи / isSecret',
  bodySensitivity: 'Чувствительность тела',
  fetishes: 'Фетиши / вкусы',
  isVirgin: 'Девственность',
  partnersCount: 'Число партнёров',
  sexualHistoryNote: 'Заметка об опыте',
  sexualHistorySecret: 'Скрытность опыта',
  bodyMeasurements: 'Параметры тела',
};

const MODULE_LOCK_LABELS: Record<string, string> = {
  'modules.difficulty': 'Сложность',
  'modules.lifestyleEnabled': 'Быт',
  'modules.relayEnabled': 'Эстафета',
  'modules.mercyEnabled': 'Пощада',
  'modules.realismSettings': 'Настройки реализма 18+',
  'modules.worldRuleToggles.dynamicReputation': 'Динамическая репутация',
  'modules.worldRuleToggles.antiMetagame': 'Анти-метагейминг',
  'modules.worldRuleToggles.dynamicFactions': 'Динамические фракции',
  'modules.worldRuleToggles.gachaSystem': 'Гача',
};

function shortValSummary(val: unknown): string {
  if (val === undefined) return 'не задано';
  if (typeof val === 'boolean') return val ? 'вкл' : 'выкл';
  if (typeof val === 'number' || typeof val === 'string') return String(val).slice(0, 80);
  if (Array.isArray(val)) return `список (${val.length})`;
  return safeStringify(val).slice(0, 100);
}

function splitLockedOperation(
  campaign: Campaign,
  op: GmOperation,
  source: 'turn' | 'gm-chat',
  now: string,
): { allowedOp: GmOperation | null; conflicts: ManualOverrideConflict[] } {
  const conflicts: ManualOverrideConflict[] = [];
  const campLocks = campaign.manualOverrides ?? {};

  if (op.type === 'character.upsert') {
    const existing = findCharacter(campaign.characters, op.target);
    const charLocks = existing?.manualOverrides;
    if (existing && charLocks) {
      const remainingPayload: Record<string, unknown> = { ...op.payload };
      for (const [fieldKey, label] of Object.entries(CHAR_LOCK_LABELS)) {
        const hasIncoming =
          fieldKey === 'libidoLevel'
            ? remainingPayload.libidoLevel !== undefined || remainingPayload.sexDrive !== undefined
            : remainingPayload[fieldKey] !== undefined;
        if (!charLocks[fieldKey] || !hasIncoming) continue;
        const incomingVal =
          fieldKey === 'libidoLevel'
            ? remainingPayload.libidoLevel ?? remainingPayload.sexDrive
            : remainingPayload[fieldKey];
        const currentVal = (existing as unknown as Record<string, unknown>)[fieldKey];
        const proposedOp: GmOperation = {
          id: makeId('op_ov'),
          type: 'character.upsert',
          target: existing.id,
          summary: `${op.summary} (${label})`,
          critical: false,
          payload:
            fieldKey === 'libidoLevel'
              ? { libidoLevel: incomingVal }
              : { [fieldKey]: incomingVal },
        };
        conflicts.push({
          id: makeId('ovc'),
          timestamp: now,
          source,
          turnNumber: campaign.turnCount,
          entityType: 'character',
          entityId: existing.id,
          entityLabel: existing.name,
          fieldKey,
          fieldLabel: label,
          currentValueSummary: shortValSummary(currentVal),
          proposedValueSummary: shortValSummary(incomingVal),
          proposedOperation: proposedOp,
        });
        delete remainingPayload[fieldKey];
        if (fieldKey === 'libidoLevel') delete remainingPayload.sexDrive;
      }
      if (Object.keys(remainingPayload).length === 0) {
        return { allowedOp: null, conflicts };
      }
      return { allowedOp: { ...op, payload: remainingPayload }, conflicts };
    }
  }

  if (op.type === 'module.update') {
    const remainingPayload: Record<string, unknown> = { ...op.payload };
    const topChecks: [string, string, unknown][] = [
      ['difficulty', 'modules.difficulty', campaign.modules.difficulty],
      ['lifestyleEnabled', 'modules.lifestyleEnabled', campaign.modules.lifestyleEnabled],
      ['relayEnabled', 'modules.relayEnabled', campaign.modules.relayEnabled],
      ['mercyEnabled', 'modules.mercyEnabled', campaign.modules.mercyEnabled],
      ['realismSettings', 'modules.realismSettings', campaign.modules.realismSettings],
    ];
    for (const [pKey, lockKey, curVal] of topChecks) {
      if (!campLocks[lockKey] || remainingPayload[pKey] === undefined) continue;
      conflicts.push({
        id: makeId('ovc'),
        timestamp: now,
        source,
        turnNumber: campaign.turnCount,
        entityType: 'campaign',
        entityId: 'modules',
        entityLabel: 'Модули мира',
        fieldKey: lockKey,
        fieldLabel: MODULE_LOCK_LABELS[lockKey] ?? lockKey,
        currentValueSummary: shortValSummary(curVal),
        proposedValueSummary: shortValSummary(remainingPayload[pKey]),
        proposedOperation: {
          id: makeId('op_ov'),
          type: 'module.update',
          target: 'modules',
          summary: `${op.summary} (${MODULE_LOCK_LABELS[lockKey] ?? pKey})`,
          critical: false,
          payload: { [pKey]: remainingPayload[pKey] },
        },
      });
      delete remainingPayload[pKey];
    }
    if (isRecord(remainingPayload.worldRuleToggles)) {
      const nextToggles: Record<string, unknown> = { ...remainingPayload.worldRuleToggles };
      for (const toggleKey of ['dynamicReputation', 'antiMetagame', 'dynamicFactions', 'gachaSystem'] as const) {
        const lockKey = `modules.worldRuleToggles.${toggleKey}`;
        if (!campLocks[lockKey] || nextToggles[toggleKey] === undefined) continue;
        conflicts.push({
          id: makeId('ovc'),
          timestamp: now,
          source,
          turnNumber: campaign.turnCount,
          entityType: 'campaign',
          entityId: 'modules',
          entityLabel: 'Правила мира',
          fieldKey: lockKey,
          fieldLabel: MODULE_LOCK_LABELS[lockKey] ?? lockKey,
          currentValueSummary: shortValSummary(campaign.modules.worldRuleToggles[toggleKey]),
          proposedValueSummary: shortValSummary(nextToggles[toggleKey]),
          proposedOperation: {
            id: makeId('op_ov'),
            type: 'module.update',
            target: 'modules',
            summary: `${op.summary} (${MODULE_LOCK_LABELS[lockKey] ?? toggleKey})`,
            critical: false,
            payload: { worldRuleToggles: { [toggleKey]: nextToggles[toggleKey] } },
          },
        });
        delete nextToggles[toggleKey];
      }
      if (Object.keys(nextToggles).length === 0) {
        delete remainingPayload.worldRuleToggles;
      } else {
        remainingPayload.worldRuleToggles = nextToggles;
      }
    }
    if (Object.keys(remainingPayload).length === 0) {
      return { allowedOp: null, conflicts };
    }
    return { allowedOp: { ...op, payload: remainingPayload }, conflicts };
  }

  if (op.type === 'rumor.upsert' || op.type === 'rumor.delete') {
    const existing = (campaign.rumors ?? []).find(
      (r) => r.id === op.target || r.title.toLowerCase() === op.target.toLowerCase(),
    );
    const lockKey = existing ? `rumors.${existing.id}` : `rumors.${op.target}`;
    if (existing && campLocks[lockKey]) {
      conflicts.push({
        id: makeId('ovc'),
        timestamp: now,
        source,
        turnNumber: campaign.turnCount,
        entityType: 'rumor',
        entityId: existing.id,
        entityLabel: existing.title,
        fieldKey: lockKey,
        fieldLabel: 'Слух / репутация',
        currentValueSummary: `${existing.title} (${existing.reliability})`,
        proposedValueSummary: op.type === 'rumor.delete' ? 'удаление' : op.summary,
        proposedOperation: op,
      });
      return { allowedOp: null, conflicts };
    }
  }

  if (op.type === 'dilemma.upsert' || op.type === 'dilemma.delete') {
    const existing = (campaign.dilemmas ?? []).find(
      (d) => d.id === op.target || d.title.toLowerCase() === op.target.toLowerCase(),
    );
    const lockKey = existing ? `dilemmas.${existing.id}` : `dilemmas.${op.target}`;
    if (existing && campLocks[lockKey]) {
      conflicts.push({
        id: makeId('ovc'),
        timestamp: now,
        source,
        turnNumber: campaign.turnCount,
        entityType: 'dilemma',
        entityId: existing.id,
        entityLabel: existing.title,
        fieldKey: lockKey,
        fieldLabel: 'Моральная дилемма',
        currentValueSummary: `${existing.title} (${existing.status})`,
        proposedValueSummary: op.type === 'dilemma.delete' ? 'удаление' : op.summary,
        proposedOperation: op,
      });
      return { allowedOp: null, conflicts };
    }
  }

  return { allowedOp: op, conflicts };
}

export function applyGmOperations(
  campaign: Campaign,
  operations: GmOperation[],
  source: 'turn' | 'gm-chat',
  options?: { bypassManualOverrides?: boolean; world?: WorldSchema },
): {
  updated: Campaign;
  auditEntries: GmAuditEntry[];
  snapshot: GmMutationSnapshot;
  conflicts: ManualOverrideConflict[];
} {
  const now = new Date().toISOString();
  const agent = source === 'gm-chat' ? 'gm-chat' : 'narrator';
  const snapshot: GmMutationSnapshot = {
    id: makeId('gmsnap'),
    timestamp: now,
    turnNumber: campaign.turnCount,
    source,
    summary: `Пакет из ${operations.length} опер.`,
    stateJson: buildSnapshotPayload(campaign),
  };

  let current = campaign;
  const auditEntries: GmAuditEntry[] = [];
  const newConflicts: ManualOverrideConflict[] = [];

  for (const op of operations) {
    const preOpSnapshot = buildSnapshotPayload(current);
    const split = options?.bypassManualOverrides
      ? { allowedOp: op, conflicts: [] as ManualOverrideConflict[] }
      : splitLockedOperation(current, op, source, now);

    if (split.conflicts.length > 0) {
      newConflicts.push(...split.conflicts);
      for (const c of split.conflicts) {
        auditEntries.push({
          id: makeId('aud'),
          timestamp: now,
          source,
          turnNumber: campaign.turnCount,
          type: op.type,
          target: c.entityLabel,
          summary: `Конфликт с ручной правкой ГМ: ${c.fieldLabel}`,
          before: c.currentValueSummary,
          after: `заблокировано (предложение ИИ: ${c.proposedValueSummary})`,
          status: 'pending',
          path: buildOperationPath(op),
          agent,
          reason: 'Поле защищено замком manualOverride',
        });
      }
    }

    if (!split.allowedOp) continue;
    const effectiveOp = split.allowedOp;
    const result = applySingleOperation(current, effectiveOp, options?.world);
    current = result.next;
    const hasSecretRelationPayload =
      effectiveOp.type === 'character.upsert' &&
      Array.isArray(effectiveOp.payload.relations) &&
      effectiveOp.payload.relations.some((r) => isRecord(r) && r.isSecret === true);
    const isHiddenRumorOp =
      (effectiveOp.type === 'rumor.upsert' || effectiveOp.type === 'rumor.delete') &&
      effectiveOp.payload.isHidden === true;
    const redactForIronMan = Boolean(
      current.modules.ironMan && (hasSecretRelationPayload || isHiddenRumorOp),
    );
    auditEntries.push({
      id: makeId('aud'),
      timestamp: now,
      source,
      turnNumber: campaign.turnCount,
      type: effectiveOp.type,
      target: redactForIronMan ? 'hidden' : effectiveOp.target,
      summary: redactForIronMan ? 'Скрытая запись мира (Iron Man)' : effectiveOp.summary,
      before: redactForIronMan ? 'скрыто' : result.before,
      after: redactForIronMan ? 'скрыто' : result.after,
      status: 'applied',
      path: buildOperationPath(effectiveOp),
      agent,
      reason: redactForIronMan
        ? 'Скрытая операция'
        : typeof effectiveOp.payload.reason === 'string' && effectiveOp.payload.reason.trim()
          ? effectiveOp.payload.reason.trim()
          : effectiveOp.summary,
      snapshotJson: preOpSnapshot,
    });
  }

  const mergedConflicts = [...newConflicts, ...(current.manualOverrideConflicts ?? [])].slice(0, 40);

  return {
    updated: {
      ...current,
      manualOverrideConflicts: mergedConflicts,
      gmLastSnapshot: snapshot,
      gmAuditLog: trimAuditSnapshots([...auditEntries, ...(current.gmAuditLog ?? [])]),
    },
    auditEntries,
    snapshot,
    conflicts: newConflicts,
  };
}

export function resolveManualOverrideConflictKeepMine(
  campaign: Campaign,
  conflictId: string,
): Campaign {
  const conflict = (campaign.manualOverrideConflicts ?? []).find((c) => c.id === conflictId);
  if (!conflict) return campaign;
  return {
    ...campaign,
    manualOverrideConflicts: (campaign.manualOverrideConflicts ?? []).filter((c) => c.id !== conflictId),
    gmAuditLog: trimAuditSnapshots([
      {
        id: makeId('aud'),
        timestamp: new Date().toISOString(),
        source: conflict.source,
        turnNumber: campaign.turnCount,
        type: conflict.proposedOperation.type,
        target: conflict.entityLabel,
        summary: `Оставлена ручная правка ГМ: ${conflict.fieldLabel}`,
        before: conflict.currentValueSummary,
        after: conflict.currentValueSummary,
        status: 'rejected',
        agent: 'manual-gm',
        reason: 'Решение ГМ: Оставить моё',
      },
      ...(campaign.gmAuditLog ?? []),
    ]),
  };
}

export function resolveManualOverrideConflictAcceptAi(
  campaign: Campaign,
  conflictId: string,
): Campaign {
  const conflict = (campaign.manualOverrideConflicts ?? []).find((c) => c.id === conflictId);
  if (!conflict) return campaign;
  const withoutConflict: Campaign = {
    ...campaign,
    manualOverrideConflicts: (campaign.manualOverrideConflicts ?? []).filter((c) => c.id !== conflictId),
  };
  const applied = applyGmOperations(
    withoutConflict,
    [conflict.proposedOperation],
    conflict.source,
    { bypassManualOverrides: true },
  );
  return applied.updated;
}

export function processGmOperationsPacket(
  campaign: Campaign,
  rawPacket: unknown,
  source: 'turn' | 'gm-chat',
  world?: WorldSchema,
): {
  updated: Campaign;
  appliedCount: number;
  pendingCount: number;
  rejectedCount: number;
  notice?: string;
} {
  if (rawPacket === undefined) {
    return { updated: campaign, appliedCount: 0, pendingCount: 0, rejectedCount: 0 };
  }

  const now = new Date().toISOString();
  const agent = source === 'gm-chat' ? 'gm-chat' : 'narrator';
  const mode: GmControlMode = campaign.gmControlMode ?? 'confirm_critical';
  const { valid, rejected, rawPacketText } = validateGmOperations(rawPacket);

  const rejectedAudit: GmAuditEntry[] = rejected.map((r) => ({
    id: makeId('aud'),
    timestamp: now,
    source,
    turnNumber: campaign.turnCount,
    type: 'blocked',
    target: r.rawType,
    summary: 'Отклонено схемой безопасности',
    before: '—',
    after: r.reason,
    status: 'rejected',
    path: `blocked.${r.rawType}`,
    agent,
    reason: r.reason,
  }));

  let toApply: GmOperation[] = [];
  let toQueue: GmOperation[] = [];

  if (mode === 'auto') {
    toApply = valid;
  } else if (mode === 'suggest_only') {
    toQueue = valid;
  } else {
    toApply = valid.filter((op) => !op.critical);
    toQueue = valid.filter((op) => op.critical);
  }

  let nextCampaign: Campaign = campaign;
  let overrideConflictCount = 0;
  let appliedSummaries: string[] = [];
  if (toApply.length > 0) {
    const applied = applyGmOperations(nextCampaign, toApply, source, { world });
    nextCampaign = applied.updated;
    overrideConflictCount = applied.conflicts.length;
    appliedSummaries = applied.auditEntries
      .slice(0, 3)
      .map((entry) => `${entry.summary || entry.type}: ${entry.after}`);
  }

  const pendingAudit: GmAuditEntry[] = toQueue.map((op) => ({
    id: makeId('aud'),
    timestamp: now,
    source,
    turnNumber: campaign.turnCount,
    type: op.type,
    target: op.target,
    summary: op.summary,
    before: 'ожидает решения',
    after: 'требует подтверждения',
    status: 'pending',
    path: buildOperationPath(op),
    agent,
    reason: typeof op.payload.reason === 'string' && op.payload.reason.trim() ? op.payload.reason.trim() : op.summary,
  }));

  const nextBatches: GmPendingBatch[] = [...(nextCampaign.gmPendingBatches ?? [])];
  if (toQueue.length > 0) {
    nextBatches.unshift({
      id: makeId('batch'),
      timestamp: now,
      source,
      turnNumber: campaign.turnCount,
      reason:
        mode === 'suggest_only'
          ? 'Режим «Только предлагать»'
          : 'Критичные или массовые правки Ведущего',
      operations: toQueue,
    });
  }

  const report: GmLastPacketReport = {
    timestamp: now,
    source,
    rawPacket: rawPacketText,
    acceptedCount: toApply.length,
    pendingCount: toQueue.length,
    rejected,
  };

  nextCampaign = {
    ...nextCampaign,
    gmPendingBatches: nextBatches.slice(0, 12),
    gmAuditLog: trimAuditSnapshots([
      ...pendingAudit,
      ...rejectedAudit,
      ...(nextCampaign.gmAuditLog ?? []),
    ]),
    lastGmPacket: report,
  };

  const parts: string[] = [];
  if (toApply.length > 0) {
    const detail = appliedSummaries.length > 0 ? ` (${appliedSummaries.join('; ')})` : '';
    parts.push(`применено правок: ${toApply.length}${detail}`);
  }
  if (overrideConflictCount > 0) parts.push(`конфликт с ручной правкой ГМ: ${overrideConflictCount}`);
  if (toQueue.length > 0) parts.push(`ожидает подтверждения: ${toQueue.length}`);
  if (rejected.length > 0) parts.push(`отклонено: ${rejected.length}`);

  return {
    updated: nextCampaign,
    appliedCount: toApply.length,
    pendingCount: toQueue.length,
    rejectedCount: rejected.length,
    notice: parts.length > 0 ? `Мастер обновил: ${parts.join(' · ')}.` : undefined,
  };
}

export function approvePendingBatch(campaign: Campaign, batchId: string): Campaign {
  const batch = (campaign.gmPendingBatches ?? []).find((b) => b.id === batchId);
  if (!batch) return campaign;
  const remaining = (campaign.gmPendingBatches ?? []).filter((b) => b.id !== batchId);
  const applied = applyGmOperations({ ...campaign, gmPendingBatches: remaining }, batch.operations, batch.source);
  return applied.updated;
}

export function rejectPendingBatch(campaign: Campaign, batchId: string): Campaign {
  const batch = (campaign.gmPendingBatches ?? []).find((b) => b.id === batchId);
  if (!batch) return campaign;
  const now = new Date().toISOString();
  const agent = batch.source === 'gm-chat' ? 'gm-chat' : 'narrator';
  const rejEntries: GmAuditEntry[] = batch.operations.map((op) => ({
    id: makeId('aud'),
    timestamp: now,
    source: batch.source,
    turnNumber: batch.turnNumber,
    type: op.type,
    target: op.target,
    summary: op.summary,
    before: 'предложено Ведущим',
    after: 'отклонено игроком',
    status: 'rejected',
    path: buildOperationPath(op),
    agent,
    reason: 'Отклонено игроком',
  }));
  return {
    ...campaign,
    gmPendingBatches: (campaign.gmPendingBatches ?? []).filter((b) => b.id !== batchId),
    gmAuditLog: trimAuditSnapshots([...rejEntries, ...(campaign.gmAuditLog ?? [])]),
  };
}

export function rollbackLastGmMutation(campaign: Campaign): {
  updated: Campaign;
  ok: boolean;
  message: string;
} {
  const snap = campaign.gmLastSnapshot;
  if (!snap) {
    return { updated: campaign, ok: false, message: 'Нет сохранённого снимка правок Ведущего для отката.' };
  }
  const restored = restoreSnapshotSlice(campaign, snap.stateJson);
  if (!restored) {
    return { updated: campaign, ok: false, message: 'Не удалось восстановить снимок правок.' };
  }
  const updated: Campaign = {
    ...restored,
    gmLastSnapshot: undefined,
    gmAuditLog: trimAuditSnapshots([
      {
        id: makeId('aud'),
        timestamp: new Date().toISOString(),
        source: snap.source,
        turnNumber: snap.turnNumber,
        type: 'module.update' as const,
        target: 'rollback',
        summary: `Откат пакета правок (${snap.summary})`,
        before: 'после правок',
        after: 'восстановлен снимок',
        status: 'rolled_back' as const,
        path: 'rollback.last',
        agent: snap.source === 'gm-chat' ? 'gm-chat' : 'narrator',
        reason: 'Откат последнего пакета Ведущего',
      },
      ...(campaign.gmAuditLog ?? []),
    ]),
  };
  return { updated, ok: true, message: 'Правки Ведущего успешно откачены.' };
}

export function rollbackAuditEntry(
  campaign: Campaign,
  entryId: string,
): {
  updated: Campaign;
  ok: boolean;
  message: string;
} {
  const entry = (campaign.gmAuditLog ?? []).find((e) => e.id === entryId);
  if (!entry) {
    return { updated: campaign, ok: false, message: 'Запись журнала не найдена.' };
  }
  if (!entry.snapshotJson) {
    return { updated: campaign, ok: false, message: 'Для этой записи снимок состояния уже недоступен.' };
  }
  const restored = restoreSnapshotSlice(campaign, entry.snapshotJson);
  if (!restored) {
    return { updated: campaign, ok: false, message: 'Не удалось восстановить снимок выбранной правки.' };
  }
  const updatedLog = (campaign.gmAuditLog ?? []).map((e) => {
    if (e.id !== entry.id) return e;
    const { snapshotJson: _drop, ...rest } = e;
    void _drop;
    return { ...rest, status: 'rolled_back' as const };
  });
  const rollbackRecord: GmAuditEntry = {
    id: makeId('aud'),
    timestamp: new Date().toISOString(),
    source: entry.source,
    turnNumber: entry.turnNumber,
    type: entry.type,
    target: entry.target,
    summary: `Откат правки: ${entry.summary}`,
    before: entry.after,
    after: entry.before,
    status: 'rolled_back',
    path: entry.path,
    agent: entry.agent,
    reason: 'Точечный откат записи из журнала',
  };
  return {
    updated: {
      ...restored,
      gmAuditLog: trimAuditSnapshots([rollbackRecord, ...updatedLog]),
    },
    ok: true,
    message: `Правка «${entry.summary}» успешно откачена.`,
  };
}

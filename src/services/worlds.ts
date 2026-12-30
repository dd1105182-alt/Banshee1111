import {
  EQUIPMENT_SLOTS,
  SCHEMA_VERSION,
  type ApiSettings,
  type CampaignModules,
  type EquipmentItem,
  type EquipmentSlotKey,
  type FactionState,
  type StatusEffect,
  type WorldExportPayload,
  type WorldLocation,
  type WorldQuestTemplate,
  type WorldResourceDef,
  type WorldSchema,
  type WorldSkillDef,
  type WorldStatDef,
  type WorldTechniqueDef,
} from '../types/index.ts';
import { WORLD_IMAGES } from '../data/worlds.ts';
import { sendWithFallback } from './llm/client.ts';
import { safeJsonParse } from './llm/safeJson.ts';
import type { LlmMessage } from './llm/types.ts';
import { DEFAULT_WORLD_REALISM_SETTINGS, sanitizeWorldRealism } from './worldSwitches.ts';
import { buildDefaultCreationSchema, sanitizeCreationSchema } from './creationSchema.ts';
import {
  sanitizeCodexCharacters,
  sanitizeLoreEntries,
  sanitizeStartBookmarks,
  sanitizeTimelineEvents,
} from './canonTimeline.ts';
import { sanitizeCalendarEvents } from './calendarEvents.ts';
import {
  abilityEntryToTechnique,
  buildCharacterBlueprint,
} from './abilitiesAndBlueprint.ts';
import {
  DEFAULT_ART_STYLE,
  DEFAULT_CULTURE,
  DEFAULT_ECONOMY,
  DEFAULT_NEGATIVE_PROMPT,
  DEFAULT_POWER_SYSTEM,
  sanitizeCanonMode,
  sanitizeCulture,
  sanitizeEconomy,
  sanitizePowerSystem,
  sanitizeVows,
  sanitizeWorldExtensions,
} from './worldPresets.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function isSafeBackdropUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  if (!lower) return false;
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/')) {
    return false;
  }
  return (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('/') ||
    lower.startsWith('data:image/')
  );
}

function buildDefaultEquipmentOptions(): Record<EquipmentSlotKey, EquipmentItem[]> {
  return {
    head: [{ id: 'eq_head_1', name: 'Дорожный капюшон', slot: 'head', description: 'Защищает от дождя и чужих взглядов.' }],
    trinkets: [{ id: 'eq_trink_1', name: 'Старый медальон', slot: 'trinkets', description: 'Памятная безделушка.' }],
    outer: [{ id: 'eq_outer_1', name: 'Плотный дорожный плащ', slot: 'outer', description: 'Непромокаемая ткань для дальних переходов.' }],
    torso: [{ id: 'eq_torso_1', name: 'Кожаная куртка', slot: 'torso', description: 'Надёжная и не стесняет движения.', modifier: '+1 защита' }],
    hands: [{ id: 'eq_hands_1', name: 'Кожаные перчатки', slot: 'hands', description: 'Удобно держать оружие и поводья.' }],
    under: [{ id: 'eq_under_1', name: 'Льняная рубаха', slot: 'under', description: 'Простая повседневная одежда.' }],
    legs: [{ id: 'eq_legs_1', name: 'Походные штаны', slot: 'legs', description: 'Прочная ткань с двойным швом.' }],
    feet: [{ id: 'eq_feet_1', name: 'Кожаные сапоги', slot: 'feet', description: 'Для мощёных улиц и лесных троп.' }],
    held: [{ id: 'eq_held_1', name: 'Дорожный клинок', slot: 'held', description: 'Надёжный инструмент самозащиты.' }],
  };
}

export const DEFAULT_WORLD_MODULES: CampaignModules = {
  relayEnabled: true,
  mercyEnabled: true,
  mercyChance: 35,
  compressionLevel: 'gentle',
  worldRuleToggles: {
    antiMetagame: true,
    gachaSystem: false,
    hardcoreWounds: false,
    slowTravel: true,
    scarceResources: false,
    dynamicFactions: true,
    dynamicReputation: true,
  },
  customPromptNote: '',
  adultContent: { enabled: false, frequency: 0 },
  loveAtFirstSight: {
    enabled: false,
    chance: 20,
    oppositeGenderOnly: true,
    cooldownTurns: 6,
    maxTriggers: 3,
    triggeredCount: 0,
    lastTriggeredTurn: -999,
  },
  worldRevolvesAroundYou: false,
  realismSettings: { ...DEFAULT_WORLD_REALISM_SETTINGS },
};

export function createDefaultWorldTemplate(): WorldSchema {
  const startLocId = makeId('loc');
  const resultWorld: WorldSchema = {
    id: makeId('world'),
    title: 'Новый мир',
    subtitle: 'Авторский сеттинг',
    genre: 'Фэнтези',
    tone: 'Атмосферный, серьёзный, с ценой за каждый выбор',
    description: 'Краткое описание мира, его законов, конфликтов и атмосферы.',
    backdropUrl: WORLD_IMAGES.ashmoor,
    accentTone: '#c99d56',
    calendarName: 'Новое летоисчисление',
    months: ['Рассветник', 'Ветрогон', 'Жатвенник', 'Сумеречник', 'Иней'],
    currencyName: 'Монеты',
    startingYear: 1,
    startingDay: 1,
    startingHour: 12,
    startingWeather: 'Переменная облачность, лёгкий ветер',
    defaultLocation: startLocId,
    isCustom: true,
    worldParams: [
      {
        key: 'origin',
        label: 'Происхождение',
        description: 'Откуда родом персонаж и какие связи остались.',
        options: [
          { id: 'local', label: 'Местный житель', summary: 'Хорошо знает обычаи и улочки.' },
          { id: 'outsider', label: 'Чужеземец', summary: 'Смотрит свежим взглядом, но вызывает настороженность.' },
        ],
      },
    ],
    stats: [
      { key: 'strength', name: 'Сила', min: 1, max: 10, defaultValue: 3, description: 'Физическая мощь и выносливость.' },
      { key: 'agility', name: 'Ловкость', min: 1, max: 10, defaultValue: 4, description: 'Реакция, скрытность и точность.' },
      { key: 'mind', name: 'Разум', min: 1, max: 10, defaultValue: 4, description: 'Знания, логика и внимание к деталям.' },
      { key: 'will', name: 'Воля', min: 1, max: 10, defaultValue: 4, description: 'Хладнокровие и стойкость духа.' },
      { key: 'presence', name: 'Влияние', min: 1, max: 10, defaultValue: 3, description: 'Убеждение, торг и харизма.' },
    ],
    statPointsBudget: 5,
    skills: [
      { key: 'combat', name: 'Бой', statKey: 'strength', description: 'Владение оружием и рукопашная схватка.' },
      { key: 'stealth', name: 'Скрытность', statKey: 'agility', description: 'Тихий шаг и незаметность.' },
      { key: 'investigation', name: 'Внимание', statKey: 'mind', description: 'Поиск улик и тайн.' },
      { key: 'persuasion', name: 'Уговор', statKey: 'presence', description: 'Сделки, дипломатия и блеф.' },
    ],
    skillPointsBudget: 6,
    equipmentOptions: buildDefaultEquipmentOptions(),
    resources: [
      { key: 'focus', name: 'Фокус', unit: 'ед.', min: 0, max: 6, initial: 4, description: 'Концентрация и особые приёмы.' },
      { key: 'coins', name: 'Монеты', unit: 'мон.', min: 0, max: 500, initial: 25, description: 'Основная валюта мира.' },
    ],
    techniques: [
      {
        id: makeId('tech'),
        name: 'Точный удар',
        category: 'Бой',
        cost: '1 фокус',
        description: 'Сфокусированная атака в уязвимое место.',
      },
    ],
    startingEffects: [],
    startingQuests: [
      {
        id: makeId('q'),
        title: 'Первый след',
        hook: 'В городе ходят слухи о странном происшествии, связанном с прошлым героя.',
        difficulty: 'Средняя',
      },
    ],
    startingLocations: [
      {
        id: startLocId,
        name: 'Центральная площадь',
        region: 'Стартовый регион',
        description: 'Шумное место встречи торговцев, стражи и путников.',
        atmosphere: 'Голоса, запах дыма и свежие слухи.',
        x: 45,
        y: 50,
        discovered: true,
        connections: [],
        rooms: [{ id: makeId('room'), name: 'Трактирный зал', description: 'Тёплая комната с камином и доской слухов.' }],
        storages: [{ id: makeId('stor'), name: 'Дорожный сундук', description: 'Запертый ящик на постоялом дворе.', contents: 'Запас припасов и чистый пергамент.' }],
      },
    ],
    startingFactions: [
      {
        id: makeId('fac'),
        name: 'Городской совет',
        summary: 'Управляет стражей, налогами и порядком.',
        attitude: 0,
        influence: 60,
        goal: 'Удержать контроль и избежать бунтов.',
        status: 'Наблюдает за приезжими.',
      },
    ],
    defaultModules: {
      ...DEFAULT_WORLD_MODULES,
      worldRuleToggles: { ...DEFAULT_WORLD_MODULES.worldRuleToggles },
      adultContent: { ...DEFAULT_WORLD_MODULES.adultContent! },
      loveAtFirstSight: { ...DEFAULT_WORLD_MODULES.loveAtFirstSight! },
      realismSettings: { ...DEFAULT_WORLD_REALISM_SETTINGS },
    },
    agentRules: '',
    powerSystem: {
      ...DEFAULT_POWER_SYSTEM,
      tiers: DEFAULT_POWER_SYSTEM.tiers.map((t) => ({ ...t })),
    },
    economy: {
      ...DEFAULT_ECONOMY,
      currencies: DEFAULT_ECONOMY.currencies.map((c) => ({ ...c })),
    },
    vows: [],
    worldExtensions: [],
    culture: { ...DEFAULT_CULTURE },
    canonMode: 'free_remix',
    artStyle: DEFAULT_ART_STYLE,
    negativePrompt: DEFAULT_NEGATIVE_PROMPT,
    updatedAt: new Date().toISOString(),
  };
  const baseTemplate = resultWorld;
  return {
    ...baseTemplate,
    creationSchema: buildDefaultCreationSchema(baseTemplate),
  };
}

export function duplicateWorld(world: WorldSchema): WorldSchema {
  const cloned = JSON.parse(JSON.stringify(world)) as WorldSchema;
  return {
    ...cloned,
    id: makeId('world'),
    title: `${world.title} (копия)`,
    isCustom: true,
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeEquipmentOptions(raw: unknown): { options: Record<EquipmentSlotKey, EquipmentItem[]>; migrated: boolean } {
  const defaults = buildDefaultEquipmentOptions();
  if (!isRecord(raw)) {
    return { options: defaults, migrated: true };
  }
  const result = {} as Record<EquipmentSlotKey, EquipmentItem[]>;
  let migrated = false;
  for (const { key } of EQUIPMENT_SLOTS) {
    const arr = raw[key];
    if (Array.isArray(arr) && arr.length > 0) {
      result[key] = arr.filter(isRecord).map((item, idx) => ({
        id: asString(item.id, `${key}_${idx}`),
        name: asString(item.name, 'Предмет'),
        slot: key,
        description: asString(item.description, ''),
        modifier: typeof item.modifier === 'string' ? item.modifier : undefined,
        damageModifiers: Array.isArray(item.damageModifiers)
          ? (item.damageModifiers as EquipmentItem['damageModifiers'])
          : undefined,
        instructions: Array.isArray(item.instructions)
          ? (item.instructions as EquipmentItem['instructions'])
          : undefined,
      }));
    } else {
      result[key] = defaults[key];
      migrated = true;
    }
  }
  return { options: result, migrated };
}

export function migrateWorldSchema(
  raw: unknown,
  idx = 0,
): { world: WorldSchema; migrated: boolean; migrationLog?: string[] } | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title).trim();
  if (!title) return null;

  let migrated = false;
  const defaults = createDefaultWorldTemplate();

  const months = Array.isArray(raw.months)
    ? raw.months.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
    : [];
  if (months.length === 0) migrated = true;

  const stats: WorldStatDef[] = Array.isArray(raw.stats) && raw.stats.length > 0
    ? raw.stats.filter(isRecord).map((s, sIdx) => ({
        key: asString(s.key, `stat_${sIdx}`),
        name: asString(s.name, `Характеристика ${sIdx + 1}`),
        min: asNumber(s.min, 1),
        max: asNumber(s.max, 10),
        defaultValue: asNumber(s.defaultValue, 3),
        description: asString(s.description, ''),
      }))
    : ((migrated = true), defaults.stats);

  const skills: WorldSkillDef[] = Array.isArray(raw.skills) && raw.skills.length > 0
    ? raw.skills.filter(isRecord).map((s, sIdx) => ({
        key: asString(s.key, `skill_${sIdx}`),
        name: asString(s.name, `Навык ${sIdx + 1}`),
        statKey: asString(s.statKey, stats[0]?.key ?? 'strength'),
        description: asString(s.description, ''),
      }))
    : ((migrated = true), defaults.skills);

  const resources: WorldResourceDef[] = Array.isArray(raw.resources) && raw.resources.length > 0
    ? raw.resources.filter(isRecord).map((r, rIdx) => ({
        key: asString(r.key, `res_${rIdx}`),
        name: asString(r.name, `Ресурс ${rIdx + 1}`),
        unit: asString(r.unit, 'ед.'),
        min: asNumber(r.min, 0),
        max: asNumber(r.max, 100),
        initial: asNumber(r.initial, 10),
        description: asString(r.description, ''),
      }))
    : ((migrated = true), defaults.resources);

  const techniques: WorldTechniqueDef[] = Array.isArray(raw.techniques)
    ? raw.techniques.filter(isRecord).map((t, tIdx) => ({
        id: asString(t.id, `tech_${tIdx}`),
        name: asString(t.name, `Умение ${tIdx + 1}`),
        category: asString(t.category, 'Навык'),
        cost: asString(t.cost, '1 фокус'),
        description: asString(t.description, ''),
        judgeEffect: typeof t.judgeEffect === 'string' ? t.judgeEffect : undefined,
        narratorNote: typeof t.narratorNote === 'string' ? t.narratorNote : undefined,
        isAoe: typeof t.isAoe === 'boolean' ? t.isAoe : undefined,
        instantEffect: typeof t.instantEffect === 'boolean' ? t.instantEffect : undefined,
        instantEffectName: typeof t.instantEffectName === 'string' ? t.instantEffectName : undefined,
        cooldownType:
          t.cooldownType === 'none' ||
          t.cooldownType === 'combat' ||
          t.cooldownType === 'scene' ||
          t.cooldownType === 'day' ||
          t.cooldownType === 'turns'
            ? t.cooldownType
            : undefined,
        cooldownTurns: typeof t.cooldownTurns === 'number' ? t.cooldownTurns : undefined,
      }))
    : defaults.techniques;

  const startingQuests: WorldQuestTemplate[] = Array.isArray(raw.startingQuests)
    ? raw.startingQuests.filter(isRecord).map((q, qIdx) => ({
        id: asString(q.id, `q_${qIdx}`),
        title: asString(q.title, `Задание ${qIdx + 1}`),
        hook: asString(q.hook, ''),
        difficulty:
          q.difficulty === 'Низкая' || q.difficulty === 'Средняя' || q.difficulty === 'Высокая'
            ? q.difficulty
            : 'Средняя',
      }))
    : defaults.startingQuests;

  const eq = sanitizeEquipmentOptions(raw.equipmentOptions);
  if (eq.migrated) migrated = true;

  const startingLocations: WorldLocation[] | undefined = Array.isArray(raw.startingLocations)
    ? raw.startingLocations.filter(isRecord).map((l, lIdx) => ({
        id: asString(l.id, `loc_${lIdx}`),
        name: asString(l.name, `Локация ${lIdx + 1}`),
        region: asString(l.region, title),
        description: asString(l.description, ''),
        atmosphere: asString(l.atmosphere, ''),
        x: Math.min(Math.max(asNumber(l.x, 40 + (lIdx % 3) * 18), 8), 92),
        y: Math.min(Math.max(asNumber(l.y, 40 + (lIdx % 2) * 20), 12), 88),
        discovered: l.discovered !== false,
        connections: Array.isArray(l.connections)
          ? l.connections.filter((c): c is string => typeof c === 'string')
          : [],
        rooms: Array.isArray(l.rooms) ? (l.rooms.filter(isRecord) as unknown as WorldLocation['rooms']) : undefined,
        storages: Array.isArray(l.storages)
          ? (l.storages.filter(isRecord) as unknown as WorldLocation['storages'])
          : undefined,
        anomaly: typeof l.anomaly === 'string' && l.anomaly.trim() ? l.anomaly.trim() : undefined,
        dangerLevel:
          l.dangerLevel === 'safe' ||
          l.dangerLevel === 'caution' ||
          l.dangerLevel === 'dangerous' ||
          l.dangerLevel === 'deadly'
            ? l.dangerLevel
            : undefined,
        rumorHint: typeof l.rumorHint === 'string' && l.rumorHint.trim() ? l.rumorHint.trim() : undefined,
      }))
    : undefined;

  const startingFactions: FactionState[] | undefined = Array.isArray(raw.startingFactions)
    ? raw.startingFactions.filter(isRecord).map((f, fIdx) => ({
        id: asString(f.id, `fac_${fIdx}`),
        name: asString(f.name, `Фракция ${fIdx + 1}`),
        summary: asString(f.summary, ''),
        attitude: Math.min(Math.max(Math.round(asNumber(f.attitude, 0)), -100), 100),
        playerReputation:
          typeof f.playerReputation === 'number' && Number.isFinite(f.playerReputation)
            ? Math.min(Math.max(Math.round(f.playerReputation), -100), 100)
            : 0,
        influence: Math.min(Math.max(Math.round(asNumber(f.influence, 40)), 0), 100),
        goal: asString(f.goal, ''),
        status: asString(f.status, 'Активна'),
        internalRift:
          typeof f.internalRift === 'string' && f.internalRift.trim() ? f.internalRift.trim() : undefined,
        outsiderStance:
          typeof f.outsiderStance === 'string' && f.outsiderStance.trim() ? f.outsiderStance.trim() : undefined,
      }))
    : undefined;

  const startingEffects: StatusEffect[] | undefined = Array.isArray(raw.startingEffects)
    ? raw.startingEffects.filter(isRecord).map((e, eIdx) => ({
        id: asString(e.id, `eff_${eIdx}`),
        name: asString(e.name, `Эффект ${eIdx + 1}`),
        kind: e.kind === 'debuff' ? 'debuff' : 'buff',
        duration: asString(e.duration, 'Постоянно'),
        description: asString(e.description, ''),
        skillMod: typeof e.skillMod === 'string' ? e.skillMod : undefined,
        instructions: Array.isArray(e.instructions)
          ? (e.instructions.filter(isRecord) as unknown as StatusEffect['instructions'])
          : undefined,
      }))
    : undefined;

  const rawBackdrop = asString(raw.backdropUrl, WORLD_IMAGES.ashmoor);
  const backdropUrl = isSafeBackdropUrl(rawBackdrop) ? rawBackdrop : WORLD_IMAGES.ashmoor;
  if (rawBackdrop !== backdropUrl) migrated = true;

  const worldParams = Array.isArray(raw.worldParams) && raw.worldParams.length > 0
    ? (raw.worldParams.filter(isRecord) as unknown as WorldSchema['worldParams'])
    : defaults.worldParams;

  const world: WorldSchema = {
    id: asString(raw.id, `world_imp_${idx}_${Date.now()}`),
    title,
    subtitle: asString(raw.subtitle, 'Авторский сеттинг'),
    genre: asString(raw.genre, 'Фэнтези'),
    description: asString(raw.description, ''),
    backdropUrl,
    accentTone: asString(raw.accentTone, '#c99d56'),
    calendarName: asString(raw.calendarName, 'Летоисчисление'),
    months: months.length > 0 ? months : defaults.months,
    worldParams,
    stats,
    statPointsBudget: Math.max(0, asNumber(raw.statPointsBudget, 5)),
    skills,
    skillPointsBudget: Math.max(0, asNumber(raw.skillPointsBudget, 6)),
    equipmentOptions: eq.options,
    resources,
    techniques,
    startingQuests,
    defaultLocation: asString(raw.defaultLocation, startingLocations?.[0]?.id ?? defaults.defaultLocation),
    isCustom: typeof raw.isCustom === 'boolean' ? raw.isCustom : undefined,
    tone: typeof raw.tone === 'string' ? raw.tone : undefined,
    currencyName: typeof raw.currencyName === 'string' ? raw.currencyName : undefined,
    startingYear: typeof raw.startingYear === 'number' ? raw.startingYear : undefined,
    startingDay: typeof raw.startingDay === 'number' ? Math.max(1, Math.round(raw.startingDay)) : undefined,
    startingHour:
      typeof raw.startingHour === 'number'
        ? Math.min(Math.max(Math.round(raw.startingHour), 0), 23)
        : undefined,
    startingMinute:
      typeof raw.startingMinute === 'number'
        ? Math.min(Math.max(Math.round(raw.startingMinute), 0), 59)
        : undefined,
    startingWeather: typeof raw.startingWeather === 'string' ? raw.startingWeather : undefined,
    startingLocations,
    startingFactions,
    startingEffects,
    defaultModules: isRecord(raw.defaultModules)
      ? {
          ...(raw.defaultModules as Partial<CampaignModules>),
          realismSettings: sanitizeWorldRealism(raw.defaultModules.realismSettings),
        }
      : undefined,
    agentRules: typeof raw.agentRules === 'string' ? raw.agentRules : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };

  world.creationSchema = raw.creationSchema
    ? sanitizeCreationSchema(raw.creationSchema, world)
    : buildDefaultCreationSchema(world);
  world.powerSystem = sanitizePowerSystem(raw.powerSystem);
  world.economy = sanitizeEconomy(raw.economy, world.currencyName);
  world.vows = sanitizeVows(raw.vows);
  world.worldExtensions = sanitizeWorldExtensions(raw.worldExtensions);
  world.culture = sanitizeCulture(raw.culture);
  world.canonMode = sanitizeCanonMode(raw.canonMode);
  world.canonNotes = typeof raw.canonNotes === 'string' ? raw.canonNotes : undefined;
  world.artStyle =
    typeof raw.artStyle === 'string' && raw.artStyle.trim()
      ? raw.artStyle.trim()
      : DEFAULT_ART_STYLE;
  world.negativePrompt =
    typeof raw.negativePrompt === 'string' && raw.negativePrompt.trim()
      ? raw.negativePrompt.trim()
      : DEFAULT_NEGATIVE_PROMPT;
  world.codexCharacters = sanitizeCodexCharacters(raw.codexCharacters);
  world.loreEntries = sanitizeLoreEntries(raw.loreEntries);
  world.startBookmarks = sanitizeStartBookmarks(raw.startBookmarks);
  world.timelineEvents = sanitizeTimelineEvents(raw.timelineEvents);
  world.calendarEvents = sanitizeCalendarEvents(
    raw.calendarEvents,
    {
      year: world.startingYear ?? 1,
      monthIndex: 0,
      day: world.startingDay ?? 1,
      hour: world.startingHour ?? 12,
      minute: world.startingMinute ?? 0,
    },
    'world',
  );
  const bpRes = buildCharacterBlueprint(world, raw.characterBlueprint);
  world.characterBlueprint = bpRes.blueprint;
  world.creationSchema = bpRes.blueprint.creationSchema;
  world.techniques = bpRes.blueprint.abilityCatalog.map(abilityEntryToTechnique);
  if (bpRes.migrated) migrated = true;

  return { world, migrated, migrationLog: bpRes.log };
}

export function buildWorldExportPayload(world: WorldSchema): WorldExportPayload {
  const { blueprint } = buildCharacterBlueprint(world, world.characterBlueprint);
  const syncedTechniques = blueprint.abilityCatalog.map(abilityEntryToTechnique);
  const syncedWorld: WorldSchema = {
    ...world,
    creationSchema: blueprint.creationSchema,
    techniques: syncedTechniques,
    characterBlueprint: blueprint,
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: 'banshee_world_schema',
    exportedAt: new Date().toISOString(),
    world: syncedWorld,
    characterBlueprint: blueprint,
  };
}

export function exportWorldAsJson(world: WorldSchema): void {
  const safeSlug =
    world.title
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'world';
  const payload = buildWorldExportPayload(world);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `banshee-world-${safeSlug}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedWorldJson(text: string): {
  world?: WorldSchema;
  migrated?: boolean;
  migrationLog?: string[];
  error?: string;
} {
  try {
    const parsed: unknown = JSON.parse(text);
    const topBlueprint =
      isRecord(parsed) && isRecord(parsed.characterBlueprint)
        ? parsed.characterBlueprint
        : undefined;
    const rawTarget =
      isRecord(parsed) && parsed.kind === 'banshee_world_schema' && isRecord(parsed.world)
        ? parsed.world
        : isRecord(parsed) && isRecord(parsed.world)
          ? parsed.world
          : parsed;
    if (!isRecord(rawTarget) || typeof rawTarget.title !== 'string' || !rawTarget.title.trim()) {
      return { error: 'Файл не похож на схему мира Banshee (отсутствует название).' };
    }
    const target: Record<string, unknown> =
      !rawTarget.characterBlueprint && topBlueprint
        ? { ...rawTarget, characterBlueprint: topBlueprint }
        : rawTarget;
    const res = migrateWorldSchema(target, 0);
    if (!res) {
      return { error: 'Не удалось прочитать схему мира.' };
    }
    return {
      world: { ...res.world, isCustom: true, updatedAt: new Date().toISOString() },
      migrated: res.migrated,
      migrationLog: res.migrationLog,
    };
  } catch {
    return { error: 'Ошибка чтения JSON: проверьте целостность файла.' };
  }
}

/**
 * Deterministic free-form text/notes parser for Banshee world descriptions.
 * Always produces a reviewable WorldSchema draft before saving.
 */
export function parseWorldFromTextLocal(rawText: string): WorldSchema {
  const base = createDefaultWorldTemplate();
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return base;

  const findField = (re: RegExp): string | undefined => {
    for (const line of lines) {
      const m = line.match(re);
      if (m && m[1]?.trim()) return m[1].trim();
    }
    return undefined;
  };

  const SECTION_HEADER_RE =
    /^(?:название|мир|сеттинг|жанр|тон|атмосфера|валюта|деньги|календарь|летоисчисление|месяцы|год|локации|места|фракции|силы|гильдии|умения|способности|навыки|правила|инструкции|запреты)\s*[:—-]/i;

  const parseEntry = (raw: string): { name: string; desc: string } => {
    const cleaned = raw.replace(/^[-*•\d.)\s]+/, '').trim();
    const parts = cleaned.split(/\s+[—–-]\s+/);
    const name = (parts[0] ?? cleaned).trim();
    const desc = parts.slice(1).join(' — ').trim();
    return { name, desc };
  };

  const findSectionEntries = (headerRe: RegExp): Array<{ name: string; desc: string }> => {
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(headerRe);
      if (!m) continue;
      const inline = m[1]?.trim();
      if (inline) {
        return inline
          .split(/[,;]/)
          .map((item) => parseEntry(item))
          .filter((item) => item.name.length > 0);
      }
      const collected: Array<{ name: string; desc: string }> = [];
      for (let j = i + 1; j < lines.length; j += 1) {
        if (SECTION_HEADER_RE.test(lines[j])) break;
        const entry = parseEntry(lines[j]);
        if (entry.name.length > 0) collected.push(entry);
      }
      return collected;
    }
    return [];
  };

  const title =
    findField(/^(?:название|мир|сеттинг)\s*[:—-]\s*(.+)$/i) ??
    lines[0].replace(/^#+\s*/, '').slice(0, 64);
  const genre = findField(/^(?:жанр)\s*[:—-]\s*(.+)$/i) ?? base.genre;
  const tone = findField(/^(?:тон|атмосфера)\s*[:—-]\s*(.+)$/i) ?? base.tone;
  const currencyName = findField(/^(?:валюта|деньги)\s*[:—-]\s*(.+)$/i) ?? base.currencyName;
  const calendarName = findField(/^(?:календарь|летоисчисление)\s*[:—-]\s*(.+)$/i) ?? base.calendarName;
  const monthsRaw = findField(/^(?:месяцы)\s*[:—-]\s*(.+)$/i);
  const yearRaw = findField(/^(?:год)\s*[:—-]\s*(\d+)/i);
  const locEntries = findSectionEntries(/^(?:локации|места)\s*[:—-]\s*(.*)$/i);
  const factionEntries = findSectionEntries(/^(?:фракции|силы|гильдии)\s*[:—-]\s*(.*)$/i);
  const skillEntries = findSectionEntries(/^(?:умения|способности|навыки)\s*[:—-]\s*(.*)$/i);
  const rulesRaw = findField(/^(?:правила|инструкции|запреты)\s*[:—-]\s*(.+)$/i);

  const months = monthsRaw
    ? monthsRaw
        .split(/[,;]/)
        .map((m) => m.trim())
        .filter(Boolean)
    : base.months;

  const startingLocations: WorldLocation[] =
    locEntries.length > 0
      ? locEntries.map((entry, idx) => ({
          id: makeId(`loc_${idx}`),
          name: entry.name,
          region: title,
          description: entry.desc || `Стартовая локация «${entry.name}».`,
          atmosphere: tone ?? '',
          x: Math.min(88, 25 + idx * 22),
          y: 48 + (idx % 2 === 0 ? -8 : 8),
          discovered: idx === 0,
          connections: [],
        }))
      : base.startingLocations!;

  const startingFactions: FactionState[] =
    factionEntries.length > 0
      ? factionEntries.map((entry, idx) => ({
          id: makeId(`fac_${idx}`),
          name: entry.name,
          summary: entry.desc || `Фракция мира «${title}».`,
          attitude: 0,
          influence: 45,
          goal: 'Усилить своё влияние.',
          status: 'Действует.',
        }))
      : base.startingFactions!;

  const techniques: WorldTechniqueDef[] =
    skillEntries.length > 0
      ? skillEntries.map((entry, idx) => ({
          id: makeId(`tech_${idx}`),
          name: entry.name,
          category: 'Особое',
          cost: '1 фокус',
          description: entry.desc || `Стартовое умение «${entry.name}».`,
        }))
      : base.techniques;

  const descriptionLines = lines.filter(
    (l) =>
      !/^(?:название|мир|сеттинг|жанр|тон|атмосфера|валюта|деньги|календарь|летоисчисление|месяцы|год|локации|места|фракции|силы|гильдии|умения|способности|навыки|правила|инструкции|запреты)\s*[:—-]/i.test(
        l,
      ),
  );
  const description = descriptionLines.join('\n').slice(0, 1200) || rawText.trim().slice(0, 1200);

  return {
    ...base,
    id: makeId('world'),
    title,
    subtitle: tone ?? base.subtitle,
    genre,
    tone,
    description,
    calendarName,
    months: months.length > 0 ? months : base.months,
    startingYear: yearRaw ? Math.max(1, Number(yearRaw)) : 1,
    currencyName,
    resources: [
      base.resources[0],
      {
        key: 'coins',
        name: currencyName || 'Монеты',
        unit: 'ед.',
        min: 0,
        max: 500,
        initial: 25,
        description: `Основная валюта (${currencyName || 'Монеты'}).`,
      },
    ],
    defaultLocation: startingLocations[0]?.id ?? base.defaultLocation,
    startingLocations,
    startingFactions,
    techniques,
    agentRules: rulesRaw ?? '',
    isCustom: true,
    updatedAt: new Date().toISOString(),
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

/**
 * Parses free-form Banshee world text via configured BYOK GM model if available,
 * falling back cleanly to deterministic local parsing so the user can review and edit before saving.
 */
export async function parseWorldFromTextWithGm(
  rawText: string,
  apiSettings?: ApiSettings,
  signal?: AbortSignal,
): Promise<{ world: WorldSchema; usedLiveModel: boolean; warning?: string }> {
  const local = parseWorldFromTextLocal(rawText);
  if (!apiSettings || !hasLiveKey(apiSettings)) {
    return { world: local, usedLiveModel: false };
  }

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content: [
        'Разбери текстовое описание игрового мира (Banshee/RPG) в строгий JSON-объект WorldSchema.',
        'Верни ТОЛЬКО JSON вида: {"title":"...","subtitle":"...","genre":"...","tone":"...","description":"...","calendarName":"...","months":["..."],"startingYear":1,"currencyName":"...","canonMode":"parallel_canon|free_remix","artStyle":"...","negativePrompt":"...","agentRules":"...","stats":[{"key":"...","name":"...","min":1,"max":60,"defaultValue":4,"description":"..."}],"skills":[{"key":"...","name":"...","statKey":"...","description":"..."}],"powerSystem":{"coreName":"...","resourceName":"...","cost":"...","restrictions":"...","activationMethods":"...","rareExceptions":"...","scaleRule":"...","tiers":[{"id":"t1","name":"...","description":"...","d100Modifier":0}]},"economy":{"currencies":[{"id":"c1","name":"...","unit":"...","description":"...","isRare":false}],"debtRule":"...","tradeNotes":"..."},"vows":[{"id":"v1","title":"...","rule":"...","penalty":"...","severity":"major"}],"worldExtensions":[{"id":"e1","key":"...","title":"...","category":"...","isSecret":false,"content":"...","keywords":["..."]}],"culture":{"titles":"...","taboos":"...","outsiderAndMutationStance":"...","dailyLifeNotes":"..."},"creationSchema":{"statTiers":[{"min":0,"max":5,"label":"Новичок","description":"..."}],"origins":[],"combatStyles":[],"weaknesses":[]},"startingLocations":[{"name":"...","region":"...","description":"...","atmosphere":"...","dangerLevel":"safe|caution|dangerous|deadly","anomaly":"...","rumorHint":"..."}],"startingFactions":[{"name":"...","summary":"...","attitude":0,"playerReputation":0,"influence":50,"goal":"...","internalRift":"...","outsiderStance":"..."}],"resources":[],"techniques":[]}',
      ].join('\n'),
    },
    { role: 'user', content: rawText.slice(0, 6000) },
  ];

  try {
    const res = await sendWithFallback(apiSettings, messages, 'gm', signal);
    if (res.error || !res.text) {
      return {
        world: local,
        usedLiveModel: false,
        warning: res.error ?? 'Пустой ответ модели — использован локальный разбор.',
      };
    }
    const match = res.text.match(/\{[\s\S]*\}/);
    if (!match) {
      return {
        world: local,
        usedLiveModel: false,
        warning: 'Ответ модели не содержал JSON — использован локальный разбор.',
      };
    }
    const parsed = safeJsonParse<Record<string, unknown>>(match[0], {});
    const merged = migrateWorldSchema({ ...local, ...parsed.value, id: local.id, isCustom: true });
    if (!merged) {
      return {
        world: local,
        usedLiveModel: false,
        warning: 'Не удалось собрать схему мира — использован локальный разбор.',
      };
    }
    return { world: merged.world, usedLiveModel: true };
  } catch {
    return {
      world: local,
      usedLiveModel: false,
      warning: 'Ошибка запроса к модели — использован локальный разбор.',
    };
  }
}

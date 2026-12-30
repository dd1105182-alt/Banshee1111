import type {
  ApiSettings,
  Campaign,
  CharacterProfile,
  CodexCharacterEntry,
  CodexCharacterRole,
  CodexProfileZone,
  CodexStage,
  LoreEntryCategory,
  NpcSpawnMode,
  TimelineEvent,
  TimelineEventStatus,
  WorldLoreEntry,
  WorldSchema,
  WorldStartBookmark,
  WoundSlots,
  WoundStage,
} from '../types/index.ts';
import { clampWoundSlots, createEmptyWoundSlots, deriveWoundStageFromSlots } from './wounds.ts';
import { createDefaultNpcRomanceState } from './romance.ts';
import { getEffectiveCreationSchema } from './creationSchema.ts';
import { sendWithFallback } from './llm/client.ts';
import type { LlmMessage } from './llm/types.ts';
import {
  abilityEntryToTechnique,
  sanitizeAbilityList,
} from './abilitiesAndBlueprint.ts';
import {
  inventoryItemToEquipmentItem,
  sanitizeInventoryList,
} from './inventoryItems.ts';
import {
  sanitizeBodyMeasurements,
  sanitizeIsVirgin,
  sanitizePartnersCount,
} from '../data/fetishCatalog.ts';
import {
  computeCharacterCurrentAge,
  sanitizeNpcMilestones,
} from './npcEvolution.ts';

export const CODEX_STAGE_LABELS: Record<CodexStage, string> = {
  early: 'Ранняя арка',
  mid: 'Середина',
  late: 'Поздняя арка',
  manga: 'Манга',
  ln: 'Ранобэ',
};

export const CODEX_ROLE_LABELS: Record<CodexCharacterRole, string> = {
  key: 'Ключевые',
  secondary: 'Второстепенные',
  background: 'Фоновые',
  notable: 'Незаурядные',
};

export const NPC_SPAWN_MODE_LABELS: Record<NpcSpawnMode, string> = {
  in_world: 'Только кодекс/канон',
  start_location: 'В стартовой локации',
  party: 'В отряде со старта',
};

export const TIMELINE_STATUS_LABELS: Record<TimelineEventStatus, string> = {
  resolved_canon: 'Пройдено по канону',
  active: 'Активно',
  locked_future: 'Будущий узел',
  shifted: 'Сдвинуто',
  mutated: 'Изменено',
  cancelled: 'Отменено',
};

export const LORE_CATEGORY_LABELS: Record<LoreEntryCategory, string> = {
  mechanic: 'Механика',
  school: 'Школа',
  artifact: 'Артефакт',
  rule: 'Правило силы',
  other: 'Прочее',
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeCodexCharacters(raw: unknown): CodexCharacterEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: CodexCharacterEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item) || typeof item.name !== 'string' || !item.name.trim()) continue;
    const roleRaw = item.role;
    const role: CodexCharacterRole =
      roleRaw === 'key' ||
      roleRaw === 'secondary' ||
      roleRaw === 'background' ||
      roleRaw === 'notable'
        ? roleRaw
        : 'secondary';
    const stageRaw = item.stage;
    const stage: CodexStage =
      stageRaw === 'early' ||
      stageRaw === 'mid' ||
      stageRaw === 'late' ||
      stageRaw === 'manga' ||
      stageRaw === 'ln'
        ? stageRaw
        : 'early';
    const spawnRaw = item.spawnMode;
    const spawnMode: NpcSpawnMode =
      spawnRaw === 'in_world' || spawnRaw === 'start_location' || spawnRaw === 'party'
        ? spawnRaw
        : 'in_world';
    const relations = Array.isArray(item.relations)
      ? item.relations
          .filter(isRecord)
          .filter((r) => typeof r.targetName === 'string' && r.targetName.trim())
          .map((r) => ({
            targetName: String(r.targetName).trim(),
            facets: Array.isArray(r.facets)
              ? r.facets.filter((f): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, 3)
              : [],
            note: typeof r.note === 'string' && r.note.trim() ? r.note.trim() : undefined,
            isSecret: typeof r.isSecret === 'boolean' ? r.isSecret : undefined,
          }))
      : undefined;
    const profileZones: CodexProfileZone[] | undefined = Array.isArray(item.profileZones)
      ? item.profileZones
          .filter(isRecord)
          .filter((z) => typeof z.label === 'string' && z.label.trim())
          .map((z, zIdx) => ({
            id: typeof z.id === 'string' && z.id.trim() ? z.id.trim() : `pz_${zIdx}`,
            label: String(z.label).trim(),
            value: typeof z.value === 'string' ? z.value : '',
            isSecret: z.isSecret === true,
          }))
      : undefined;
    const stats: Record<string, number> | undefined = isRecord(item.stats)
      ? Object.fromEntries(
          Object.entries(item.stats).filter(
            (e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]),
          ),
        )
      : undefined;
    const skills: Record<string, number> | undefined = isRecord(item.skills)
      ? Object.fromEntries(
          Object.entries(item.skills).filter(
            (e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]),
          ),
        )
      : undefined;
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0).map((a) => a.trim())
      : undefined;
    const woundSlots: WoundSlots | undefined = isRecord(item.woundSlots)
      ? clampWoundSlots({
          scratch: typeof item.woundSlots.scratch === 'number' ? item.woundSlots.scratch : 0,
          wound: typeof item.woundSlots.wound === 'number' ? item.woundSlots.wound : 0,
          severe: typeof item.woundSlots.severe === 'number' ? item.woundSlots.severe : 0,
        })
      : undefined;
    const wStatusRaw = item.woundStatus;
    const woundStatus: WoundStage | undefined =
      wStatusRaw === 'healthy' ||
      wStatusRaw === 'scratch' ||
      wStatusRaw === 'wound' ||
      wStatusRaw === 'severe'
        ? wStatusRaw
        : woundSlots
          ? deriveWoundStageFromSlots(woundSlots)
          : undefined;
    result.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `cdx_${i}_${makeId('e')}`,
      name: item.name.trim(),
      aliases: aliases && aliases.length > 0 ? aliases : undefined,
      title: typeof item.title === 'string' ? item.title.trim() : '',
      role,
      stage,
      gender: typeof item.gender === 'string' && item.gender.trim() ? item.gender.trim() : undefined,
      species: typeof item.species === 'string' && item.species.trim() ? item.species.trim() : undefined,
      statusAtStart:
        typeof item.statusAtStart === 'string' && item.statusAtStart.trim()
          ? item.statusAtStart.trim()
          : 'Жив, действует по сюжету',
      ageAtStart:
        typeof item.ageAtStart === 'number' && Number.isFinite(item.ageAtStart)
          ? Math.max(0, Math.round(item.ageAtStart))
          : undefined,
      birthYear:
        typeof item.birthYear === 'number' && Number.isFinite(item.birthYear)
          ? Math.round(item.birthYear)
          : undefined,
      birthMonthIndex:
        typeof item.birthMonthIndex === 'number' && Number.isFinite(item.birthMonthIndex)
          ? Math.max(0, Math.round(item.birthMonthIndex))
          : undefined,
      birthDay:
        typeof item.birthDay === 'number' && Number.isFinite(item.birthDay)
          ? Math.min(31, Math.max(1, Math.round(item.birthDay)))
          : undefined,
      npcMilestones: (() => {
        const parsed = sanitizeNpcMilestones(item.npcMilestones);
        return parsed.length > 0 ? parsed : undefined;
      })(),
      defaultLocation:
        typeof item.defaultLocation === 'string' && item.defaultLocation.trim()
          ? item.defaultLocation.trim()
          : undefined,
      appearance: typeof item.appearance === 'string' ? item.appearance : undefined,
      personality: typeof item.personality === 'string' ? item.personality : undefined,
      bio: typeof item.bio === 'string' ? item.bio : undefined,
      speechStyle: typeof item.speechStyle === 'string' ? item.speechStyle : undefined,
      hiddenGoals: typeof item.hiddenGoals === 'string' ? item.hiddenGoals : undefined,
      scheduleSummary: typeof item.scheduleSummary === 'string' ? item.scheduleSummary : undefined,
      familySummary: typeof item.familySummary === 'string' ? item.familySummary : undefined,
      profileZones: (() => {
        const sanitizedBm = sanitizeBodyMeasurements(item.bodyMeasurements);
        if (profileZones && profileZones.length > 0) return profileZones;
        if (sanitizedBm?.zones && sanitizedBm.zones.length > 0) {
          return sanitizedBm.zones.map((z) => ({
            id: z.id,
            label: z.label,
            value: z.value,
            isSecret: z.isSecret === true,
          }));
        }
        return undefined;
      })(),
      stats: stats && Object.keys(stats).length > 0 ? stats : undefined,
      skills: skills && Object.keys(skills).length > 0 ? skills : undefined,
      techniques: Array.isArray(item.techniques)
        ? item.techniques.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : undefined,
      abilities: (() => {
        const parsed = sanitizeAbilityList(
          Array.isArray(item.abilities) && item.abilities.length > 0
            ? item.abilities
            : item.techniques,
        );
        return parsed.length > 0 ? parsed : undefined;
      })(),
      items: (() => {
        const legacyItems = Array.isArray(item.items)
          ? item.items.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : [];
        if (legacyItems.length > 0) return legacyItems;
        const parsedInv = sanitizeInventoryList(item.inventory);
        return parsedInv.length > 0 ? parsedInv.map((it) => it.name) : undefined;
      })(),
      inventory: (() => {
        const parsed = sanitizeInventoryList(
          Array.isArray(item.inventory) && item.inventory.length > 0
            ? item.inventory
            : item.items,
        );
        return parsed.length > 0 ? parsed : undefined;
      })(),
      isVirgin: sanitizeIsVirgin(item.isVirgin),
      partnersCount: sanitizePartnersCount(item.partnersCount),
      sexualHistoryNote:
        typeof item.sexualHistoryNote === 'string' && item.sexualHistoryNote.trim()
          ? item.sexualHistoryNote.trim()
          : undefined,
      sexualHistorySecret:
        typeof item.sexualHistorySecret === 'boolean' ? item.sexualHistorySecret : undefined,
      bodyMeasurements: (() => {
        const sanitizedBm = sanitizeBodyMeasurements(item.bodyMeasurements);
        if (sanitizedBm) {
          if (
            (!sanitizedBm.zones || sanitizedBm.zones.length === 0) &&
            profileZones &&
            profileZones.length > 0
          ) {
            return {
              ...sanitizedBm,
              zones: profileZones.map((z) => ({
                id: z.id,
                label: z.label,
                value: z.value,
                isSecret: z.isSecret === true,
              })),
            };
          }
          return sanitizedBm;
        }
        if (profileZones && profileZones.length > 0) {
          return {
            isSecret: item.isSecret === true,
            zones: profileZones.map((z) => ({
              id: z.id,
              label: z.label,
              value: z.value,
              isSecret: z.isSecret === true,
            })),
          };
        }
        return undefined;
      })(),
      woundStatus,
      woundSlots,
      relations,
      discovered: item.discovered === true,
      spawnMode,
      availableFromDate:
        typeof item.availableFromDate === 'number' && Number.isFinite(item.availableFromDate)
          ? Math.round(item.availableFromDate)
          : undefined,
      spoilerArc:
        typeof item.spoilerArc === 'string' && item.spoilerArc.trim()
          ? item.spoilerArc.trim()
          : undefined,
      isSecret: item.isSecret === true,
      lockRelations: item.lockRelations === true,
    });
  }
  return result;
}

export function sanitizeLoreEntries(raw: unknown): WorldLoreEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: WorldLoreEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item) || typeof item.title !== 'string' || !item.title.trim()) continue;
    const catRaw = item.category;
    const category: LoreEntryCategory =
      catRaw === 'mechanic' ||
      catRaw === 'school' ||
      catRaw === 'artifact' ||
      catRaw === 'rule' ||
      catRaw === 'other'
        ? catRaw
        : 'mechanic';
    result.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `lore_e_${i}`,
      title: item.title.trim(),
      category,
      content: typeof item.content === 'string' ? item.content : '',
      spoilerArc:
        typeof item.spoilerArc === 'string' && item.spoilerArc.trim()
          ? item.spoilerArc.trim()
          : undefined,
      keywords: Array.isArray(item.keywords)
        ? item.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        : undefined,
      isSecret: item.isSecret === true,
    });
  }
  return result;
}

export function sanitizeStartBookmarks(raw: unknown): WorldStartBookmark[] {
  if (!Array.isArray(raw)) return [];
  const result: WorldStartBookmark[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item) || typeof item.label !== 'string' || !item.label.trim()) continue;
    result.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `bm_${i}`,
      label: item.label.trim(),
      description: typeof item.description === 'string' ? item.description : '',
      year: typeof item.year === 'number' && Number.isFinite(item.year) ? Math.round(item.year) : 1,
      monthIndex:
        typeof item.monthIndex === 'number' && Number.isFinite(item.monthIndex)
          ? Math.max(0, Math.round(item.monthIndex))
          : 0,
      day: typeof item.day === 'number' && Number.isFinite(item.day) ? Math.max(1, Math.round(item.day)) : 1,
      hour:
        typeof item.hour === 'number' && Number.isFinite(item.hour)
          ? clamp(Math.round(item.hour), 0, 23)
          : 9,
      dateOrder:
        typeof item.dateOrder === 'number' && Number.isFinite(item.dateOrder)
          ? Math.round(item.dateOrder)
          : i * 10 + 10,
      freeStart: item.freeStart === true,
      locationName:
        typeof item.locationName === 'string' && item.locationName.trim()
          ? item.locationName.trim()
          : undefined,
    });
  }
  return result;
}

export function sanitizeTimelineEvents(raw: unknown): TimelineEvent[] {
  if (!Array.isArray(raw)) return [];
  const result: TimelineEvent[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item) || typeof item.title !== 'string' || !item.title.trim()) continue;
    const statusRaw = item.status;
    const status: TimelineEventStatus | undefined =
      statusRaw === 'locked_future' ||
      statusRaw === 'active' ||
      statusRaw === 'resolved_canon' ||
      statusRaw === 'shifted' ||
      statusRaw === 'mutated' ||
      statusRaw === 'cancelled'
        ? statusRaw
        : undefined;
    result.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `ev_${i}`,
      title: item.title.trim(),
      description: typeof item.description === 'string' ? item.description : '',
      dateOrder:
        typeof item.dateOrder === 'number' && Number.isFinite(item.dateOrder)
          ? Math.round(item.dateOrder)
          : (i + 1) * 10,
      arc: typeof item.arc === 'string' && item.arc.trim() ? item.arc.trim() : 'Арка 1',
      participants: Array.isArray(item.participants)
        ? item.participants.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : [],
      canonWeight:
        typeof item.canonWeight === 'number' && Number.isFinite(item.canonWeight)
          ? clamp(item.canonWeight, 0, 1)
          : 0.9,
      status,
      year: typeof item.year === 'number' && Number.isFinite(item.year) ? Math.round(item.year) : undefined,
      monthIndex:
        typeof item.monthIndex === 'number' && Number.isFinite(item.monthIndex)
          ? Math.max(0, Math.round(item.monthIndex))
          : undefined,
      day:
        typeof item.day === 'number' && Number.isFinite(item.day)
          ? Math.max(1, Math.round(item.day))
          : undefined,
      locationName:
        typeof item.locationName === 'string' && item.locationName.trim()
          ? item.locationName.trim()
          : undefined,
    });
  }
  return result.sort((a, b) => a.dateOrder - b.dateOrder);
}

/** Auto-builds usable default canon pack when a world has none configured yet. */
export function getWorldStartBookmarks(world?: WorldSchema): WorldStartBookmark[] {
  if (world?.startBookmarks && world.startBookmarks.length > 0) {
    return world.startBookmarks;
  }
  const baseYear = world?.startingYear ?? 1;
  const loc = world?.defaultLocation ?? 'Центр региона';
  return [
    {
      id: 'bm_childhood',
      label: 'Раннее детство',
      description: 'За несколько лет до основных событий: мир живёт по старым правилам, будущие конфликты ещё скрыты.',
      year: Math.max(1, baseYear - 6),
      monthIndex: 0,
      day: 1,
      hour: 9,
      dateOrder: 10,
      locationName: loc,
    },
    {
      id: 'bm_academy',
      label: 'Поступление / начало пути',
      description: 'Классическая точка старта: первые знакомства, обучение и вход в основную арку (~90% канона).',
      year: baseYear,
      monthIndex: 0,
      day: world?.startingDay ?? 1,
      hour: world?.startingHour ?? 9,
      dateOrder: 30,
      locationName: loc,
    },
    {
      id: 'bm_crisis',
      label: 'Кризис и перелом',
      description: 'Ранние узлы уже считаются пройденными по канону; накал событий и ставки сразу высоки.',
      year: baseYear + 1,
      monthIndex: 4,
      day: 15,
      hour: 18,
      dateOrder: 60,
      locationName: loc,
    },
    {
      id: 'bm_free',
      label: 'Свободный старт',
      description: 'Свободная песочница без жёсткой привязки к порядку будущих событий.',
      year: baseYear,
      monthIndex: 0,
      day: 1,
      hour: 12,
      dateOrder: 30,
      freeStart: true,
      locationName: loc,
    },
  ];
}

export function getWorldTimelineEvents(world?: WorldSchema): TimelineEvent[] {
  if (world?.timelineEvents && world.timelineEvents.length > 0) {
    return world.timelineEvents;
  }
  const baseYear = world?.startingYear ?? 1;
  const loc = world?.defaultLocation ?? 'Центр региона';
  const factions = world?.startingFactions?.map((f) => f.name) ?? [];
  const events: TimelineEvent[] = [
    {
      id: 'ev_prelude',
      title: 'Пролог: тихий сдвиг равновесия',
      description: 'До официального старта появляются первые слухи и следы грядущих перемен.',
      dateOrder: 15,
      arc: 'Пролог',
      participants: factions.slice(0, 1),
      canonWeight: 0.9,
      status: 'locked_future',
      year: Math.max(1, baseYear - 2),
      locationName: loc,
    },
    {
      id: 'ev_entry',
      title: 'Вступление в основную арку',
      description: 'Первое крупное испытание, которое связывает героя с ключевыми сторонами мира.',
      dateOrder: 35,
      arc: 'Арка 1',
      participants: factions.slice(0, 2),
      canonWeight: 0.9,
      status: 'active',
      year: baseYear,
      locationName: loc,
    },
    {
      id: 'ev_tournament',
      title: 'Смотр сил и столкновение фракций',
      description: 'Открытая проверка мастерства, меняющая расстановку репутации и союзов.',
      dateOrder: 55,
      arc: 'Арка 2',
      participants: factions.slice(0, 3),
      canonWeight: 0.88,
      status: 'locked_future',
      year: baseYear + 1,
      locationName: world?.startingLocations?.[1]?.name ?? loc,
    },
    {
      id: 'ev_crisis',
      title: 'Кризисный узел сезона',
      description: 'Крупный инцидент, способный переписать судьбу локаций и ключевых NPC.',
      dateOrder: 75,
      arc: 'Арка 3',
      participants: factions,
      canonWeight: 0.9,
      status: 'locked_future',
      year: baseYear + 1,
      locationName: loc,
    },
  ];
  return events;
}

export function getWorldCodexCharacters(world?: WorldSchema): CodexCharacterEntry[] {
  if (world?.codexCharacters && world.codexCharacters.length > 0) {
    return world.codexCharacters;
  }
  if (!world) return [];
  const derived: CodexCharacterEntry[] = [];
  for (let i = 0; i < (world.startingFactions ?? []).length; i += 1) {
    const f = world.startingFactions![i];
    derived.push({
      id: `cdx_fac_${f.id}`,
      name: `Представитель: ${f.name}`,
      title: f.summary.slice(0, 60) || 'Связной фракции',
      role: i === 0 ? 'key' : 'secondary',
      stage: i < 2 ? 'early' : 'mid',
      statusAtStart: 'Активен в делах фракции',
      defaultLocation: world.startingLocations?.[i % Math.max(1, world.startingLocations.length)]?.name ?? world.defaultLocation,
      bio: f.goal || f.summary,
      discovered: false,
      spoilerArc: i < 2 ? 'Арка 1' : 'Арка 2',
    });
  }
  return derived;
}

export function getWorldLoreEntries(world?: WorldSchema): WorldLoreEntry[] {
  if (world?.loreEntries && world.loreEntries.length > 0) {
    return world.loreEntries;
  }
  if (!world) return [];
  const entries: WorldLoreEntry[] = [];
  if (world.powerSystem?.coreName) {
    entries.push({
      id: 'lore_power_core',
      title: world.powerSystem.coreName,
      category: 'rule',
      content: `${world.powerSystem.restrictions || ''} ${world.powerSystem.scaleRule || ''}`.trim() || 'Базовые правила силовой системы мира.',
      keywords: [world.powerSystem.coreName, world.powerSystem.resourceName].filter(Boolean),
    });
  }
  for (const ext of world.worldExtensions ?? []) {
    entries.push({
      id: `lore_ext_${ext.id}`,
      title: ext.title,
      category: ext.category.toLowerCase().includes('школ') ? 'school' : ext.category.toLowerCase().includes('артефакт') ? 'artifact' : 'mechanic',
      content: ext.content,
      keywords: ext.keywords,
      isSecret: ext.isSecret,
      spoilerArc: ext.isSecret ? 'Поздняя арка' : undefined,
    });
  }
  return entries;
}

export function computeEffectiveCanonHoldProbability(
  event: TimelineEvent,
  divergence: number,
): number {
  const baseWeight = clamp(event.canonWeight ?? 0.9, 0, 1);
  const divFactor = 1 - clamp(divergence, 0, 100) / 110;
  return clamp(Math.round(baseWeight * divFactor * 100) / 100, 0.05, 0.98);
}

export function getCurrentDateOrder(campaign: Campaign, world?: WorldSchema): number {
  const bookmarks = getWorldStartBookmarks(world);
  const activeBm = bookmarks.find((b) => b.id === campaign.activeBookmarkId);
  if (activeBm) {
    // Advance slightly with elapsed days/turns
    return activeBm.dateOrder + Math.floor(campaign.turnCount / 12);
  }
  const baseYear = world?.startingYear ?? 1;
  return clamp(30 + (campaign.calendar.year - baseYear) * 25 + Math.floor(campaign.turnCount / 12), 1, 999);
}

export function applyStartBookmark(
  campaign: Campaign,
  world: WorldSchema | undefined,
  bookmark: WorldStartBookmark,
): Campaign {
  const sourceEvents = getWorldTimelineEvents(world);
  const nextEvents: TimelineEvent[] = sourceEvents.map((ev) => {
    if (bookmark.freeStart) {
      return { ...ev, status: ev.dateOrder < bookmark.dateOrder ? 'resolved_canon' : 'active' };
    }
    if (ev.dateOrder < bookmark.dateOrder) {
      return { ...ev, status: 'resolved_canon' };
    }
    if (ev.dateOrder <= bookmark.dateOrder + 12) {
      return { ...ev, status: 'active' };
    }
    return { ...ev, status: 'locked_future' };
  });

  const baseYear = world?.startingYear ?? bookmark.year;
  const yearDelta = bookmark.year - baseYear;
  const codex = getWorldCodexCharacters(world);
  const codexMap = new Map(codex.map((c) => [c.id, c]));

  const nextCharacters = campaign.characters.map((ch) => {
    if (!ch.codexId) return ch;
    const entry = codexMap.get(ch.codexId);
    if (!entry) return ch;
    const targetAge =
      entry.ageAtStart !== undefined ? Math.max(0, entry.ageAtStart + yearDelta) : undefined;
    const matchedLoc = entry.defaultLocation
      ? campaign.locations.find(
          (l) => l.name.toLowerCase() === entry.defaultLocation!.toLowerCase(),
        )
      : undefined;
    return {
      ...ch,
      locationId: matchedLoc?.id ?? ch.locationId,
      notes: targetAge !== undefined
        ? `${ch.notes ? `${ch.notes}\n` : ''}Возраст на дату старта: ~${targetAge}`
        : ch.notes,
    };
  });

  const targetLoc = bookmark.locationName
    ? campaign.locations.find(
        (l) => l.name.toLowerCase() === bookmark.locationName!.toLowerCase(),
      )
    : undefined;

  return {
    ...campaign,
    currentLocationId: targetLoc?.id ?? campaign.currentLocationId,
    calendar: {
      ...campaign.calendar,
      year: bookmark.year,
      monthIndex: bookmark.monthIndex,
      day: bookmark.day,
      hour: bookmark.hour,
    },
    activeBookmarkId: bookmark.id,
    freeTimelineMode: Boolean(bookmark.freeStart),
    divergence: bookmark.freeStart ? Math.max(campaign.divergence ?? 0, 35) : Math.min(campaign.divergence ?? 5, 10),
    timelineEvents: nextEvents,
    characters: nextCharacters,
  };
}

export function advanceTimelineOnIntervention(
  campaign: Campaign,
  world: WorldSchema | undefined,
  deltaDivergence: number,
): Campaign {
  const nextDivergence = clamp(Math.round((campaign.divergence ?? 5) + deltaDivergence), 0, 100);
  const sourceEvents = campaign.timelineEvents ?? getWorldTimelineEvents(world);
  const currentOrder = getCurrentDateOrder(campaign, world);

  const nextEvents: TimelineEvent[] = sourceEvents.map((ev) => {
    if (ev.status === 'resolved_canon' || ev.status === 'cancelled') return ev;
    const holdProb = computeEffectiveCanonHoldProbability(ev, nextDivergence);
    if (ev.dateOrder <= currentOrder + 12 && ev.status === 'locked_future') {
      return {
        ...ev,
        status: nextDivergence >= 75 && holdProb < 0.28 ? 'mutated' : 'active',
      };
    }
    if (ev.status === 'active' || ev.status === 'shifted') {
      if (nextDivergence >= 80 && holdProb < 0.22) {
        return { ...ev, status: 'cancelled' };
      }
      if (nextDivergence >= 55 && holdProb < 0.42) {
        return { ...ev, status: 'mutated' };
      }
      if (nextDivergence >= 30 && holdProb < 0.65) {
        return { ...ev, status: 'shifted' };
      }
    }
    return ev;
  });

  return {
    ...campaign,
    divergence: nextDivergence,
    timelineEvents: nextEvents,
  };
}

/**
 * Builds spoiler-safe prompt block containing ONLY:
 * - resolved canon facts up to current date
 * - active nodes
 * - nearest upcoming nodes as probable guidelines (~90% canon scaled by divergence)
 * - non-secret lore entries matching current arc
 */
export function buildTimelinePromptContext(
  campaign: Campaign,
  world: WorldSchema | undefined,
  options?: { hideSecret?: boolean },
): { promptBlock: string; activeArc: string; hiddenFutureCount: number } {
  const hideSecret = options?.hideSecret ?? true;
  const divergence = clamp(Math.round(campaign.divergence ?? 5), 0, 100);
  const events = campaign.timelineEvents ?? getWorldTimelineEvents(world);
  const currentOrder = getCurrentDateOrder(campaign, world);

  const resolved = events.filter((e) => e.status === 'resolved_canon').slice(-3);
  const active = events.filter((e) => e.status === 'active' || e.status === 'shifted' || e.status === 'mutated');
  const upcoming = events
    .filter((e) => e.status === 'locked_future' && e.dateOrder >= currentOrder)
    .slice(0, 2);
  const hiddenFutureCount = Math.max(
    0,
    events.filter((e) => e.status === 'locked_future').length - upcoming.length,
  );
  const activeArc = active[0]?.arc ?? upcoming[0]?.arc ?? 'Арка 1';

  const lines: string[] = [
    `ТАЙМЛАЙН И КАНОН: расхождение (divergence) = ${divergence}/100${campaign.freeTimelineMode ? ' · свободный режим' : ' · канонический ориентир'}. Текущая арка: ${activeArc}.`,
  ];
  if (resolved.length > 0) {
    lines.push(
      `Уже произошло по канону (до текущей даты):\n${resolved.map((e) => `- ${e.title} (${e.arc})`).join('\n')}`,
    );
  }
  if (active.length > 0) {
    lines.push(
      `Активные узлы:\n${active
        .map((e) => {
          const prob = Math.round(computeEffectiveCanonHoldProbability(e, divergence) * 100);
          return `- ${e.title} [${TIMELINE_STATUS_LABELS[e.status ?? 'active']}, шанс удержания канона ~${prob}%]: ${e.description}`;
        })
        .join('\n')}`,
    );
  }
  if (upcoming.length > 0) {
    lines.push(
      `Ближайшие вероятные ориентиры (НЕ пересказывай как жёсткий спойлер, реагируй на вмешательство игрока):\n${upcoming
        .map((e) => {
          const prob = Math.round(computeEffectiveCanonHoldProbability(e, divergence) * 100);
          return `- ~${e.title} (${e.arc}, ~${prob}%)`;
        })
        .join('\n')}`,
    );
  }

  const loreEntries = getWorldLoreEntries(world).filter((entry) => {
    if (hideSecret && entry.isSecret) return false;
    return true;
  });
  if (loreEntries.length > 0) {
    const loreSummary = loreEntries
      .slice(0, 4)
      .map((l) => `- [${LORE_CATEGORY_LABELS[l.category]}] ${l.title}: ${l.content.slice(0, 140)}`)
      .join('\n');
    lines.push(`СПРАВОЧНИК МЕХАНИК МИРА:\n${loreSummary}`);
  }

  return { promptBlock: lines.join('\n'), activeArc, hiddenFutureCount };
}

export function isCodexEntryVisibleAtDate(
  entry: CodexCharacterEntry,
  currentDateOrder: number,
  showAll: boolean,
): boolean {
  if (showAll || entry.discovered) return true;
  if (entry.availableFromDate !== undefined && entry.availableFromDate > currentDateOrder) {
    return false;
  }
  if (entry.stage === 'late' || entry.stage === 'manga' || entry.stage === 'ln') {
    return false;
  }
  return true;
}

export function findCodexCharacterMatch(
  world: WorldSchema | undefined,
  queryOrId: string,
): CodexCharacterEntry | undefined {
  const clean = queryOrId.trim().toLowerCase();
  if (!clean) return undefined;
  const codex = getWorldCodexCharacters(world);
  // Priority 1: exact ID match
  const byId = codex.find((e) => e.id.toLowerCase() === clean);
  if (byId) return byId;
  // Priority 2: exact name or alias match
  const exact = codex.find(
    (e) =>
      e.name.toLowerCase() === clean ||
      (e.aliases ?? []).some((a) => a.toLowerCase() === clean),
  );
  if (exact) return exact;
  // Priority 3: substring match against name or aliases
  return codex.find(
    (e) =>
      clean.includes(e.name.toLowerCase()) ||
      e.name.toLowerCase().includes(clean) ||
      (e.aliases ?? []).some((a) => a.length >= 2 && clean.includes(a.toLowerCase())),
  );
}

/**
 * Instantiates a CharacterProfile from a world codex entry (preserving canon identity)
 * or generates a fresh NPC profile matching the world's creationSchema.
 */
export function instantiateCharacterFromCodex(
  entry: CodexCharacterEntry,
  campaign: Campaign,
  world?: WorldSchema,
): CharacterProfile {
  const schema = world ? getEffectiveCreationSchema(world) : undefined;
  const stats: Record<string, number> = {};
  for (const s of schema?.stats ?? []) {
    const custom = entry.stats?.[s.key];
    stats[s.key] =
      typeof custom === 'number' && Number.isFinite(custom)
        ? custom
        : s.defaultValue +
          (entry.role === 'key' ? 2 : entry.role === 'notable' || entry.role === 'secondary' ? 1 : 0);
  }
  const skills: Record<string, number> = {};
  for (const sk of schema?.skills ?? []) {
    const custom = entry.skills?.[sk.key];
    skills[sk.key] =
      typeof custom === 'number' && Number.isFinite(custom)
        ? custom
        : entry.role === 'key' ? 3 : entry.role === 'notable' || entry.role === 'secondary' ? 2 : 1;
  }
  const matchedLoc = entry.defaultLocation
    ? campaign.locations.find((l) => l.name.toLowerCase() === entry.defaultLocation!.toLowerCase())
    : undefined;
  const hero = campaign.characters.find((c) => c.isPlayer);
  const importance = entry.role === 'notable' ? 'secondary' : entry.role;
  const woundSlots = entry.woundSlots ? clampWoundSlots(entry.woundSlots) : createEmptyWoundSlots();
  const profile: CharacterProfile = {
    id: `npc_cdx_${entry.id}_${Math.random().toString(36).slice(2, 5)}`,
    codexId: entry.id,
    name: entry.name,
    title: entry.title,
    isPlayer: false,
    role: 'npc',
    inParty: entry.spawnMode === 'party',
    inScene: entry.spawnMode === 'start_location' || entry.spawnMode === 'party' || true,
    portraitUrl: '',
    bio: entry.bio ?? '',
    personality: entry.personality ?? '',
    appearance: entry.appearance ?? '',
    speechStyle: entry.speechStyle,
    hiddenGoals: entry.hiddenGoals,
    gender: entry.gender,
    birthYear: entry.birthYear,
    birthMonthIndex: entry.birthMonthIndex,
    birthDay: entry.birthDay,
    ageAtStart: entry.ageAtStart,
    startYear: world?.startingYear ?? campaign.calendar.year,
    age: computeCharacterCurrentAge(
      {
        birthYear: entry.birthYear,
        birthMonthIndex: entry.birthMonthIndex,
        birthDay: entry.birthDay,
        ageAtStart: entry.ageAtStart,
        startYear: world?.startingYear ?? campaign.calendar.year,
      },
      campaign.calendar,
      world,
    ),
    npcMilestones: entry.npcMilestones
      ? entry.npcMilestones.map((m) => ({ ...m }))
      : undefined,
    appliedMilestoneIds: [],
    species: entry.species,
    wound: entry.woundStatus ?? deriveWoundStageFromSlots(woundSlots),
    woundSlots,
    nearDeath: woundSlots.severe > 0,
    worldParams: {},
    stats,
    skills,
    equipment: {},
    inventory: (() => {
      if (entry.inventory && entry.inventory.length > 0) {
        return entry.inventory.map(inventoryItemToEquipmentItem);
      }
      return (entry.items ?? []).map((name, idx) => ({
        id: `item_cdx_${idx}_${makeId('i')}`,
        name,
        slot: 'held',
        description: 'Стартовый предмет из канона.',
        quantity: 1,
      }));
    })(),
    resources: (world?.resources ?? []).map((r) => ({
      key: r.key,
      name: r.name,
      value: r.initial,
      min: r.min,
      max: r.max,
      unit: r.unit,
    })),
    techniques: (() => {
      if (entry.abilities && entry.abilities.length > 0) {
        return entry.abilities.map(abilityEntryToTechnique);
      }
      return (entry.techniques ?? []).map((name, idx) => ({
        id: `tech_cdx_${idx}_${makeId('t')}`,
        name,
        category: 'Канон',
        cost: '—',
        description: 'Базовая техника персонажа.',
        kind: 'technique',
        effectSummary: 'Базовая техника персонажа.',
      }));
    })(),
    effects: [],
    locationId: matchedLoc?.id ?? campaign.currentLocationId,
    alive: true,
    importance,
    manualOverrides: entry.lockRelations ? { lockRelations: true } : undefined,
    isVirgin: entry.isVirgin,
    partnersCount: entry.partnersCount,
    sexualHistoryNote: entry.sexualHistoryNote,
    sexualHistorySecret: entry.sexualHistorySecret,
    bodyMeasurements: (() => {
      if (entry.bodyMeasurements) {
        const zones =
          entry.bodyMeasurements.zones && entry.bodyMeasurements.zones.length > 0
            ? entry.bodyMeasurements.zones.map((z) => ({ ...z }))
            : entry.profileZones?.map((z) => ({
                id: z.id,
                label: z.label,
                value: z.value,
                isSecret: z.isSecret,
              }));
        return {
          ...entry.bodyMeasurements,
          zones,
        };
      }
      if (entry.profileZones && entry.profileZones.length > 0) {
        return {
          isSecret: entry.isSecret === true,
          zones: entry.profileZones.map((z) => ({
            id: z.id,
            label: z.label,
            value: z.value,
            isSecret: z.isSecret,
          })),
        };
      }
      return undefined;
    })(),
    notes: [
      `Статус на старте: ${entry.statusAtStart}${entry.ageAtStart !== undefined ? ` · возраст ~${entry.ageAtStart}` : ''}`,
      entry.familySummary ? `Семья: ${entry.familySummary}` : '',
      entry.scheduleSummary ? `Распорядок: ${entry.scheduleSummary}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    chronology: [
      {
        id: makeId('chr'),
        dateLabel: `День ${campaign.calendar.day}, ${campaign.calendar.year} г.`,
        note: `Появление в сцене (${CODEX_STAGE_LABELS[entry.stage]}).`,
      },
    ],
  };
  profile.romanceState = createDefaultNpcRomanceState(profile, hero?.id);
  return profile;
}

/**
 * When re-encountering a canon NPC, preserves biography, family, base stats/skills
 * and only brings them into scene while keeping existing run statuses/effects/locks intact.
 */
export function syncCanonNpcOnEncounter(
  existing: CharacterProfile,
  codexEntry: CodexCharacterEntry,
): CharacterProfile {
  return {
    ...existing,
    codexId: existing.codexId ?? codexEntry.id,
    inScene: true,
    bio: existing.bio || codexEntry.bio || '',
    personality: existing.personality || codexEntry.personality || '',
    appearance: existing.appearance || codexEntry.appearance || '',
    manualOverrides:
      existing.manualOverrides?.lockRelations || codexEntry.lockRelations
        ? { ...(existing.manualOverrides ?? {}), lockRelations: true }
        : existing.manualOverrides,
  };
}

export function resolveOrGenerateNpc(
  world: WorldSchema | undefined,
  campaign: Campaign,
  nameOrDesc: string,
): { character: CharacterProfile; fromCodex: boolean; codexId?: string } {
  const match = findCodexCharacterMatch(world, nameOrDesc);
  if (match) {
    const existing = campaign.characters.find(
      (c) => c.codexId === match.id || c.name.toLowerCase() === match.name.toLowerCase(),
    );
    if (existing) {
      return {
        character: syncCanonNpcOnEncounter(existing, match),
        fromCodex: true,
        codexId: match.id,
      };
    }
    return {
      character: instantiateCharacterFromCodex(match, campaign, world),
      fromCodex: true,
      codexId: match.id,
    };
  }

  // Fallback: fresh NPC generated strictly according to world creationSchema
  const fallbackEntry: CodexCharacterEntry = {
    id: makeId('gen'),
    name: nameOrDesc.split(/[,.—-]/)[0]?.trim().slice(0, 48) || 'Новый персонаж',
    title: 'Случайный встречный',
    role: 'secondary',
    stage: 'early',
    statusAtStart: 'Встречен в текущей сцене',
    bio: nameOrDesc.trim(),
    personality: 'Осторожный, наблюдает за ситуацией.',
  };
  const char = instantiateCharacterFromCodex(fallbackEntry, campaign, world);
  delete char.codexId;
  return { character: char, fromCodex: false };
}

export function exportWorldNpcAsJson(entry: CodexCharacterEntry, world?: WorldSchema): void {
  const safeSlug =
    entry.name
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'npc';
  const payload = {
    kind: 'banshee_world_npc',
    worldId: world?.id,
    worldTitle: world?.title,
    exportedAt: new Date().toISOString(),
    npc: entry,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `world-npc-${safeSlug}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importWorldNpcFromJson(
  rawText: string,
): { entry?: CodexCharacterEntry; error?: string } {
  try {
    const parsed: unknown = JSON.parse(rawText);
    const candidate = isRecord(parsed)
      ? isRecord(parsed.npc)
        ? parsed.npc
        : isRecord(parsed.character)
          ? parsed.character
          : parsed
      : null;
    if (!candidate || typeof candidate.name !== 'string' || !candidate.name.trim()) {
      return { error: 'JSON не похож на карточку NPC (отсутствует имя).' };
    }
    const sanitized = sanitizeCodexCharacters([candidate]);
    if (sanitized.length === 0) {
      return { error: 'Не удалось прочитать карточку NPC.' };
    }
    return { entry: { ...sanitized[0], id: makeId('cdx') } };
  } catch {
    return { error: 'Ошибка синтаксиса JSON.' };
  }
}

function hasLiveApiKey(settings: ApiSettings | undefined): boolean {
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

export async function generateWorldNpcsWithAi(
  world: WorldSchema,
  apiSettings: ApiSettings | undefined,
  count: number,
  hint: string,
): Promise<{ entries: CodexCharacterEntry[]; usedFallback: boolean; error?: string }> {
  const safeCount = Math.min(5, Math.max(1, Math.round(count)));
  const schema = getEffectiveCreationSchema(world);
  const statKeys = schema.stats.map((s) => `${s.key} (${s.name}, ${s.min}-${s.max})`).join(', ');
  const skillKeys = schema.skills.map((sk) => `${sk.key} (${sk.name})`).join(', ');
  const tierHint = schema.statTiers.map((t) => `${t.min}-${t.max}: ${t.label}`).join('; ');
  const factions = (world.startingFactions ?? []).map((f) => f.name).join(', ');
  const locations = (world.startingLocations ?? []).map((l) => l.name).join(', ');

  if (apiSettings && hasLiveApiKey(apiSettings)) {
    const messages: LlmMessage[] = [
      {
        role: 'system',
        content: [
          `Ты создаёшь ${safeCount} проработанных NPC для мира «${world.title}» (${world.genre}).`,
          `Характеристики мира: ${statKeys}.`,
          `Ранги (тиры): ${tierHint}.`,
          `Навыки: ${skillKeys}.`,
          factions ? `Фракции: ${factions}.` : '',
          locations ? `Локации: ${locations}.` : '',
          'Верни ТОЛЬКО JSON-массив объектов вида:',
          '[{"name":"","aliases":[],"title":"","role":"key|secondary|background|notable","stage":"early|mid|late|manga|ln","gender":"","ageAtStart":22,"species":"","defaultLocation":"","statusAtStart":"","appearance":"","personality":"","bio":"","speechStyle":"","hiddenGoals":"","scheduleSummary":"","familySummary":"","spawnMode":"in_world|start_location|party","spoilerArc":"","stats":{},"skills":{},"techniques":[],"items":[]}]',
        ]
          .filter(Boolean)
          .join('\n'),
      },
      {
        role: 'user',
        content: hint.trim() || `Создай ${safeCount} выразительных NPC для стартовой арки мира.`,
      },
    ];
    const res = await sendWithFallback(apiSettings, messages, 'game');
    if (!res.error && res.text.trim()) {
      try {
        const fenced = res.text.match(/```(?:json)?\s*([\s\S]*?)```/i);
        const body = fenced?.[1]?.trim() ?? res.text.trim();
        const start = body.indexOf('[');
        const end = body.lastIndexOf(']');
        if (start !== -1 && end > start) {
          const parsed: unknown = JSON.parse(body.slice(start, end + 1));
          const entries = sanitizeCodexCharacters(parsed).map((e, idx) => ({
            ...e,
            id: makeId(`cdx_ai_${idx}`),
            discovered: false,
          }));
          if (entries.length > 0) {
            return { entries: entries.slice(0, safeCount), usedFallback: false };
          }
        }
      } catch {
        // Fall through to deterministic schema-based generation
      }
    }
  }

  // Schema-accurate local fallback (zero stubs, real usable NPCs matching creationSchema)
  const rolesPool: CodexCharacterRole[] = ['key', 'notable', 'secondary', 'background', 'secondary'];
  const locPool = (world.startingLocations ?? []).map((l) => l.name);
  const facPool = (world.startingFactions ?? []).map((f) => f.name);
  const fallbackNames = ['Каору Таки', 'Рэн Мисаки', 'Акира Хосоно', 'Юми Сэйдо', 'Харт Веллар'];
  const entries: CodexCharacterEntry[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const role = rolesPool[i % rolesPool.length];
    const stats: Record<string, number> = {};
    for (const s of schema.stats) {
      stats[s.key] = Math.min(s.max, s.defaultValue + (role === 'key' ? 3 : role === 'notable' ? 2 : 1));
    }
    const skills: Record<string, number> = {};
    for (const sk of schema.skills) {
      skills[sk.key] = role === 'key' ? 3 : 2;
    }
    const fac = facPool[i % Math.max(1, facPool.length)];
    entries.push({
      id: makeId(`cdx_gen_${i}`),
      name: fallbackNames[i % fallbackNames.length],
      title: fac ? `Представитель: ${fac}` : `Фигура мира «${world.title}»`,
      role,
      stage: i >= 3 ? 'mid' : 'early',
      statusAtStart: 'Активен в текущем районе',
      ageAtStart: 19 + i * 4,
      defaultLocation: locPool[i % Math.max(1, locPool.length)] ?? world.defaultLocation,
      appearance: 'Запоминающийся силуэт, аккуратная дорожная одежда.',
      personality: i % 2 === 0 ? 'Сдержанный и наблюдательный.' : 'Прямолинейный, ценит дело.',
      bio: hint.trim()
        ? `Создан по запросу: ${hint.trim()}`
        : `Действует в интересах локального круга${fac ? ` и фракции «${fac}»` : ''}.`,
      stats,
      skills,
      discovered: false,
      spawnMode: i === 0 ? 'start_location' : 'in_world',
      spoilerArc: i >= 3 ? 'Арка 2' : 'Арка 1',
    });
  }
  return { entries, usedFallback: true };
}

export function exportCharacterAsJson(character: CharacterProfile, world?: WorldSchema): void {
  const safeSlug =
    character.name
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'character';
  const payload = {
    kind: 'banshee_character',
    worldId: world?.id,
    worldTitle: world?.title,
    exportedAt: new Date().toISOString(),
    character,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `character-${safeSlug}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

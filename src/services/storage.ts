import {
  SCHEMA_VERSION,
  type ApiProfile,
  type AppState,
  type Campaign,
  type CampaignModules,
  type CharacterProfile,
  type CustomWorldParamReviewStatus,
  type GmBalanceReview,
  type ImageApiConfig,
  type MediaAttachment,
  type ReadingSettings,
} from '../types/index.ts';
import { INITIAL_STATE } from '../data/seedState.ts';
import { migrateWorldSchema } from './worlds.ts';
import { DEFAULT_IMAGE_API_CONFIG } from './imageGenerator.ts';
import { isSafeAvatarUrl } from './avatar.ts';
import { sanitizeWorldRealism } from './worldSwitches.ts';
import {
  sanitizeBodyMeasurements,
  sanitizeBodySensitivity,
  sanitizeIsVirgin,
  sanitizeMaritalStatus,
  sanitizePartnersCount,
} from '../data/fetishCatalog.ts';
import {
  getReadableQuestTitle,
  isRawQuestId,
  migrateWoundSlots,
} from './wounds.ts';
import { sanitizeNpcRomanceState } from './romance.ts';
import { sanitizeTimelineEvents } from './canonTimeline.ts';
import { sanitizeCalendarEvents } from './calendarEvents.ts';
import {
  sanitizeEvolutionSource,
  sanitizeNpcMilestones,
} from './npcEvolution.ts';

const STORAGE_KEY = 'banshee_chronicle_state_v1';
const CORRUPT_BACKUP_KEY = 'banshee_chronicle_corrupt_backup_v1';

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const domErr = err as { name?: string; code?: number };
  return (
    domErr.name === 'QuotaExceededError' ||
    domErr.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    domErr.code === 22 ||
    domErr.code === 1014
  );
}

const DEFAULT_MODULES: CampaignModules = {
  difficulty: 'medium',
  ironMan: false,
  ironManLockedOut: false,
  lifestyleEnabled: false,
  familyTreeEnabled: false,
  relayEnabled: true,
  mercyEnabled: true,
  mercyChance: 35,
  mercyUsedCount: 0,
  gachaSetupPending: false,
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
  adultContent: {
    enabled: false,
    frequency: 0,
  },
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
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asArray<T>(value: unknown, fallback: T[]): T[] {
  return Array.isArray(value) ? (value as T[]) : fallback;
}

function migrateProfile(raw: unknown, idx: number): ApiProfile | null {
  if (!isRecord(raw)) return null;
  const presetRaw = raw.preset;
  const preset: ApiProfile['preset'] =
    presetRaw === 'gemini' ||
    presetRaw === 'deepseek' ||
    presetRaw === 'openrouter' ||
    presetRaw === 'groq' ||
    presetRaw === 'custom'
      ? presetRaw
      : 'openrouter';

  return {
    id: asString(raw.id, `prof_migrated_${idx}`),
    name: asString(raw.name, `Профиль ${idx + 1}`),
    preset,
    baseUrl: asString(raw.baseUrl, 'https://openrouter.ai/api/v1'),
    apiKey: asString(raw.apiKey, ''),
    modelId: asString(raw.modelId, 'google/gemini-2.5-flash'),
    temperature: Math.min(Math.max(asNumber(raw.temperature, 0.85), 0), 2),
    maxTokens: Math.min(Math.max(asNumber(raw.maxTokens, 1600), 128), 32768),
    enabled: asBoolean(raw.enabled, true),
    priority: Math.max(1, asNumber(raw.priority, idx + 1)),
  };
}

function migrateCharacter(raw: unknown, idx: number): CharacterProfile | null {
  if (!isRecord(raw)) return null;
  const migratedWounds = Array.isArray(raw.wounds)
    ? (raw.wounds.filter(isRecord) as unknown as NonNullable<CharacterProfile['wounds']>)
    : undefined;
  const migratedWoundState = migrateWoundSlots(raw.woundSlots, raw.wound, migratedWounds);

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  return {
    id: rawId || `char_${idx}_${Date.now()}`,
    name: asString(raw.name, 'Безымянный персонаж'),
    title: asString(raw.title, ''),
    isPlayer: asBoolean(raw.isPlayer, idx === 0),
    role: raw.role === 'player' || raw.role === 'npc' ? raw.role : asBoolean(raw.isPlayer, idx === 0) ? 'player' : 'npc',
    inParty: asBoolean(raw.inParty, idx === 0),
    inScene: asBoolean(raw.inScene, idx === 0),
    portraitUrl: (() => {
      const rawUrl = asString(raw.portraitUrl, '');
      return rawUrl && isSafeAvatarUrl(rawUrl) ? rawUrl : '';
    })(),
    avatarUrl: (() => {
      if (typeof raw.avatarUrl !== 'string') return undefined;
      const trimmed = raw.avatarUrl.trim();
      if (!trimmed) return '';
      return isSafeAvatarUrl(trimmed) ? trimmed : '';
    })(),
    bio: asString(raw.bio, ''),
    personality: asString(raw.personality, ''),
    appearance: asString(raw.appearance, ''),
    wound: migratedWoundState.stage,
    woundSlots: migratedWoundState.slots,
    nearDeath:
      typeof raw.nearDeath === 'boolean' ? raw.nearDeath : migratedWoundState.nearDeath,
    worldParams: isRecord(raw.worldParams)
      ? (raw.worldParams as Record<string, string>)
      : {},
    customWorldParams: (() => {
      if (!isRecord(raw.customWorldParams)) return undefined;
      const result: NonNullable<CharacterProfile['customWorldParams']> = {};
      for (const [key, val] of Object.entries(raw.customWorldParams)) {
        if (!isRecord(val)) continue;
        const rawStatus = val.status;
        const status =
          rawStatus === 'approved' ||
          rawStatus === 'adjusted' ||
          rawStatus === 'rejected' ||
          rawStatus === 'unverified'
            ? rawStatus
            : 'unverified';
        result[key] = {
          groupKey: asString(val.groupKey, key),
          groupLabel: asString(val.groupLabel, key),
          name: asString(val.name, ''),
          description: asString(val.description, ''),
          bonus: typeof val.bonus === 'string' ? val.bonus : undefined,
          status,
          reviewReason: typeof val.reviewReason === 'string' ? val.reviewReason : undefined,
          suggestedName: typeof val.suggestedName === 'string' ? val.suggestedName : undefined,
          suggestedDescription:
            typeof val.suggestedDescription === 'string' ? val.suggestedDescription : undefined,
          suggestedBonus: typeof val.suggestedBonus === 'string' ? val.suggestedBonus : undefined,
          appliedAdjustment:
            typeof val.appliedAdjustment === 'boolean' ? val.appliedAdjustment : undefined,
        };
      }
      return Object.keys(result).length > 0 ? result : undefined;
    })(),
    stats: isRecord(raw.stats) ? (raw.stats as Record<string, number>) : {},
    skills: isRecord(raw.skills) ? (raw.skills as Record<string, number>) : {},
    equipment: isRecord(raw.equipment)
      ? (raw.equipment as CharacterProfile['equipment'])
      : {},
    inventory: asArray(raw.inventory, []).filter(isRecord) as unknown as CharacterProfile['inventory'],
    resources: asArray<unknown>(raw.resources, [])
      .filter(isRecord)
      .map((r, rIdx) => {
        const min = asNumber(r.min, 0);
        const max = Math.max(min, asNumber(r.max, 100));
        const value = Math.min(Math.max(asNumber(r.value, max), min), max);
        const rawRule = r.recoveryRule;
        const recoveryRule =
          rawRule === 'manual' ||
          rawRule === 'turn' ||
          rawRule === 'rest' ||
          rawRule === 'daily'
            ? rawRule
            : undefined;
        const rawReview = isRecord(r.gmReview) ? r.gmReview : null;
        const reviewStatus: CustomWorldParamReviewStatus | null =
          rawReview?.status === 'unverified' ||
          rawReview?.status === 'approved' ||
          rawReview?.status === 'adjusted' ||
          rawReview?.status === 'rejected'
            ? rawReview.status
            : null;
        const gmReview: GmBalanceReview | undefined =
          rawReview && reviewStatus
            ? {
                status: reviewStatus,
                reason: typeof rawReview.reason === 'string' ? rawReview.reason : undefined,
                suggestedName:
                  typeof rawReview.suggestedName === 'string'
                    ? rawReview.suggestedName
                    : undefined,
                suggestedDescription:
                  typeof rawReview.suggestedDescription === 'string'
                    ? rawReview.suggestedDescription
                    : undefined,
                suggestedModifier:
                  typeof rawReview.suggestedModifier === 'string'
                    ? rawReview.suggestedModifier
                    : undefined,
                suggestedCost:
                  typeof rawReview.suggestedCost === 'string'
                    ? rawReview.suggestedCost
                    : undefined,
                appliedAdjustment:
                  typeof rawReview.appliedAdjustment === 'boolean'
                    ? rawReview.appliedAdjustment
                    : undefined,
              }
            : undefined;
        return {
          key: asString(r.key, `res_${rIdx}`),
          name: asString(r.name, 'Ресурс'),
          value,
          min,
          max,
          unit: asString(r.unit, ''),
          color: typeof r.color === 'string' ? r.color : undefined,
          icon: typeof r.icon === 'string' ? r.icon : undefined,
          recoveryRule,
          isCustom: typeof r.isCustom === 'boolean' ? r.isCustom : undefined,
          gmReview,
        };
      }),
    techniques: asArray(raw.techniques, []).filter(isRecord) as unknown as CharacterProfile['techniques'],
    effects: asArray(raw.effects, []).filter(isRecord) as unknown as CharacterProfile['effects'],
    relationship: typeof raw.relationship === 'string' ? raw.relationship : undefined,
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    locationId: typeof raw.locationId === 'string' ? raw.locationId : undefined,
    alive: asBoolean(raw.alive, true),
    importance:
      raw.importance === 'background' || raw.importance === 'secondary' || raw.importance === 'key'
        ? raw.importance
        : undefined,
    gender: typeof raw.gender === 'string' ? raw.gender : undefined,
    birthDate: typeof raw.birthDate === 'string' ? raw.birthDate : undefined,
    birthYear:
      typeof raw.birthYear === 'number' && Number.isFinite(raw.birthYear)
        ? Math.round(raw.birthYear)
        : undefined,
    birthMonthIndex:
      typeof raw.birthMonthIndex === 'number' && Number.isFinite(raw.birthMonthIndex)
        ? Math.max(0, Math.round(raw.birthMonthIndex))
        : undefined,
    birthDay:
      typeof raw.birthDay === 'number' && Number.isFinite(raw.birthDay)
        ? Math.min(31, Math.max(1, Math.round(raw.birthDay)))
        : undefined,
    age:
      typeof raw.age === 'number' && Number.isFinite(raw.age)
        ? Math.max(0, Math.round(raw.age))
        : undefined,
    ageAtStart:
      typeof raw.ageAtStart === 'number' && Number.isFinite(raw.ageAtStart)
        ? Math.max(0, Math.round(raw.ageAtStart))
        : undefined,
    startYear:
      typeof raw.startYear === 'number' && Number.isFinite(raw.startYear)
        ? Math.round(raw.startYear)
        : undefined,
    species:
      typeof raw.species === 'string' && raw.species.trim()
        ? raw.species
        : typeof raw.race === 'string' && raw.race.trim()
          ? raw.race
          : undefined,
    subspecies: typeof raw.subspecies === 'string' ? raw.subspecies : undefined,
    count: typeof raw.count === 'number' && Number.isFinite(raw.count) ? Math.max(1, Math.round(raw.count)) : undefined,
    speechStyle: typeof raw.speechStyle === 'string' ? raw.speechStyle : undefined,
    hiddenGoals: typeof raw.hiddenGoals === 'string' ? raw.hiddenGoals : undefined,
    appearanceTags: Array.isArray(raw.appearanceTags)
      ? raw.appearanceTags.filter((t): t is string => typeof t === 'string')
      : undefined,
    attractiveness:
      typeof raw.attractiveness === 'number' && Number.isFinite(raw.attractiveness)
        ? Math.min(100, Math.max(0, Math.round(raw.attractiveness)))
        : undefined,
    opennessStyle:
      typeof raw.opennessStyle === 'number' && Number.isFinite(raw.opennessStyle)
        ? Math.min(100, Math.max(0, Math.round(raw.opennessStyle)))
        : undefined,
    physique: typeof raw.physique === 'string' ? raw.physique : undefined,
    physiqueBonus: typeof raw.physiqueBonus === 'string' ? raw.physiqueBonus : undefined,
    intimacyPreferences:
      typeof raw.intimacyPreferences === 'string' ? raw.intimacyPreferences : undefined,
    intimacyBoundaries:
      typeof raw.intimacyBoundaries === 'string' ? raw.intimacyBoundaries : undefined,
    pregnancy: isRecord(raw.pregnancy)
      ? {
          isPregnant: asBoolean(raw.pregnancy.isPregnant, false),
          conceptionTurn:
            typeof raw.pregnancy.conceptionTurn === 'number' &&
            Number.isFinite(raw.pregnancy.conceptionTurn)
              ? Math.round(raw.pregnancy.conceptionTurn)
              : undefined,
          conceptionDay:
            typeof raw.pregnancy.conceptionDay === 'number' &&
            Number.isFinite(raw.pregnancy.conceptionDay)
              ? Math.max(1, Math.round(raw.pregnancy.conceptionDay))
              : undefined,
          dueDay:
            typeof raw.pregnancy.dueDay === 'number' && Number.isFinite(raw.pregnancy.dueDay)
              ? Math.max(1, Math.round(raw.pregnancy.dueDay))
              : undefined,
          partnerId: typeof raw.pregnancy.partnerId === 'string' ? raw.pregnancy.partnerId : undefined,
          partnerName:
            typeof raw.pregnancy.partnerName === 'string' ? raw.pregnancy.partnerName : undefined,
          note: typeof raw.pregnancy.note === 'string' ? raw.pregnancy.note : undefined,
        }
      : undefined,
    maritalStatus: sanitizeMaritalStatus(raw.maritalStatus),
    libidoLevel: asBoolean(raw.isPlayer, false)
      ? undefined
      : typeof raw.libidoLevel === 'number' && Number.isFinite(raw.libidoLevel)
        ? Math.min(100, Math.max(0, Math.round(raw.libidoLevel)))
        : typeof raw.sexDrive === 'number' && Number.isFinite(raw.sexDrive)
          ? Math.min(100, Math.max(0, Math.round(raw.sexDrive)))
          : undefined,
    fetishes: Array.isArray(raw.fetishes)
      ? raw.fetishes.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : undefined,
    bodySensitivity: sanitizeBodySensitivity(raw.bodySensitivity),
    isVirgin: sanitizeIsVirgin(raw.isVirgin),
    partnersCount: sanitizePartnersCount(raw.partnersCount),
    sexualHistoryNote:
      typeof raw.sexualHistoryNote === 'string' && raw.sexualHistoryNote.trim()
        ? raw.sexualHistoryNote.trim()
        : undefined,
    sexualHistorySecret:
      typeof raw.sexualHistorySecret === 'boolean' ? raw.sexualHistorySecret : undefined,
    bodyMeasurements: sanitizeBodyMeasurements(raw.bodyMeasurements),
    relations: Array.isArray(raw.relations)
      ? raw.relations
          .filter(isRecord)
          .filter((entry) => typeof entry.targetId === 'string')
          .map((entry, rIdx) => ({
            id: asString(entry.id, `rel_${idx}_${rIdx}`),
            targetId: asString(entry.targetId, ''),
            facets: Array.isArray(entry.facets)
              ? entry.facets.filter((f): f is string => typeof f === 'string').slice(0, 3)
              : [],
            note: typeof entry.note === 'string' ? entry.note : undefined,
            isSecret: typeof entry.isSecret === 'boolean' ? entry.isSecret : undefined,
            trust:
              typeof entry.trust === 'number' && Number.isFinite(entry.trust)
                ? Math.min(100, Math.max(-100, Math.round(entry.trust)))
                : undefined,
            locked: typeof entry.locked === 'boolean' ? entry.locked : undefined,
          }))
      : undefined,
    family: Array.isArray(raw.family)
      ? (raw.family
          .filter(isRecord)
          .filter((entry) => typeof entry.targetId === 'string')
          .map((entry, fIdx) => {
            const rt = entry.relationType;
            const relationType =
              rt === 'parent' || rt === 'spouse' || rt === 'child' || rt === 'sibling'
                ? rt
                : 'sibling';
            return {
              id: asString(entry.id, `fam_${idx}_${fIdx}`),
              targetId: asString(entry.targetId, ''),
              relationType,
              note: typeof entry.note === 'string' ? entry.note : undefined,
              autoGenerated: typeof entry.autoGenerated === 'boolean' ? entry.autoGenerated : undefined,
            };
          }))
      : undefined,
    schedule: Array.isArray(raw.schedule)
      ? (raw.schedule.filter(isRecord) as unknown as CharacterProfile['schedule'])
      : undefined,
    goals: Array.isArray(raw.goals)
      ? (raw.goals.filter(isRecord) as unknown as CharacterProfile['goals'])
      : undefined,
    wounds: migratedWounds,
    manualOverrides: isRecord(raw.manualOverrides)
      ? Object.fromEntries(
          Object.entries(raw.manualOverrides).filter(
            (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
          ),
        )
      : undefined,
    originId: typeof raw.originId === 'string' ? raw.originId : undefined,
    combatStyleId: typeof raw.combatStyleId === 'string' ? raw.combatStyleId : undefined,
    weaknessId: typeof raw.weaknessId === 'string' ? raw.weaknessId : undefined,
    progressionXp: isRecord(raw.progressionXp)
      ? Object.fromEntries(
          Object.entries(raw.progressionXp).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === 'number' && Number.isFinite(entry[1]),
          ),
        )
      : undefined,
    attachments: Array.isArray(raw.attachments)
      ? (raw.attachments.filter(isRecord) as unknown as CharacterProfile['attachments'])
      : undefined,
    romanceState: sanitizeNpcRomanceState(raw.romanceState),
    codexId: typeof raw.codexId === 'string' && raw.codexId.trim() ? raw.codexId.trim() : undefined,
    npcMilestones: (() => {
      const parsed = sanitizeNpcMilestones(raw.npcMilestones);
      return parsed.length > 0 ? parsed : undefined;
    })(),
    appliedMilestoneIds: Array.isArray(raw.appliedMilestoneIds)
      ? raw.appliedMilestoneIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : undefined,
    chronology: Array.isArray(raw.chronology)
      ? raw.chronology
          .filter(isRecord)
          .filter((e) => typeof e.note === 'string' && e.note.trim().length > 0)
          .map((e, eIdx) => ({
            id: asString(e.id, `chr_${idx}_${eIdx}`),
            dateLabel: asString(e.dateLabel, 'Событие'),
            note: String(e.note).trim(),
            source: typeof e.source === 'string' && e.source.trim() ? e.source.trim() : undefined,
            evolutionSource: sanitizeEvolutionSource(e.evolutionSource),
            milestoneId:
              typeof e.milestoneId === 'string' && e.milestoneId.trim()
                ? e.milestoneId.trim()
                : undefined,
            reason: typeof e.reason === 'string' && e.reason.trim() ? e.reason.trim() : undefined,
            revertSnapshot: isRecord(e.revertSnapshot)
              ? (e.revertSnapshot as CharacterProfile['chronology'] extends (infer T)[] | undefined
                  ? T extends { revertSnapshot?: infer S }
                    ? S
                    : never
                  : never)
              : undefined,
            reverted: typeof e.reverted === 'boolean' ? e.reverted : undefined,
          }))
      : undefined,
  };
}

export function migrateCampaign(raw: unknown, idx = 0): { campaign: Campaign; migrated: boolean } | null {
  if (!isRecord(raw)) return null;
  const now = new Date().toISOString();
  let migrated = false;

  const rawModules = isRecord(raw.modules) ? raw.modules : null;
  if (!rawModules) migrated = true;
  const rawToggles =
    rawModules && isRecord(rawModules.worldRuleToggles)
      ? rawModules.worldRuleToggles
      : null;
  if (!rawToggles) migrated = true;

  const compRaw = rawModules?.compressionLevel;
  const compressionLevel: CampaignModules['compressionLevel'] =
    compRaw === 'none' || compRaw === 'gentle' || compRaw === 'dense' || compRaw === 'hard'
      ? compRaw
      : DEFAULT_MODULES.compressionLevel;

  const diffRaw = rawModules?.difficulty;
  const parsedDifficulty: NonNullable<CampaignModules['difficulty']> =
    diffRaw === 'no_rules' ||
    diffRaw === 'easy' ||
    diffRaw === 'medium' ||
    diffRaw === 'hard' ||
    diffRaw === 'nightmare'
      ? diffRaw
      : 'medium';
  const ironMan = asBoolean(rawModules?.ironMan, false);
  const ironManLockedOut = asBoolean(rawModules?.ironManLockedOut, false);
  const modules: CampaignModules = {
    difficulty: ironMan ? 'nightmare' : parsedDifficulty,
    ironMan,
    ironManLockedOut,
    lifestyleEnabled: asBoolean(rawModules?.lifestyleEnabled, false),
    familyTreeEnabled: asBoolean(rawModules?.familyTreeEnabled, false),
    relayEnabled: asBoolean(rawModules?.relayEnabled, DEFAULT_MODULES.relayEnabled),
    mercyEnabled: asBoolean(rawModules?.mercyEnabled, DEFAULT_MODULES.mercyEnabled),
    mercyChance: Math.min(Math.max(asNumber(rawModules?.mercyChance, DEFAULT_MODULES.mercyChance), 0), 100),
    mercyUsedCount: Math.max(0, Math.round(asNumber(rawModules?.mercyUsedCount, 0))),
    gachaSetupPending: asBoolean(rawModules?.gachaSetupPending, false),
    compressionLevel,
    worldRuleToggles: {
      antiMetagame: asBoolean(rawToggles?.antiMetagame, DEFAULT_MODULES.worldRuleToggles.antiMetagame),
      gachaSystem: asBoolean(rawToggles?.gachaSystem, DEFAULT_MODULES.worldRuleToggles.gachaSystem),
      hardcoreWounds: asBoolean(rawToggles?.hardcoreWounds, DEFAULT_MODULES.worldRuleToggles.hardcoreWounds),
      slowTravel: asBoolean(rawToggles?.slowTravel, DEFAULT_MODULES.worldRuleToggles.slowTravel),
      scarceResources: asBoolean(rawToggles?.scarceResources, DEFAULT_MODULES.worldRuleToggles.scarceResources),
      dynamicFactions: asBoolean(rawToggles?.dynamicFactions, DEFAULT_MODULES.worldRuleToggles.dynamicFactions),
      dynamicReputation: asBoolean(rawToggles?.dynamicReputation, true),
    },
    customPromptNote: asString(rawModules?.customPromptNote, ''),
    adultContent: (() => {
      const rawAdult = isRecord(rawModules?.adultContent) ? rawModules.adultContent : null;
      return {
        enabled: asBoolean(rawAdult?.enabled, false),
        frequency: Math.min(Math.max(asNumber(rawAdult?.frequency, 0), 0), 100),
      };
    })(),
    loveAtFirstSight: (() => {
      const rawLove = isRecord(rawModules?.loveAtFirstSight) ? rawModules.loveAtFirstSight : null;
      return {
        enabled: asBoolean(rawLove?.enabled, false),
        chance: Math.min(Math.max(asNumber(rawLove?.chance, 20), 0), 100),
        oppositeGenderOnly: asBoolean(rawLove?.oppositeGenderOnly, true),
        cooldownTurns: Math.min(Math.max(asNumber(rawLove?.cooldownTurns, 6), 0), 100),
        maxTriggers: Math.min(Math.max(asNumber(rawLove?.maxTriggers, 3), 0), 50),
        triggeredCount: Math.max(0, asNumber(rawLove?.triggeredCount, 0)),
        lastTriggeredTurn: asNumber(rawLove?.lastTriggeredTurn, -999),
      };
    })(),
    worldRevolvesAroundYou: asBoolean(rawModules?.worldRevolvesAroundYou, false),
    realismSettings: sanitizeWorldRealism(rawModules?.realismSettings),
  };

  const rawCalendar = isRecord(raw.calendar) ? raw.calendar : null;
  if (!rawCalendar) migrated = true;

  const rawCharacters = Array.isArray(raw.characters) ? raw.characters : [];
  if (!Array.isArray(raw.characters)) migrated = true;
  const seenCharIds = new Set<string>();
  const characters = rawCharacters
    .map((entry, cIdx) => {
      if (isRecord(entry) && (typeof entry.alive !== 'boolean' || !Array.isArray(entry.techniques))) {
        migrated = true;
      }
      const ch = migrateCharacter(entry, cIdx);
      if (!ch) return null;
      if (seenCharIds.has(ch.id)) {
        migrated = true;
        let suffix = 1;
        let candidate = `${ch.id}_${suffix}`;
        while (seenCharIds.has(candidate)) {
          suffix += 1;
          candidate = `${ch.id}_${suffix}`;
        }
        seenCharIds.add(candidate);
        return { ...ch, id: candidate };
      }
      seenCharIds.add(ch.id);
      return ch;
    })
    .filter((entry): entry is CharacterProfile => entry !== null);

  if (
    !Array.isArray(raw.memories) ||
    !Array.isArray(raw.offscreenEvents) ||
    !Array.isArray(raw.gallery) ||
    !Array.isArray(raw.gmChat) ||
    !Array.isArray(raw.calendarEvents) ||
    !Array.isArray(raw.gmAuditLog) ||
    !Array.isArray(raw.gmPendingBatches) ||
    typeof raw.gmControlMode !== 'string' ||
    typeof raw.deathCount !== 'number'
  ) {
    migrated = true;
  }

  const locations = asArray<Campaign['locations'][number]>(raw.locations, []).filter(isRecord) as unknown as Campaign['locations'];
  const validLocIds = new Set(locations.map((l) => l.id));
  const rawLocationId = asString(raw.currentLocationId, locations[0]?.id ?? 'loc_start');
  const currentLocationId =
    locations.length > 0 && !validLocIds.has(rawLocationId)
      ? locations[0].id
      : rawLocationId;
  if (rawLocationId !== currentLocationId) migrated = true;

  const normalizedCharacters = characters.map((ch) => {
    if (locations.length > 0 && ch.locationId && !validLocIds.has(ch.locationId)) {
      migrated = true;
      return { ...ch, locationId: currentLocationId };
    }
    return ch;
  });

  const factions = asArray<unknown>(raw.factions, [])
    .filter(isRecord)
    .map((fac, fIdx) => {
      const rawFacLoc = typeof fac.locationId === 'string' ? fac.locationId : undefined;
      const fallbackLoc = locations[fIdx % Math.max(1, locations.length)]?.id;
      const locationId =
        locations.length > 0
          ? rawFacLoc && validLocIds.has(rawFacLoc)
            ? rawFacLoc
            : fallbackLoc
          : rawFacLoc;
      if (rawFacLoc !== locationId) migrated = true;
      return {
        ...(fac as unknown as Campaign['factions'][number]),
        id: asString(fac.id, `fac_${fIdx}_${Date.now()}`),
        name: asString(fac.name, `Фракция ${fIdx + 1}`),
        summary: asString(fac.summary, ''),
        attitude: Math.min(Math.max(asNumber(fac.attitude, 0), -100), 100),
        influence: Math.min(Math.max(asNumber(fac.influence, 30), 0), 100),
        status: asString(fac.status, ''),
        locationId,
        internalRift: typeof fac.internalRift === 'string' ? fac.internalRift : undefined,
        outsiderStance: typeof fac.outsiderStance === 'string' ? fac.outsiderStance : undefined,
        playerReputation:
          typeof fac.playerReputation === 'number' && Number.isFinite(fac.playerReputation)
            ? Math.min(100, Math.max(-100, Math.round(fac.playerReputation)))
            : undefined,
      };
    });

  const turns = (asArray<Campaign['turns'][number]>(raw.turns, []) as unknown[])
    .filter((item): item is Campaign['turns'][number] => isRecord(item) && typeof item.text === 'string')
    .map((t) => {
      if (!Array.isArray(t.attachments)) return t;
      const validAttachments: MediaAttachment[] = t.attachments.filter(
        (a): a is MediaAttachment =>
          isRecord(a) && typeof a.id === 'string' && typeof a.indexedDbKey === 'string',
      );
      return { ...t, attachments: validAttachments };
    });
  const computedTurnCount =
    typeof raw.turnCount === 'number' && Number.isFinite(raw.turnCount)
      ? Math.max(0, raw.turnCount)
      : turns.reduce((max, t) => (typeof t.turnNumber === 'number' ? Math.max(max, t.turnNumber) : max), 0);

  const calendarEvents: NonNullable<Campaign['calendarEvents']> = sanitizeCalendarEvents(
    raw.calendarEvents,
    {
      year: asNumber(rawCalendar?.year, 1),
      monthIndex: Math.max(0, asNumber(rawCalendar?.monthIndex, 0)),
      day: Math.max(1, asNumber(rawCalendar?.day, 1)),
      hour: Math.min(Math.max(asNumber(rawCalendar?.hour, 12), 0), 23),
      minute: Math.min(Math.max(asNumber(rawCalendar?.minute, 0), 0), 59),
    },
    'manual',
  );

  const campaign: Campaign = {
    id: asString(raw.id, `cmp_migrated_${idx}_${Date.now()}`),
    worldId: asString(raw.worldId, INITIAL_STATE.worlds[0]?.id ?? 'ashmoor'),
    title: asString(raw.title, 'Импортированная кампания'),
    subtitle: asString(raw.subtitle, ''),
    backdropUrl: asString(raw.backdropUrl, ''),
    createdAt: asString(raw.createdAt, now),
    updatedAt: asString(raw.updatedAt, now),
    currentSession: Math.max(1, asNumber(raw.currentSession, 1)),
    currentLocationId,
    calendar: {
      year: asNumber(rawCalendar?.year, 1),
      monthIndex: Math.max(0, asNumber(rawCalendar?.monthIndex, 0)),
      day: Math.max(1, asNumber(rawCalendar?.day, 1)),
      hour: Math.min(Math.max(asNumber(rawCalendar?.hour, 12), 0), 23),
      minute: Math.min(Math.max(asNumber(rawCalendar?.minute, 0), 0), 59),
      weather: asString(rawCalendar?.weather, 'Переменная облачность'),
      seasonNote: asString(rawCalendar?.seasonNote, ''),
    },
    sceneAtmosphere: asString(raw.sceneAtmosphere, ''),
    turnCount: computedTurnCount,
    sessions: asArray(raw.sessions, [
      {
        number: 1,
        title: 'Импортированная глава',
        summary: 'Восстановлено из резервной копии.',
        startedAt: asString(raw.createdAt, now),
        turnFrom: 1,
        turnTo: Math.max(1, computedTurnCount),
      },
    ]).filter(isRecord) as unknown as Campaign['sessions'],
    characters: normalizedCharacters,
    quests: asArray<unknown>(raw.quests, [])
      .filter(isRecord)
      .map((q, qIdx) => {
        const rawTitle = asString(q.title, '');
        const description = asString(q.description, '');
        const progress = asString(q.progress, '');
        const statusRaw = q.status;
        const status: 'active' | 'completed' | 'failed' =
          statusRaw === 'active' || statusRaw === 'completed' || statusRaw === 'failed'
            ? statusRaw
            : 'active';
        const questObj = {
          id: asString(q.id, `q_${idx}_${qIdx}`),
          title: rawTitle,
          status,
          description,
          progress,
        };
        if (!rawTitle.trim() || isRawQuestId(rawTitle)) {
          questObj.title = getReadableQuestTitle(questObj);
        }
        return questObj;
      }),
    turns,
    memories: asArray(raw.memories, []).filter(isRecord) as unknown as Campaign['memories'],
    factions,
    rumors: asArray<unknown>(raw.rumors, [])
      .filter(isRecord)
      .map((rm, rmIdx) => {
        const relRaw = rm.reliability;
        const reliability: 'low' | 'medium' | 'high' | 'confirmed' =
          relRaw === 'low' || relRaw === 'medium' || relRaw === 'high' || relRaw === 'confirmed'
            ? relRaw
            : 'medium';
        return {
          id: asString(rm.id, `rum_${idx}_${rmIdx}`),
          title: asString(rm.title, 'Слух'),
          content: asString(rm.content, ''),
          zoneOrFaction: asString(rm.zoneOrFaction, 'Общая молва'),
          locationId: typeof rm.locationId === 'string' ? rm.locationId : undefined,
          knownLocationIds: Array.isArray(rm.knownLocationIds)
            ? rm.knownLocationIds.filter((id): id is string => typeof id === 'string')
            : undefined,
          witnesses: Array.isArray(rm.witnesses)
            ? rm.witnesses.filter((w): w is string => typeof w === 'string')
            : undefined,
          reliability,
          isHidden: asBoolean(rm.isHidden, false),
          sourceTurn:
            typeof rm.sourceTurn === 'number' && Number.isFinite(rm.sourceTurn)
              ? Math.round(rm.sourceTurn)
              : undefined,
          updatedAt: asString(rm.updatedAt, now),
        };
      }),
    dilemmas: asArray<unknown>(raw.dilemmas, [])
      .filter(isRecord)
      .map((dl, dlIdx) => {
        const st = dl.status;
        const status: 'open' | 'resolved' | 'rolled_back' =
          st === 'open' || st === 'resolved' || st === 'rolled_back' ? st : 'open';
        const dir = dl.chosenDirection;
        const chosenDirection =
          dir === 'self_sacrifice' || dir === 'shift_cost' || dir === 'refuse' || dir === 'risk_bypass'
            ? dir
            : undefined;
        return {
          id: asString(dl.id, `dil_${idx}_${dlIdx}`),
          title: asString(dl.title, 'Моральная дилемма'),
          promptSummary: asString(dl.promptSummary, ''),
          chosenDirection,
          chosenDirectionLabel:
            typeof dl.chosenDirectionLabel === 'string' ? dl.chosenDirectionLabel : undefined,
          status,
          turnNumber:
            typeof dl.turnNumber === 'number' && Number.isFinite(dl.turnNumber)
              ? Math.round(dl.turnNumber)
              : 0,
          consequences: Array.isArray(dl.consequences)
            ? dl.consequences.filter(isRecord).map((c, cIdx) => {
                const cat = c.category;
                const category: 'freedom' | 'status' | 'resource' | 'relation' | 'safety' | 'reputation' | 'other' =
                  cat === 'freedom' ||
                  cat === 'status' ||
                  cat === 'resource' ||
                  cat === 'relation' ||
                  cat === 'safety' ||
                  cat === 'reputation'
                    ? cat
                    : 'other';
                return {
                  id: asString(c.id, `dcons_${dlIdx}_${cIdx}`),
                  label: asString(c.label, 'Последствие'),
                  category,
                  detail: asString(c.detail, ''),
                  active: asBoolean(c.active, true),
                  rolledBack: typeof c.rolledBack === 'boolean' ? c.rolledBack : undefined,
                };
              })
            : [],
          isHidden: asBoolean(dl.isHidden, false),
          updatedAt: asString(dl.updatedAt, now),
        };
      }),
    manualOverrides: isRecord(raw.manualOverrides)
      ? Object.fromEntries(
          Object.entries(raw.manualOverrides).filter(
            (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
          ),
        )
      : undefined,
    manualOverrideConflicts: Array.isArray(raw.manualOverrideConflicts)
      ? (raw.manualOverrideConflicts.filter(isRecord) as unknown as Campaign['manualOverrideConflicts'])
      : undefined,
    offscreenEvents: asArray(raw.offscreenEvents, []).filter(isRecord) as unknown as Campaign['offscreenEvents'],
    locations,
    lore: asArray(raw.lore, []).filter(isRecord) as unknown as Campaign['lore'],
    saves: asArray(raw.saves, []).filter(isRecord) as unknown as Campaign['saves'],
    gallery: asArray(raw.gallery, []).filter(isRecord) as unknown as Campaign['gallery'],
    gmChat: asArray(raw.gmChat, []).filter(isRecord) as unknown as Campaign['gmChat'],
    modules,
    lastStitchSummary: typeof raw.lastStitchSummary === 'string' ? raw.lastStitchSummary : undefined,
    calendarEvents,
    gmControlMode:
      raw.gmControlMode === 'auto' ||
      raw.gmControlMode === 'confirm_critical' ||
      raw.gmControlMode === 'suggest_only'
        ? raw.gmControlMode
        : 'confirm_critical',
    gmAuditLog: asArray(raw.gmAuditLog, []).filter(isRecord) as unknown as Campaign['gmAuditLog'],
    gmPendingBatches: asArray(raw.gmPendingBatches, []).filter(isRecord) as unknown as Campaign['gmPendingBatches'],
    gmLastSnapshot: isRecord(raw.gmLastSnapshot)
      ? (raw.gmLastSnapshot as unknown as Campaign['gmLastSnapshot'])
      : undefined,
    lastGmPacket: isRecord(raw.lastGmPacket)
      ? (raw.lastGmPacket as unknown as Campaign['lastGmPacket'])
      : undefined,
    divergence:
      typeof raw.divergence === 'number' && Number.isFinite(raw.divergence)
        ? Math.min(100, Math.max(0, Math.round(raw.divergence)))
        : 5,
    activeBookmarkId:
      typeof raw.activeBookmarkId === 'string' && raw.activeBookmarkId.trim()
        ? raw.activeBookmarkId.trim()
        : undefined,
    freeTimelineMode: typeof raw.freeTimelineMode === 'boolean' ? raw.freeTimelineMode : false,
    timelineEvents: Array.isArray(raw.timelineEvents)
      ? sanitizeTimelineEvents(raw.timelineEvents)
      : undefined,
    discoveredCodexIds: Array.isArray(raw.discoveredCodexIds)
      ? raw.discoveredCodexIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [],
    characterTemplates: Array.isArray(raw.characterTemplates)
      ? (raw.characterTemplates.filter(isRecord) as unknown as Campaign['characterTemplates'])
      : undefined,
    abilityCatalog: Array.isArray(raw.abilityCatalog)
      ? (raw.abilityCatalog.filter(isRecord) as unknown as Campaign['abilityCatalog'])
      : undefined,
    effectCatalog: Array.isArray(raw.effectCatalog)
      ? (raw.effectCatalog.filter(isRecord) as unknown as Campaign['effectCatalog'])
      : undefined,
    romancePreferences: isRecord(raw.romancePreferences)
      ? {
          level:
            raw.romancePreferences.level === 'off' ||
            raw.romancePreferences.level === 'medium' ||
            raw.romancePreferences.level === 'on'
              ? raw.romancePreferences.level
              : 'medium',
          boundaries:
            typeof raw.romancePreferences.boundaries === 'string'
              ? raw.romancePreferences.boundaries
              : undefined,
          tropes: Array.isArray(raw.romancePreferences.tropes)
            ? raw.romancePreferences.tropes.filter((t): t is string => typeof t === 'string')
            : undefined,
        }
      : undefined,
    pacts: Array.isArray(raw.pacts)
      ? (raw.pacts.filter(isRecord) as unknown as Campaign['pacts'])
      : [],
    pactViolations: Array.isArray(raw.pactViolations)
      ? (raw.pactViolations.filter(isRecord) as unknown as Campaign['pactViolations'])
      : [],
    playTimeMinutes: Math.max(0, asNumber(raw.playTimeMinutes, 0)),
    deathCount: Math.max(0, asNumber(raw.deathCount, 0)),
  };

  return { campaign, migrated };
}

function migrateReadingSettings(raw: unknown): { reading: ReadingSettings; migrated: boolean } {
  const defaults = INITIAL_STATE.readingSettings;
  if (!isRecord(raw)) {
    return { reading: { ...defaults }, migrated: true };
  }
  const themeRaw = raw.theme;
  const theme: ReadingSettings['theme'] =
    themeRaw === 'noir' || themeRaw === 'parchment' || themeRaw === 'nordic' || themeRaw === 'light'
      ? themeRaw
      : defaults.theme;
  const fontRaw = raw.font;
  const font: ReadingSettings['font'] =
    fontRaw === 'serif' || fontRaw === 'lora' || fontRaw === 'sans'
      ? fontRaw
      : defaults.font;
  const widthRaw = raw.columnWidth;
  const columnWidth: ReadingSettings['columnWidth'] =
    widthRaw === 'narrow' || widthRaw === 'medium' || widthRaw === 'wide'
      ? widthRaw
      : defaults.columnWidth;
  const modeRaw = raw.romanceScenesMode ?? raw.romanceLevel;
  const romanceScenesMode: ReadingSettings['romanceLevel'] =
    modeRaw === 'off' || modeRaw === 'medium' || modeRaw === 'on'
      ? modeRaw
      : defaults.romanceLevel;
  const romanceLevel = romanceScenesMode;

  const migrated =
    typeof raw.romanceLevel !== 'string' ||
    typeof raw.romanceScenesMode !== 'string' ||
    typeof raw.columnWidth !== 'string';

  return {
    migrated,
    reading: {
      theme,
      font,
      fontSize: Math.min(Math.max(asNumber(raw.fontSize, defaults.fontSize), 14), 24),
      columnWidth,
      showBackdrops: asBoolean(raw.showBackdrops, defaults.showBackdrops),
      showPortraits: asBoolean(raw.showPortraits, defaults.showPortraits),
      highlightNames: asBoolean(raw.highlightNames, defaults.highlightNames),
      suggestReplies: asBoolean(raw.suggestReplies, defaults.suggestReplies),
      romanceLevel,
      romanceScenesMode,
    },
  };
}

export function migrateState(raw: unknown): { state: AppState; migrated: boolean } | null {
  if (!isRecord(raw)) return null;
  // Reject completely unrelated JSON files
  if (!Array.isArray(raw.campaigns) && !isRecord(raw.apiSettings) && !isRecord(raw.readingSettings)) {
    return null;
  }

  let migrated = typeof raw.schemaVersion !== 'number' || raw.schemaVersion < SCHEMA_VERSION;

  const rawApi = isRecord(raw.apiSettings) ? raw.apiSettings : null;
  if (!rawApi) migrated = true;
  const rawProfiles = rawApi && Array.isArray(rawApi.profiles) ? rawApi.profiles : [];
  const profiles = rawProfiles
    .map((p, idx) => migrateProfile(p, idx))
    .filter((p): p is ApiProfile => p !== null);
  const effectiveProfiles =
    profiles.length > 0 ? profiles : INITIAL_STATE.apiSettings.profiles;

  const activeProfileId =
    rawApi && typeof rawApi.activeProfileId === 'string' && effectiveProfiles.some((p) => p.id === rawApi.activeProfileId)
      ? rawApi.activeProfileId
      : effectiveProfiles[0]?.id ?? '';

  const gmProfileId =
    rawApi && typeof rawApi.gmProfileId === 'string' && effectiveProfiles.some((p) => p.id === rawApi.gmProfileId)
      ? rawApi.gmProfileId
      : activeProfileId;

  const { reading, migrated: readingMigrated } = migrateReadingSettings(raw.readingSettings);
  if (readingMigrated) migrated = true;

  const rawCampaigns = Array.isArray(raw.campaigns) ? raw.campaigns : [];
  const campaigns: Campaign[] = [];
  rawCampaigns.forEach((entry, idx) => {
    const res = migrateCampaign(entry, idx);
    if (res) {
      if (res.migrated) migrated = true;
      campaigns.push(res.campaign);
    } else {
      migrated = true;
    }
  });

  const rawWorlds = Array.isArray(raw.worlds) ? raw.worlds : [];
  const migratedWorlds: AppState['worlds'] = [];
  rawWorlds.forEach((entry, idx) => {
    const res = migrateWorldSchema(entry, idx);
    if (res) {
      if (res.migrated) migrated = true;
      migratedWorlds.push(res.world);
    } else {
      migrated = true;
    }
  });
  const worlds = migratedWorlds.length > 0 ? migratedWorlds : INITIAL_STATE.worlds;

  const activeCampaignId =
    typeof raw.activeCampaignId === 'string' && campaigns.some((c) => c.id === raw.activeCampaignId)
      ? raw.activeCampaignId
      : raw.activeCampaignId === null
        ? null
        : campaigns[0]?.id ?? null;

  return {
    migrated,
    state: {
      schemaVersion: SCHEMA_VERSION,
      apiSettings: {
        profiles: effectiveProfiles,
        activeProfileId,
        useProxy: asBoolean(rawApi?.useProxy, INITIAL_STATE.apiSettings.useProxy),
        fallbackEnabled: asBoolean(rawApi?.fallbackEnabled, INITIAL_STATE.apiSettings.fallbackEnabled),
        useCustomGmProfile: asBoolean(rawApi?.useCustomGmProfile, INITIAL_STATE.apiSettings.useCustomGmProfile),
        gmProfileId,
        allowMockFallback: asBoolean(rawApi?.allowMockFallback, INITIAL_STATE.apiSettings.allowMockFallback),
        imageApiConfig: ((): ImageApiConfig => {
          const rawImg = isRecord(rawApi?.imageApiConfig) ? rawApi.imageApiConfig : null;
          if (!rawImg) return { ...DEFAULT_IMAGE_API_CONFIG };
          const provider: ImageApiConfig['provider'] =
            rawImg.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini';
          const size: ImageApiConfig['size'] =
            rawImg.size === '1024x1792' || rawImg.size === '1792x1024' ? rawImg.size : '1024x1024';
          return {
            enabled: asBoolean(rawImg.enabled, DEFAULT_IMAGE_API_CONFIG.enabled),
            provider,
            useActiveKey: asBoolean(rawImg.useActiveKey, DEFAULT_IMAGE_API_CONFIG.useActiveKey),
            baseUrl: asString(rawImg.baseUrl, DEFAULT_IMAGE_API_CONFIG.baseUrl),
            apiKey: asString(rawImg.apiKey, DEFAULT_IMAGE_API_CONFIG.apiKey),
            modelId: asString(rawImg.modelId, DEFAULT_IMAGE_API_CONFIG.modelId),
            size,
          };
        })(),
      },
      readingSettings: reading,
      worlds,
      campaigns,
      activeCampaignId,
    },
  };
}

export function validateImportedState(raw: unknown): AppState | null {
  return migrateState(raw)?.state ?? null;
}

export function loadAppState(): AppState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return INITIAL_STATE;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw || !raw.trim()) return INITIAL_STATE;
    const parsed: unknown = JSON.parse(raw);
    const result = migrateState(parsed);
    if (!result) {
      try {
        window.localStorage.setItem(CORRUPT_BACKUP_KEY, raw);
      } catch {
        // Ignore backup write failures
      }
      return INITIAL_STATE;
    }
    return result.state;
  } catch {
    // Preserve unreadable raw string before app overwrites STORAGE_KEY
    try {
      const broken = window.localStorage.getItem(STORAGE_KEY);
      if (broken) {
        window.localStorage.setItem(CORRUPT_BACKUP_KEY, broken);
      }
    } catch {
      // Ignore storage access errors
    }
    return INITIAL_STATE;
  }
}

export function saveAppState(state: AppState): { ok: boolean; error?: string } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Хранилище браузера (localStorage) недоступно.' };
    }
    const payload: AppState = { ...state, schemaVersion: SCHEMA_VERSION };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    if (isQuotaError(err)) {
      return {
        ok: false,
        error:
          'Память браузера переполнена (QuotaExceededError). Сделайте экспорт JSON и сожмите память или удалите лишние иллюстрации.',
      };
    }
    return {
      ok: false,
      error: 'Не удалось сохранить состояние в localStorage (возможно, хранилище заблокировано настройками браузера).',
    };
  }
}

export function exportEmergencyBackup(): boolean {
  try {
    const raw =
      (typeof window !== 'undefined' && window.localStorage?.getItem(STORAGE_KEY)) ||
      (typeof window !== 'undefined' && window.localStorage?.getItem(CORRUPT_BACKUP_KEY)) ||
      null;
    const content = raw ?? JSON.stringify(INITIAL_STATE, null, 2);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `banshee-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return raw !== null;
  } catch {
    return false;
  }
}

function downloadJsonPayload(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function sanitizeCharactersForExport(characters: CharacterProfile[]): CharacterProfile[] {
  return characters.map((ch) => {
    if (!ch.isPlayer) return ch;
    const { libidoLevel: _drop, ...rest } = ch;
    void _drop;
    return rest;
  });
}

export function exportStateAsJson(state: AppState, filename?: string): void {
  const datePart = new Date().toISOString().slice(0, 10);
  downloadJsonPayload(
    {
      ...state,
      campaigns: state.campaigns.map((camp) => ({
        ...camp,
        characters: sanitizeCharactersForExport(camp.characters),
      })),
      mediaStorageNote:
        'Основное автосохранение хранится в IndexedDB (banshee_state_db_v1), а изображения и аватары — отдельно в IndexedDB (banshee_media_db_v1), чтобы не переполнять лимиты localStorage.',
      schemaVersion: SCHEMA_VERSION,
    },
    filename ?? `banshee-backup-${datePart}.json`,
  );
}

export function exportCampaignAsJson(campaign: Campaign): void {
  const datePart = new Date().toISOString().slice(0, 10);
  const safeSlug = campaign.title
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'campaign';
  const normalizedExport: Campaign = {
    ...campaign,
    characters: sanitizeCharactersForExport(campaign.characters),
    modules: {
      ...campaign.modules,
      adultContent: campaign.modules.adultContent ?? DEFAULT_MODULES.adultContent,
      loveAtFirstSight: campaign.modules.loveAtFirstSight ?? DEFAULT_MODULES.loveAtFirstSight,
      worldRevolvesAroundYou: campaign.modules.worldRevolvesAroundYou ?? false,
    },
    calendarEvents: campaign.calendarEvents ?? [],
    locations: campaign.locations ?? [],
    rumors: campaign.rumors ?? [],
    dilemmas: campaign.dilemmas ?? [],
    manualOverrides: campaign.manualOverrides ?? {},
    manualOverrideConflicts: campaign.manualOverrideConflicts ?? [],
    gmControlMode: campaign.gmControlMode ?? 'confirm_critical',
    gmAuditLog: campaign.gmAuditLog ?? [],
    gmPendingBatches: campaign.gmPendingBatches ?? [],
    pacts: campaign.pacts ?? [],
    pactViolations: campaign.pactViolations ?? [],
  };
  downloadJsonPayload(
    {
      schemaVersion: SCHEMA_VERSION,
      kind: 'banshee_campaign_backup',
      exportedAt: new Date().toISOString(),
      mediaStorageNote:
        'Сгенерированные изображения хранятся локально в IndexedDB (banshee_media_db_v1) и не включены в JSON-экспорт, чтобы не переполнять localStorage.',
      campaign: normalizedExport,
    },
    `banshee-campaign-${safeSlug}-${datePart}.json`,
  );
}

export function parseImportedJsonFile(text: string): {
  state?: AppState;
  migrated?: boolean;
  error?: string;
} {
  try {
    const parsed: unknown = JSON.parse(text);
    const result = migrateState(parsed);
    if (!result) {
      return { error: 'Файл не соответствует схеме сохранения Баньши.' };
    }
    return { state: result.state, migrated: result.migrated };
  } catch {
    return { error: 'Ошибка чтения JSON: проверьте, что файл не повреждён.' };
  }
}

export function parseImportedCampaignJson(text: string): {
  campaign?: Campaign;
  migrated?: boolean;
  error?: string;
} {
  try {
    const parsed: unknown = JSON.parse(text);
    const target =
      isRecord(parsed) && parsed.kind === 'banshee_campaign_backup' && isRecord(parsed.campaign)
        ? parsed.campaign
        : isRecord(parsed) && isRecord(parsed.campaign)
          ? parsed.campaign
          : parsed;
    if (!isRecord(target) || (!Array.isArray(target.turns) && !Array.isArray(target.characters))) {
      return { error: 'Файл не похож на резервную копию кампании.' };
    }
    const result = migrateCampaign(target, 0);
    if (!result) {
      return { error: 'Не удалось прочитать данные кампании.' };
    }
    return { campaign: result.campaign, migrated: result.migrated };
  } catch {
    return { error: 'Ошибка чтения JSON кампании: проверьте целостность файла.' };
  }
}

export function clearAllLocalData(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

import type {
  Campaign,
  CharacterProfile,
  GmOperation,
  RumorRecord,
  RumorReliability,
} from '../types/index.ts';
import { getRelationTagDescription } from '../data/relationTags.ts';
import {
  describeLibidoLevel,
  formatSexualLifeSummary,
  getMaritalStatusLabel,
} from '../data/fetishCatalog.ts';
import {
  DEFAULT_STAT_TIERS,
  describeTrustScore,
  formatStatsWithTiersForPrompt,
  getEffectiveCreationSchema,
  getStatMasteryInfo,
} from './creationSchema.ts';
import type { WorldSchema } from '../types/index.ts';
import { getDifficultyConfig, getEffectiveMercyChance } from './gameRules.ts';
import {
  STRICT_NON_COERCION_SAFETY_RULE,
  evaluateHardChoiceCooldown,
  evaluateRealismCooldowns,
  getLibidoGrowthMultiplier,
  getSocialReactionProfile,
  getWorldRealism,
} from './worldSwitches.ts';

export const RUMOR_RELIABILITY_META: Record<
  RumorReliability,
  { label: string; score: number; toneClass: string }
> = {
  low: { label: 'Низкая', score: 25, toneClass: 'text-muted border-hairline' },
  medium: { label: 'Средняя', score: 55, toneClass: 'text-secondary border-hairline' },
  high: { label: 'Высокая', score: 80, toneClass: 'text-warn border-[var(--warn)]' },
  confirmed: { label: 'Подтверждён', score: 100, toneClass: 'text-ok border-[var(--ok)]' },
};

export function sanitizeRumorReliability(value: unknown): RumorReliability {
  if (value === 'low' || value === 'medium' || value === 'high' || value === 'confirmed') {
    return value;
  }
  return 'medium';
}

export function getVisibleRumorsForLocation(
  campaign: Campaign,
  locationId: string | undefined,
  options?: { includeHidden?: boolean },
): RumorRecord[] {
  const rumors = campaign.rumors ?? [];
  const antiMeta = campaign.modules.worldRuleToggles.antiMetagame;
  const includeHidden = options?.includeHidden === true;

  return rumors.filter((r) => {
    if (!includeHidden && r.isHidden) return false;
    if (!antiMeta || !locationId) return true;
    const knownSet = new Set<string>([
      ...(r.locationId ? [r.locationId] : []),
      ...(r.knownLocationIds ?? []),
    ]);
    // With anti-metagaming active, rumors without origin/known locations only remain visible to GM
    if (knownSet.size === 0) return false;
    if (!knownSet.has(locationId)) return false;
    // Public spread requires at least one witness (unless confirmed directly)
    if (r.reliability !== 'confirmed' && (r.witnesses?.length ?? 0) === 0 && !includeHidden) {
      return false;
    }
    return true;
  });
}

/**
 * Propagates a rumor one hop along connected locations.
 * Blocked when dynamicReputation is off, rumor is hidden, or antiMetagaming is on with no witnesses.
 */
export function spreadRumorToConnectedLocations(
  campaign: Campaign,
  rumor: RumorRecord,
): { updated: RumorRecord; addedLocationIds: string[]; reason?: string } {
  if (campaign.modules.worldRuleToggles.dynamicReputation === false) {
    return {
      updated: rumor,
      addedLocationIds: [],
      reason: 'Модуль «Динамическая репутация и слухи» выключен.',
    };
  }
  if (rumor.isHidden) {
    return {
      updated: rumor,
      addedLocationIds: [],
      reason: 'Скрытый слух не распространяется по локациям.',
    };
  }
  if (campaign.modules.worldRuleToggles.antiMetagame && (rumor.witnesses?.length ?? 0) === 0) {
    return {
      updated: rumor,
      addedLocationIds: [],
      reason: 'При анти-метагейминге нужен хотя бы один свидетель, чтобы слух пошёл дальше.',
    };
  }

  const currentKnown = new Set<string>([
    ...(rumor.locationId ? [rumor.locationId] : []),
    ...(rumor.knownLocationIds ?? []),
  ]);
  if (currentKnown.size === 0 && campaign.currentLocationId) {
    currentKnown.add(campaign.currentLocationId);
  }

  const added: string[] = [];
  for (const loc of campaign.locations) {
    if (!currentKnown.has(loc.id)) continue;
    for (const neighborId of loc.connections) {
      if (!currentKnown.has(neighborId) && campaign.locations.some((l) => l.id === neighborId)) {
        currentKnown.add(neighborId);
        added.push(neighborId);
      }
    }
  }

  if (added.length === 0) {
    return {
      updated: rumor,
      addedLocationIds: [],
      reason: 'Слух уже достиг всех связанных локаций.',
    };
  }

  return {
    updated: {
      ...rumor,
      knownLocationIds: Array.from(currentKnown),
      updatedAt: new Date().toISOString(),
    },
    addedLocationIds: added,
  };
}

export interface PregnancyIntimacyEvaluation {
  active: boolean;
  fatiguePenalty: number; // negative stamina/endurance modifier during scene
  complicationRisk: 'none' | 'low' | 'medium' | 'high';
  partnerReactionHint: string;
  promptInstruction: string;
  suggestedOperations: GmOperation[];
}

const INTIMACY_ACTION_RE =
  /близ|интим|ласк|поцел|объя|постел|ночь\s+вместе|соблазн|пересп|секс|страст/i;
const ROUGH_OR_RISKY_RE =
  /груб|жёстк|жестк|резк|опасн|сильн|удар|давлен|экстрим|риск|больно|толк|вынуд|насил/i;

export function evaluatePregnancyIntimacyConsequences(
  campaign: Campaign,
  charactersInScene: CharacterProfile[],
  actionText: string,
  nextTurnNumber: number,
): PregnancyIntimacyEvaluation {
  const pregnantChars = charactersInScene.filter((c) => c.alive && c.pregnancy?.isPregnant);
  if (pregnantChars.length === 0 || !INTIMACY_ACTION_RE.test(actionText)) {
    return {
      active: false,
      fatiguePenalty: 0,
      complicationRisk: 'none',
      partnerReactionHint: '',
      promptInstruction: '',
      suggestedOperations: [],
    };
  }

  const isRough = ROUGH_OR_RISKY_RE.test(actionText);
  const target = pregnantChars[0];
  const day = campaign.calendar.day;
  const preg = target.pregnancy;
  const daysElapsed =
    preg?.conceptionDay !== undefined ? Math.max(0, day - preg.conceptionDay) : 60;
  const lateTerm = daysElapsed >= 180;

  const complicationRisk: PregnancyIntimacyEvaluation['complicationRisk'] = isRough
    ? lateTerm
      ? 'high'
      : 'medium'
    : lateTerm
      ? 'low'
      : 'none';
  const fatiguePenalty = isRough ? (lateTerm ? -3 : -2) : lateTerm ? -2 : -1;
  const partnerReactionHint = isRough
    ? 'Партнёр должен проявить тревогу, протест, попытку остановить или отказ из-за риска для беременности.'
    : 'Партнёр учитывает состояние беременности: осторожность, забота, выбор удобного темпа, возможная пауза при усталости.';

  const suggestedOperations: GmOperation[] = [];
  if (complicationRisk === 'medium' || complicationRisk === 'high') {
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    suggestedOperations.push(
      {
        id: `op_preg_eff_${stamp}`,
        type: 'character.effect',
        target: target.id,
        summary: `Усталость/риск осложнения при беременности (${target.name})`,
        critical: complicationRisk === 'high',
        payload: {
          action: 'add',
          effect: {
            id: `eff_preg_risk_${nextTurnNumber}`,
            name: complicationRisk === 'high' ? 'Опасное напряжение (беременность)' : 'Усталость (беременность)',
            kind: 'debuff',
            duration: complicationRisk === 'high' ? '3 дня' : '1 день',
            description:
              complicationRisk === 'high'
                ? 'Риск осложнений после резких/грубых действий во время беременности — нужен отдых и осмотр.'
                : 'Повышенная утомляемость и дискомфорт, желателен щадящий режим.',
            skillMod: `${fatiguePenalty} выносл.`,
          },
        },
      },
      {
        id: `op_preg_cal_risk_${stamp}`,
        type: 'calendar.event',
        target: `preg_risk_${target.id}_${nextTurnNumber}`,
        summary: `Запись о риске при беременности (${target.name})`,
        critical: false,
        payload: {
          day,
          monthIndex: campaign.calendar.monthIndex,
          year: campaign.calendar.year,
          title:
            complicationRisk === 'high'
              ? `Риск осложнений беременности (${target.name})`
              : `Усталость/наблюдение (${target.name})`,
          description: `Зафиксировано после сцены близости на ходе ${nextTurnNumber}. Рекомендуется отдых или проверка у лекаря.`,
          status: 'scheduled',
          heroParticipates: target.isPlayer,
        },
      },
    );
  }

  return {
    active: true,
    fatiguePenalty,
    complicationRisk,
    partnerReactionHint,
    promptInstruction: [
      `БЕРЕМЕННОСТЬ В СЦЕНЕ БЛИЗОСТИ (${target.name}, день срока ≈${daysElapsed}):`,
      `- Модификатор усталости/выносливости: ${fatiguePenalty}.`,
      `- Риск осложнений: ${complicationRisk}${isRough ? ' (обнаружены грубые/опасные действия!)' : ''}.`,
      `- Реакция партнёра: ${partnerReactionHint}`,
      complicationRisk !== 'none'
        ? '- При появлении осложнений фиксируй их в карточке персонажа (character.effect / character.upsert) и в календаре (calendar.event).'
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    suggestedOperations,
  };
}

export interface GmContextCharacterSummary {
  id: string;
  name: string;
  isPlayer: boolean;
  attractiveness: number;
  opennessStyle: number;
  socialBonusRange: string;
  physique?: string;
  physiqueBonus?: string;
  intimacyPreferences?: string;
  intimacyBoundaries?: string;
  isPregnant: boolean;
  dueDay?: number;
  maritalStatus?: string;
  libidoLevel?: number;
  libidoRelationshipTier?: 'single' | 'in_relationship' | 'married';
  libidoMultiplier?: number;
  libidoHasSecretBoost?: boolean;
  fetishes: string[];
  bodySensitivity: { id: string; label: string; value: number; isCustom?: boolean }[];
  sexualLifeSummary?: string[];
  customTechniques: string[];
  customItems: string[];
  customResources: string[];
  relations: {
    targetId: string;
    targetName: string;
    facets: string[];
    descriptions: string[];
    trust: number;
    locked: boolean;
    note?: string;
    isSecret: boolean;
  }[];
}

export interface GmContextObject {
  difficulty: string;
  ironMan: boolean;
  lifestyleEnabled: boolean;
  relayEnabled: boolean;
  mercyEnabled: boolean;
  mercyChanceEffective: number;
  gachaSystem: boolean;
  antiMetagaming: boolean;
  dynamicFactions: boolean;
  dynamicReputation: boolean;
  realism: {
    worldBeautyDensity: number;
    worldProvocativeness: number;
    worldCrueltyAndThreats: number;
    worldIntimacyRealism: boolean;
    pregnancyEnabled: boolean;
    pregnancyFrequency: 'low' | 'medium' | 'high';
    allowPhysiqueStatBonus: boolean;
    unhealthyLoveEnabled: boolean;
    unhealthyLoveChance: number;
    fetishesEnabled: boolean;
    fetishCatalog: string[];
    libidoEnabled: boolean;
    hardChoicesEnabled: boolean;
    hardChoicesFrequency: 'low' | 'medium' | 'high';
    hardChoicesCooldownTurns: number;
    hardChoicesWaitTurns: number;
    threatCooldownWait: number;
    intimacyCooldownWait: number;
  };
  currentLocationId: string;
  factions: { id: string; name: string; attitude: number; influence: number; locationId?: string }[];
  rumorsVisibleHere: RumorRecord[];
  rumorsHiddenCount: number;
  dilemmas: {
    id: string;
    title: string;
    status: string;
    chosenDirectionLabel?: string;
    activeConsequences: string[];
    isHidden: boolean;
  }[];
  manualOverridesLocked: string[];
  characters: GmContextCharacterSummary[];
  promptBlock: string;
}

export function buildGmContext(
  campaign: Campaign,
  nextTurnNumber = campaign.turnCount + 1,
  options?: { playerView?: boolean; world?: WorldSchema },
): GmContextObject {
  const m = campaign.modules;
  const r = getWorldRealism(m);
  const diff = getDifficultyConfig(m);
  const cooldowns = evaluateRealismCooldowns(r, nextTurnNumber);
  const isPlayerSafeView = options?.playerView === true;
  const ironManActive = Boolean(m.ironMan);
  const hideSecrets = isPlayerSafeView && ironManActive;

  const charNameById = new Map(campaign.characters.map((c) => [c.id, c.name]));
  const relevantChars = campaign.characters.filter(
    (c) => c.alive && (c.isPlayer || c.inScene || c.inParty),
  );

  const characters: GmContextCharacterSummary[] = relevantChars.map((ch) => {
    const attr = ch.attractiveness ?? 50;
    const open = ch.opennessStyle ?? 30;
    const prof = getSocialReactionProfile(attr, open, r.worldCrueltyAndThreats);
    const relations = (ch.relations ?? [])
      .filter((rel) => {
        if (!rel.isSecret) return true;
        if (hideSecrets) return false;
        if (isPlayerSafeView && m.worldRuleToggles.antiMetagame && !ch.isPlayer) return false;
        return true;
      })
      .map((rel) => ({
        targetId: rel.targetId,
        targetName: charNameById.get(rel.targetId) ?? rel.targetId,
        facets: rel.facets,
        descriptions: rel.facets.map((f) => getRelationTagDescription(f)),
        trust: Math.min(100, Math.max(-100, Math.round(rel.trust ?? 0))),
        locked: Boolean(rel.locked),
        note: rel.note,
        isSecret: Boolean(rel.isSecret),
      }));

    return {
      id: ch.id,
      name: ch.name,
      isPlayer: ch.isPlayer,
      attractiveness: attr,
      opennessStyle: open,
      socialBonusRange: prof.socialBonusRange,
      physique: ch.physique,
      physiqueBonus: r.allowPhysiqueStatBonus ? ch.physiqueBonus : undefined,
      intimacyPreferences: ch.intimacyPreferences,
      intimacyBoundaries: ch.intimacyBoundaries,
      isPregnant: Boolean(ch.pregnancy?.isPregnant),
      dueDay: ch.pregnancy?.dueDay,
      maritalStatus: ch.maritalStatus,
      ...(r.libidoEnabled && !ch.isPlayer && !(isPlayerSafeView && (m.worldRuleToggles.antiMetagame || ironManActive))
        ? (() => {
            const growth = getLibidoGrowthMultiplier(ch, { excludeSecret: isPlayerSafeView });
            return {
              libidoLevel: Math.min(100, Math.max(0, Math.round(ch.libidoLevel ?? 30))),
              libidoRelationshipTier: growth.relationshipTier,
              libidoMultiplier: growth.multiplier,
              libidoHasSecretBoost: !isPlayerSafeView ? growth.hasSecretBoost : false,
            };
          })()
        : {}),
      fetishes: r.fetishesEnabled ? (ch.fetishes ?? []) : [],
      bodySensitivity: (ch.bodySensitivity ?? []).map((z) => ({
        id: z.id,
        label: z.label,
        value: z.value,
        isCustom: z.isCustom,
      })),
      ...(Boolean(m.adultContent?.enabled) || r.worldIntimacyRealism
        ? (() => {
            const summary = formatSexualLifeSummary(ch, { hideSecret: isPlayerSafeView });
            return summary.length > 0 ? { sexualLifeSummary: summary } : {};
          })()
        : {}),
      customTechniques: ch.techniques.filter((t) => t.isCustom).map((t) => t.name),
      customItems: [
        ...Object.values(ch.equipment).filter((item): item is NonNullable<typeof item> => Boolean(item?.isCustom)),
        ...ch.inventory.filter((item) => item.isCustom),
      ].map((item) => item.name),
      customResources: ch.resources.filter((res) => res.isCustom).map((res) => `${res.name} ${res.value}/${res.max}`),
      relations,
    };
  });

  const dynamicRep = m.worldRuleToggles.dynamicReputation !== false;
  const rumorsVisibleHere = dynamicRep
    ? getVisibleRumorsForLocation(campaign, campaign.currentLocationId, {
        includeHidden: !isPlayerSafeView,
      })
    : [];
  const rumorsHiddenCount = (campaign.rumors ?? []).filter((rm) => rm.isHidden).length;

  const moduleSummary = [
    `сложность: ${diff.label}`,
    `Iron Man: ${ironManActive ? 'вкл' : 'выкл'}`,
    `Быт: ${m.lifestyleEnabled ? 'вкл' : 'выкл'}`,
    `Эстафета: ${m.relayEnabled ? 'вкл' : 'выкл'}`,
    `Пощада: ${m.mercyEnabled ? `вкл (${getEffectiveMercyChance(m)}%)` : 'выкл'}`,
    `Гача: ${m.worldRuleToggles.gachaSystem ? 'вкл' : 'выкл'}`,
    `Анти-метагейминг: ${m.worldRuleToggles.antiMetagame ? 'вкл' : 'выкл'}`,
    `Динамические фракции: ${m.worldRuleToggles.dynamicFactions ? 'вкл' : 'выкл'}`,
    `Репутация и слухи: ${dynamicRep ? 'вкл' : 'выкл'}`,
  ].join(' · ');

  const relationLines = characters.flatMap((ch) =>
    ch.relations.map((rel) => {
      const secretPrefix = rel.isSecret ? '[ТАЙНО — не раскрывать без улик/свидетелей] ' : '';
      const lockPrefix = rel.locked ? '[ЗАБЛОКИРОВАНО ИГРОКОМ — не менять автоматически] ' : '';
      const meaning = rel.facets.map((f, i) => `${f} (${rel.descriptions[i]})`).join('; ');
      const trustStr = `доверие: ${rel.trust > 0 ? `+${rel.trust}` : rel.trust} (${describeTrustScore(rel.trust)})`;
      return `- ${secretPrefix}${lockPrefix}${ch.name} → ${rel.targetName}: ${trustStr}; ${meaning}${rel.note ? ` | причина: ${rel.note}` : ''}`;
    }),
  );

  const customAssetLines = characters
    .filter(
      (ch) =>
        ch.customTechniques.length > 0 ||
        ch.customItems.length > 0 ||
        ch.customResources.length > 0,
    )
    .map(
      (ch) =>
        `- ${ch.name}: приёмы [${ch.customTechniques.join(', ') || 'нет'}], предметы [${ch.customItems.join(', ') || 'нет'}], ресурсы [${ch.customResources.join(', ') || 'нет'}].`,
    );

  const rumorLines = dynamicRep
    ? rumorsVisibleHere.slice(0, 8).map((rm) => {
        const meta = RUMOR_RELIABILITY_META[rm.reliability];
        const hiddenTag = rm.isHidden ? '[СКРЫТЫЙ СЛУХ] ' : '';
        const wit = rm.witnesses?.length ? ` · свидетели: ${rm.witnesses.join(', ')}` : ' · без свидетелей';
        return `- ${hiddenTag}«${rm.title}» (${rm.zoneOrFaction}, достоверность: ${meta.label}${wit}): ${rm.content}`;
      })
    : [];

  const relationshipSummaryLines = characters.map((ch) => {
    const bits: string[] = [];
    if (ch.maritalStatus) bits.push(`семейное положение: ${getMaritalStatusLabel(ch.maritalStatus as Parameters<typeof getMaritalStatusLabel>[0])}`);
    if (r.libidoEnabled && !ch.isPlayer && typeof ch.libidoLevel === 'number') {
      const tierTag =
        ch.libidoRelationshipTier === 'married'
          ? ', брак ×2.0'
          : ch.libidoRelationshipTier === 'in_relationship'
            ? ', отношения ×1.5'
            : '';
      const secretTag = ch.libidoHasSecretBoost ? ', учтена тайная связь' : '';
      bits.push(
        `потребность NPC: ${ch.libidoLevel}% (${describeLibidoLevel(ch.libidoLevel).label}${tierTag}${secretTag})`,
      );
    }
    if (r.fetishesEnabled && ch.fetishes.length > 0) {
      bits.push(`вкусы/фетиши: ${ch.fetishes.join(', ')}`);
    }
    if (ch.bodySensitivity.length > 0) {
      const top = ch.bodySensitivity
        .filter((z) => z.value >= 55)
        .map((z) => `${z.label} ${z.value}%`)
        .join(', ');
      if (top) bits.push(`чувств. зоны: ${top}`);
    }
    if (ch.sexualLifeSummary && ch.sexualLifeSummary.length > 0) {
      bits.push(...ch.sexualLifeSummary);
    }
    return bits.length > 0 ? `- ${ch.name}: ${bits.join(' · ')}.` : '';
  }).filter(Boolean);

  const hardCooldown = evaluateHardChoiceCooldown(r, nextTurnNumber);
  const visibleDilemmas = (campaign.dilemmas ?? [])
    .filter((d) => !(isPlayerSafeView && d.isHidden))
    .map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      chosenDirectionLabel: d.chosenDirectionLabel,
      activeConsequences: d.consequences
        .filter((c) => c.active && !c.rolledBack)
        .map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ''}`),
      isHidden: Boolean(d.isHidden),
    }));

  const manualOverridesLocked = [
    ...Object.entries(campaign.manualOverrides ?? {})
      .filter(([, locked]) => locked)
      .map(([k]) => `мир:${k}`),
    ...campaign.characters.flatMap((ch) =>
      Object.entries(ch.manualOverrides ?? {})
        .filter(([, locked]) => locked)
        .map(([k]) => `${ch.name}:${k}`),
    ),
  ];

  const dilemmaLines = visibleDilemmas.slice(0, 5).map((d) => {
    const cons = d.activeConsequences.length > 0 ? d.activeConsequences.join('; ') : 'нет активных';
    return `- [${d.status}] «${d.title}»${d.chosenDirectionLabel ? ` · выбор: ${d.chosenDirectionLabel}` : ''} · последствия: ${cons}`;
  });

  const creationSchema = options?.world ? getEffectiveCreationSchema(options.world) : null;
  const hero = campaign.characters.find((c) => c.isPlayer);
  const heroSheetBlock = (() => {
    if (!hero) return '';
    const statsLine = creationSchema
      ? formatStatsWithTiersForPrompt(hero.stats ?? {}, creationSchema)
      : Object.entries(hero.stats ?? {})
          .map(([k, v]) => getStatMasteryInfo(k, v, DEFAULT_STAT_TIERS).formatted)
          .join('; ');
    const skillsLine = Object.entries(hero.skills ?? {})
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
    const resLine = hero.resources
      .map((res) => `${res.name} (${res.key}): ${res.value}/${res.max}${res.unit ? ` ${res.unit}` : ''}`)
      .join(', ');
    const techLine = hero.techniques
      .map((t) => `${t.name} [id=${t.id}]`)
      .join(', ');
    const equipEntries = Object.entries(hero.equipment ?? {})
      .filter((entry): entry is [string, NonNullable<typeof entry[1]>] => Boolean(entry[1]))
      .map(
        ([slot, item]) =>
          `${slot}: «${item.name}» [id=${item.id}, qty=${item.quantity ?? 1}${item.modifier ? `, ${item.modifier}` : ''}]`,
      );
    const invEntries = hero.inventory.map(
      (item) =>
        `«${item.name}» [id=${item.id}, qty=${item.quantity ?? 1}, slot=${item.slot}${item.modifier ? `, ${item.modifier}` : ''}]`,
    );
    const visibleMarkers: string[] = [];
    if (hero.appearance?.trim()) visibleMarkers.push(`внешность: ${hero.appearance.trim()}`);
    if ((hero.attractiveness ?? 50) >= 70) visibleMarkers.push(`заметно привлекателен(льна) (${hero.attractiveness}%)`);
    if ((hero.opennessStyle ?? 30) >= 60) visibleMarkers.push(`открытый/провокативный стиль одежды (${hero.opennessStyle}%)`);
    if (hero.pregnancy?.isPregnant) visibleMarkers.push('беременность (явный маркер состояния)');
    if (hero.appearanceTags?.length) visibleMarkers.push(`приметы: ${hero.appearanceTags.join(', ')}`);
    const lines: string[] = [
      `ЛИСТ ГЕРОЯ (id=${hero.id}):`,
      `- Имя: ${hero.name} · Титул/класс: ${hero.title} · Раса: ${hero.species?.trim() || 'не указана'} · Состояние: ${hero.wound}.`,
      statsLine ? `- Характеристики (с рангами): ${statsLine}.` : '',
      skillsLine ? `- Навыки: ${skillsLine}.` : '',
      visibleMarkers.length > 0 ? `- Видимые детали (учитывать в сценах/диалогах): ${visibleMarkers.join('; ')}.` : '',
      resLine ? `- Ресурсы / HP: ${resLine}.` : '',
      techLine ? `- Умения/приёмы: ${techLine}.` : '',
      `- Экипировка (${equipEntries.length}): ${equipEntries.length > 0 ? equipEntries.join('; ') : 'пусто'}.`,
      `- Инвентарь (${invEntries.length}): ${invEntries.length > 0 ? invEntries.join('; ') : 'пусто'}.`,
      hero.notes?.trim() ? `- Заметки героя: ${hero.notes.trim().slice(0, 400)}` : '',
    ];
    return lines.filter(Boolean).join('\n');
  })();

  const npcLines = campaign.characters
    .filter((c) => !c.isPlayer && c.alive)
    .slice(0, 20)
    .map(
      (c) =>
        `- ${c.name} [id=${c.id}] (${c.title}${c.species?.trim() ? `, ${c.species.trim()}` : ''}, ${c.inScene ? 'в сцене' : 'вне сцены'})`,
    );

  const locationLines = campaign.locations.slice(0, 20).map(
    (loc) =>
      `- ${loc.name} [id=${loc.id}]${loc.id === campaign.currentLocationId ? ' ← текущая' : ''}: ${loc.description.slice(0, 100)}`,
  );

  const questLines = campaign.quests.slice(0, 15).map(
    (q) => `- [${q.status}] «${q.title}» [id=${q.id}] — ${q.progress.slice(0, 120)}`,
  );

  const promptBlock = [
    STRICT_NON_COERCION_SAFETY_RULE,
    'ЕДИНЫЙ КОНТЕКСТ ВЕДУЩЕГО (gmContext):',
    `Модули: ${moduleSummary}.`,
    heroSheetBlock,
    npcLines.length > 0 ? `NPC в мире:\n${npcLines.join('\n')}` : '',
    locationLines.length > 0 ? `Локации мира:\n${locationLines.join('\n')}` : '',
    questLines.length > 0 ? `Квесты / журнал:\n${questLines.join('\n')}` : '',
    `Расширенные модули отношений: нездоровая любовь ${r.unhealthyLoveEnabled ? `вкл (${r.unhealthyLoveChance}%)` : 'выкл'} · каталог фетишей ${r.fetishesEnabled ? `вкл (${r.fetishCatalog.length})` : 'выкл'} · потребность в сексе (только NPC) ${r.libidoEnabled ? 'вкл' : 'выкл'} · сложный выбор ${r.hardChoicesEnabled ? `вкл (${r.hardChoicesFrequency}, пауза ${hardCooldown.waitTurns} х.)` : 'выкл'}.`,
    manualOverridesLocked.length > 0
      ? `ЗАЩИЩЁННЫЕ РУЧНЫЕ ПРАВКИ ГМ (не перезаписывать без разрешения): ${manualOverridesLocked.slice(0, 16).join(', ')}.`
      : '',
    dilemmaLines.length > 0
      ? `Актуальные моральные дилеммы и их последствия:\n${dilemmaLines.join('\n')}`
      : '',
    relationshipSummaryLines.length > 0
      ? `Состояние и чувствительность участников:\n${relationshipSummaryLines.join('\n')}`
      : '',
    customAssetLines.length > 0 ? `Кастомные приёмы, предметы и ресурсы:\n${customAssetLines.join('\n')}` : '',
    relationLines.length > 0
      ? `Актуальные связи (с учётом isSecret):\n${relationLines.join('\n')}`
      : '',
    dynamicRep
      ? rumorLines.length > 0
        ? `Репутация и слухи текущей зоны:\n${rumorLines.join('\n')}`
        : 'Репутация и слухи текущей зоны: известных слухов в этой локации пока нет.'
      : 'Динамическая репутация и слухи: выключено.',
    ironManActive
      ? 'ОГРАНИЧЕНИЕ IRON MAN: не раскрывай игроку скрытые слухи (isHidden) и тайные связи (isSecret) напрямую в ответе или аудите.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    difficulty: diff.id,
    ironMan: ironManActive,
    lifestyleEnabled: Boolean(m.lifestyleEnabled),
    relayEnabled: m.relayEnabled,
    mercyEnabled: m.mercyEnabled,
    mercyChanceEffective: getEffectiveMercyChance(m),
    gachaSystem: m.worldRuleToggles.gachaSystem,
    antiMetagaming: m.worldRuleToggles.antiMetagame,
    dynamicFactions: m.worldRuleToggles.dynamicFactions,
    dynamicReputation: dynamicRep,
    realism: {
      worldBeautyDensity: r.worldBeautyDensity,
      worldProvocativeness: r.worldProvocativeness,
      worldCrueltyAndThreats: r.worldCrueltyAndThreats,
      worldIntimacyRealism: r.worldIntimacyRealism,
      pregnancyEnabled: r.pregnancyEnabled,
      pregnancyFrequency: r.pregnancyFrequency,
      allowPhysiqueStatBonus: Boolean(r.allowPhysiqueStatBonus),
      unhealthyLoveEnabled: r.unhealthyLoveEnabled,
      unhealthyLoveChance: r.unhealthyLoveChance,
      fetishesEnabled: r.fetishesEnabled,
      fetishCatalog: [...r.fetishCatalog],
      libidoEnabled: r.libidoEnabled,
      hardChoicesEnabled: r.hardChoicesEnabled,
      hardChoicesFrequency: r.hardChoicesFrequency,
      hardChoicesCooldownTurns: r.hardChoicesCooldownTurns,
      hardChoicesWaitTurns: hardCooldown.waitTurns,
      threatCooldownWait: cooldowns.threatWaitTurns,
      intimacyCooldownWait: cooldowns.intimacyWaitTurns,
    },
    currentLocationId: campaign.currentLocationId,
    factions: campaign.factions.map((f) => ({
      id: f.id,
      name: f.name,
      attitude: f.attitude,
      influence: f.influence,
      locationId: f.locationId,
    })),
    rumorsVisibleHere,
    rumorsHiddenCount,
    dilemmas: visibleDilemmas,
    manualOverridesLocked,
    characters,
    promptBlock,
  };
}

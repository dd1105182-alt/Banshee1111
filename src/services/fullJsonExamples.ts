import { SCHEMA_VERSION } from '../types/index.ts';
import type {
  AbilityEntry,
  CalendarOutcome,
  CharacterProfile,
  CodexCharacterEntry,
  CodexProfileZone,
  InventoryItem,
  WorldCalendarEvent,
  WorldSchema,
} from '../types/index.ts';
import { SEED_WORLDS } from '../data/worlds.ts';
import {
  DEFAULT_FIELD_VISIBILITY,
  abilityEntryToTechnique,
  buildCharacterBlueprint,
  techniqueToAbilityEntry,
} from './abilitiesAndBlueprint.ts';
import { PROFILE_ZONES } from './creationSchema.ts';
import {
  DEFAULT_ART_STYLE,
  DEFAULT_CULTURE,
  DEFAULT_ECONOMY,
  DEFAULT_NEGATIVE_PROMPT,
  DEFAULT_POWER_SYSTEM,
} from './worldPresets.ts';

export const WORLD_SCHEMA_HINT = {
  purpose:
    'Полный пример мира «Баньши» со всеми поддерживаемыми секциями. Поле _schemaHint безопасно игнорируется импортёром.',
  requiredFields: ['title', 'description', 'stats/characterBlueprint.creationSchema', 'calendarName', 'months'],
  characterBlueprint:
    'Дублируется и в корне (characterBlueprint), и внутри world.characterBlueprint. Содержит creationSchema, starterSheet, abilityCatalog (массив объектов AbilityEntry) и fieldVisibility.',
  abilitiesRule:
    'Способности всегда описываются объектами AbilityEntry: { id, name, kind: "active|passive|technique|domain|vow", tier, school, resourceCost: { resource, amount, mode: "onActivate|perTurn" }, activation: { trigger, range, cooldown, checkStat }, effectSummary, drawbacks, isSecret }.',
  woundsSystem:
    'Слотовая система ранений: scratch (Царапина, макс. 3 слота, штраф до -15), wound (Ранение, макс. 2 слота, штраф до -20), severe (Тяжёлое, макс. 1 слот, штраф -30). При переполнении слотов меньший уровень каскадно переносится вверх.',
  calendarOutcomes:
    'Каждое событие в calendar.events[] / world.calendarEvents[] поддерживает outcomes[]: [{ id, target: "player"|"party"|{npcId}, kind: "stat"|"title"|"ability"|"item"|"effect"|"reputation"|"custom", key, operation: "add"|"set"|"remove", value, conditionLabel, applied }]. Для фоновых событий (playerInvolved: false) применяются автоматически при наступлении; для сценарных (playerInvolved: true) ИИ возвращает appliedCalendarOutcomes: [id].',
  secretFields:
    'Флаг isSecret: true скрывает детали способностей, лора, расширений, связей и профильных зон от обычного промпта (передаётся только в приватном режиме или ведущему).',
} as const;

export const NPC_SCHEMA_HINT = {
  purpose:
    'Полный пример карточки NPC под текущий мир (все 6 подвкладок листа персонажа). Поле _schemaHint безопасно игнорируется импортёром.',
  requiredFields: ['name', 'title', 'role', 'stage', 'statusAtStart'],
  subtabs: {
    who: 'Имя, титул, псевдонимы, биография, характер, манера речи, скрытые цели, локация, роль, discovered, spawnMode, spoilerArc, availableFromDate.',
    family: 'familySummary / family[], relations[] (facets, trust -100..+100, isSecret, lockRelations).',
    form: 'appearance, gender, species, attractiveness, opennessStyle, physique, profileZones (PROFILE_ZONES), bodyMeasurements, bodySensitivity, woundSlots, wounds[], effects[], romanceState.',
    items: 'items[] / inventory[], equipment.',
    abilities: 'abilities[] (полные объекты AbilityEntry, не строка через запятую).',
    life: 'scheduleSummary / schedule[], goals[], chronology[], notes.',
  },
  woundsSystem:
    'wounds/woundSlots: scratch 0..3 (-5 за слот, до -15), wound 0..2 (-10 за слот, до -20), severe 0..1 (-30).',
  romanceState:
    'attraction 0..100, affection 0..100, trust -100..+100, autonomousCrush: boolean, initiativeLevel 0..100, stage: "none|curious|flirting|affectionate|intimate_ready".',
  isSecretRule:
    'Поле isSecret: true скрывает всю карточку, способность, связь или зону профиля до раскрытия по сюжету или в приватном режиме.',
} as const;

export const PLAYER_SCHEMA_HINT = {
  purpose:
    'Полный пример листа персонажа игрока под текущий мир (все 6 подвкладок, слотовые ранения и AbilityEntry). Поле _schemaHint безопасно игнорируется импортёром.',
  requiredFields: ['name', 'title', 'isPlayer: true', 'stats', 'skills', 'woundSlots'],
  woundsSystem:
    'scratch 0..3 (до -15), wound 0..2 (до -20), severe 0..1 (-30). При переполнении младших слотов травма эскалируется вверх.',
  abilitiesRule:
    'abilities[] — массив объектов AbilityEntry (active | passive | technique | domain | vow) с resourceCost, activation, effectSummary, drawbacks и isSecret.',
  secretFields:
    'Скрытые цели (hiddenGoals), приватные зоны (profileZones[].isSecret), тайные связи и секретные способности помечаются isSecret: true.',
} as const;

function resolveBaseWorld(world?: WorldSchema): WorldSchema {
  return world ?? SEED_WORLDS[0];
}

function buildDemoAbilities(world: WorldSchema, ownerPrefix: 'npc' | 'player' | 'world'): AbilityEntry[] {
  const { blueprint } = buildCharacterBlueprint(world, world.characterBlueprint);
  const resourceName = world.powerSystem?.resourceName || world.resources[0]?.name || 'Энергия';
  const primaryStatKey = blueprint.creationSchema.stats[0]?.key ?? 'might';
  const secondaryStatKey = blueprint.creationSchema.stats[1]?.key ?? primaryStatKey;

  const fromCatalog = blueprint.abilityCatalog.slice(0, 2).map((ab, idx) => ({
    ...ab,
    id: ab.id || `ab_${ownerPrefix}_${idx + 1}`,
    tier: ab.tier || (idx === 0 ? 'Ранг 2' : 'Ранг 1'),
    school: ab.school || 'Базовая школа',
    resourceCost: ab.resourceCost ?? {
      resource: resourceName,
      amount: idx === 0 ? 2 : 1,
      mode: 'onActivate' as const,
    },
    activation: {
      trigger: ab.activation?.trigger || 'Активное действие',
      range: ab.activation?.range || 'Средняя дистанция (до 15 м)',
      cooldown: ab.activation?.cooldown || (idx === 0 ? '2 хода' : '1 ход'),
      checkStat: ab.activation?.checkStat || primaryStatKey,
    },
    effectSummary: ab.effectSummary || 'Усиленный приём или воздействие с заметным эффектом в сцене.',
    drawbacks: ab.drawbacks || 'Повышенный расход ресурса и усталость при повторном использовании.',
    isSecret: Boolean(ab.isSecret),
    cooldownRemaining: 0,
  }));

  const guaranteed: AbilityEntry[] = [
    ...fromCatalog,
    {
      id: `ab_${ownerPrefix}_passive_1`,
      name: ownerPrefix === 'player' ? 'Инстинкт выживания' : 'Хладнокровная стойка',
      kind: 'passive',
      tier: 'Ранг 2',
      school: 'Тело и воля',
      resourceCost: { resource: resourceName, amount: 0, mode: 'perTurn' },
      activation: {
        trigger: 'Постоянно при угрозе',
        range: 'На себя',
        cooldown: '—',
        checkStat: secondaryStatKey,
      },
      effectSummary: 'Даёт +10 к проверкам защиты от засады и снижает штраф от первой царапины.',
      drawbacks: 'Не работает в состоянии глубокого сна или оглушения.',
      isSecret: false,
      cooldownRemaining: 0,
    },
    {
      id: `ab_${ownerPrefix}_secret_domain`,
      name: ownerPrefix === 'player' ? 'Печать скрытого резонанса' : 'Запретный домен тишины',
      kind: ownerPrefix === 'player' ? 'vow' : 'domain',
      tier: 'Ранг S',
      school: 'Тайная аркана',
      resourceCost: { resource: resourceName, amount: 5, mode: 'perTurn' },
      activation: {
        trigger: 'Экстремальная ситуация / разрыв клятвы',
        range: 'Радиус 20 м',
        cooldown: '1 раз за арку',
        checkStat: primaryStatKey,
      },
      effectSummary:
        'Полностью подавляет чужие техники рангом ниже и усиливает собственные на один тир.',
      drawbacks: 'Тяжёлый откат: после завершения накладывает дебафф «Истощение» и открывает 1 слот scratch.',
      isSecret: true,
      cooldownRemaining: 0,
    },
  ];

  return guaranteed;
}

function buildDemoStats(world: WorldSchema, bump = 0): Record<string, number> {
  const { blueprint } = buildCharacterBlueprint(world, world.characterBlueprint);
  const stats: Record<string, number> = {};
  for (const s of blueprint.creationSchema.stats) {
    const val = Math.min(s.max, Math.max(s.min, s.defaultValue + bump));
    stats[s.key] = val;
  }
  return stats;
}

function buildDemoSkills(world: WorldSchema, bump = 0): Record<string, number> {
  const { blueprint } = buildCharacterBlueprint(world, world.characterBlueprint);
  const skills: Record<string, number> = {};
  blueprint.creationSchema.skills.forEach((sk, idx) => {
    skills[sk.key] = Math.min(100, 20 + idx * 8 + bump);
  });
  return skills;
}

function buildDemoProfileZones(): CodexProfileZone[] {
  return PROFILE_ZONES.map((z, idx) => ({
    id: z.id,
    label: z.label,
    value: z.placeholder ? `Пример: ${z.placeholder.replace(/…$/, '')}` : 'Заполните описание зоны',
    isSecret: idx === PROFILE_ZONES.length - 1,
  }));
}

export interface FullNpcExamplePayload {
  _schemaHint: typeof NPC_SCHEMA_HINT;
  kind: 'banshee_npc_example';
  exportedAt: string;
  worldId: string;
  worldTitle: string;
  subtabs: {
    who: string;
    family: string;
    form: string;
    items: string;
    abilities: string;
    life: string;
  };
  npc: CodexCharacterEntry & {
    effects: {
      id: string;
      name: string;
      kind: 'buff' | 'debuff';
      duration: string;
      description: string;
    }[];
    romanceState: {
      attraction: number;
      affection: number;
      trust: number;
      autonomousCrush: boolean;
      initiativeLevel: number;
      stage: 'curious';
      locked: boolean;
      disabled: boolean;
      lastInitiativeTurn: number;
      lastInitiativeAction: string;
      lastReason: string;
    };
    family: { id: string; targetId: string; relationType: 'sibling' | 'parent'; note: string }[];
    schedule: { id: string; days: number[]; fromHour: number; toHour: number; activity: string; place: string }[];
    goals: { id: string; title: string; reward: number; status: 'active'; note: string }[];
    chronology: { id: string; dateLabel: string; note: string; source: string; reason: string }[];
    notes: string;
    attractiveness: number;
    opennessStyle: number;
    physique: string;
    speechStyle: string;
    bodyMeasurements: {
      updatedAtTurn: number;
      zones: { id: string; label: string; value: string; isSecret: boolean }[];
    };
    bodySensitivity: { id: string; label: string; value: number; note: string }[];
  };
}

function buildCodexNpcRecord(
  world: WorldSchema,
  variant: 'primary' | 'secondary',
): FullNpcExamplePayload['npc'] {
  const locationName =
    world.startingLocations?.[variant === 'primary' ? 0 : 1]?.name ??
    world.startingLocations?.[0]?.name ??
    world.defaultLocation ??
    'Центральная площадь';
  const abilities = buildDemoAbilities(world, 'npc');
  const firstFaction = world.startingFactions?.[0]?.name ?? 'Орден равновесия';
  const zones = buildDemoProfileZones();

  return {
    id: variant === 'primary' ? 'cdx_example_aria' : 'cdx_example_koren',
    name: variant === 'primary' ? 'Ария Вэлл' : 'Корен Даль',
    aliases:
      variant === 'primary'
        ? ['Серая сова', 'Наставница']
        : ['Железный Корен', 'Архивариус'],
    title:
      variant === 'primary'
        ? `Куратор отряда (${firstFaction})`
        : 'Хранитель закрытого архива',
    role: variant === 'primary' ? 'key' : 'secondary',
    stage: variant === 'primary' ? 'early' : 'mid',
    gender: variant === 'primary' ? 'женский' : 'мужской',
    species: 'Человек',
    statusAtStart:
      variant === 'primary'
        ? 'Находится при исполнении, внимательно наблюдает за новичками.'
        : 'Занят проверкой старых печатей, избегает прямых разговоров.',
    ageAtStart: variant === 'primary' ? 24 : 39,
    defaultLocation: locationName,
    appearance:
      variant === 'primary'
        ? 'Высокая, с собранными серебристыми волосами, тёмным плащом с застёжкой фракции и тонким шрамом над бровью.'
        : 'Коренастый мужчина с уставшими глазами, в поношенном сюртуке и перчатках с рунной вышивкой.',
    personality:
      variant === 'primary'
        ? 'Сдержанная, внимательная к мелочам, ценит честность и решительность под давлением.'
        : 'Скептик с сухим юмором, не доверяет пришельцам, но уважает знающих цену слову.',
    bio:
      variant === 'primary'
        ? 'Выросла в пограничном гарнизоне, рано проявила талант к контролю ресурса мира и стала связующим звеном между старейшинами и молодыми агентами.'
        : 'Двадцать лет ведёт реестр запрещённых артефактов и хранит копии старых договоров.',
    speechStyle:
      variant === 'primary'
        ? 'Спокойные короткие фразы, ироничные замечания без грубости.'
        : 'Размеренный тон, профессиональные термины, паузы перед ответом.',
    hiddenGoals:
      variant === 'primary'
        ? 'Тайно ищет виновного в утечке печати из северного крыла (isSecret).'
        : 'Готовится вывезти редкий манускрипт до ревизии совета (isSecret).',
    scheduleSummary:
      variant === 'primary'
        ? 'Утро — развод и тренировка; день — обход постов; вечер — отчёты в штабе.'
        : 'Утро и день — архив; вечер — закрытая таверна у пристани.',
    familySummary:
      variant === 'primary'
        ? 'Младший брат служит разведчиком; отец пропал в экспедиции.'
        : 'Вдовец, поддерживает переписку с дочерью в столице.',
    profileZones: zones,
    stats: buildDemoStats(world, variant === 'primary' ? 4 : 2),
    skills: buildDemoSkills(world, variant === 'primary' ? 6 : 10),
    techniques: abilities.map((a) => a.name),
    abilities,
    items:
      variant === 'primary'
        ? ['Клинок караула', 'Жетон куратора', 'Походная фляга']
        : ['Ключ-печать архива', 'Записная книга в коже', 'Очки-линзы'],
    inventory: (variant === 'primary'
      ? [
          {
            id: 'inv_example_blade',
            name: 'Клинок караула',
            slot: 'held',
            itemCategory: 'weapon',
            quantity: 1,
            rarity: 'rare',
            description: 'Штатный клинок офицера с гравировкой фракции.',
            modifier: '+2 к проверкам ближнего боя',
            statBonuses: {
              [world.stats[0]?.key ?? 'might']: 2,
            },
            tags: ['оружие', 'караул'],
            isSecret: false,
          },
          {
            id: 'inv_example_seal',
            name: 'Жетон куратора (скрытая печать)',
            slot: 'trinkets',
            itemCategory: 'accessory',
            quantity: 1,
            rarity: 'epic',
            description: 'Даёт доступ в закрытые сектора штаба.',
            tags: ['допуск', 'фракция'],
            isSecret: true,
          },
        ]
      : [
          {
            id: 'inv_example_key',
            name: 'Ключ-печать архива',
            slot: 'held',
            itemCategory: 'accessory',
            quantity: 1,
            rarity: 'rare',
            description: 'Отпирает нижнее хранилище манускриптов.',
            tags: ['артефакт', 'ключ'],
            isSecret: true,
          },
        ]) as InventoryItem[],
    isVirgin: variant === 'primary' ? false : undefined,
    partnersCount: variant === 'primary' ? 2 : 1,
    sexualHistoryNote:
      variant === 'primary'
        ? 'Сдержанная в личной жизни, прошлые отношения остались в прошлом.'
        : 'Был женат, не афиширует личную жизнь.',
    sexualHistorySecret: variant === 'secondary',
    woundStatus: variant === 'primary' ? 'scratch' : 'healthy',
    woundSlots:
      variant === 'primary'
        ? { scratch: 1, wound: 0, severe: 0 }
        : { scratch: 0, wound: 0, severe: 0 },
    relations: [
      {
        targetName: variant === 'primary' ? 'Корен Даль' : 'Ария Вэлл',
        facets: ['уважение', 'настороженность'],
        note: 'Сотрудничают по старому расследованию.',
        isSecret: false,
      },
      {
        targetName: 'Герой',
        facets: ['любопытство'],
        note: 'Оценивает надёжность в первой арке.',
        isSecret: true,
      },
    ],
    discovered: variant === 'primary',
    spawnMode: variant === 'primary' ? 'start_location' : 'in_world',
    availableFromDate: variant === 'primary' ? 1 : 10,
    spoilerArc: variant === 'primary' ? '' : 'Арка 2: Тени архива',
    isSecret: variant === 'secondary',
    lockRelations: false,
    effects: [
      {
        id: `eff_${variant}_1`,
        name: variant === 'primary' ? 'Боевая собранность' : 'Внимательный взор',
        kind: 'buff',
        duration: 'До отдыха',
        description: 'Повышает точность оценки намерений собеседника.',
      },
    ],
    romanceState: {
      attraction: variant === 'primary' ? 28 : 5,
      affection: variant === 'primary' ? 22 : 10,
      trust: variant === 'primary' ? 15 : -5,
      autonomousCrush: variant === 'primary',
      initiativeLevel: variant === 'primary' ? 55 : 20,
      stage: 'curious',
      locked: false,
      disabled: false,
      lastInitiativeTurn: 0,
      lastInitiativeAction: '',
      lastReason: 'Стартовое значение шаблона NPC.',
    },
    family: [
      {
        id: `fam_${variant}_1`,
        targetId: variant === 'primary' ? 'cdx_brother_example' : 'cdx_daughter_example',
        relationType: variant === 'primary' ? 'sibling' : 'parent',
        note: variant === 'primary' ? 'Младший брат (на выезде)' : 'Взрослая дочь (в столице)',
      },
    ],
    schedule: [
      {
        id: `sch_${variant}_1`,
        days: [0, 1, 2, 3, 4],
        fromHour: 9,
        toHour: 17,
        activity: variant === 'primary' ? 'Дежурство и тренировки' : 'Работа в архиве',
        place: locationName,
      },
      {
        id: `sch_${variant}_2`,
        days: [5, 6],
        fromHour: 18,
        toHour: 22,
        activity: 'Свободное время и встречи по делу',
        place: 'Таверна у мола',
      },
    ],
    goals: [
      {
        id: `goal_${variant}_1`,
        title: variant === 'primary' ? 'Сохранить дисциплину отряда' : 'Расшифровать недостающий лист',
        reward: 3,
        status: 'active',
        note: 'Личная цель NPC для фоновой симуляции.',
      },
    ],
    chronology: [
      {
        id: `chr_${variant}_1`,
        dateLabel: `День ${world.startingDay ?? 1}, ${world.months[0] ?? 'Месяц 1'}, ${world.startingYear ?? 1} г.`,
        note: 'Начальная точка персонажа в мире.',
        source: 'Канон мира',
        reason: 'Стартовый шаблон',
      },
    ],
    notes: 'Полный демонстрационный шаблон NPC: замените текст, сохраняя структуру ключей.',
    attractiveness: variant === 'primary' ? 76 : 48,
    opennessStyle: variant === 'primary' ? 42 : 25,
    physique: variant === 'primary' ? 'Стройная, спортивная' : 'Плотная, выносливая',
    bodyMeasurements: {
      updatedAtTurn: 0,
      zones: zones.map((z) => ({
        id: z.id,
        label: z.label,
        value: z.value,
        isSecret: Boolean(z.isSecret),
      })),
    },
    bodySensitivity: [
      { id: 'bs_neck', label: 'Шея', value: 65, note: 'Чувствительная зона (пример).' },
      { id: 'bs_wrists', label: 'Запястья', value: 40, note: 'Умеренная чувствительность.' },
    ],
  };
}

export function buildFullNpcExample(world?: WorldSchema): FullNpcExamplePayload {
  const baseWorld = resolveBaseWorld(world);
  return {
    _schemaHint: NPC_SCHEMA_HINT,
    kind: 'banshee_npc_example',
    exportedAt: new Date().toISOString(),
    worldId: baseWorld.id,
    worldTitle: baseWorld.title,
    subtabs: {
      who: 'Имя, титул, роль, стадия, aliases, биография, характер, речь, hiddenGoals, discovered, spawnMode, spoilerArc, availableFromDate',
      family: 'familySummary, family[], relations[] (facets, trust, isSecret, lockRelations)',
      form: 'appearance, gender, species, physique, attractiveness, opennessStyle, profileZones (PROFILE_ZONES), bodyMeasurements, bodySensitivity, woundSlots, effects[], romanceState',
      items: 'items[] (инвентарь и снаряжение)',
      abilities: 'abilities[] (структурированные AbilityEntry)',
      life: 'scheduleSummary, schedule[], goals[], chronology[], notes',
    },
    npc: buildCodexNpcRecord(baseWorld, 'primary'),
  };
}

export interface FullPlayerExamplePayload {
  _schemaHint: typeof PLAYER_SCHEMA_HINT;
  kind: 'banshee_player_example';
  exportedAt: string;
  worldId: string;
  worldTitle: string;
  subtabs: {
    who: string;
    family: string;
    form: string;
    items: string;
    abilities: string;
    life: string;
  };
  character: CharacterProfile & {
    abilities: AbilityEntry[];
    profileZones: CodexProfileZone[];
  };
}

export function buildFullPlayerExample(world?: WorldSchema): FullPlayerExamplePayload {
  const baseWorld = resolveBaseWorld(world);
  const { blueprint } = buildCharacterBlueprint(baseWorld, baseWorld.characterBlueprint);
  const abilities = buildDemoAbilities(baseWorld, 'player');
  const zones = buildDemoProfileZones();
  const locationId = baseWorld.startingLocations?.[0]?.id ?? 'loc_start';
  const startDate = `День ${baseWorld.startingDay ?? 1}, ${baseWorld.months[0] ?? 'Месяц 1'}, ${baseWorld.startingYear ?? 1} г.`;
  const weaponName = baseWorld.equipmentOptions?.held?.[0]?.name ?? 'Дорожный клинок';
  const armorName = baseWorld.equipmentOptions?.outer?.[0]?.name ?? 'Плащ путника';

  const weaponItem = {
    id: 'eq_player_weapon',
    name: weaponName,
    slot: 'held' as const,
    description: 'Надёжное стартовое оружие с личной меткой.',
    modifier: '+5 к атаке',
    quantity: 1,
    isCustom: false,
  };
  const armorItem = {
    id: 'eq_player_outer',
    name: armorName,
    slot: 'outer' as const,
    description: 'Плотная накидка, защищающая от непогоды и мелких порезов.',
    modifier: '+5 к защите',
    quantity: 1,
    isCustom: false,
  };

  const character: FullPlayerExamplePayload['character'] = {
    id: 'hero_example_1',
    name: 'Рен Такахаси',
    title: 'Искатель печати',
    isPlayer: true,
    role: 'player',
    inParty: true,
    inScene: true,
    portraitUrl: '',
    bio: 'Прибыл в отправную точку кампании, чтобы разобраться с исчезновением наставника и доказать свою состоятельность.',
    personality: 'Собранный, наблюдательный, способен рискнуть ради союзников.',
    appearance: 'Тёмные волосы, цепкий взгляд, практичная одежда в цветах выбранной фракции.',
    wound: 'scratch',
    woundSlots: { scratch: 1, wound: 0, severe: 0 },
    wounds: [
      {
        id: 'wnd_ex_1',
        label: 'Неглубокий порез предплечья',
        severity: 'scratch',
        note: 'Перевязан чистой тканью (штраф -5).',
        source: 'Учебная стычка',
        turnNumber: 1,
        dateLabel: startDate,
        healed: false,
      },
    ],
    worldParams: Object.fromEntries(
      baseWorld.worldParams.map((g) => [g.key, g.options[0]?.label ?? 'Стандарт']),
    ),
    stats: buildDemoStats(baseWorld, 2),
    skills: buildDemoSkills(baseWorld, 5),
    equipment: {
      held: weaponItem,
      outer: armorItem,
    },
    inventory: [
      weaponItem,
      armorItem,
      {
        id: 'item_player_potion',
        name: 'Бинт и травяной настой',
        slot: 'trinkets',
        description: 'Снимает 1 слот scratch при спокойном отдыхе.',
        quantity: 2,
        isCustom: true,
      },
    ],
    resources: (baseWorld.resources.length > 0
      ? baseWorld.resources
      : [{ key: 'energy', name: 'Энергия', unit: 'ед.', min: 0, max: 100, initial: 80, description: 'Запас сил' }]
    ).map((r) => ({
      key: r.key,
      name: r.name,
      unit: r.unit,
      value: r.initial,
      min: r.min,
      max: r.max,
      description: r.description,
    })),
    techniques: abilities.map(abilityEntryToTechnique),
    abilities,
    effects: [
      {
        id: 'eff_player_focus',
        name: 'Обострённая концентрация',
        kind: 'buff',
        duration: '2 хода',
        description: 'Даёт +5 к следующему броску внимания или уклонения.',
      },
    ],
    relationship: 'Главный герой',
    notes: 'Полный демонстрационный лист игрока. Можно использовать как шаблон для внешних ИИ.',
    locationId,
    alive: true,
    importance: 'key',
    gender: 'мужской',
    birthDate: '12-й день весны',
    species: 'Человек',
    subspecies: 'Житель приграничья',
    speechStyle: 'Прямолинейный, сдержанный.',
    hiddenGoals: 'Раскрыть, кто подменил приказ перед началом кампании (isSecret).',
    appearanceTags: ['практичный плащ', 'собранный взгляд', 'лёгкий шрам'],
    attractiveness: 68,
    opennessStyle: 35,
    physique: 'Подтянутый, выносливый',
    physiqueBonus: '+5 к длительному бегу и выносливости',
    intimacyPreferences: 'Доверительный темп, уважение к личным границам.',
    intimacyBoundaries: 'Без принуждения и жёсткого насилия.',
    maritalStatus: 'single',
    libidoLevel: 45,
    fetishes: ['доверие в дуэте', 'контраст спокойствия и страсти'],
    bodySensitivity: [
      { id: 'bs_neck', label: 'Шея', value: 55, note: 'Повышенная чувствительность.' },
    ],
    isVirgin: false,
    partnersCount: 1,
    sexualHistoryNote: 'Обычный пример заполнения приватной секции.',
    sexualHistorySecret: true,
    profileZones: zones,
    bodyMeasurements: {
      isSecret: true,
      zones: zones.map((z) => ({
        id: z.id,
        label: z.label,
        value: z.value,
        isSecret: Boolean(z.isSecret),
      })),
    },
    relations: [
      {
        id: 'rel_player_aria',
        targetId: 'cdx_example_aria',
        facets: ['наставничество', 'симпатия'],
        note: 'Помогла адаптироваться в первый день.',
        trust: 25,
        isSecret: false,
        locked: false,
      },
    ],
    family: [
      {
        id: 'fam_player_1',
        targetId: 'npc_mentor_missing',
        relationType: 'parent',
        note: 'Пропавший наставник/опекун.',
      },
    ],
    schedule: [
      {
        id: 'sch_player_1',
        days: [0, 1, 2, 3, 4],
        fromHour: 8,
        toHour: 12,
        activity: 'Тренировки и поручения',
        place: baseWorld.startingLocations?.[0]?.name ?? 'Главный двор',
      },
    ],
    goals: [
      {
        id: 'goal_player_1',
        title: 'Пройти вступительное испытание',
        reward: 4,
        status: 'active',
        note: 'Основная цель стартовой арки.',
      },
    ],
    originId: blueprint.creationSchema.origins[0]?.id ?? 'origin_default',
    combatStyleId: blueprint.creationSchema.combatStyles[0]?.id ?? 'style_default',
    weaknessId: blueprint.creationSchema.weaknesses[0]?.id ?? 'weakness_default',
    progressionXp: Object.fromEntries(
      blueprint.creationSchema.stats.map((s) => [s.key, 25]),
    ),
    manualOverrides: {},
    romanceState: {
      attraction: 20,
      affection: 15,
      trust: 20,
      autonomousCrush: false,
      initiativeLevel: 50,
      stage: 'none',
      locked: false,
      disabled: false,
    },
    chronology: [
      {
        id: 'chr_player_1',
        dateLabel: startDate,
        note: 'Прибытие в мир и начало основной истории.',
        source: 'Старт кампании',
        reason: 'Начальный шаблон героя',
      },
    ],
  };

  return {
    _schemaHint: PLAYER_SCHEMA_HINT,
    kind: 'banshee_player_example',
    exportedAt: new Date().toISOString(),
    worldId: baseWorld.id,
    worldTitle: baseWorld.title,
    subtabs: {
      who: 'Имя, титул, происхождение, стиль боя, слабость, биография, характер, речь, hiddenGoals',
      family: 'family[], relations[] (facets, trust, isSecret, locked)',
      form: 'appearance, physique, attractiveness, profileZones, bodyMeasurements, bodySensitivity, woundSlots, wounds[], effects[], romanceState',
      items: 'equipment{}, inventory[]',
      abilities: 'abilities[] (AbilityEntry), techniques[], resources[]',
      life: 'schedule[], goals[], chronology[], progressionXp, notes',
    },
    character,
  };
}

export interface FullWorldExamplePayload {
  _schemaHint: typeof WORLD_SCHEMA_HINT;
  schemaVersion: number;
  kind: 'banshee_world_schema';
  exportedAt: string;
  base: {
    title: string;
    subtitle: string;
    genre: string;
    tone: string;
    summary: string;
    artStyle: string;
    negativePrompt: string;
    rules: string;
  };
  calendar: {
    calendarName: string;
    months: string[];
    currentDate: { year: number; monthIndex: number; day: number; hour: number; minute: number };
    events: WorldCalendarEvent[];
  };
  characterBlueprint: ReturnType<typeof buildCharacterBlueprint>['blueprint'];
  world: WorldSchema;
}

export function buildFullWorldExample(world?: WorldSchema): FullWorldExamplePayload {
  const baseWorld = resolveBaseWorld(world);
  const { blueprint } = buildCharacterBlueprint(baseWorld, baseWorld.characterBlueprint);
  const demoCatalog = buildDemoAbilities(baseWorld, 'world');
  const mergedCatalog = [
    ...blueprint.abilityCatalog,
    ...demoCatalog.filter((d) => !blueprint.abilityCatalog.some((c) => c.id === d.id)),
  ];
  const fullBlueprint = {
    ...blueprint,
    abilityCatalog: mergedCatalog,
    fieldVisibility: blueprint.fieldVisibility ?? DEFAULT_FIELD_VISIBILITY,
    starterSheet: blueprint.starterSheet ?? {
      title: 'Новичок ордена',
      wound: 'healthy',
      woundSlots: { scratch: 0, wound: 0, severe: 0 },
      stats: buildDemoStats(baseWorld, 0),
    },
  };

  const firstStatKey = fullBlueprint.creationSchema.stats[0]?.key ?? 'might';
  const firstAbility = mergedCatalog[0];
  const firstFaction = baseWorld.startingFactions?.[0] ?? {
    id: 'fac_order',
    name: 'Орден равновесия',
    summary: 'Поддерживает порядок и контролирует печати мира.',
    attitude: 10,
    influence: 70,
    goal: 'Не допустить прорыва разлома.',
    status: 'Активен',
    internalRift: 'Консерваторы против реформаторов.',
    outsiderStance: 'Проверяют каждого приезжего.',
    playerReputation: 0,
  };
  const secondFaction = baseWorld.startingFactions?.[1] ?? {
    id: 'fac_guild',
    name: 'Гильдия ремесленников',
    summary: 'Торгует редкими реагентами и информацией.',
    attitude: 0,
    influence: 55,
    goal: 'Расширить торговые привилегии.',
    status: 'Нейтральна',
    internalRift: 'Спор между северными и южными мастерами.',
    outsiderStance: 'Открыта для выгодных сделок.',
    playerReputation: 5,
  };

  const sampleOutcomes: CalendarOutcome[] = [
    {
      id: 'out_ex_stat',
      target: 'player',
      kind: 'stat',
      key: firstStatKey,
      operation: 'add',
      value: 2,
      conditionLabel: 'посетил тренировку',
      applied: false,
    },
    {
      id: 'out_ex_title',
      target: 'player',
      kind: 'title',
      key: 'title',
      operation: 'set',
      value: 'Ученик меча',
      conditionLabel: 'победа',
      applied: false,
    },
    {
      id: 'out_ex_ability',
      target: 'player',
      kind: 'ability',
      key: firstAbility.id,
      operation: 'add',
      value: firstAbility.name,
      conditionLabel: 'победа',
      applied: false,
    },
    {
      id: 'out_ex_item',
      target: 'player',
      kind: 'item',
      key: 'reward_blade',
      operation: 'add',
      value: { name: 'Знак испытателя', slot: 'trinkets', description: 'Памятный жетон турнира', quantity: 1 },
      conditionLabel: 'участие',
      applied: false,
    },
    {
      id: 'out_ex_effect',
      target: 'party',
      kind: 'effect',
      key: 'buff',
      operation: 'add',
      value: { name: 'Воодушевление отряда', kind: 'buff', duration: '1 день', description: '+5 к проверкам воли' },
      conditionLabel: 'победа',
      applied: false,
    },
    {
      id: 'out_ex_rep',
      target: 'player',
      kind: 'reputation',
      key: firstFaction.id,
      operation: 'add',
      value: 15,
      conditionLabel: 'достойный исход',
      applied: false,
    },
  ];

  const startDate = {
    year: baseWorld.startingYear ?? 1,
    monthIndex: 0,
    day: baseWorld.startingDay ?? 1,
    hour: baseWorld.startingHour ?? 12,
    minute: baseWorld.startingMinute ?? 0,
  };

  const fullEvents: WorldCalendarEvent[] = [
    {
      id: 'cev_example_scene',
      day: startDate.day + 3,
      monthIndex: startDate.monthIndex,
      year: startDate.year,
      hour: 15,
      minute: 0,
      title: 'Открытое испытание рангов',
      description: 'Публичный поединок и проверка контроля энергии перед представителями фракций.',
      reminder: 'Опиши арену, зрителей и напряжение перед выходом героя. Не решай исход за кадром.',
      adaptRule: 'Если Ария ранена — испытание принимает её заместитель Корен Даль.',
      conditions: 'герой жив; ход >= 2',
      factionName: firstFaction.name,
      status: 'scheduled',
      recurrence: 'once',
      playerInvolved: true,
      heroParticipates: true,
      source: 'world',
      canonWeight: 0.9,
      arc: 'Арка 1: Вступление',
      spoilerArc: '',
      participants: ['Герой', 'Ария Вэлл'],
      outcomes: sampleOutcomes,
      outcomeLog: [],
    },
    {
      id: 'cev_example_background',
      day: startDate.day + 7,
      monthIndex: startDate.monthIndex,
      year: startDate.year,
      hour: 20,
      minute: 30,
      title: 'Еженедельный совет и перераспределение квот',
      description: 'Фракции пересматривают влияние и награды, если герой не вмешался лично.',
      reminder: 'Кратко отразить в сводке за кадром сдвиг цен и настроения гильдий.',
      adaptRule: 'При высоком доверии гильдии — выгодные скидки на реагенты.',
      conditions: 'фракции активны',
      factionName: secondFaction.name,
      status: 'scheduled',
      recurrence: 'weekly',
      playerInvolved: false,
      heroParticipates: false,
      source: 'world',
      canonWeight: 0.65,
      arc: 'Арка 1: Вступление',
      spoilerArc: 'Тайная сделка совета',
      participants: [firstFaction.name, secondFaction.name],
      outcomes: [
        {
          id: 'out_ex_bg_rep',
          target: 'player',
          kind: 'reputation',
          key: secondFaction.id,
          operation: 'add',
          value: 5,
          conditionLabel: 'фон',
          applied: false,
        },
      ],
      outcomeLog: [],
    },
  ];

  const fullNpcs: CodexCharacterEntry[] = [
    buildCodexNpcRecord(baseWorld, 'primary'),
    buildCodexNpcRecord(baseWorld, 'secondary'),
  ];

  const fullLocations = baseWorld.startingLocations?.length
    ? baseWorld.startingLocations.map((loc) => ({
        ...loc,
        rooms: loc.rooms?.length
          ? loc.rooms
          : [{ id: `${loc.id}_room_1`, name: 'Главный зал', description: 'Центральное помещение локации.' }],
        storages: loc.storages?.length
          ? loc.storages
          : [{ id: `${loc.id}_st_1`, name: 'Сундук припасов', description: 'Закрытый ящик.', contents: 'Фонарь, бинты, карта.' }],
      }))
    : [
        {
          id: 'loc_hub',
          name: baseWorld.defaultLocation || 'Площадь рассвета',
          region: 'Центральный округ',
          description: 'Главная отправная точка с доступом к штабу и торговым рядам.',
          atmosphere: 'Густой туман, запах озона и горячего хлеба.',
          x: 50,
          y: 50,
          discovered: true,
          connections: [],
          dangerLevel: 'safe' as const,
          rooms: [{ id: 'room_hall', name: 'Зал приёмов', description: 'Место встреч с наставниками.' }],
          storages: [{ id: 'st_cache', name: 'Походный сундук', description: 'Стартовый набор.', contents: 'Верёвка, аптечка, жетон.' }],
        },
      ];

  const powerSystem = baseWorld.powerSystem ?? DEFAULT_POWER_SYSTEM;
  const economy = baseWorld.economy ?? DEFAULT_ECONOMY;
  const artStyle = baseWorld.artStyle ?? DEFAULT_ART_STYLE;
  const negativePrompt = baseWorld.negativePrompt ?? DEFAULT_NEGATIVE_PROMPT;
  const rulesText =
    baseWorld.agentRules?.trim() ||
    'Уважай слотовую систему ранений, не нарушай флаг lockRelations и не раскрывай поля с isSecret: true без причины.';

  const syncedWorld: WorldSchema = {
    ...baseWorld,
    tone: baseWorld.tone || 'Драматическое тёмное фэнтези с живыми отношениями и тактическим риском',
    artStyle,
    negativePrompt,
    agentRules: rulesText,
    canonMode: baseWorld.canonMode ?? 'parallel_canon',
    canonNotes: baseWorld.canonNotes || 'Канон мира задаёт ориентиры, но решения игрока меняют ход событий.',
    powerSystem,
    economy,
    culture: baseWorld.culture ?? DEFAULT_CULTURE,
    vows: baseWorld.vows?.length
      ? baseWorld.vows
      : [
          {
            id: 'vow_ex_1',
            title: 'Клятва нерушимой печати',
            rule: 'Не раскрывать истинное имя хранителя посторонним.',
            penalty: 'Потеря 20 ед. ресурса и наложение дебаффа «Откат клятвы».',
            severity: 'major',
            active: true,
          },
        ],
    startingFactions: [firstFaction, secondFaction],
    startingLocations: fullLocations,
    worldExtensions: baseWorld.worldExtensions?.length
      ? baseWorld.worldExtensions
      : [
          {
            id: 'ext_ex_public',
            key: 'domain_rules',
            title: 'Законы резонанса и доменов',
            category: 'mechanics',
            isSecret: false,
            keywords: ['домен', 'резонанс', 'печать'],
            content: 'Активация домена подавляет техники ниже рангом, но требует постоянной платы за ход.',
          },
          {
            id: 'ext_ex_secret',
            key: 'archive_truth',
            title: 'Истинная причина раскола (секрет)',
            category: 'lore',
            isSecret: true,
            keywords: ['архив', 'предатель', 'раскол'],
            content: 'Северная печать была сорвана изнутри одним из членов совета.',
          },
        ],
    loreEntries: baseWorld.loreEntries?.length
      ? baseWorld.loreEntries
      : [
          {
            id: 'lore_ex_1',
            title: 'История ордена',
            category: 'school',
            content: 'Основан после первой бури для сдерживания аномалий.',
            keywords: ['орден', 'история'],
            isSecret: false,
          },
          {
            id: 'lore_ex_2',
            title: 'Скрытая реликвия',
            category: 'artifact',
            content: 'Ключ от нижних ярусов спрятан под площадью рассвета.',
            spoilerArc: 'Арка 2: Тени архива',
            keywords: ['ключ', 'реликвия'],
            isSecret: true,
          },
        ],
    startBookmarks: baseWorld.startBookmarks?.length
      ? baseWorld.startBookmarks
      : [
          {
            id: 'bm_ex_start',
            label: 'День прибытия',
            description: 'Начало кампании в спокойной обстановке перед первым испытанием.',
            year: startDate.year,
            monthIndex: startDate.monthIndex,
            day: startDate.day,
            hour: startDate.hour,
            dateOrder: startDate.year * 10000 + startDate.monthIndex * 100 + startDate.day,
            freeStart: false,
            locationName: fullLocations[0].name,
          },
        ],
    timelineEvents: baseWorld.timelineEvents?.length
      ? baseWorld.timelineEvents
      : [
          {
            id: 'tl_ex_1',
            title: 'Первая трещина в северной стене',
            description: 'Предвестник будущих событий первой арки.',
            dateOrder: startDate.year * 10000 + startDate.monthIndex * 100 + startDate.day + 5,
            arc: 'Арка 1: Вступление',
            participants: ['Герой', 'Ария Вэлл'],
            canonWeight: 0.85,
            status: 'locked_future',
            year: startDate.year,
            monthIndex: startDate.monthIndex,
            day: startDate.day + 5,
            locationName: fullLocations[0].name,
          },
        ],
    creationSchema: fullBlueprint.creationSchema,
    techniques: mergedCatalog.map(abilityEntryToTechnique),
    characterBlueprint: fullBlueprint,
    codexCharacters: fullNpcs,
    calendarEvents: fullEvents,
    startingYear: startDate.year,
    startingDay: startDate.day,
    startingHour: startDate.hour,
    startingMinute: startDate.minute,
  };

  return {
    _schemaHint: WORLD_SCHEMA_HINT,
    schemaVersion: SCHEMA_VERSION,
    kind: 'banshee_world_schema',
    exportedAt: new Date().toISOString(),
    base: {
      title: syncedWorld.title,
      subtitle: syncedWorld.subtitle,
      genre: syncedWorld.genre,
      tone: syncedWorld.tone ?? '',
      summary: syncedWorld.description,
      artStyle,
      negativePrompt,
      rules: rulesText,
    },
    calendar: {
      calendarName: syncedWorld.calendarName,
      months: syncedWorld.months,
      currentDate: startDate,
      events: fullEvents,
    },
    characterBlueprint: fullBlueprint,
    world: syncedWorld,
  };
}

export function downloadJsonExample(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Helper used to verify a world's ability list stays structured when importing external examples.
 */
export function ensureAbilitiesInExample(entries: AbilityEntry[]): AbilityEntry[] {
  return entries.map((e, i) => techniqueToAbilityEntry(abilityEntryToTechnique(e), i));
}

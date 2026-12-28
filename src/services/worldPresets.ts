import type {
  BindingVowDef,
  Campaign,
  CanonMode,
  CurrencyDef,
  PowerSystemConfig,
  PowerTierDef,
  WorldCultureConfig,
  WorldEconomyConfig,
  WorldExtensionBlock,
  WorldSchema,
} from '../types/index.ts';
import { WORLD_IMAGES } from '../data/worlds.ts';
import { createDefaultWorldTemplate } from './worlds.ts';

export const DEFAULT_POWER_TIERS: PowerTierDef[] = [
  {
    id: 'tier_street',
    name: 'Уличный уровень',
    description: 'Обычный боец или ученик: справляется с одиночными угрозами без аномалий.',
    d100Modifier: 0,
  },
  {
    id: 'tier_adept',
    name: 'Адепт / 2-й ранг',
    description: 'Стабильно владеет базовой техникой и держит удар в опасном квартале.',
    d100Modifier: 10,
  },
  {
    id: 'tier_master',
    name: 'Мастер / 1-й ранг',
    description: 'Элитный специалист, способный переломить локальный конфликт в одиночку.',
    d100Modifier: 25,
  },
  {
    id: 'tier_special',
    name: 'Спецкласс / Бедствие',
    description: 'Редчайшая вершина силы: само присутствие меняет правила поля боя.',
    d100Modifier: 45,
  },
];

export const DEFAULT_POWER_SYSTEM: PowerSystemConfig = {
  coreName: 'Воля и внутренний резерв',
  resourceName: 'Фокус / энергия',
  cost: 'Усталость, истощение резерва, риск травмы при перерасходе.',
  restrictions: 'Работает в рамках законов мира и требует концентрации.',
  activationMethods: 'Жест, слово, стойка, оружие или ритуальная подготовка.',
  rareExceptions: 'Сверхъестественные контракты, реликвии и запретные техники.',
  scaleRule: 'Каждый ранг превосходства даёт примерно +10..+20% к цели проверки 1d100 (или штраф противнику).',
  tiers: DEFAULT_POWER_TIERS,
};

export const DEFAULT_ECONOMY: WorldEconomyConfig = {
  currencies: [
    { id: 'cur_gold', name: 'Монеты', unit: 'мон.', description: 'Повседневная ходовая валюта.', isRare: false },
    { id: 'cur_favors', name: 'Услуги и долги', unit: 'усл.', description: 'Негласная плата между фракциями и кланами.', isRare: true },
  ],
  debtRule: 'Неоплаченный долг портит репутацию фракции и открывает кредитору рычаг давления.',
  tradeNotes: 'Цены зависят от погоды, безопасности дорог и отношений с местной властью.',
};

export const DEFAULT_CULTURE: WorldCultureConfig = {
  titles: 'Обращение по ремеслу, роду или рангу в гильдии.',
  taboos: 'Нарушение гостеприимства, клятвопреступничество, показ запретных техник на людях.',
  outsiderAndMutationStance: 'К чужакам и нестандартным способностям относятся с настороженностью, пока те не докажут пользу.',
  dailyLifeNotes: 'Ремесленные кварталы, трактиры со свежими слухами и строгий порядок у городских ворот.',
};

export const DEFAULT_ART_STYLE =
  'anime dark fantasy illustration, cinematic lighting, expressive lineart, detailed background, rich atmosphere';

export const DEFAULT_NEGATIVE_PROMPT =
  'lowres, blurry, deformed hands, extra fingers, watermark, text, logo, jpeg artifacts, bad anatomy';

export function sanitizePowerSystem(raw: unknown): PowerSystemConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ...DEFAULT_POWER_SYSTEM,
      tiers: DEFAULT_POWER_TIERS.map((t) => ({ ...t })),
    };
  }
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, fb: string) => (typeof v === 'string' && v.trim() ? v.trim() : fb);
  const rawTiers = Array.isArray(r.tiers) ? r.tiers : [];
  const tiers: PowerTierDef[] = rawTiers
    .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null && !Array.isArray(t))
    .map((t, idx) => ({
      id: str(t.id, `tier_${idx}`),
      name: str(t.name, `Ступень ${idx + 1}`),
      description: str(t.description, ''),
      d100Modifier:
        typeof t.d100Modifier === 'number' && Number.isFinite(t.d100Modifier)
          ? Math.max(-50, Math.min(80, Math.round(t.d100Modifier)))
          : idx * 12,
    }));

  return {
    coreName: str(r.coreName, DEFAULT_POWER_SYSTEM.coreName),
    resourceName: str(r.resourceName, DEFAULT_POWER_SYSTEM.resourceName),
    cost: str(r.cost, DEFAULT_POWER_SYSTEM.cost),
    restrictions: str(r.restrictions, DEFAULT_POWER_SYSTEM.restrictions),
    activationMethods: str(r.activationMethods, DEFAULT_POWER_SYSTEM.activationMethods),
    rareExceptions: str(r.rareExceptions, DEFAULT_POWER_SYSTEM.rareExceptions),
    scaleRule: str(r.scaleRule, DEFAULT_POWER_SYSTEM.scaleRule),
    tiers: tiers.length > 0 ? tiers : DEFAULT_POWER_TIERS.map((t) => ({ ...t })),
  };
}

export function sanitizeEconomy(raw: unknown, fallbackCurrencyName?: string): WorldEconomyConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ...DEFAULT_ECONOMY,
      currencies: fallbackCurrencyName
        ? [
            { id: 'cur_main', name: fallbackCurrencyName, unit: 'ед.', description: 'Основная валюта мира.' },
            { id: 'cur_favors', name: 'Услуги и долги', unit: 'усл.', description: 'Влияние и долговые расписки.', isRare: true },
          ]
        : DEFAULT_ECONOMY.currencies.map((c) => ({ ...c })),
    };
  }
  const r = raw as Record<string, unknown>;
  const currencies: CurrencyDef[] = Array.isArray(r.currencies)
    ? r.currencies
        .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null && !Array.isArray(c))
        .map((c, idx) => ({
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `cur_${idx}`,
          name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : `Валюта ${idx + 1}`,
          unit: typeof c.unit === 'string' ? c.unit.trim() : 'ед.',
          description: typeof c.description === 'string' ? c.description.trim() : '',
          isRare: typeof c.isRare === 'boolean' ? c.isRare : undefined,
        }))
    : DEFAULT_ECONOMY.currencies.map((c) => ({ ...c }));

  return {
    currencies: currencies.length > 0 ? currencies : DEFAULT_ECONOMY.currencies.map((c) => ({ ...c })),
    debtRule: typeof r.debtRule === 'string' ? r.debtRule : DEFAULT_ECONOMY.debtRule,
    tradeNotes: typeof r.tradeNotes === 'string' ? r.tradeNotes : DEFAULT_ECONOMY.tradeNotes,
  };
}

export function sanitizeVows(raw: unknown): BindingVowDef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v))
    .map((v, idx): BindingVowDef => {
      const severity: BindingVowDef['severity'] =
        v.severity === 'minor' || v.severity === 'major' || v.severity === 'fatal'
          ? v.severity
          : 'major';
      return {
        id: typeof v.id === 'string' && v.id.trim() ? v.id.trim() : `vow_${idx}`,
        title: typeof v.title === 'string' && v.title.trim() ? v.title.trim() : `Клятва ${idx + 1}`,
        rule: typeof v.rule === 'string' ? v.rule.trim() : '',
        penalty: typeof v.penalty === 'string' ? v.penalty.trim() : '',
        severity,
        active: typeof v.active === 'boolean' ? v.active : true,
      };
    })
    .filter((v) => v.rule.length > 0 || v.title.length > 0);
}

export function sanitizeWorldExtensions(raw: unknown): WorldExtensionBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null && !Array.isArray(e))
    .map((e, idx) => ({
      id: typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `ext_${idx}`,
      key: typeof e.key === 'string' && e.key.trim() ? e.key.trim() : `block_${idx}`,
      title: typeof e.title === 'string' && e.title.trim() ? e.title.trim() : `Блок ${idx + 1}`,
      category: typeof e.category === 'string' && e.category.trim() ? e.category.trim() : 'Механика',
      isSecret: typeof e.isSecret === 'boolean' ? e.isSecret : false,
      content: typeof e.content === 'string' ? e.content.trim() : '',
      keywords: Array.isArray(e.keywords)
        ? e.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        : undefined,
    }));
}

export function sanitizeCulture(raw: unknown): WorldCultureConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_CULTURE };
  }
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, fb: string) => (typeof v === 'string' && v.trim() ? v.trim() : fb);
  return {
    titles: str(r.titles, DEFAULT_CULTURE.titles),
    taboos: str(r.taboos, DEFAULT_CULTURE.taboos),
    outsiderAndMutationStance: str(r.outsiderAndMutationStance, DEFAULT_CULTURE.outsiderAndMutationStance),
    dailyLifeNotes: str(r.dailyLifeNotes, DEFAULT_CULTURE.dailyLifeNotes),
  };
}

export function sanitizeCanonMode(raw: unknown): CanonMode {
  return raw === 'parallel_canon' || raw === 'free_remix' ? raw : 'free_remix';
}

export function buildDarkUrbanCursePreset(): WorldSchema {
  const base = createDefaultWorldTemplate();
  const locGate = `loc_station_${Date.now()}`;
  const locShrine = `loc_shrine_${Date.now()}`;
  const locUnder = `loc_under_${Date.now()}`;

  return {
    ...base,
    id: `world_curses_${Date.now()}`,
    title: 'Пепел и Печати',
    subtitle: 'Тёмное городское фэнтези: проклятия, домены и клятвы',
    genre: 'Тёмное аниме-фэнтези / Город',
    tone: 'Напряжённый, мрачный, неоновый дождь и цена за каждую технику',
    description:
      'Современный мегаполис, скрывающий шрамы негативной энергии. Заклинатели держат баланс между школами техник, связывающими клятвами и рождающимися из человеческого страха проклятиями.',
    backdropUrl: WORLD_IMAGES.spire,
    accentTone: '#c84b65',
    currencyName: 'Иены / Печати',
    canonMode: 'parallel_canon',
    canonNotes:
      'Знакомые события и сильные заклинатели существуют в фоне города, но решения игрока способны спасти или погубить ключевые узлы сюжета.',
    artStyle:
      'jujutsu dark urban anime aesthetic, rainy neon night streets, dramatic crimson and teal rim lighting, dynamic cel-shaded lineart, cinematic composition',
    negativePrompt: DEFAULT_NEGATIVE_PROMPT,
    stats: [
      { key: 'cursed_energy', name: 'Проклятая энергия', min: 1, max: 60, defaultValue: 6, description: 'Объём и контроль негативного резерва.' },
      { key: 'technique', name: 'Мастерство техник', min: 1, max: 60, defaultValue: 5, description: 'Точность формул, печатей и барьеров.' },
      { key: 'body', name: 'Физическая закалка', min: 1, max: 60, defaultValue: 6, description: 'Выносливость, скорость и ближний бой.' },
      { key: 'will', name: 'Самообладание', min: 1, max: 60, defaultValue: 5, description: 'Стойкость разума перед аурой и страхом.' },
      { key: 'insight', name: 'Чутьё и связи', min: 1, max: 60, defaultValue: 4, description: 'Поиск остатков энергии и работа с информаторами.' },
    ],
    skills: [
      { key: 'hand_to_hand', name: 'Ближний бой', statKey: 'body', description: 'Контроль дистанции и усиленные удары.' },
      { key: 'barriers', name: 'Барьеры и завесы', statKey: 'technique', description: 'Сокрытие сцен от обычных людей и удержание врага.' },
      { key: 'residue_tracking', name: 'След энергии', statKey: 'insight', description: 'Выслеживание проклятых остатков.' },
      { key: 'vow_craft', name: 'Клятвы и блеф', statKey: 'will', description: 'Заключение выгодных связывающих условий.' },
    ],
    powerSystem: {
      coreName: 'Проклятая энергия и врождённые техники',
      resourceName: 'Проклятая энергия (ПЭ)',
      cost: 'Истощение резерва, перегрузка нервной системы и потеря контроля при отчаянии.',
      restrictions: 'Нарушение связывающей клятвы мгновенно карает отступника; сложные техники требуют знаков и раскрытия условий.',
      activationMethods: 'Печати руками, короткие заклинания, раскрытие принципа техники ради усиления.',
      rareExceptions: 'Расширение территории (домен), чёрная вспышка, небесное ограничение (ноль энергии в обмен на чудовищное тело).',
      scaleRule: 'Разница в 1 ранг даёт ±15 к проверке d100; разница в 2+ ранга требует клятвы, засады или групповой тактики.',
      tiers: [
        { id: 't_4', name: '4-й ранг / Уличный', description: 'Справляется с мелкими аномалиями и обычными людьми.', d100Modifier: 0 },
        { id: 't_3', name: '3–2 ранг / Опытный', description: 'Уверенно применяет технику и завесы.', d100Modifier: 15 },
        { id: 't_1', name: '1-й ранг / Мастер', description: 'Опора организации, способен сражаться с разумными угрозами.', d100Modifier: 30 },
        { id: 't_sp', name: 'Спецкласс / Бедствие', description: 'Владеет доменом; способен стереть целый район.', d100Modifier: 50 },
      ],
    },
    economy: {
      currencies: [
        { id: 'yen', name: 'Иены', unit: '¥', description: 'Бытовые расходы, жильё, транспорт и прикрытие.' },
        { id: 'seals', name: 'Охранные печати', unit: 'печ.', description: 'Редкий ресурс гильдии/кланов для покупки артефактов.', isRare: true },
        { id: 'blood_debt', name: 'Клановый долг', unit: 'долг', description: 'Обязательства перед старейшинами или брокерами.', isRare: true },
      ],
      debtRule: 'Долг клану можно закрыть только опасным поручением или передачей реликвии.',
      tradeNotes: 'Цены на талисманы резко растут перед крупными инцидентами и затмениями.',
    },
    vows: [
      {
        id: 'vow_reveal',
        title: 'Раскрытие приёма',
        rule: 'Если заклинатель вслух объясняет врагу суть своей техники, она становится мощнее.',
        penalty: 'Потеря неожиданности, если враг быстро найдёт уязвимость.',
        severity: 'minor',
        active: true,
      },
      {
        id: 'vow_silence',
        title: 'Клятва молчания перед гражданскими',
        rule: 'Запрещено раскрывать природу проклятий непосвящённым вне завесы.',
        penalty: '−2 ко всем социальным проверкам и охота со стороны инспекторов совета.',
        severity: 'major',
        active: true,
      },
      {
        id: 'vow_blood_pact',
        title: 'Связывающий контракт',
        rule: 'Условие, закреплённое добровольным согласием сторон на энергии.',
        penalty: 'Нарушивший получает тяжёлую рану, потерю 1 ранга техники или штраф −20 к d100.',
        severity: 'fatal',
        active: true,
      },
    ],
    worldExtensions: [
      {
        id: 'ext_domain',
        key: 'domainRules',
        title: 'Правила доменов (территорий)',
        category: 'Бой',
        isSecret: false,
        keywords: ['домен', 'территория', 'барьер', 'неотвратимый'],
        content: 'Внутри домена атаки получают эффект гарантированного попадания. Столкновение двух доменов решается проверкой воли и мастерства техник.',
      },
      {
        id: 'ext_residue',
        key: 'cursedResidue',
        title: 'Остаточная энергия',
        category: 'Расследование',
        isSecret: false,
        keywords: ['остаток', 'след', 'улика', 'обыск'],
        content: 'Любая сильная техника оставляет тусклый след на 12–24 часа. Чистая завеса скрывает всплеск, но не стирает следы полностью.',
      },
      {
        id: 'ext_secret_council',
        key: 'councilAgenda',
        title: 'Тайный план старейшин',
        category: 'Заговор',
        isSecret: true,
        keywords: ['старейшина', 'совет', 'казнь', 'архив'],
        content: 'Часть совета намеренно позволяет мелким проклятиям зреть в спальных районах, чтобы ослабить независимые школы.',
      },
    ],
    culture: {
      titles: 'Ранги заклинателей, главы кланов, кураторы завес и уличные брокеры.',
      taboos: 'Срыв завесы на публике, продажа проклятых предметов непосвящённым, нарушение клятв.',
      outsiderAndMutationStance: 'Самоучки без клановой печати вызывают недоверие и пристальный надзор.',
      dailyLifeNotes: 'Днём — обычная школа, кафе и метро; ночью — закрытые перроны и глухие переулки под завесой.',
    },
    startingFactions: [
      {
        id: 'fac_council',
        name: 'Верховный совет печати',
        summary: 'Старейшины и традиционные кланы, контролирующие ресурсы и архивы.',
        attitude: -5,
        playerReputation: 0,
        influence: 80,
        goal: 'Сохранить монополию на сильные техники и артефакты.',
        status: 'Насторожён к новичкам.',
        internalRift: 'Консерваторы против молодых командиров с передовой.',
        outsiderStance: 'Считает чужаков опасным инструментом под контролем.',
      },
      {
        id: 'fac_academy',
        name: 'Полевое крыло Академии',
        summary: 'Наставники и студенты, прикрывающие улицы от крупных всплесков.',
        attitude: 15,
        playerReputation: 10,
        influence: 60,
        goal: 'Сберечь людей и не дать совету казнить неугодных учеников.',
        status: 'Активно набирает способных.',
        internalRift: 'Прагматики против идеалистов.',
        outsiderStance: 'Оценивает по поступкам в опасный момент.',
      },
    ],
    startingLocations: [
      {
        id: locGate,
        name: 'Станция «Северная линия»',
        region: 'Центральный округ',
        description: 'Пересадочный узел метро, где после полуночи гаснут камеры и тянет холодом.',
        atmosphere: 'Мокрый асфальт, мерцающий неон, пустые эскалаторы.',
        x: 36,
        y: 48,
        discovered: true,
        connections: [locShrine, locUnder],
        dangerLevel: 'caution',
        anomaly: 'Тонкая завеса: гражданские не слышат шум ниже второго уровня.',
        rumorHint: 'Ночью видели силуэт, идущий по рельсам против течения воздуха.',
      },
      {
        id: locShrine,
        name: 'Старое святилище на холме',
        region: 'Тихий район',
        description: 'Деревянные ворота с обрывками жёлтых талисманов и хранилищем архивов.',
        atmosphere: 'Запах кедра, тихий дождь и старые колокола.',
        x: 68,
        y: 30,
        discovered: true,
        connections: [locGate],
        dangerLevel: 'safe',
        anomaly: 'Зона ослабления проклятий: регенерация энергии снижена.',
        rumorHint: 'Хранитель ищет курьера для доставки запечатанной шкатулки.',
      },
      {
        id: locUnder,
        name: 'Затопленный коллектор',
        region: 'Старая промзона',
        description: 'Лабиринт труб под рекой, куда стекается остаточная энергия города.',
        atmosphere: 'Эхо капель, ржавчина и вязкая тьма.',
        x: 56,
        y: 74,
        discovered: false,
        connections: [locGate],
        dangerLevel: 'deadly',
        anomaly: 'Искажение пространства: компас и связь не работают.',
        rumorHint: 'Пропавшие две недели назад охотники оставили свежую метку на шлюзе.',
      },
    ],
    defaultLocation: locGate,
  };
}

export function buildIsekaiGuildPreset(): WorldSchema {
  const base = createDefaultWorldTemplate();
  const locCity = `loc_guildcity_${Date.now()}`;
  const locForest = `loc_mistwood_${Date.now()}`;
  const locTower = `loc_spire_${Date.now()}`;

  return {
    ...base,
    id: `world_isekai_${Date.now()}`,
    title: 'Край Семи Гильдий',
    subtitle: 'Приключенческий исекай: гильдии, мана и школы меча',
    genre: 'Аниме-фэнтези / Исекай',
    tone: 'Живой мир открытых дорог, контрактов гильдии и растущего мастерства',
    description:
      'Континент свободных городов, древних подземелий и соперничающих школ клинка и маны. Искатели приключений поднимаются по рангам гильдии от медного до мифрилового.',
    backdropUrl: WORLD_IMAGES.ashmoor,
    accentTone: '#d49a3a',
    currencyName: 'Золотые кроны',
    canonMode: 'free_remix',
    canonNotes: 'Свободный ремикс классического исекая: история строится вокруг решений игрока и жизни гильдий.',
    artStyle:
      'high fantasy isekai anime painting, vibrant golden daylight, crisp medieval architecture, detailed costume fabrics, atmospheric depth',
    negativePrompt: DEFAULT_NEGATIVE_PROMPT,
    stats: [
      { key: 'strength', name: 'Сила и клинок', min: 1, max: 60, defaultValue: 5, description: 'Ударная мощь и выносливость в доспехе.' },
      { key: 'agility', name: 'Ловкость', min: 1, max: 60, defaultValue: 5, description: 'Скорость шага, уклонение и точность.' },
      { key: 'mana', name: 'Запас маны', min: 1, max: 60, defaultValue: 5, description: 'Ёмкость канала и сила заклинаний.' },
      { key: 'intellect', name: 'Знания и анализ', min: 1, max: 60, defaultValue: 4, description: 'Алхимия, руны, тактика и оценка лута.' },
      { key: 'charisma', name: 'Харизма и статус', min: 1, max: 60, defaultValue: 4, description: 'Переговоры с гильдией, знатью и отрядом.' },
    ],
    skills: [
      { key: 'sword_school', name: 'Школа меча', statKey: 'strength', description: 'Формы фехтования и парирования.' },
      { key: 'elemental_magic', name: 'Стихийная магия', statKey: 'mana', description: 'Контроль огня, воды, ветра и барьеров.' },
      { key: 'scouting', name: 'Выслеживание', statKey: 'agility', description: 'Ловушки, тропы и добыча ресурсов.' },
      { key: 'guild_craft', name: 'Репутация и торг', statKey: 'charisma', description: 'Цены на контракты и доверие старост.' },
    ],
    powerSystem: {
      coreName: 'Круги маны и школы боевого мастерства',
      resourceName: 'Мана / Выносливость',
      cost: 'Истощение маны вызывает головокружение; перенапряжение ауры оставляет микротравмы.',
      restrictions: 'Заклинания требуют формулы или катализатора; ауру меча нужно годами нарабатывать тренировками.',
      activationMethods: 'Посох, рунический круг, короткое чтение формулы, дыхательная стойка клинка.',
      rareExceptions: 'Древние благословения, редкие классы и утраченные артефакты подземелий.',
      scaleRule: 'Преимущество в 1 ступень ранга даёт +12 к цели d100; 2 ступени делают открытую дуэль почти невозможной без тактики.',
      tiers: [
        { id: 'rk_copper', name: 'Медный ранг / Новичок', description: 'Поручения на окраинах и сбор трав.', d100Modifier: 0 },
        { id: 'rk_silver', name: 'Серебряный ранг', description: 'Опытный искатель, уверенно зачищает нижние ярусы.', d100Modifier: 12 },
        { id: 'rk_gold', name: 'Золотой ранг / Мастер', description: 'Известен во всём королевстве, ведёт отряды.', d100Modifier: 28 },
        { id: 'rk_mithril', name: 'Мифриловый ранг / Легенда', description: 'Определяет судьбу целых провинций и походов.', d100Modifier: 46 },
      ],
    },
    economy: {
      currencies: [
        { id: 'crowns', name: 'Золотые кроны', unit: 'кр.', description: 'Основная монета королевства и гильдий.' },
        { id: 'guild_marks', name: 'Печати гильдии', unit: 'пг.', description: 'Позволяют повышать ранг и брать закрытые контракты.', isRare: true },
        { id: 'mana_shards', name: 'Кристаллы маны', unit: 'крист.', description: 'Используются магами, алхимиками и для зарядки артефактов.', isRare: true },
      ],
      debtRule: 'Срыв оплаченного контракта гильдии замораживает выдачу новых поручений до уплаты штрафа.',
      tradeNotes: 'Ядра монстров и травы дорожают после дождей и во время осады трактов.',
    },
    vows: [
      {
        id: 'vow_guild_oath',
        title: 'Хартия искателя приключений',
        rule: 'Запрещено нападать на союзные отряды и подделывать жетоны добычи.',
        penalty: 'Штраф −30 к репутации гильдии, конфискация залога и потеря ранга.',
        severity: 'major',
        active: true,
      },
      {
        id: 'vow_merchant_note',
        title: 'Вексель торгового дома',
        rule: 'Обещание вернуть заём или доставить груз к указанному дню календаря.',
        penalty: 'Рост процентов и охота наёмников торгового дома.',
        severity: 'minor',
        active: true,
      },
    ],
    worldExtensions: [
      {
        id: 'ext_mana_cap',
        key: 'manaCapacity',
        title: 'Ёмкость каналов маны',
        category: 'Магия',
        isSecret: false,
        keywords: ['мана', 'круг', 'заклинание', 'посох'],
        content: 'Чем выше круг маны, тем меньше требуется слов на прочтение формулы. Перегрев канала временно снижает проверки магии на −15%.',
      },
      {
        id: 'ext_sword',
        key: 'swordStyle',
        title: 'Школы меча континента',
        category: 'Бой',
        isSecret: false,
        keywords: ['меч', 'клинок', 'стойка', 'фехтование'],
        content: 'Северная школа делает ставку на пробивающий удар, Речная — на перенаправление силы, Теневая — на короткую дистанцию.',
      },
      {
        id: 'ext_guild_rank',
        key: 'guildRank',
        title: 'Ранги и привилегии гильдии',
        category: 'Мир',
        isSecret: false,
        keywords: ['гильдия', 'ранг', 'контракт', 'доска'],
        content: 'Ранг открывает доступ к закрытым картам руин, скидкам в кузнях и найму сопровождающих.',
      },
    ],
    culture: {
      titles: 'Ранги гильдии, магистры башен, капитаны караванов и дворянские дома.',
      taboos: 'Мародёрство у павших союзников, использование запретной некромантии в городах.',
      outsiderAndMutationStance: 'Необычные расы и пришельцы из других земель встречаются редко — вызывают любопытство и интерес гильдий.',
      dailyLifeNotes: 'Утренние объявления на доске гильдии, запах хлеба на ярмарке и вечерние истории у камина.',
    },
    startingFactions: [
      {
        id: 'fac_guild',
        name: 'Свободная гильдия искателей',
        summary: 'Координирует контракты, учёт монстров и спасение караванов.',
        attitude: 10,
        playerReputation: 5,
        influence: 75,
        goal: 'Сохранять независимость от короны и порядок на трактах.',
        status: 'Принимает новых искателей.',
        internalRift: 'Старые ветераны недовольны новыми правилами аттестации.',
        outsiderStance: 'Лояльна к каждому, кто платит взнос и выполняет контракты.',
      },
      {
        id: 'fac_tower',
        name: 'Академия Белого Шпиля',
        summary: 'Союз магов и алхимиков, исследующих древние круги и порталы.',
        attitude: 0,
        playerReputation: 0,
        influence: 65,
        goal: 'Вернуть утраченные знания Первой Эпохи.',
        status: 'Осторожно скупает кристаллы маны.',
        internalRift: 'Исследователи против сторонников жёсткой цензуры магии.',
        outsiderStance: 'Ценят редкие знания и необычный талант к мане.',
      },
    ],
    startingLocations: [
      {
        id: locCity,
        name: 'Город Ветров и Зал Гильдии',
        region: 'Центральная долина',
        description: 'Торговый перекрёсток с доской контрактов, кузницами и трактирами.',
        atmosphere: 'Звон наковальни, голоса торговцев и свежий горный ветер.',
        x: 42,
        y: 52,
        discovered: true,
        connections: [locForest, locTower],
        dangerLevel: 'safe',
        anomaly: 'Защитный круг гильдии: запрещены боевые заклинания на площади.',
        rumorHint: 'За северным трактом видели редкого серебряного зверя.',
      },
      {
        id: locForest,
        name: 'Туманный бор',
        region: 'Западный рубеж',
        description: 'Старый лес с целебными травами, развалинами и хитрыми тварями.',
        atmosphere: 'Прохлада хвои, косые лучи света и тревожная тишина.',
        x: 24,
        y: 36,
        discovered: true,
        connections: [locCity],
        dangerLevel: 'dangerous',
        anomaly: 'Плотное рассеяние маны: дальнобойные чары теряют точность.',
        rumorHint: 'У каменной арки иногда слышен звон потерянного каравана.',
      },
      {
        id: locTower,
        name: 'Обломки Башни Звёзд',
        region: 'Северное плато',
        description: 'Древнее подземелье со сдвинутыми залами и ценными кристаллами.',
        atmosphere: 'Синее свечение рун, гулкий ветер и запах озона.',
        x: 72,
        y: 28,
        discovered: false,
        connections: [locCity],
        dangerLevel: 'deadly',
        anomaly: 'Зона антимагии на втором ярусе: работают только меч и воля.',
        rumorHint: 'Экспедиция Академии готова дорого заплатить за точную карту входа.',
      },
    ],
    defaultLocation: locCity,
  };
}

export const WORLD_PRESETS: { id: string; label: string; description: string; build: () => WorldSchema }[] = [
  {
    id: 'preset_curses',
    label: 'Тёмный город: проклятия и клятвы',
    description: 'В духе тёмного городского аниме-фэнтези: проклятая энергия, домены, завесы и жёсткие контракты.',
    build: buildDarkUrbanCursePreset,
  },
  {
    id: 'preset_isekai',
    label: 'Исекай: гильдии, мана и школы меча',
    description: 'Классическое приключение: ранги гильдии, несколько валют, стихии, подземелья и фракции.',
    build: buildIsekaiGuildPreset,
  },
];

export function estimatePromptTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}

/**
 * Smart lore splitting:
 * Always injects active location rules, concise powerSystem summary, active vows, and faction reputations.
 * Injects worldExtensions and lore entries only when triggered by keywords in recent input/scene.
 * Filters out `isSecret` entries when `hideSecret` is true.
 */
export function buildSmartWorldPromptContext(
  world: WorldSchema | undefined,
  campaign: Campaign,
  triggerText: string,
  options?: { hideSecret?: boolean },
): {
  promptBlock: string;
  matchedExtensions: string[];
  matchedLore: string[];
  hiddenFilteredCount: number;
  estimatedTokens: number;
} {
  const hideSecret = options?.hideSecret === true;
  const hay = `${triggerText} ${campaign.sceneAtmosphere}`.toLowerCase();
  const loc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const parts: string[] = [];
  let hiddenFilteredCount = 0;

  if (loc) {
    const locBits = [
      `ЛОКАЦИЯ «${loc.name}» (${loc.region})`,
      loc.dangerLevel ? `опасность: ${loc.dangerLevel}` : '',
      loc.anomaly ? `аномалия/правило: ${loc.anomaly}` : '',
      loc.rumorHint ? `слух: ${loc.rumorHint}` : '',
    ].filter(Boolean);
    parts.push(locBits.join(' · '));
  }

  if (world?.powerSystem) {
    const ps = world.powerSystem;
    const tierList = ps.tiers.map((t) => `${t.name} (${t.d100Modifier >= 0 ? `+${t.d100Modifier}` : t.d100Modifier})`).join(', ');
    parts.push(
      `СИЛОВАЯ СИСТЕМА (кратко): ${ps.coreName} | ресурс: ${ps.resourceName} | цена: ${ps.cost} | шкала: ${tierList}. ${ps.scaleRule}`,
    );
  }

  if (world?.canonMode) {
    parts.push(
      `РЕЖИМ КАНОНА: ${world.canonMode === 'parallel_canon' ? 'параллельный канон (можно сдвигать события)' : 'свободный ремикс'}${world.canonNotes ? ` — ${world.canonNotes}` : ''}`,
    );
  }

  const activeVows = (world?.vows ?? []).filter((v) => v.active !== false);
  if (activeVows.length > 0) {
    parts.push(
      `СВЯЗЫВАЮЩИЕ КЛЯТВЫ:\n${activeVows
        .map((v) => `- ${v.title} [${v.severity}]: ${v.rule} → штраф: ${v.penalty}`)
        .join('\n')}`,
    );
  }

  if (campaign.factions.length > 0) {
    parts.push(
      `ФРАКЦИИ И РЕПУТАЦИЯ ИГРОКА: ${campaign.factions
        .map(
          (f) =>
            `${f.name} (репутация игрока: ${f.playerReputation ?? f.attitude}, влияние: ${f.influence}%)`,
        )
        .join('; ')}`,
    );
  }

  const matchedExtensions: string[] = [];
  for (const ext of world?.worldExtensions ?? []) {
    if (ext.isSecret && hideSecret) {
      hiddenFilteredCount += 1;
      continue;
    }
    const keys = [ext.key, ext.title, ...(ext.keywords ?? [])]
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 3);
    const hit = keys.length === 0 || keys.some((k) => hay.includes(k));
    if (hit && ext.content.trim()) {
      matchedExtensions.push(ext.title);
      parts.push(
        `РАСШИРЕНИЕ МИРА [${ext.title}${ext.isSecret ? ' · ТАЙНО' : ''}]: ${ext.content.trim()}`,
      );
    }
  }

  const matchedLore: string[] = [];
  for (const entry of campaign.lore) {
    if (!entry.known && hideSecret) {
      hiddenFilteredCount += 1;
      continue;
    }
    const titleLower = entry.title.toLowerCase();
    const hit =
      titleLower.length >= 3 &&
      (hay.includes(titleLower) ||
        entry.category
          .toLowerCase()
          .split(/[,\s]+/)
          .some((tok) => tok.length >= 4 && hay.includes(tok)));
    if (hit) {
      matchedLore.push(entry.title);
      parts.push(`ЛОР (по триггеру «${entry.title}»): ${entry.content.slice(0, 260)}`);
    }
  }

  const promptBlock = parts.join('\n');
  return {
    promptBlock,
    matchedExtensions,
    matchedLore,
    hiddenFilteredCount,
    estimatedTokens: estimatePromptTokens(promptBlock),
  };
}

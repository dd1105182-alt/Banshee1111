import type {
  Campaign,
  CampaignModules,
  CharacterProfile,
  FamilyRelationType,
  GameDifficulty,
} from '../types/index.ts';

export interface DifficultyConfig {
  id: GameDifficulty;
  label: string;
  shortDesc: string;
  tooltip: string;
  skipChecks: boolean;
  dcModifier: number;
  promptRule: string;
}

export const DIFFICULTY_OPTIONS: DifficultyConfig[] = [
  {
    id: 'no_rules',
    label: 'Без правил',
    shortDesc: 'Ни проверок, ни бросков; мир спокоен и подыгрывает.',
    tooltip:
      'Ни проверок, ни бросков: заявка уходит Рассказчику как есть. Мир спокоен, не мешает без просьбы игрока и мягко подыгрывает герою.',
    skipChecks: true,
    dcModifier: -100,
    promptRule:
      'СЛОЖНОСТЬ «БЕЗ ПРАВИЛ»: не требуй проверок навыков и бросков кубиков, не накладывай неожиданных смертей и жёстких штрафов. Заявка игрока выполняется как есть, мир спокоен и подыгрывает герою.',
  },
  {
    id: 'easy',
    label: 'Лёгкий',
    shortDesc: 'Проверки есть, писать можно за всех; героя берегут.',
    tooltip:
      'Проверки навыков есть, но игрок может писать за всех и за сцену. Мир подыгрывает, герою верят на слово и берегут его от внезапной гибели.',
    skipChecks: false,
    dcModifier: -10,
    promptRule:
      'СЛОЖНОСТЬ «ЛЁГКИЙ»: проверки навыков активны, но принимай заявки игрока, даже если он описывает действия других персонажей и детали сцены. Мир доброжелателен, NPC верят герою на слово, избегай внезапной смерти.',
  },
  {
    id: 'medium',
    label: 'Средний',
    shortDesc: 'За себя и группу; мир не подыгрывает, герой смертен.',
    tooltip:
      'Действия только за себя и свою группу. Мир не подыгрывает, слову не верят без доказательств, герой смертен, а нерешённые дела развиваются без него.',
    skipChecks: false,
    dcModifier: 0,
    promptRule:
      'СЛОЖНОСТЬ «СРЕДНИЙ»: игрок действует только за себя и свою группу. Мир нейтрален и не подыгрывает, словам не верят без подтверждений, герой смертен, а отложенные угрозы и дела продолжают развиваться за кадром.',
  },
  {
    id: 'hard',
    label: 'Сложный',
    shortDesc: 'Только за своего героя; цена есть всегда.',
    tooltip:
      'Действия строго за своего героя. Мир активно наступает, любая попытка стоит ресурсов, времени или последствий, а смерть приходит без спасительной сцены.',
    skipChecks: false,
    dcModifier: 10,
    promptRule:
      'СЛОЖНОСТЬ «СЛОЖНЫЙ»: принимай действия только за самого героя (не за других NPC и не за результат сцены). Мир активно давит, каждая попытка имеет цену (время, ресурс, риск, внимание врагов), а смертельный исход наступает сразу без театральной отсрочки.',
  },
  {
    id: 'nightmare',
    label: 'Кошмарная',
    shortDesc: 'Ставится автоматически при Iron Man; без поблажек.',
    tooltip:
      'Максимальная жёсткость мира: ставится автоматически при включённом режиме Iron Man. Враги умны и беспощадны, ошибки не прощаются, ведущий не подыгрывает.',
    skipChecks: false,
    dcModifier: 16,
    promptRule:
      'СЛОЖНОСТЬ «КОШМАРНАЯ»: абсолютная честность без поблажек. Мир враждебен и реалистичен, враги используют слабости героя, ресурсы тают быстро, смерть и тяжёлые увечья наступают закономерно.',
  },
];

export const IRON_MAN_DESCRIPTION =
  'При включении: сложность жёстко фиксируется на «Кошмарной», замыслы мира и карточки памяти закрываются в интерфейсе, а ведущий не подыгрывает. Включить можно только при создании новой игры; снять можно в любой момент, но навсегда для этой кампании.';

export const GACHA_SETUP_NOTE = 'ведущий настроит его до первого хода — это потратит лимит';

export const FAMILY_RELATION_LABELS: Record<FamilyRelationType, string> = {
  parent: 'Родитель',
  spouse: 'Супруг(а)',
  child: 'Ребёнок',
  sibling: 'Брат / сестра',
};

export const FAMILY_RELATION_PLURALS: Record<FamilyRelationType, string> = {
  parent: 'Родители',
  spouse: 'Супруги',
  child: 'Дети',
  sibling: 'Братья и сёстры',
};

export const INVERSE_FAMILY_RELATION: Record<FamilyRelationType, FamilyRelationType> = {
  parent: 'child',
  child: 'parent',
  spouse: 'spouse',
  sibling: 'sibling',
};

export function getEffectiveDifficulty(modules: CampaignModules): GameDifficulty {
  if (modules.ironMan) return 'nightmare';
  return modules.difficulty ?? 'medium';
}

export function getDifficultyConfig(modules: CampaignModules): DifficultyConfig {
  const id = getEffectiveDifficulty(modules);
  return DIFFICULTY_OPTIONS.find((d) => d.id === id) ?? DIFFICULTY_OPTIONS[2];
}

export function getEffectiveMercyChance(modules: CampaignModules): number {
  const used = Math.max(0, modules.mercyUsedCount ?? 0);
  return Math.max(5, modules.mercyChance - used * 15);
}

export function countActiveModules(modules: CampaignModules): number {
  let count = 0;
  if (modules.lifestyleEnabled) count += 1;
  if (modules.familyTreeEnabled) count += 1;
  if (modules.relayEnabled) count += 1;
  if (modules.mercyEnabled) count += 1;
  if (modules.worldRuleToggles.gachaSystem) count += 1;
  if (modules.worldRuleToggles.antiMetagame) count += 1;
  return count;
}

/**
 * Strict visibility invariant for Family Tree UI:
 * Only show the "Семья" tab / tree on NPC sheets when the module is enabled.
 * Never render it on the player character's sheet even if kinship links exist in state.
 */
export function shouldShowFamilyTreeTab(
  modules: CampaignModules,
  character: Pick<CharacterProfile, 'isPlayer' | 'role'> | null | undefined,
): boolean {
  if (!modules.familyTreeEnabled || !character) return false;
  return !character.isPlayer && character.role !== 'player';
}

export function buildGameRulesPrompt(campaign: Campaign): string {
  const m = campaign.modules;
  const diff = getDifficultyConfig(m);
  const effectiveMercy = getEffectiveMercyChance(m);
  const parts: string[] = [diff.promptRule];

  if (m.ironMan) {
    parts.push(
      'РЕЖИМ IRON MAN АКТИВЕН: не подыгрывай игроку, не раскрывай скрытые замыслы мира и карточки памяти в ответе, фиксируй последствия честно.',
    );
  }

  if (m.lifestyleEnabled) {
    parts.push(
      'МОДУЛЬ «БЫТ» ВКЛЮЧЁН: герой ест, пьёт, платит и использует строго только то, что есть у него в инвентаре и ресурсах. Нельзя тратить отсутствующие предметы или деньги.',
    );
  }

  if (m.familyTreeEnabled) {
    parts.push(
      'МОДУЛЬ «СЕМЕЙНОЕ ДРЕВО» ВКЛЮЧЁН: отслеживай и обновляй родственные связи NPC (родители, супруги, дети, братья/сёстры) через поле family в character.upsert. Внутренние связи, указывающие на героя, можно хранить в состоянии, но не требуй показывать вкладку «Семья» игроку.',
    );
  }

  parts.push(
    `МОДУЛЬ «ПОЩАДА»: ${
      m.mercyEnabled
        ? `включён (текущий шанс спасения ${effectiveMercy}% с учётом прошлых пощад: ${m.mercyUsedCount ?? 0}; при каждой следующей пощаде шанс падает).`
        : 'выключен.'
    }`,
  );
  parts.push(
    `МОДУЛЬ «ЭСТАФЕТА»: ${
      m.relayEnabled
        ? 'включён (после смерти героя история продолжается за другого персонажа этого мира — наследника, соперника и т.д.).'
        : 'выключен.'
    }`,
  );

  if (m.worldRuleToggles.gachaSystem) {
    parts.push(
      `ПРАВКА МИРА «ГАЧА-СИСТЕМА»: включены крутки с гарантом, ключи в Измерения, форум попаданцев с Земли и ехидные системные окна для героя.${
        m.gachaSetupPending
          ? ' Настрой систему для этого мира до первого хода (стартовый баннер, гарант, первый ключ или приветственное системное окно).'
          : ''
      }`,
    );
  }

  if (m.worldRuleToggles.antiMetagame) {
    parts.push(
      'ПРАВКА МИРА «АНТИ-МЕТАГЕЙМИНГ»: NPC, враги и фракции знают только то, что реально узнали в сюжете (никакого всезнания из OOC, заметок или скрытых сцен). Рассказчик не выдаёт имена незнакомцев, пока герой их не узнал.',
    );
  }

  return parts.join('\n');
}

const MONEY_KEY_RE = /^(silver|gold|coin|coins|money|серебро|золото|деньги|монеты)$/i;
const FOOD_KEY_RE = /^(food|ration|rations|water|provisions|еда|паёк|паек|вода|припасы)$/i;
const FOOD_ITEM_RE = /(паёк|паек|хлеб|еда|сухпа|сыр|мясо|яблок|фляг|вод|провиз|ration|food|bread|water)/i;

export function applyDailyLifestyleDeduction(
  hero: CharacterProfile | undefined,
  modules: CampaignModules,
  daysElapsed: number,
): { updatedHero: CharacterProfile | undefined; deltas: string[] } {
  if (!hero || !modules.lifestyleEnabled || daysElapsed <= 0) {
    return { updatedHero: hero, deltas: [] };
  }

  const deltas: string[] = [];
  let remainingFoodDays = daysElapsed;
  let deductedMoney = false;

  const nextResources = hero.resources.map((r) => {
    const keyMatchMoney = MONEY_KEY_RE.test(r.key) || MONEY_KEY_RE.test(r.name);
    const keyMatchFood = FOOD_KEY_RE.test(r.key) || FOOD_KEY_RE.test(r.name);

    if (keyMatchMoney && !deductedMoney) {
      deductedMoney = true;
      const cost = daysElapsed;
      const nextVal = Math.max(r.min, r.value - cost);
      const diff = r.value - nextVal;
      if (diff > 0) {
        deltas.push(`Быт: ${r.name} −${diff}`);
      } else {
        deltas.push(`Быт: не хватает ресурса «${r.name}»`);
      }
      return { ...r, value: nextVal };
    }

    if (keyMatchFood && remainingFoodDays > 0) {
      const nextVal = Math.max(r.min, r.value - remainingFoodDays);
      const diff = r.value - nextVal;
      if (diff > 0) {
        remainingFoodDays -= diff;
        deltas.push(`Быт: ${r.name} −${diff}`);
      }
      return { ...r, value: nextVal };
    }

    return r;
  });

  const nextInventory = [...hero.inventory];
  if (remainingFoodDays > 0) {
    for (let i = nextInventory.length - 1; i >= 0 && remainingFoodDays > 0; i -= 1) {
      const item = nextInventory[i];
      if (FOOD_ITEM_RE.test(item.name) || FOOD_ITEM_RE.test(item.description)) {
        remainingFoodDays -= 1;
        deltas.push(`Быт: списано «${item.name}»`);
        nextInventory.splice(i, 1);
      }
    }
  }

  if (remainingFoodDays > 0) {
    deltas.push('Быт: не хватает еды на сутки');
  }

  return {
    updatedHero: {
      ...hero,
      resources: nextResources,
      inventory: nextInventory,
    },
    deltas,
  };
}

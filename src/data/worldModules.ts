import type { Campaign } from '../types/index.ts';

export type WorldRuleModuleId = keyof Campaign['modules']['worldRuleToggles'];

export interface WorldRuleModuleConfig {
  id: WorldRuleModuleId;
  label: string;
  description: string;
  modifiers: string;
}

export const WORLD_RULE_MODULES: WorldRuleModuleConfig[] = [
  {
    id: 'antiMetagame',
    label: 'Анти-метагейминг',
    description:
      'Персонажи знают только то, что реально видели или слышали. NPC не реагируют на OOC-заметки, тайные сцены и чужие мысли.',
    modifiers: '0% утечки OOC · штраф −2 при опоре на неизвестный факт',
  },
  {
    id: 'gachaSystem',
    label: 'Гача-система событий',
    description:
      'Периодически добавляет случайный поворот, встречу или находку с распределением редкости, встроенную в текущую сцену.',
    modifiers: 'шанс 25% каждые 3 хода (обычное 70% / редкое 25% / особое 5%)',
  },
  {
    id: 'hardcoreWounds',
    label: 'Жёсткие ранения',
    description:
      'Раны влияют на проверки и не снимаются без лечения или отдыха. Тяжёлая рана быстро повышает риск гибели.',
    modifiers: 'штрафы −1 / −2 / −4 по ступени раны · заживление ×2 по времени',
  },
  {
    id: 'slowTravel',
    label: 'Долгая дорога',
    description:
      'Перемещения между локациями сдвигают время суток и погоду, тратят выносливость и могут прерваться встречей в пути.',
    modifiers: 'длительность перехода ×2 · расход Сил +1 · шанс встречи 30%',
  },
  {
    id: 'scarceResources',
    label: 'Дефицит ресурсов',
    description:
      'Припасы, деньги и концентрация уходят заметно быстрее, а редкие вещи труднее купить или найти.',
    modifiers: 'цены +35% · добыча −40% · расход ключевых ресурсов ×1.5',
  },
  {
    id: 'dynamicFactions',
    label: 'Живые фракции',
    description:
      'Фракции действуют самостоятельно, пока герой занимается своими делами, меняют влияние и оставляют следы за кадром.',
    modifiers: 'пересчёт каждые 2 хода · сдвиг влияния ±5% · +1 событие за кадром',
  },
  {
    id: 'dynamicReputation',
    label: 'Динамическая репутация и слухи',
    description:
      'Слухи распространяются по локациям, свидетелям и связям между зонами. При активном анти-метагейминге NPC знают только то, что реально услышали.',
    modifiers: 'цепочка локаций · достоверность слухов · флаг скрытности',
  },
];

export function formatActiveWorldRulesPrompt(
  toggles: Campaign['modules']['worldRuleToggles'],
): string {
  const active = WORLD_RULE_MODULES.filter((mod) => toggles[mod.id]);
  if (active.length === 0) return '';
  const lines = active.map(
    (mod) => `- ${mod.label}: ${mod.description} [Модификаторы: ${mod.modifiers}]`,
  );
  return `Активные модули правил мира (строго соблюдай описания и числовые ограничения):\n${lines.join('\n')}`;
}

import type { CharacterProfile, DiceRollRecord } from '../types/index.ts';
import { getWoundPenaltyMitigation } from './combat.ts';

const STAT_LABELS: Record<string, string> = {
  strength: 'Сила',
  agility: 'Ловкость',
  mind: 'Разум',
  will: 'Воля',
  presence: 'Харизма',
  endurance: 'Выносливость',
  intellect: 'Интеллект',
  perception: 'Внимание',
  charisma: 'Харизма',
  stamina: 'Стойкость',
};

const SKILL_LABELS: Record<string, string> = {
  stealth: 'Скрытность',
  persuasion: 'Убеждение',
  investigation: 'Расследование',
  combat: 'Бой',
  athletics: 'Атлетика',
  survival: 'Выживание',
  occult: 'Оккультизм',
  medicine: 'Медицина',
  deception: 'Обман',
  intimidation: 'Запугивание',
  perception: 'Внимание',
  diplomacy: 'Дипломатия',
  crafting: 'Ремесло',
  lore: 'Знания',
};

export function rollDiceFormula(rawFormula: string, label?: string): DiceRollRecord | null {
  const clean = rawFormula.trim().toLowerCase().replace(/\s+/g, '');
  const match = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!match) return null;

  const count = Math.min(Math.max(Number(match[1] || '1'), 1), 20);
  const sides = Math.min(Math.max(Number(match[2]), 2), 1000);
  const modifier = match[3] ? Number(match[3]) : 0;

  const rolls: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const value = Math.floor(Math.random() * sides) + 1;
    rolls.push(value);
    sum += value;
  }

  return {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    formula: `${count}d${sides}${modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : `${modifier}`}`,
    rolls,
    modifier,
    total: sum + modifier,
    label,
    timestamp: new Date().toISOString(),
    kind: 'dice',
  };
}

function pickStatAndSkill(
  hero: CharacterProfile | undefined,
  actionText: string,
): { statName: string; statValue: number; skillName: string; skillValue: number } {
  const lower = actionText.toLowerCase();
  const stats = hero?.stats ?? {};
  const skills = hero?.skills ?? {};
  const statEntries = Object.entries(stats).filter(([, v]) => typeof v === 'number' && Number.isFinite(v));
  const skillEntries = Object.entries(skills).filter(([, v]) => typeof v === 'number' && Number.isFinite(v));

  let statKey = statEntries[0]?.[0] ?? 'will';
  let skillKey = skillEntries[0]?.[0] ?? '';

  if (/крад|скры|тихо|пряч|тень|взлом|прыг|бег|уклон/i.test(lower)) {
    if (stats.agility !== undefined) statKey = 'agility';
    if (skills.stealth !== undefined) skillKey = 'stealth';
  } else if (/убед|уговор|прошу|говор|спрос|лгу|обман|приказ|торг/i.test(lower)) {
    if (stats.presence !== undefined) statKey = 'presence';
    else if (stats.charisma !== undefined) statKey = 'charisma';
    if (skills.persuasion !== undefined) skillKey = 'persuasion';
    else if (skills.diplomacy !== undefined) skillKey = 'diplomacy';
  } else if (/изуч|осмотр|чита|ищу|провер|поним|улик|тай/i.test(lower)) {
    if (stats.mind !== undefined) statKey = 'mind';
    else if (stats.intellect !== undefined) statKey = 'intellect';
    if (skills.investigation !== undefined) skillKey = 'investigation';
    else if (skills.perception !== undefined) skillKey = 'perception';
  } else if (/удар|атак|бью|меч|выстрел|деру|защит|лома/i.test(lower)) {
    if (stats.strength !== undefined) statKey = 'strength';
    if (skills.combat !== undefined) skillKey = 'combat';
    else if (skills.athletics !== undefined) skillKey = 'athletics';
  }

  const statValue = typeof stats[statKey] === 'number' ? Math.round(stats[statKey] * 2) : 0;
  const skillValue = skillKey && typeof skills[skillKey] === 'number' ? Math.round(skills[skillKey] * 3) : 0;

  return {
    statName: STAT_LABELS[statKey] ?? statKey,
    statValue,
    skillName: skillKey ? (SKILL_LABELS[skillKey] ?? skillKey) : 'Навык',
    skillValue,
  };
}

export function performSkillCheck(
  hero: CharacterProfile | undefined,
  actionText: string,
  options?: {
    difficulty?: number;
    existingRoll?: DiceRollRecord;
    label?: string;
    hardcoreWounds?: boolean;
  },
): DiceRollRecord {
  const { statName, statValue, skillName, skillValue } = pickStatAndSkill(hero, actionText);
  const rawWoundPenalty =
    hero?.wound === 'severe'
      ? options?.hardcoreWounds ? -15 : -10
      : hero?.wound === 'wound'
        ? options?.hardcoreWounds ? -10 : -5
        : 0;
  const mitigation = getWoundPenaltyMitigation(hero, 'roll');
  const woundPenalty =
    rawWoundPenalty === 0
      ? 0
      : mitigation.level === 'full'
        ? 0
        : mitigation.level === 'partial'
          ? Math.ceil(rawWoundPenalty / 2)
          : rawWoundPenalty;
  const effectiveSkill = Math.max(0, skillValue);
  const effectiveStat = statValue + woundPenalty;
  const totalMod = effectiveStat + effectiveSkill;

  const baseRoll =
    options?.existingRoll && options.existingRoll.formula.includes('d100')
      ? options.existingRoll.rolls[0] ?? options.existingRoll.total
      : Math.floor(Math.random() * 100) + 1;

  const difficulty = Math.min(Math.max(options?.difficulty ?? 55, 15), 95);
  const total = baseRoll + totalMod;
  const minNeeded = difficulty - totalMod;
  const chancePct = Math.min(Math.max(101 - minNeeded, 5), 95);
  const margin = total - difficulty;
  const success = margin >= 0;

  const signedStat = effectiveStat >= 0 ? `+${effectiveStat}` : `${effectiveStat}`;
  return {
    id: options?.existingRoll?.id ?? `chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    formula: `d100(${baseRoll}) ${signedStat} + ${effectiveSkill}`,
    rolls: [baseRoll],
    modifier: totalMod,
    total,
    label: options?.label ?? 'Проверка действия (d100)',
    timestamp: new Date().toISOString(),
    kind: 'check',
    baseRoll,
    statName: woundPenalty < 0 ? `${statName} (с учётом раны)` : statName,
    statValue: effectiveStat,
    skillName,
    skillValue: effectiveSkill,
    difficulty,
    chancePct,
    margin,
    success,
    woundPenaltyRaw: rawWoundPenalty,
    woundPenaltyApplied: woundPenalty,
    woundPenaltyIgnored: rawWoundPenalty < 0 ? mitigation.level : 'none',
    woundPenaltySource: rawWoundPenalty < 0 ? mitigation.source : undefined,
  };
}

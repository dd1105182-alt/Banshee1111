import type {
  AgentInstruction,
  AoeTargetResult,
  CharacterProfile,
  DamageModifier,
  EquipmentSlotKey,
  InstructionLifecycle,
  InstructionTargetAgent,
  StatusEffect,
  WorldTechniqueDef,
  WoundIgnoreLevel,
  WoundIgnoreScope,
  WoundStage,
} from '../types/index.ts';

const WOUND_ORDER: WoundStage[] = ['healthy', 'scratch', 'wound', 'severe'];

export const DAMAGE_TYPE_PRESETS = [
  'режущий',
  'колющий',
  'дробящий',
  'огонь',
  'молния',
  'холод',
  'яд',
  'тьма',
];

export const INSTRUCTION_AGENT_LABELS: Record<InstructionTargetAgent, string> = {
  judge: 'Судья',
  narrator: 'Рассказчик',
  wounds: 'Ранения',
  states: 'Состояния',
};

export const INSTRUCTION_LIFECYCLE_LABELS: Record<InstructionLifecycle, string> = {
  equipped: 'Пока надето',
  inventory: 'Пока в инвентаре',
  effect: 'Пока активен эффект',
  until_hit: 'До получения урона',
  combat_end: 'До конца боя',
};

export const COOLDOWN_TYPE_LABELS: Record<NonNullable<WorldTechniqueDef['cooldownType']>, string> = {
  none: 'Без перезарядки',
  combat: 'Раз за бой',
  scene: 'Раз в сцену',
  day: 'Раз в день',
  turns: 'Перезарядка (ходы)',
};

function matchesDamageType(modType: string, incomingType: string): boolean {
  const a = modType.trim().toLowerCase();
  const b = incomingType.trim().toLowerCase();
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function getEquippedDamageModifiers(character: CharacterProfile | undefined): DamageModifier[] {
  if (!character) return [];
  const mods: DamageModifier[] = [];
  for (const item of Object.values(character.equipment)) {
    if (item?.damageModifiers && item.damageModifiers.length > 0) {
      mods.push(...item.damageModifiers);
    }
  }
  return mods;
}

/**
 * Applies equipped damage vulnerability/resistance modifiers (stage shift or severity multiplier)
 * for a given incoming damage type.
 */
export function resolveWoundWithModifiers(
  target: CharacterProfile,
  baseStage: WoundStage,
  damageType?: string,
): { finalStage: WoundStage; modifierNote?: string } {
  const baseIdx = WOUND_ORDER.indexOf(baseStage);
  if (baseIdx <= 0 || !damageType?.trim()) {
    return { finalStage: baseStage };
  }

  const applicable = getEquippedDamageModifiers(target).filter((m) =>
    matchesDamageType(m.damageType, damageType),
  );
  if (applicable.length === 0) {
    return { finalStage: baseStage };
  }

  let idx = baseIdx;
  const notes: string[] = [];

  for (const mod of applicable) {
    if (mod.mode === 'shift') {
      const shift = Math.round(mod.value);
      idx += shift;
      const sign = shift >= 0 ? `+${shift}` : `${shift}`;
      notes.push(`${mod.damageType} ${sign} ст.`);
    } else {
      const mult = Math.max(0, mod.value);
      idx = Math.round(idx * mult);
      notes.push(`${mod.damageType} ×${mult}`);
    }
  }

  const clampedIdx = Math.min(Math.max(idx, 0), WOUND_ORDER.length - 1);
  return {
    finalStage: WOUND_ORDER[clampedIdx],
    modifierNote: notes.join(', '),
  };
}

/**
 * Resolves an AOE attack across all targeted entities, applying each target's equipped
 * damage modifiers and flagging lethal outcomes so deferred/counter actions are aborted.
 */
export function resolveAoeAttack(
  targets: CharacterProfile[],
  baseStage: WoundStage,
  damageType?: string,
): { results: AoeTargetResult[]; updatedCharacters: Map<string, CharacterProfile> } {
  const results: AoeTargetResult[] = [];
  const updatedCharacters = new Map<string, CharacterProfile>();

  for (const target of targets) {
    if (!target.alive) {
      results.push({
        targetId: target.id,
        targetName: target.name,
        damageType,
        baseStage,
        finalStage: target.wound,
        modifierNote: 'уже вне боя',
        abortedDeath: true,
      });
      continue;
    }

    const { finalStage, modifierNote } = resolveWoundWithModifiers(target, baseStage, damageType);
    const currentIdx = WOUND_ORDER.indexOf(target.wound);
    const nextIdx = Math.max(currentIdx, WOUND_ORDER.indexOf(finalStage));
    const diesNow = target.wound === 'severe' && finalStage === 'severe';
    const nextWound = diesNow ? 'severe' : WOUND_ORDER[nextIdx];

    results.push({
      targetId: target.id,
      targetName: target.name,
      damageType,
      baseStage,
      finalStage: nextWound,
      modifierNote,
      abortedDeath: diesNow,
    });

    updatedCharacters.set(target.id, {
      ...target,
      wound: nextWound,
      alive: diesNow ? false : target.alive,
      inScene: diesNow ? false : target.inScene,
    });
  }

  return { results, updatedCharacters };
}

/**
 * Computes active wound-penalty mitigation from status effects for a given scope ('roll' or 'scene').
 */
export function getWoundPenaltyMitigation(
  character: CharacterProfile | undefined,
  scope: WoundIgnoreScope,
): { level: WoundIgnoreLevel; source?: string } {
  if (!character) return { level: 'none' };
  let bestLevel: WoundIgnoreLevel = 'none';
  let source: string | undefined;

  for (const eff of character.effects) {
    const level = eff.ignoreWoundPenalty ?? 'none';
    if (level === 'none') continue;
    const effScope = eff.ignoreWoundScope ?? 'roll';
    if (scope === 'roll' || effScope === 'scene') {
      if (level === 'full') {
        return { level: 'full', source: eff.name };
      }
      if (bestLevel === 'none') {
        bestLevel = 'partial';
        source = eff.name;
      }
    }
  }

  return { level: bestLevel, source };
}

function isInstructionActive(inst: AgentInstruction): boolean {
  if (inst.remainingUses !== undefined && inst.remainingUses <= 0) return false;
  return inst.instruction.trim().length > 0;
}

export function collectActiveInstructions(
  character: CharacterProfile | undefined,
  targetAgent: InstructionTargetAgent,
): AgentInstruction[] {
  if (!character || !character.alive) return [];
  const collected: AgentInstruction[] = [];

  for (const item of Object.values(character.equipment)) {
    if (!item?.instructions) continue;
    for (const inst of item.instructions) {
      if (
        inst.targetAgent === targetAgent &&
        isInstructionActive(inst) &&
        (inst.lifecycle === 'equipped' || inst.lifecycle === 'until_hit' || inst.lifecycle === 'combat_end')
      ) {
        collected.push({ ...inst, sourceName: inst.sourceName ?? item.name });
      }
    }
  }

  for (const item of character.inventory) {
    if (!item.instructions) continue;
    for (const inst of item.instructions) {
      if (
        inst.targetAgent === targetAgent &&
        isInstructionActive(inst) &&
        inst.lifecycle === 'inventory'
      ) {
        collected.push({ ...inst, sourceName: inst.sourceName ?? item.name });
      }
    }
  }

  for (const eff of character.effects) {
    if (!eff.instructions) continue;
    for (const inst of eff.instructions) {
      if (
        inst.targetAgent === targetAgent &&
        isInstructionActive(inst) &&
        (inst.lifecycle === 'effect' || inst.lifecycle === 'until_hit' || inst.lifecycle === 'combat_end')
      ) {
        collected.push({ ...inst, sourceName: inst.sourceName ?? eff.name });
      }
    }
  }

  return collected;
}

export function formatActiveInstructionsForPrompt(
  characters: CharacterProfile[],
  targetAgent: InstructionTargetAgent,
): string {
  const lines: string[] = [];
  for (const char of characters) {
    if (!char.alive || (!char.inScene && !char.isPlayer)) continue;
    const active = collectActiveInstructions(char, targetAgent);
    for (const inst of active) {
      const uses = inst.remainingUses !== undefined ? ` [осталось: ${inst.remainingUses}]` : '';
      lines.push(`- ${char.name} (${inst.sourceName ?? 'источник'}): ${inst.instruction}${uses}`);
    }
  }
  if (lines.length === 0) return '';
  return `Временные инструкции (${INSTRUCTION_AGENT_LABELS[targetAgent]}):\n${lines.join('\n')}`;
}

function stepInstructionsList(
  list: AgentInstruction[] | undefined,
  event: 'turn' | 'hit' | 'combat_end',
): { next: AgentInstruction[]; removedCount: number } {
  if (!list || list.length === 0) return { next: [], removedCount: 0 };
  const next: AgentInstruction[] = [];
  let removedCount = 0;

  for (const inst of list) {
    if (event === 'hit' && inst.lifecycle === 'until_hit') {
      removedCount += 1;
      continue;
    }
    if (event === 'combat_end' && inst.lifecycle === 'combat_end') {
      removedCount += 1;
      continue;
    }
    if (event === 'turn' && inst.remainingUses !== undefined) {
      const left = inst.remainingUses - 1;
      if (left <= 0) {
        removedCount += 1;
        continue;
      }
      next.push({ ...inst, remainingUses: left });
      continue;
    }
    next.push(inst);
  }

  return { next, removedCount };
}

/**
 * Automatically clears or decrements temporary agent instructions on hit, combat end, or turn tick.
 */
export function consumeInstructionsAfterEvent(
  character: CharacterProfile,
  event: 'turn' | 'hit' | 'combat_end',
): { updated: CharacterProfile; removedCount: number } {
  let removedCount = 0;

  const nextEquipment: CharacterProfile['equipment'] = { ...character.equipment };
  for (const slot of Object.keys(nextEquipment) as EquipmentSlotKey[]) {
    const item = nextEquipment[slot];
    if (!item?.instructions?.length) continue;
    const res = stepInstructionsList(item.instructions, event);
    removedCount += res.removedCount;
    nextEquipment[slot] = { ...item, instructions: res.next };
  }

  const nextInventory = character.inventory.map((item) => {
    if (!item.instructions?.length) return item;
    const res = stepInstructionsList(item.instructions, event);
    removedCount += res.removedCount;
    return { ...item, instructions: res.next };
  });

  const nextEffects: StatusEffect[] = character.effects.map((eff) => {
    if (!eff.instructions?.length) return eff;
    const res = stepInstructionsList(eff.instructions, event);
    removedCount += res.removedCount;
    return { ...eff, instructions: res.next };
  });

  return {
    updated: {
      ...character,
      equipment: nextEquipment,
      inventory: nextInventory,
      effects: nextEffects,
    },
    removedCount,
  };
}

/**
 * Strips equipment-bound instructions automatically when unequipping an item.
 */
export function stripEquippedInstructions(item: CharacterProfile['equipment'][EquipmentSlotKey]) {
  if (!item) return undefined;
  if (!item.instructions?.length) return item;
  return {
    ...item,
    instructions: item.instructions.filter((i) => i.lifecycle !== 'equipped'),
  };
}

export function isTechniqueReady(tech: WorldTechniqueDef): boolean {
  return (tech.cooldownRemaining ?? 0) <= 0;
}

export function triggerTechniqueCooldown(tech: WorldTechniqueDef): WorldTechniqueDef {
  const type = tech.cooldownType ?? 'none';
  if (type === 'none') return tech;
  const remaining = type === 'turns' ? Math.max(1, tech.cooldownTurns ?? 2) : 1;
  return { ...tech, cooldownRemaining: remaining };
}

export function tickAbilityCooldowns(
  character: CharacterProfile,
  event: 'turn' | 'combat_end' | 'scene_end' | 'day_end',
): CharacterProfile {
  if (character.techniques.length === 0) return character;
  const nextTechniques = character.techniques.map((tech) => {
    const rem = tech.cooldownRemaining ?? 0;
    if (rem <= 0) return tech;
    const type = tech.cooldownType ?? 'none';
    if (event === 'turn' && type === 'turns') {
      return { ...tech, cooldownRemaining: Math.max(0, rem - 1) };
    }
    if (event === 'combat_end' && type === 'combat') {
      return { ...tech, cooldownRemaining: 0 };
    }
    if (event === 'scene_end' && (type === 'scene' || type === 'combat')) {
      return { ...tech, cooldownRemaining: 0 };
    }
    if (event === 'day_end' && (type === 'day' || type === 'scene' || type === 'combat')) {
      return { ...tech, cooldownRemaining: 0 };
    }
    return tech;
  });
  return { ...character, techniques: nextTechniques };
}

import type { RomanceUpdate, SmartDiceRoll, WoundStage } from '../../types/index.ts';
import { isValidRomanceStage } from '../romance.ts';

export interface ParsedNarratorTurn {
  narrative: string;
  suggestions: string[];
  wound?: WoundStage;
  fatal?: boolean;
  resourceDelta?: Record<string, number>;
  newMemory?: { title: string; content: string };
  addEffect?: { name: string; kind: 'buff' | 'debuff'; duration: string; description: string };
  locationHint?: string;
  offscreenNote?: string;
  gmOperations?: unknown;
  damageType?: string;
  aoeAttack?: { targetNames: string[]; baseStage: WoundStage; damageType?: string };
  pendingCounterActions?: { actorName: string; action: string }[];
  combatEnded?: boolean;
  diceRoll?: SmartDiceRoll | null;
  romanceUpdates?: RomanceUpdate[];
  appliedFields: string[];
  ignoredFields: string[];
  parseError?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractJsonCandidate(raw: string): string | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return raw.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

function toValidWound(value: unknown): WoundStage | undefined {
  if (value === 'healthy' || value === 'scratch' || value === 'wound' || value === 'severe') {
    return value;
  }
  return undefined;
}

/**
 * Fault-tolerant narrator response parser.
 * Never crashes on plain text or malformed JSON; validates every field independently
 * so only valid deltas are applied while reporting ignored/broken fields.
 */
export function parseNarratorOutput(rawText: string): ParsedNarratorTurn {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      narrative: 'Тишина повисла над сценой. Попробуйте повторить ход или проверить соединение с моделью.',
      suggestions: [],
      appliedFields: [],
      ignoredFields: [],
      parseError: 'Пустой ответ модели',
    };
  }

  const candidate = extractJsonCandidate(trimmed);
  if (!candidate) {
    const looksLikeTruncatedJson = trimmed.startsWith('{') || trimmed.startsWith('```json');
    return {
      narrative: trimmed,
      suggestions: [],
      appliedFields: ['narrative'],
      ignoredFields: looksLikeTruncatedJson ? ['json'] : [],
      parseError: looksLikeTruncatedJson
        ? 'Оборванный JSON-ответ модели — текст показан напрямую, дельты пропущены.'
        : 'Модель вернула обычный текст без чистого JSON — дельты не применялись.',
    };
  }

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (!isRecord(parsed)) {
      return {
        narrative: trimmed,
        suggestions: [],
        appliedFields: ['narrative'],
        ignoredFields: ['root'],
        parseError: 'Ожидался JSON-объект — текст показан напрямую.',
      };
    }

    const appliedFields: string[] = [];
    const ignoredFields: string[] = [];

    let narrative = trimmed;
    if (typeof parsed.narrative === 'string' && parsed.narrative.trim()) {
      narrative = parsed.narrative.trim();
      appliedFields.push('narrative');
    } else {
      ignoredFields.push('narrative');
    }

    let suggestions: string[] = [];
    if (Array.isArray(parsed.suggestions)) {
      const validSuggestions = parsed.suggestions
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 3);
      if (validSuggestions.length > 0) {
        suggestions = validSuggestions;
        appliedFields.push('suggestions');
      }
      if (validSuggestions.length !== parsed.suggestions.length) {
        ignoredFields.push('suggestions');
      }
    } else if (parsed.suggestions !== undefined) {
      ignoredFields.push('suggestions');
    }

    let wound: WoundStage | undefined;
    if (parsed.wound !== undefined) {
      const maybeWound = toValidWound(parsed.wound);
      if (maybeWound) {
        wound = maybeWound;
        appliedFields.push('wound');
      } else {
        ignoredFields.push('wound');
      }
    }

    let fatal: boolean | undefined;
    if (parsed.fatal !== undefined) {
      if (typeof parsed.fatal === 'boolean') {
        fatal = parsed.fatal;
        if (fatal) appliedFields.push('fatal');
      } else {
        ignoredFields.push('fatal');
      }
    }

    let resourceDelta: Record<string, number> | undefined;
    if (parsed.resourceDelta !== undefined) {
      if (isRecord(parsed.resourceDelta)) {
        const cleaned: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed.resourceDelta)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            cleaned[k] = v;
          } else {
            ignoredFields.push(`resourceDelta.${k}`);
          }
        }
        if (Object.keys(cleaned).length > 0) {
          resourceDelta = cleaned;
          appliedFields.push('resourceDelta');
        }
      } else {
        ignoredFields.push('resourceDelta');
      }
    }

    let newMemory: { title: string; content: string } | undefined;
    if (parsed.newMemory !== undefined) {
      if (
        isRecord(parsed.newMemory) &&
        typeof parsed.newMemory.title === 'string' &&
        parsed.newMemory.title.trim() &&
        typeof parsed.newMemory.content === 'string' &&
        parsed.newMemory.content.trim()
      ) {
        newMemory = {
          title: parsed.newMemory.title.trim(),
          content: parsed.newMemory.content.trim(),
        };
        appliedFields.push('newMemory');
      } else {
        ignoredFields.push('newMemory');
      }
    }

    let addEffect: ParsedNarratorTurn['addEffect'];
    if (parsed.addEffect !== undefined) {
      if (
        isRecord(parsed.addEffect) &&
        typeof parsed.addEffect.name === 'string' &&
        parsed.addEffect.name.trim() &&
        (parsed.addEffect.kind === 'buff' || parsed.addEffect.kind === 'debuff')
      ) {
        addEffect = {
          name: parsed.addEffect.name.trim(),
          kind: parsed.addEffect.kind,
          duration: typeof parsed.addEffect.duration === 'string' ? parsed.addEffect.duration : 'До отдыха',
          description: typeof parsed.addEffect.description === 'string' ? parsed.addEffect.description : '',
        };
        appliedFields.push('addEffect');
      } else {
        ignoredFields.push('addEffect');
      }
    }

    const locationHint =
      typeof parsed.locationHint === 'string' && parsed.locationHint.trim()
        ? parsed.locationHint.trim()
        : undefined;
    if (locationHint) appliedFields.push('locationHint');

    const offscreenNote =
      typeof parsed.offscreenNote === 'string' && parsed.offscreenNote.trim()
        ? parsed.offscreenNote.trim()
        : undefined;
    if (offscreenNote) appliedFields.push('offscreenNote');

    const gmOperations =
      parsed.gmOperations !== undefined
        ? parsed.gmOperations
        : parsed.operations !== undefined
          ? parsed.operations
          : undefined;
    if (gmOperations !== undefined) {
      appliedFields.push('gmOperations');
    }

    const damageType =
      typeof parsed.damageType === 'string' && parsed.damageType.trim()
        ? parsed.damageType.trim()
        : undefined;
    if (damageType) appliedFields.push('damageType');

    let aoeAttack: ParsedNarratorTurn['aoeAttack'];
    if (isRecord(parsed.aoeAttack)) {
      const targetNames = Array.isArray(parsed.aoeAttack.targetNames)
        ? parsed.aoeAttack.targetNames.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
      const baseStage = toValidWound(parsed.aoeAttack.baseStage) ?? 'scratch';
      if (targetNames.length > 0) {
        aoeAttack = {
          targetNames,
          baseStage,
          damageType:
            typeof parsed.aoeAttack.damageType === 'string' && parsed.aoeAttack.damageType.trim()
              ? parsed.aoeAttack.damageType.trim()
              : damageType,
        };
        appliedFields.push('aoeAttack');
      }
    }

    let pendingCounterActions: ParsedNarratorTurn['pendingCounterActions'];
    if (Array.isArray(parsed.pendingCounterActions)) {
      const items = parsed.pendingCounterActions
        .filter(
          (item): item is { actorName: string; action: string } =>
            isRecord(item) &&
            typeof item.actorName === 'string' &&
            item.actorName.trim().length > 0 &&
            typeof item.action === 'string' &&
            item.action.trim().length > 0,
        )
        .map((item) => ({ actorName: item.actorName.trim(), action: item.action.trim() }));
      if (items.length > 0) {
        pendingCounterActions = items;
        appliedFields.push('pendingCounterActions');
      }
    }

    const combatEnded = typeof parsed.combatEnded === 'boolean' ? parsed.combatEnded : undefined;

    let diceRoll: SmartDiceRoll | null | undefined;
    if (parsed.diceRoll === null) {
      diceRoll = null;
      appliedFields.push('diceRoll');
    } else if (parsed.diceRoll !== undefined) {
      if (
        isRecord(parsed.diceRoll) &&
        typeof parsed.diceRoll.value === 'number' &&
        Number.isFinite(parsed.diceRoll.value) &&
        typeof parsed.diceRoll.target === 'number' &&
        Number.isFinite(parsed.diceRoll.target)
      ) {
        const value = Math.min(100, Math.max(1, Math.round(parsed.diceRoll.value)));
        const target = Math.min(100, Math.max(1, Math.round(parsed.diceRoll.target)));
        const success =
          typeof parsed.diceRoll.success === 'boolean'
            ? parsed.diceRoll.success
            : value <= target;
        const reason =
          typeof parsed.diceRoll.reason === 'string' && parsed.diceRoll.reason.trim()
            ? parsed.diceRoll.reason.trim()
            : 'Проверка действия';
        diceRoll = { formula: '1d100', value, target, success, reason };
        appliedFields.push('diceRoll');
      } else {
        ignoredFields.push('diceRoll');
      }
    }

    let romanceUpdates: RomanceUpdate[] | undefined;
    if (parsed.romanceUpdates !== undefined) {
      if (Array.isArray(parsed.romanceUpdates)) {
        const cleaned: RomanceUpdate[] = [];
        for (const item of parsed.romanceUpdates) {
          if (!isRecord(item) || typeof item.npcId !== 'string' || !item.npcId.trim()) {
            ignoredFields.push('romanceUpdates[]');
            continue;
          }
          const upd: RomanceUpdate = { npcId: item.npcId.trim() };
          if (typeof item.attractionDelta === 'number' && Number.isFinite(item.attractionDelta)) {
            upd.attractionDelta = Math.round(item.attractionDelta);
          }
          if (isValidRomanceStage(item.newStage)) {
            upd.newStage = item.newStage;
          }
          if (typeof item.initiativeAction === 'string' && item.initiativeAction.trim()) {
            upd.initiativeAction = item.initiativeAction.trim();
          }
          if (typeof item.reason === 'string' && item.reason.trim()) {
            upd.reason = item.reason.trim();
          }
          cleaned.push(upd);
        }
        if (cleaned.length > 0) {
          romanceUpdates = cleaned;
          appliedFields.push('romanceUpdates');
        }
      } else {
        ignoredFields.push('romanceUpdates');
      }
    }

    const parseError =
      ignoredFields.length > 0
        ? `Часть полей ответа имела неверный формат и была пропущена: ${ignoredFields.join(', ')}.`
        : undefined;

    return {
      narrative,
      suggestions,
      wound,
      fatal,
      resourceDelta,
      newMemory,
      addEffect,
      locationHint,
      offscreenNote,
      gmOperations,
      damageType,
      aoeAttack,
      pendingCounterActions,
      combatEnded,
      diceRoll,
      romanceUpdates,
      appliedFields,
      ignoredFields,
      parseError,
    };
  } catch {
    return {
      narrative: trimmed,
      suggestions: [],
      appliedFields: ['narrative'],
      ignoredFields: ['json'],
      parseError: 'Битый JSON-ответ модели — текст показан напрямую, невалидные дельты пропущены.',
    };
  }
}

export function safeJsonParse<T>(raw: string, fallback: T): { value: T; error?: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    return { value: parsed as T };
  } catch {
    return { value: fallback, error: 'Некорректный формат JSON' };
  }
}

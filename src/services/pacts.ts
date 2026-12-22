import type {
  ApiSettings,
  Campaign,
  CharacterProfile,
  GmOperation,
  InstructionTargetAgent,
  PactCostKind,
  PactCounterOffer,
  PactPartyType,
  PactPenaltySeverity,
  PactRecord,
  PactRewardKind,
  PactStatus,
  PactVerdict,
  PactViolationRecord,
  WoundStage,
} from '../types/index.ts';
import { sendWithFallback } from './llm/client.ts';
import { safeJsonParse } from './llm/safeJson.ts';
import type { LlmMessage } from './llm/types.ts';
import { applyGmOperations } from './mutationEngine.ts';

export const PACT_PARTY_LABELS: Record<PactPartyType, string> = {
  self: 'Я сам (обет)',
  familiar: 'Фамильяр',
  npc: 'NPC',
  entity: 'Сущность / мир',
};

export const PACT_STATUS_LABELS: Record<PactStatus, string> = {
  draft: 'Черновик',
  evaluating: 'На оценке',
  counteroffer: 'Контрпредложение',
  active: 'Активен',
  fulfilled: 'Исполнен',
  violated: 'Нарушен',
  rejected: 'Отклонён',
};

export const PACT_SEVERITY_LABELS: Record<PactPenaltySeverity, string> = {
  death: 'Смерть',
  critical_maim: 'Критическое увечье',
  worse_than_death: 'Судьба хуже смерти',
  ruin: 'Крах',
};

export const PACT_COST_KIND_LABELS: Record<PactCostKind, string> = {
  item: 'Предмет / оружие',
  ability: 'Умение',
  wound_limb: 'Ранение / потеря части тела',
  resource: 'Ресурс',
  restriction: 'Ограничение',
};

export const PACT_REWARD_KIND_LABELS: Record<PactRewardKind, string> = {
  ability: 'Новая способность',
  sub_ability: 'Подспособность',
  upgrade: 'Усиление умения',
  item: 'Предмет',
  effect: 'Эффект',
};

const WOUND_ORDER: WoundStage[] = ['healthy', 'scratch', 'wound', 'severe'];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function getHero(campaign: Campaign): CharacterProfile | undefined {
  return campaign.characters.find((c) => c.isPlayer) ?? campaign.characters[0];
}

function hasLiveGmKey(settings: ApiSettings | undefined): boolean {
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

function heroOwnsItem(hero: CharacterProfile | undefined, name: string): boolean {
  if (!hero) return false;
  const lower = name.trim().toLowerCase();
  if (!lower) return false;
  if (hero.inventory.some((i) => i.name.toLowerCase().includes(lower) || lower.includes(i.name.toLowerCase()))) {
    return true;
  }
  return Object.values(hero.equipment).some(
    (eq) => eq && (eq.name.toLowerCase().includes(lower) || lower.includes(eq.name.toLowerCase())),
  );
}

function heroOwnsAbility(hero: CharacterProfile | undefined, name: string): boolean {
  if (!hero) return false;
  const lower = name.trim().toLowerCase();
  if (!lower) return false;
  return hero.techniques.some((t) => t.name.toLowerCase().includes(lower) || lower.includes(t.name.toLowerCase()));
}

function resolveHeroResource(hero: CharacterProfile | undefined, target: string | undefined) {
  if (!hero || !target?.trim()) return undefined;
  const lower = target.trim().toLowerCase();
  return hero.resources.find(
    (r) => r.key.toLowerCase() === lower || r.name.toLowerCase().includes(lower),
  );
}

/**
 * Deterministic balance check used offline or as safety fallback when evaluating a pact.
 * Verifies real ownership of sacrificed items/abilities and compares real loss vs reward power.
 */
export function evaluatePactBalance(
  campaign: Campaign,
  pact: PactRecord,
): { verdict: PactVerdict; counterOffer?: PactCounterOffer } {
  const hero = getHero(campaign);
  const missingOwnership: string[] = [];
  let costWeight = 0;
  let rewardWeight = 0;

  for (const cost of pact.costs) {
    const label = `${cost.label} ${cost.targetName ?? ''}`.trim();
    const targetName = (cost.targetName || cost.label).trim();
    switch (cost.kind) {
      case 'item': {
        if (hero && hero.inventory.length + Object.keys(hero.equipment).length > 0 && !heroOwnsItem(hero, targetName)) {
          missingOwnership.push(`предмет «${targetName}» отсутствует у героя`);
          costWeight += 0;
        } else {
          costWeight += 28;
        }
        break;
      }
      case 'ability': {
        if (hero && hero.techniques.length > 0 && !heroOwnsAbility(hero, targetName)) {
          missingOwnership.push(`умение «${targetName}» отсутствует у героя`);
          costWeight += 0;
        } else {
          costWeight += 34;
        }
        break;
      }
      case 'wound_limb': {
        const sev = cost.woundSeverity ?? 'wound';
        costWeight += sev === 'severe' ? 48 : sev === 'wound' ? 32 : 16;
        break;
      }
      case 'resource': {
        const res = resolveHeroResource(hero, cost.targetName);
        const amt = Math.max(1, cost.amount ?? 1);
        if (res && res.value < amt) {
          missingOwnership.push(`недостаточно ресурса «${res.name}» (${res.value}/${amt})`);
        } else {
          costWeight += Math.min(35, 10 + amt * 4);
        }
        break;
      }
      case 'restriction': {
        costWeight += label.length > 15 ? 24 : 15;
        break;
      }
    }
  }

  let hasOverpoweredKeyword = false;
  for (const reward of pact.rewards) {
    const text = `${reward.label} ${reward.description ?? ''} ${reward.modifier ?? ''}`.toLowerCase();
    if (/бессмерт|божеств|неуязвим|мгновенн\w*\s+смерт|уничтож\w*\s+мир|бесконечн|100%|всё\s+умею|всесильн/.test(text)) {
      hasOverpoweredKeyword = true;
      rewardWeight += 85;
    }
    switch (reward.kind) {
      case 'ability':
        rewardWeight += 28;
        break;
      case 'sub_ability':
        rewardWeight += 18;
        break;
      case 'upgrade':
        rewardWeight += 20;
        break;
      case 'item':
        rewardWeight += 24;
        break;
      case 'effect':
        rewardWeight += 18;
        break;
    }
    if (reward.isAoe) rewardWeight += 12;
    if (reward.instantEffect) rewardWeight += 10;
  }

  // Harsh penalty severity adds slight risk weight to balance
  const severityBonus =
    pact.penaltySeverity === 'death'
      ? 14
      : pact.penaltySeverity === 'worse_than_death'
        ? 12
        : pact.penaltySeverity === 'critical_maim'
          ? 8
          : 5;

  const totalCost = costWeight + severityBonus;
  const score = Math.max(-100, Math.min(100, totalCost - rewardWeight));

  const costSummary = pact.costs.map((c) => c.label).join(', ') || 'плата не указана';
  const rewardSummary = pact.rewards.map((r) => r.label).join(', ') || 'награда не указана';

  const now = new Date().toISOString();

  if (pact.costs.length === 0 || pact.rewards.length === 0) {
    return {
      verdict: {
        timestamp: now,
        decision: 'rejected',
        score: -80,
        reasoning: 'Контракт не может быть заключён без реальной платы и чёткой награды. Ничего с листа не списано.',
        costSummary,
        rewardSummary,
        usedLiveModel: false,
      },
    };
  }

  if (missingOwnership.length > 0) {
    return {
      verdict: {
        timestamp: now,
        decision: 'rejected',
        score: -65,
        reasoning: `Пакт отклонён — невозможно заплатить тем, чего нет: ${missingOwnership.join('; ')}. Лист героя не изменён.`,
        costSummary,
        rewardSummary,
        counterOfferNote: 'Укажите реально имеющееся оружие, умение или достаточный ресурс.',
        usedLiveModel: false,
      },
      counterOffer: {
        note: 'Замените недоступную плату на реально имеющуюся у героя.',
        suggestedExtraCost: 'Ранение, ограничение поведения или существующий предмет.',
      },
    };
  }

  if (hasOverpoweredKeyword || score < -30) {
    return {
      verdict: {
        timestamp: now,
        decision: 'rejected',
        score,
        reasoning: hasOverpoweredKeyword
          ? 'Заявленная награда ломает законы мира (признаки «читерной» силы). Ведущий отклонил пакт — плата не списана, тело и снаряжение целы.'
          : `Плата слишком мала для столь сильной награды (индекс баланса ${score}). Пакт отклонён — никакая плата не списана.`,
        costSummary,
        rewardSummary,
        counterOfferNote: 'Ослабьте награду или добавьте серьёзную цену (тяжёлое увечье, потерю ключевого умения или строгий запрет).',
        usedLiveModel: false,
      },
      counterOffer: {
        note: 'Ведущий готов вернуться к сделке после пересмотра условий.',
        suggestedExtraCost: 'Постоянное увечье или жертва ключевого умения/артефакта.',
        suggestedReducedReward: 'Ограничить силу награды одной сценой или добавить жёсткую перезарядку.',
      },
    };
  }

  if (score < -5) {
    return {
      verdict: {
        timestamp: now,
        decision: 'counteroffer',
        score,
        reasoning: `Баланс слегка смещён в пользу героя (индекс ${score}). Ведущий предлагает уточнить сделку перед списанием платы.`,
        costSummary,
        rewardSummary,
        counterOfferNote: 'Добавьте ограничение в условиях или увеличьте кару/расход ресурса.',
        usedLiveModel: false,
      },
      counterOffer: {
        note: 'Сделка близка к справедливой, но требует небольшой доплаты.',
        suggestedExtraCost: 'Дополнительный запрет на одно действие или -2 к ключевому ресурсу.',
        suggestedReducedReward: 'Убрать массовый эффект (AOE) либо ограничить длительность.',
      },
    };
  }

  return {
    verdict: {
      timestamp: now,
      decision: 'accepted',
      score,
      reasoning: `Баланс соблюдён (индекс ${score}). Цена соразмерна награде и степени кары — пакт принят и готов к скреплению.`,
      costSummary,
      rewardSummary,
      usedLiveModel: false,
    },
  };
}

/**
 * Evaluates a pact via the configured BYOK GM model if available, falling back cleanly
 * to deterministic hero-sheet balance verification. Never mutates campaign state.
 */
export async function evaluatePactWithGm(
  campaign: Campaign,
  pact: PactRecord,
  apiSettings?: ApiSettings,
  signal?: AbortSignal,
): Promise<{ verdict: PactVerdict; counterOffer?: PactCounterOffer }> {
  const local = evaluatePactBalance(campaign, pact);
  if (!apiSettings || !hasLiveGmKey(apiSettings)) {
    return local;
  }

  // Always block impossible ownership locally — no free blood or impossible sacrifice
  if (local.verdict.decision === 'rejected' && local.verdict.reasoning.includes('невозможно заплатить')) {
    return local;
  }

  const hero = getHero(campaign);
  const heroSummary = hero
    ? [
        `Герой: ${hero.name}, рана: ${hero.wound}`,
        `Экипировка/инвентарь: ${[...Object.values(hero.equipment).filter(Boolean).map((e) => e!.name), ...hero.inventory.map((i) => i.name)].join(', ') || 'пусто'}`,
        `Умения: ${hero.techniques.map((t) => t.name).join(', ') || 'нет'}`,
        `Ресурсы: ${hero.resources.map((r) => `${r.name} ${r.value}/${r.max}`).join(', ') || 'нет'}`,
      ].join('\n')
    : 'Герой не найден.';

  const pactSummary = [
    `Название: ${pact.title}`,
    `Сторона: ${PACT_PARTY_LABELS[pact.partyType]} — ${pact.partyName}`,
    `Плата: ${pact.costs.map((c) => `[${PACT_COST_KIND_LABELS[c.kind]}] ${c.label}`).join('; ')}`,
    `Награда: ${pact.rewards.map((r) => `[${PACT_REWARD_KIND_LABELS[r.kind]}] ${r.label}${r.description ? ` (${r.description})` : ''}`).join('; ')}`,
    `Условия/запреты: ${pact.conditions || 'не указаны'}`,
    `Кара: ${PACT_SEVERITY_LABELS[pact.penaltySeverity]} (${pact.penaltyHidden ? 'скрыта до нарушения' : 'известна'})`,
  ].join('\n');

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content: [
        'Ты — строгий судья баланса контрактов и пактов в настольной RPG.',
        'Оцени честность сделки по реальному листу героя, силе награды и ущербу от платы.',
        'Верни СТРОГО JSON: {"decision":"accepted"|"counteroffer"|"rejected","score":number(-100..100),"reasoning":"...","counterOfferNote":"...","suggestedExtraCost":"...","suggestedReducedReward":"..."}',
      ].join('\n'),
    },
    { role: 'user', content: `${heroSummary}\n\n${pactSummary}` },
  ];

  try {
    const res = await sendWithFallback(apiSettings, messages, 'gm', signal);
    if (res.error || !res.text) return local;
    const rawMatch = res.text.match(/\{[\s\S]*\}/);
    if (!rawMatch) return local;
    const parsed = safeJsonParse<Record<string, unknown>>(rawMatch[0], {});
    const data = parsed.value;
    const decision =
      data.decision === 'accepted' || data.decision === 'counteroffer' || data.decision === 'rejected'
        ? data.decision
        : local.verdict.decision;
    const score =
      typeof data.score === 'number' && Number.isFinite(data.score)
        ? Math.max(-100, Math.min(100, Math.round(data.score)))
        : local.verdict.score;
    const reasoning =
      typeof data.reasoning === 'string' && data.reasoning.trim()
        ? data.reasoning.trim()
        : local.verdict.reasoning;
    const counterOfferNote =
      typeof data.counterOfferNote === 'string' && data.counterOfferNote.trim()
        ? data.counterOfferNote.trim()
        : undefined;

    return {
      verdict: {
        timestamp: new Date().toISOString(),
        decision,
        score,
        reasoning,
        costSummary: local.verdict.costSummary,
        rewardSummary: local.verdict.rewardSummary,
        counterOfferNote,
        usedLiveModel: true,
      },
      counterOffer:
        decision === 'counteroffer' || decision === 'rejected'
          ? {
              note: counterOfferNote ?? 'Пересмотрите цену или силу награды.',
              suggestedExtraCost:
                typeof data.suggestedExtraCost === 'string' ? data.suggestedExtraCost : undefined,
              suggestedReducedReward:
                typeof data.suggestedReducedReward === 'string' ? data.suggestedReducedReward : undefined,
            }
          : undefined,
    };
  } catch {
    return local;
  }
}

/**
 * Records a rejected or counteroffered pact WITHOUT charging any cost ("no free blood").
 */
export function recordPactRejectionOrCounter(
  campaign: Campaign,
  pact: PactRecord,
  verdict: PactVerdict,
  counterOffer?: PactCounterOffer,
): Campaign {
  const nextStatus: PactStatus = verdict.decision === 'counteroffer' ? 'counteroffer' : 'rejected';
  const op: GmOperation = {
    id: makeId('op_pact_rej'),
    type: 'pact.upsert',
    target: pact.id,
    summary:
      nextStatus === 'counteroffer'
        ? `Контрпредложение по пакту «${pact.title}» (плата НЕ списана)`
        : `Пакт «${pact.title}» отклонён (плата НЕ списана)`,
    critical: false,
    payload: {
      ...pact,
      status: nextStatus,
      verdict,
      counterOffer,
      reason: verdict.reasoning,
    },
  };
  return applyGmOperations(campaign, [op], 'gm-chat').updated;
}

/**
 * Atomically applies ALL pact costs, rewards, and activation status in a single
 * State Mutation Engine batch with one reversible snapshot.
 */
export function activatePactAtomically(
  campaign: Campaign,
  pact: PactRecord,
  verdict: PactVerdict,
): { updated: Campaign; appliedOpsCount: number } {
  const hero = getHero(campaign);
  const heroId = hero?.id ?? 'hero';
  const ops: GmOperation[] = [];
  let runningWoundIdx = WOUND_ORDER.indexOf(hero?.wound ?? 'healthy');
  const nextWounds = [...(hero?.wounds ?? [])];

  // 1. Costs
  for (const cost of pact.costs) {
    const targetName = (cost.targetName || cost.label).trim();
    if (cost.kind === 'item') {
      ops.push({
        id: makeId('op_p'),
        type: 'character.inventory',
        target: heroId,
        summary: `Плата пакта «${pact.title}»: изъят предмет «${targetName}»`,
        critical: false,
        payload: {
          name: targetName,
          action: 'remove',
          reason: `Плата по пакту «${pact.title}»`,
        },
      });
    } else if (cost.kind === 'ability') {
      ops.push({
        id: makeId('op_p'),
        type: 'character.ability',
        target: heroId,
        summary: `Плата пакта «${pact.title}»: изъято умение «${targetName}»`,
        critical: false,
        payload: {
          name: targetName,
          action: 'remove',
          reason: `Плата по пакту «${pact.title}»`,
        },
      });
    } else if (cost.kind === 'wound_limb') {
      const sev = cost.woundSeverity ?? 'wound';
      runningWoundIdx = Math.max(runningWoundIdx, WOUND_ORDER.indexOf(sev));
      nextWounds.push({
        id: makeId('wnd_pact'),
        label: cost.label,
        severity: sev,
        note: `Цена пакта «${pact.title}»`,
      });
      ops.push({
        id: makeId('op_p'),
        type: 'character.upsert',
        target: heroId,
        summary: `Плата пакта «${pact.title}»: ранение/увечье «${cost.label}»`,
        critical: false,
        payload: {
          wound: WOUND_ORDER[runningWoundIdx],
          wounds: [...nextWounds],
          reason: `Цена пакта «${pact.title}»`,
        },
      });
    } else if (cost.kind === 'resource') {
      const res = resolveHeroResource(hero, cost.targetName);
      const key = res?.key ?? (cost.targetName || 'focus');
      const amt = Math.max(1, cost.amount ?? 1);
      ops.push({
        id: makeId('op_p'),
        type: 'character.resource',
        target: heroId,
        summary: `Плата пакта «${pact.title}»: ${key} −${amt}`,
        critical: false,
        payload: {
          key,
          delta: -amt,
          reason: `Цена пакта «${pact.title}»`,
        },
      });
    } else if (cost.kind === 'restriction') {
      ops.push({
        id: makeId('op_p'),
        type: 'character.effect',
        target: heroId,
        summary: `Ограничение пакта «${pact.title}»: ${cost.label}`,
        critical: false,
        payload: {
          name: `Ограничение: ${cost.label.slice(0, 48)}`,
          kind: 'debuff',
          duration: 'Пока активен пакт',
          description: cost.label,
          instructions: [
            {
              id: makeId('inst_pact'),
              targetAgent: 'judge',
              instruction: `Учитывай ограничение пакта «${pact.title}»: ${cost.label}`,
              lifecycle: 'effect',
              sourceName: `Пакт: ${pact.title}`,
            },
            {
              id: makeId('inst_pact'),
              targetAgent: 'narrator',
              instruction: `Отражай цену и ограничение пакта «${pact.title}»: ${cost.label}`,
              lifecycle: 'effect',
              sourceName: `Пакт: ${pact.title}`,
            },
          ],
          reason: `Ограничение по пакту «${pact.title}»`,
        },
      });
    }
  }

  // 2. Rewards
  for (const reward of pact.rewards) {
    if (reward.kind === 'ability' || reward.kind === 'sub_ability') {
      ops.push({
        id: makeId('op_p'),
        type: 'character.ability',
        target: heroId,
        summary: `Дар пакта «${pact.title}»: умение «${reward.label}»`,
        critical: false,
        payload: {
          name: reward.label,
          category: reward.category ?? (reward.kind === 'sub_ability' ? 'Подспособность (пакт)' : 'Дар пакта'),
          cost: 'Цена пакта',
          description: reward.description ?? reward.label,
          isAoe: reward.isAoe,
          instantEffect: reward.instantEffect,
          rollBonus: reward.modifier,
          reason: `Награда за пакт «${pact.title}»`,
        },
      });
    } else if (reward.kind === 'upgrade') {
      const targetTech = reward.targetAbilityName?.trim() || reward.label;
      ops.push({
        id: makeId('op_p'),
        type: 'character.ability',
        target: heroId,
        summary: `Усиление пакта «${pact.title}»: «${targetTech}»`,
        critical: false,
        payload: {
          name: targetTech,
          description: reward.description ?? `Усилено пактом «${pact.title}».`,
          rollBonus: reward.modifier ?? '+1',
          isAoe: reward.isAoe,
          instantEffect: reward.instantEffect,
          reason: `Усиление по пакту «${pact.title}»`,
        },
      });
    } else if (reward.kind === 'item') {
      ops.push({
        id: makeId('op_p'),
        type: 'character.inventory',
        target: heroId,
        summary: `Дар пакта «${pact.title}»: предмет «${reward.label}»`,
        critical: false,
        payload: {
          name: reward.label,
          description: reward.description ?? `Даровано пактом «${pact.title}».`,
          modifier: reward.modifier,
          reason: `Награда за пакт «${pact.title}»`,
        },
      });
    } else if (reward.kind === 'effect') {
      ops.push({
        id: makeId('op_p'),
        type: 'character.effect',
        target: heroId,
        summary: `Дар пакта «${pact.title}»: эффект «${reward.label}»`,
        critical: false,
        payload: {
          name: reward.label,
          kind: 'buff',
          duration: 'Пока активен пакт',
          description: reward.description ?? reward.label,
          skillMod: reward.modifier,
          reason: `Награда за пакт «${pact.title}»`,
        },
      });
    }
  }

  // 3. Activate pact record
  ops.push({
    id: makeId('op_p'),
    type: 'pact.upsert',
    target: pact.id,
    summary: `Пакт «${pact.title}» скреплён и активен`,
    critical: false,
    payload: {
      ...pact,
      status: 'active',
      activatedAtTurn: campaign.turnCount,
      verdict,
      counterOffer: undefined,
      reason: `Активация пакта «${pact.title}» (${pact.partyName})`,
    },
  });

  // 4. Record in memory
  ops.push({
    id: makeId('op_p'),
    type: 'memory.upsert',
    target: `Пакт: ${pact.title}`,
    summary: `Запись в память о пакте «${pact.title}»`,
    critical: false,
    payload: {
      title: `Пакт: ${pact.title}`,
      content: `Сторона: ${pact.partyName}. Плата: ${pact.costs.map((c) => c.label).join(', ')}. Награда: ${pact.rewards.map((r) => r.label).join(', ')}. Условия: ${pact.conditions || 'без особых запретов'}. Кара: ${pact.penaltyHidden ? 'скрыта до нарушения' : PACT_SEVERITY_LABELS[pact.penaltySeverity]}.`,
      pinned: true,
      importance: 5,
    },
  });

  const applied = applyGmOperations(campaign, ops, 'gm-chat');
  return { updated: applied.updated, appliedOpsCount: ops.length };
}

/**
 * Formats active pacts into temporary instructions for each pipeline agent.
 * Honors penaltyHidden by concealing exact penalty details from the narrator until breach.
 */
export function buildPactPromptInstructions(
  campaign: Campaign,
  targetAgent: InstructionTargetAgent,
): string {
  const active = (campaign.pacts ?? []).filter((p) => p.status === 'active');
  if (active.length === 0) return '';

  const lines = active.map((pact) => {
    const penaltyText = pact.penaltyHidden
      ? targetAgent === 'narrator'
        ? 'СКРЫТО (не раскрывай игроку до нарушения)'
        : `скрыта от игрока (${PACT_SEVERITY_LABELS[pact.penaltySeverity]} при срыве)`
      : `${PACT_SEVERITY_LABELS[pact.penaltySeverity]}${pact.penaltyDescription ? `: ${pact.penaltyDescription}` : ''}`;

    if (targetAgent === 'judge') {
      return `- Пакт «${pact.title}» (${pact.partyName}): проверяй соблюдение условий «${pact.conditions || 'нет'}». При нарушении добавь gmOperations: pact.upsert (status="violated") или отметь срыв. Кара: ${penaltyText}.`;
    }
    if (targetAgent === 'wounds') {
      return `- Пакт «${pact.title}»: следи за карой (${penaltyText}) и увечьями из цены (${pact.costs.filter((c) => c.kind === 'wound_limb').map((c) => c.label).join(', ') || 'нет'}).`;
    }
    if (targetAgent === 'states') {
      return `- Пакт «${pact.title}» активен: условия «${pact.conditions || 'нет'}», статус кары: ${penaltyText}.`;
    }
    return `- Пакт «${pact.title}» (${pact.partyName}): условия «${pact.conditions || 'нет'}», кара: ${penaltyText}. Обязательно учитывай последствия в повествовании.`;
  });

  const label =
    targetAgent === 'judge'
      ? 'Судья'
      : targetAgent === 'wounds'
        ? 'Ранения'
        : targetAgent === 'states'
          ? 'Состояния'
          : 'Рассказчик';

  return `Активные контракты и пакты (${label}):\n${lines.join('\n')}`;
}

/**
 * Detects potential pact violations from player action keywords or explicit violation markers.
 */
export function detectPactViolations(
  campaign: Campaign,
  actionText: string,
  narrativeText: string,
): { pact: PactRecord; reason: string }[] {
  const active = (campaign.pacts ?? []).filter((p) => p.status === 'active');
  if (active.length === 0) return [];
  const lowerAction = actionText.toLowerCase();
  const lowerNarr = narrativeText.toLowerCase();
  const hits: { pact: PactRecord; reason: string }[] = [];

  for (const pact of active) {
    const keywords = (pact.violationKeywords ?? [])
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 3);

    const matchedKeyword = keywords.find((kw) => lowerAction.includes(kw));
    if (matchedKeyword) {
      hits.push({
        pact,
        reason: `Действие нарушает триггер пакта «${matchedKeyword}» (условие: ${pact.conditions || 'обет'}).`,
      });
      continue;
    }

    if (
      lowerNarr.includes(`пакт «${pact.title.toLowerCase()}» нарушен`) ||
      lowerNarr.includes(`нарушает пакт «${pact.title.toLowerCase()}»`)
    ) {
      hits.push({
        pact,
        reason: `Нарушение условий пакта «${pact.title}» зафиксировано в сцене.`,
      });
    }
  }

  return hits;
}

/**
 * Executes the punishment scene atomically through State Mutation Engine,
 * revealing hidden penalties upon trigger and recording a PactViolationRecord.
 */
export function triggerPactViolation(
  campaign: Campaign,
  pactId: string,
  reason: string,
): {
  updated: Campaign;
  violation?: PactViolationRecord;
  punishmentNarrative: string;
} {
  const pact = (campaign.pacts ?? []).find((p) => p.id === pactId);
  if (!pact || pact.status !== 'active') {
    return {
      updated: campaign,
      punishmentNarrative: 'Пакт не активен — кара не применяется.',
    };
  }

  const hero = getHero(campaign);
  const heroId = hero?.id ?? 'hero';
  const wasHidden = pact.penaltyHidden;
  const sevLabel = PACT_SEVERITY_LABELS[pact.penaltySeverity];
  const ops: GmOperation[] = [];
  let appliedSummary = '';

  const revealPrefix = wasHidden
    ? `Скрытая кара пакта «${pact.title}» наконец раскрывается: ${sevLabel}`
    : `Срабатывает кара пакта «${pact.title}»: ${sevLabel}`;

  if (pact.penaltySeverity === 'death') {
    appliedSummary = 'Смертельный исход пакта (alive=false, severe)';
    ops.push({
      id: makeId('op_pv'),
      type: 'character.upsert',
      target: heroId,
      summary: `Кара пакта «${pact.title}»: гибель героя`,
      critical: false,
      payload: {
        wound: 'severe',
        alive: false,
        reason: `Нарушение пакта «${pact.title}»: ${reason}`,
      },
    });
    ops.push({
      id: makeId('op_pv'),
      type: 'character.effect',
      target: heroId,
      summary: `Клеймо пакта «${pact.title}»`,
      critical: false,
      payload: {
        name: `Смертный приговор пакта «${pact.title}»`,
        kind: 'debuff',
        duration: 'Навсегда',
        description: pact.penaltyDescription || reason,
      },
    });
  } else if (pact.penaltySeverity === 'critical_maim') {
    appliedSummary = 'Критическое увечье (severe + травма в листе)';
    const nextWounds = [
      ...(hero?.wounds ?? []),
      {
        id: makeId('wnd_pen'),
        label: `Кара пакта «${pact.title}»`,
        severity: 'severe' as const,
        note: pact.penaltyDescription || reason,
      },
    ];
    ops.push({
      id: makeId('op_pv'),
      type: 'character.upsert',
      target: heroId,
      summary: `Кара пакта «${pact.title}»: критическое увечье`,
      critical: false,
      payload: {
        wound: 'severe',
        wounds: nextWounds,
        reason: `Нарушение пакта «${pact.title}»: ${reason}`,
      },
    });
    ops.push({
      id: makeId('op_pv'),
      type: 'character.effect',
      target: heroId,
      summary: `Проклятие увечья «${pact.title}»`,
      critical: false,
      payload: {
        name: `Увечье пакта «${pact.title}»`,
        kind: 'debuff',
        duration: 'Постоянно',
        description: pact.penaltyDescription || 'Неизгладимый шрам нарушения клятвы.',
      },
    });
  } else if (pact.penaltySeverity === 'worse_than_death') {
    appliedSummary = 'Судьба хуже смерти (тяжёлое состояние + проклятие)';
    ops.push({
      id: makeId('op_pv'),
      type: 'character.upsert',
      target: heroId,
      summary: `Кара пакта «${pact.title}»: судьба хуже смерти`,
      critical: false,
      payload: {
        wound: 'severe',
        reason: `Нарушение пакта «${pact.title}»: ${reason}`,
      },
    });
    ops.push({
      id: makeId('op_pv'),
      type: 'character.effect',
      target: heroId,
      summary: `Печать муки «${pact.title}»`,
      critical: false,
      payload: {
        name: `Судьба хуже смерти (${pact.title})`,
        kind: 'debuff',
        duration: 'Пока не снято',
        description: pact.penaltyDescription || reason,
        instructions: [
          {
            id: makeId('inst_wtd'),
            targetAgent: 'narrator',
            instruction: `Герой несёт участь хуже смерти за нарушение пакта «${pact.title}»: ${pact.penaltyDescription || reason}.`,
            lifecycle: 'effect',
            sourceName: `Кара: ${pact.title}`,
          },
        ],
      },
    });
  } else {
    appliedSummary = 'Крах (обнуление ресурсов, потеря репутации)';
    for (const r of hero?.resources ?? []) {
      if (r.value > 0) {
        ops.push({
          id: makeId('op_pv'),
          type: 'character.resource',
          target: heroId,
          summary: `Крах по пакту «${pact.title}»: ${r.name} −${Math.max(1, Math.ceil(r.value * 0.7))}`,
          critical: false,
          payload: {
            key: r.key,
            set: Math.max(r.min, Math.floor(r.value * 0.2)),
            reason: `Кара «Крах» за нарушение пакта «${pact.title}»`,
          },
        });
      }
    }
    if (campaign.factions[0]) {
      ops.push({
        id: makeId('op_pv'),
        type: 'faction.upsert',
        target: campaign.factions[0].id,
        summary: `Потеря репутации у «${campaign.factions[0].name}»`,
        critical: false,
        payload: {
          attitude: Math.max(-100, campaign.factions[0].attitude - 25),
          reason: `Кара за нарушение пакта «${pact.title}»`,
        },
      });
    }
    ops.push({
      id: makeId('op_pv'),
      type: 'character.effect',
      target: heroId,
      summary: `Клеймо краха «${pact.title}»`,
      critical: false,
      payload: {
        name: `Клеймо краха (${pact.title})`,
        kind: 'debuff',
        duration: 'До искупления',
        description: pact.penaltyDescription || 'Всё, чем владел герой, рассыпается в прах.',
      },
    });
  }

  ops.push({
    id: makeId('op_pv'),
    type: 'pact.upsert',
    target: pact.id,
    summary: `Пакт «${pact.title}» нарушен — кара применена`,
    critical: false,
    payload: {
      ...pact,
      status: 'violated',
      penaltyHidden: false,
      reason,
    },
  });

  ops.push({
    id: makeId('op_pv'),
    type: 'memory.upsert',
    target: `Нарушение пакта: ${pact.title}`,
    summary: `Память о каре пакта «${pact.title}»`,
    critical: false,
    payload: {
      title: `Нарушение пакта: ${pact.title}`,
      content: `${revealPrefix}. Причина: ${reason}. Последствие: ${appliedSummary}. ${pact.penaltyDescription || ''}`.trim(),
      pinned: true,
      importance: 5,
    },
  });

  const violation: PactViolationRecord = {
    id: makeId('pviol'),
    pactId: pact.id,
    pactTitle: pact.title,
    turnNumber: campaign.turnCount,
    timestamp: new Date().toISOString(),
    reason,
    severity: pact.penaltySeverity,
    wasHidden,
    appliedSummary,
  };

  const applied = applyGmOperations(campaign, ops, 'turn');
  const updated: Campaign = {
    ...applied.updated,
    deathCount: pact.penaltySeverity === 'death' ? campaign.deathCount + 1 : campaign.deathCount,
    pactViolations: [violation, ...(applied.updated.pactViolations ?? [])].slice(0, 40),
  };

  const punishmentNarrative = `[Кара пакта] ${revealPrefix}${pact.penaltyDescription ? ` — ${pact.penaltyDescription}` : ''}. Причина: ${reason} (${appliedSummary}).`;
  return { updated, violation, punishmentNarrative };
}

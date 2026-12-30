import type {
  AbilityUpdate,
  ActionMode,
  ApiSettings,
  BodyMeasurements,
  Campaign,
  CharacterProfile,
  CharacterProgressUpdate,
  CompressionLevel,
  CustomWorldParamEntry,
  DiceRollRecord,
  EquipmentItem,
  EquipmentSlotKey,
  GameDifficulty,
  GmOperation,
  MemoryCard,
  OffscreenEvent,
  PipelineStepTrace,
  ReadingSettings,
  ResourceState,
  RomanceUpdate,
  SmartDiceRoll,
  TurnEntry,
  TurnSnapshot,
  TurnStageUpdate,
  WorldSchema,
  WorldTechniqueDef,
  WoundStage,
} from '../types/index.ts';
import { WORLD_IMAGES } from '../data/worlds.ts';
import { formatActiveWorldRulesPrompt } from '../data/worldModules.ts';
import {
  sanitizeBodyMeasurements,
  sanitizeIsVirgin,
  sanitizePartnersCount,
} from '../data/fetishCatalog.ts';
import {
  consumeInstructionsAfterEvent,
  formatActiveInstructionsForPrompt,
  isTechniqueReady,
  resolveAoeAttack,
  resolveWoundWithModifiers,
  tickAbilityCooldowns,
  triggerTechniqueCooldown,
} from './combat.ts';
import { performSkillCheck } from './dice.ts';
import {
  applyRomanceUpdatesToCharacters,
  buildRomancePromptContext,
  evaluateAutonomousCrushChance,
  getEffectiveRomanceMode,
} from './romance.ts';
import {
  buildTimelinePromptContext,
  findCodexCharacterMatch,
  getWorldCodexCharacters,
  instantiateCharacterFromCodex,
  syncCanonNpcOnEncounter,
} from './canonTimeline.ts';
import {
  advanceCalendarEventsOnTime,
  buildCalendarPromptContext,
  sanitizeCalendarEvents,
} from './calendarEvents.ts';
import {
  applyCalendarEventOutcomes,
  applyCharacterProgressUpdates,
  formatCampaignDateLabel,
} from './calendarOutcomes.ts';
import {
  applyAbilityUpdatesToCharacters,
  formatAbilitiesForPrompt,
} from './abilitiesAndBlueprint.ts';
import { evolveCampaignNpcs } from './npcEvolution.ts';
import {
  DEFAULT_STAT_TIERS,
  applyActionProgression,
  buildFullNpcFromSchema,
} from './creationSchema.ts';
import {
  applyDailyLifestyleDeduction,
  buildGameRulesPrompt,
  getDifficultyConfig,
  getEffectiveDifficulty,
  getEffectiveMercyChance,
} from './gameRules.ts';
import {
  INTIMACY_SCENE_RE,
  buildWorldFocusPrompt,
  buildWorldRealismPrompt,
  evaluateAdultContentPrompt,
  evaluateLibidoDeltaForTurn,
  evaluateLoveAtFirstSight,
  formatNpcGeneratorRealismPrompt,
  getWorldRealism,
  sanitizeWorldRealism,
  selectPrioritizedMemories,
} from './worldSwitches.ts';
import {
  buildGmContext,
  evaluatePregnancyIntimacyConsequences,
} from './rumors.ts';
import { sendWithFallback } from './llm/client.ts';
import { parseNarratorOutput } from './llm/safeJson.ts';
import type { LlmMessage } from './llm/types.ts';
import {
  GM_OPERATIONS_PROMPT_SPEC,
  applyGmOperations,
  processGmOperationsPacket,
} from './mutationEngine.ts';
import {
  buildPactPromptInstructions,
  detectPactViolations,
  triggerPactViolation,
} from './pacts.ts';
import {
  buildSmartWorldPromptContext,
  estimatePromptTokens,
} from './worldPresets.ts';

export interface PipelineProgressCallback {
  (update: TurnStageUpdate): void;
}

export interface TurnExecutionResult {
  updatedCampaign: Campaign;
  usedMock: boolean;
  warning?: string;
  mercyTriggered?: boolean;
  heroDied?: boolean;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function hasUsableApiKey(settings: ApiSettings, purpose: 'game' | 'gm'): boolean {
  const activeId =
    purpose === 'gm' && settings.useCustomGmProfile && settings.gmProfileId
      ? settings.gmProfileId
      : settings.activeProfileId;
  const active = settings.profiles.find((p) => p.id === activeId);
  if (active && (active.apiKey.trim().length > 0 || active.preset === 'custom')) {
    return true;
  }
  if (!settings.fallbackEnabled) return false;
  return settings.profiles.some((p) => p.enabled && p.apiKey.trim().length > 0);
}

function getHero(campaign: Campaign): CharacterProfile | undefined {
  return campaign.characters.find((c) => c.isPlayer) ?? campaign.characters[0];
}

function makeSnapshot(campaign: Campaign): TurnSnapshot {
  const hero = getHero(campaign);
  return {
    wound: hero?.wound ?? 'healthy',
    resources: (hero?.resources ?? []).map((r) => ({ ...r })),
    effects: (hero?.effects ?? []).map((e) => ({ ...e })),
    locationId: campaign.currentLocationId,
    calendarDay: campaign.calendar.day,
    calendarHour: campaign.calendar.hour,
    quests: campaign.quests.map((q) => ({ ...q })),
    alive: hero?.alive ?? true,
    heroId: hero?.id,
    memories: campaign.memories.map((m) => ({ ...m })),
    offscreenEvents: campaign.offscreenEvents.map((e) => ({ ...e })),
    deathCount: campaign.deathCount,
  };
}

function buildSystemPrompt(
  campaign: Campaign,
  reading: ReadingSettings,
  loveHint?: string,
  nextTurnNumber?: number,
  pregnancyIntimacyHint?: string,
  world?: WorldSchema,
  triggerText?: string,
  options?: { hideSecret?: boolean },
): string {
  const hero = getHero(campaign);
  const present = campaign.characters
    .filter((c) => c.alive && c.inScene)
    .map((c) => `${c.name} (${c.title})`)
    .join(', ');
  const pinnedMemories = selectPrioritizedMemories(campaign, hero, 6)
    .map((m) => `- ${m.title}: ${m.content}`)
    .join('\n');
  const smartWorld = buildSmartWorldPromptContext(
    world,
    campaign,
    triggerText ?? '',
    options,
  );
  const activeQuests = campaign.quests
    .filter((q) => q.status === 'active')
    .slice(0, 4)
    .map((q) => `- ${q.title}: ${q.progress}`)
    .join('\n');
  const heroResources = (hero?.resources ?? [])
    .map((r) => `${r.name} ${r.value}/${r.max}`)
    .join(', ');
  const hideSecretAbilities = options?.hideSecret ?? true;
  const heroAbilities = hero
    ? formatAbilitiesForPrompt(hero, { hideSecret: hideSecretAbilities, maxItems: 8 })
    : '';
  const sceneNpcAbilities = campaign.characters
    .filter((c) => c.alive && c.inScene && !c.isPlayer)
    .map((npc) => {
      const formatted = formatAbilitiesForPrompt(npc, { hideSecret: hideSecretAbilities, maxItems: 4 });
      return formatted ? `${npc.name}:\n${formatted}` : '';
    })
    .filter(Boolean)
    .join('\n');
  const heroEffects = (hero?.effects ?? [])
    .map((e) => `${e.name} (${e.duration})`)
    .join(', ');
  const loc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const effectiveMercy = getEffectiveMercyChance(campaign.modules);
  const gameRulesPrompt = buildGameRulesPrompt(campaign);
  const safetyModules = [
    `Пощада: ${campaign.modules.mercyEnabled ? `включена (текущий шанс спасения ${effectiveMercy}% при смертельном исходе)` : 'выключена'}.`,
    `Эстафета: ${campaign.modules.relayEnabled ? 'включена (после гибели героя историю продолжает наследник)' : 'выключена'}.`,
    `Режим сжатия памяти: ${campaign.modules.compressionLevel}.`,
  ].join(' ');

  const activeWorldRules = formatActiveWorldRulesPrompt(campaign.modules.worldRuleToggles);
  const adultEval = evaluateAdultContentPrompt(campaign.modules);
  const focusEval = buildWorldFocusPrompt(campaign, hero);
  const sceneNpcsForPrompt = campaign.characters.filter((c) => c.alive && c.inScene && !c.isPlayer);
  const romanceCtx = buildRomancePromptContext(
    campaign,
    reading,
    sceneNpcsForPrompt,
    hero,
    { hideSecret: options?.hideSecret ?? true },
  );
  const romanceNote = romanceCtx.promptBlock;
  const realismEval = buildWorldRealismPrompt(
    campaign,
    hero,
    sceneNpcsForPrompt,
    nextTurnNumber ?? campaign.turnCount + 1,
  );
  const gmContext = buildGmContext(campaign, nextTurnNumber ?? campaign.turnCount + 1);
  const romancePref = campaign.romancePreferences;
  const romancePrefNote = romancePref
    ? `Предпочтения романтики: ${romancePref.level}${romancePref.boundaries ? `, границы: ${romancePref.boundaries}` : ''}${romancePref.tropes?.length ? `, тропы: ${romancePref.tropes.join(', ')}` : ''}.`
    : '';
  const narratorInstructions = formatActiveInstructionsForPrompt(campaign.characters, 'narrator');
  const judgeInstructions = formatActiveInstructionsForPrompt(campaign.characters, 'judge');
  const woundInstructions = formatActiveInstructionsForPrompt(campaign.characters, 'wounds');
  const stateInstructions = formatActiveInstructionsForPrompt(campaign.characters, 'states');
  const pactNarrator = buildPactPromptInstructions(campaign, 'narrator');
  const pactJudge = buildPactPromptInstructions(campaign, 'judge');
  const pactWounds = buildPactPromptInstructions(campaign, 'wounds');
  const pactStates = buildPactPromptInstructions(campaign, 'states');

  return [
    `Ты — литературный Ведущий настольной текстовой RPG «${campaign.title}».`,
    `Текущая локация: ${loc?.name ?? 'Неизвестно'} (${loc?.atmosphere ?? ''}). День ${campaign.calendar.day}, ${String(campaign.calendar.hour).padStart(2, '0')}:00. Погода: ${campaign.calendar.weather}.`,
    `Персонажи в сцене: ${present || 'только герой'}.`,
    `Герой: ${hero?.name ?? 'Безымянный'}, состояние ран: ${hero?.wound ?? 'healthy'}.${heroResources ? ` Ресурсы: ${heroResources}.` : ''}${heroEffects ? ` Эффекты: ${heroEffects}.` : ''}`,
    heroAbilities ? `Способности героя:\n${heroAbilities}` : '',
    sceneNpcAbilities ? `Способности NPC в сцене:\n${sceneNpcAbilities}` : '',
    activeQuests ? `Активные задания:\n${activeQuests}` : '',
    pinnedMemories ? `Важная память:\n${pinnedMemories}` : '',
    smartWorld.promptBlock ? `УМНЫЙ КОНТЕКСТ МИРА:\n${smartWorld.promptBlock}` : '',
    buildCalendarPromptContext(campaign, world, { hideSecret: options?.hideSecret ?? true }),
    buildTimelinePromptContext(campaign, world, { hideSecret: options?.hideSecret ?? true }).promptBlock,
    gameRulesPrompt,
    romanceNote,
    adultEval.promptInstruction,
    focusEval.promptInstruction,
    realismEval.promptInstruction,
    gmContext.promptBlock,
    pregnancyIntimacyHint ?? '',
    loveHint ?? '',
    romancePrefNote,
    narratorInstructions,
    judgeInstructions,
    woundInstructions,
    stateInstructions,
    pactNarrator,
    pactJudge,
    pactWounds,
    pactStates,
    safetyModules,
    activeWorldRules,
    GM_OPERATIONS_PROMPT_SPEC,
    campaign.modules.customPromptNote ? `Пожелания игрока: ${campaign.modules.customPromptNote}` : '',
    'ПРАВИЛА ИГРОВОГО ПРОЦЕССА:',
    '- УМНЫЙ КУБИК 1d100: НЕ бросай кубик на каждый ход! Возвращай diceRoll только при реальном риске, конфликте, проверке или неопределённом исходе. В спокойном диалоге/рутине возвращай "diceRoll": null.',
    '- АВТОЗАПОЛНЕНИЕ НОВЫХ NPC: сначала сверяй имя/прозвище по кодексу мира (codexCharacters по id, имени и псевдонимам aliases) — НЕ дублируй каноничных NPC и не переписывай их биографию, семью или связи с флагом lockRelations. При повторной встрече обновляй только статус/сцену/эффекты. Для совершенно новых безымянных NPC создавай карточку через gmOperations (character.upsert) по схеме мира: appearance, personality, bio, stats, skills, notes, bodySensitivity, bodyMeasurements (при isSecret для закрытых деталей).',
    (() => {
      const codexList = getWorldCodexCharacters(world).filter(
        (c) => !c.isSecret && (c.discovered || c.stage === 'early' || c.stage === 'mid'),
      );
      if (codexList.length === 0) return '';
      return `КАНОНИЧНЫЕ NPC МИРА (используй точный id/имя, не создавай дубликаты): ${codexList
        .slice(0, 12)
        .map((c) => `${c.name}${c.aliases?.length ? ` (${c.aliases.join('/')})` : ''} [id:${c.id}]`)
        .join('; ')}.`;
    })(),
    '- АСИММЕТРИЧНЫЕ ОТНОШЕНИЯ: при знакомстве задавай начальное отношение (facets + trust от -100 до +100). Меняй доверие через trustDelta: потерять репутацию легко (обман, грубость, урон дают сильный минус), а заслужить — медленно и накопительно. Никогда не меняй связи с флагом [ЗАБЛОКИРОВАНО ИГРОКОМ].',
    '- ВИДИМЫЕ СТАТУСЫ И ВНЕШНОСТЬ: в сценах встречи и диалогах естественно учитывай видимые (не isSecret) детали: привлекательную/открытую внешность, одежду, беременность и заметные приметы.',
    '- ПРОГРЕСС ОТ ДЕЙСТВИЙ: за заметные, осмысленные действия герой со временем растёт в характеристиках и навыках (вплоть до следующего ранга мастерства).',
    'Отвечай на русском языке. По возможности верни JSON-объект вида:',
    '{"narrative": "2–3 абзаца сцены", "diceRoll": null, "suggestions": ["вариант 1", "вариант 2", "вариант 3"], "wound": "healthy|scratch|wound|severe", "damageType": "режущий|огонь|молния|...", "fatal": false, "resourceDelta": {}, "aoeAttack": {"targetNames": [], "baseStage": "scratch", "damageType": ""}, "pendingCounterActions": [], "combatEnded": false, "offscreenNote": "необязательная заметка о жизни за кадром", "romanceUpdates": [], "abilityUpdates": [], "appliedCalendarOutcomes": [], "characterProgressUpdates": [], "gmOperations": []}',
    'Поле "romanceUpdates" опционально: [{"npcId": "id_npc", "attractionDelta": 5, "newStage": "none|curious|flirting|affectionate|intimate_ready", "initiativeAction": "действие NPC", "reason": "причина"}].',
    'Поле "abilityUpdates" опционально: [{"targetName": "hero|имя_NPC", "abilityId": "id", "abilityName": "название", "resourceSpend": 2, "cooldownRemaining": 2, "newTier": "Ранг 2", "awakened": false, "sideEffect": "Перегрев", "reason": "причина"}].',
    'Поле "appliedCalendarOutcomes" опционально: ["id_награды"] — только для наград сценарных событий календаря, условия которых реально выполнены в этой сцене.',
    'Поле "characterProgressUpdates" опционально: [{"target": "player|party|{npcId}", "kind": "stat|title|ability|item|effect|reputation|custom", "key": "id_или_поле", "operation": "add|set|remove", "value": 1, "reason": "причина"}].',
    'Если бросок нужен, передай: "diceRoll": {"formula": "1d100", "value": 42, "target": 60, "success": true, "reason": "кратко зачем проверка"}.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function previewTurnPrompt(
  campaign: Campaign,
  reading: ReadingSettings,
  inputText: string,
  world?: WorldSchema,
  options?: { hideSecret?: boolean },
): {
  prompt: string;
  estimatedTokens: number;
  matchedExtensions: string[];
  matchedLore: string[];
  hiddenFilteredCount: number;
} {
  const hideSecret = options?.hideSecret ?? true;
  const smartWorld = buildSmartWorldPromptContext(world, campaign, inputText, { hideSecret });
  const prompt = buildSystemPrompt(
    campaign,
    reading,
    undefined,
    campaign.turnCount + 1,
    undefined,
    world,
    inputText,
    { hideSecret },
  );
  return {
    prompt,
    estimatedTokens: estimatePromptTokens(prompt + '\n' + inputText),
    matchedExtensions: smartWorld.matchedExtensions,
    matchedLore: smartWorld.matchedLore,
    hiddenFilteredCount: smartWorld.hiddenFilteredCount,
  };
}

function buildMockNarrative(
  campaign: Campaign,
  inputText: string,
  mode: ActionMode,
  diceRoll: DiceRollRecord | undefined,
): {
  narrative: string;
  suggestions: string[];
  raw: string;
  wound?: WoundStage;
  resourceDelta?: Record<string, number>;
  offscreenNote?: string;
} {
  const hero = getHero(campaign);
  const npc = campaign.characters.find((c) => !c.isPlayer && c.inScene) ?? campaign.characters.find((c) => !c.isPlayer);
  const loc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const lower = inputText.toLowerCase();

  if (mode === 'ooc') {
    const narrative = `Принято вне сцены (OOC): учту пожелание «${inputText.slice(0, 90)}». Продолжайте, когда будете готовы вернуться в действие.`;
    return {
      narrative,
      suggestions: [],
      raw: JSON.stringify({ narrative, mode: 'ooc' }, null, 2),
    };
  }

  let narrative: string;
  let suggestions: string[];
  let resourceDelta: Record<string, number> | undefined;
  let wound: WoundStage | undefined;

  if (lower.includes('склад') || lower.includes('сундук') || lower.includes('сургуч')) {
    narrative =
      `Вы делаете несколько неспешных шагов к массивному засову ${loc?.name ?? 'гавани'}. ${npc?.name ?? 'Сопровождающий'} поднимает фонарь выше, и жёлтый свет выхватывает свежую царапину на сургуче — край печати сдвинут тонким лезвием, но сама бумага ещё цела.\n\nВ глубине коридора скрипит половица: кто-то явно торопился уйти до вашего прихода, но оставил на каменном пороге влажный отпечаток сапога с железной подковой.`;
    suggestions = [
      'Осматриваю след на пороге и прикидываю, куда ушёл неизвестный.',
      `«${npc?.name ?? 'Томас'}, кто здесь носит такие подковы?»`,
      'Аккуратно вскрываю крышку сундука и ищу реестры за прошлый месяц.',
    ];
    resourceDelta = { focus: -1 };
  } else if (lower.includes('март') || lower.includes('таверн') || lower.includes('якор')) {
    narrative =
      `В «Ржавом якоре» тепло и шумно после сырого ветра. ${npc ? `${npc.name} остаётся ждать у дверей снаружи, ` : ''}а хозяйка таверны протирает кружку сухим полотенцем, внимательно разглядывая капли дождя на вашем плаще.\n\n— Поздновато для расспросов, — замечает она тихо. — Но если вас интересует тот, кто прошлой ночью просил лодку без огней, разговор стоит пары серебряных.`;
    suggestions = [
      'Кладу на стойку две серебряные марки и прошу назвать имя.',
      'Ссылаюсь на Томаса Варрена и пытаюсь узнать подробности без платы.',
      'Выхожу осмотреть дворик за таверной, пока внимание хозяйки отвлечено.',
    ];
    resourceDelta = { silver: -2 };
  } else if (lower.includes('печать') || lower.includes('перстень') || lower.includes('герб')) {
    narrative =
      `Латунный перстень тускло поблёскивает в свете фонаря. ${npc?.name ?? 'Собеседник'} заметно напрягается и сразу оглядывает пустую мостовую, будто боится чужих ушей.\n\n— Спрячь эту вещь, — звучит его голос ниже обычного. — Такой оттиск ставят только на закрытые описи Гильдии Счёта. Если дозор найдёт её у тебя без бумаги, до рассвета просидишь в камере на молу.`;
    suggestions = [
      'Прячу перстень обратно в подкладку и спрашиваю, кому он принадлежал.',
      '«Значит, мы оба понимаем, почему сюда пришли раньше нас».',
      'Меняю тему и предлагаю сразу двигаться к реестрам.',
    ];
  } else {
    const rollNote = diceRoll
      ? `Результат броска (${diceRoll.formula}: ${diceRoll.total}) склоняет ситуацию в ${diceRoll.total >= 12 ? 'вашу пользу' : 'сторону неожиданной заминки'}. `
      : '';
    narrative =
      `${rollNote}${hero?.name ?? 'Вы'} действуете осторожно: «${inputText.slice(0, 120)}${inputText.length > 120 ? '…' : ''}». Туман над камнями сгущается, и на мгновение кажется, что шаги в соседнем переулке замирают в такт вашим.\n\n${npc?.name ?? 'Собеседник'} подаёт короткий знак рукой: прежде чем идти дальше, стоит решить — рискнуть открыто или остаться в тени.`;
    suggestions = [
      'Отхожу ближе к тёмной стене и прислушиваюсь к переулку.',
      `Прошу ${npc?.name ?? 'спутника'} отвлечь внимание фонарём в другую сторону.`,
      'Делаю шаг вперёд и прямо окликаю того, кто прячется в тумане.',
    ];
  }

  if (diceRoll && diceRoll.total <= 4 && getEffectiveDifficulty(campaign.modules) !== 'no_rules') {
    wound = 'scratch';
  }

  const offscreenNote = campaign.modules.worldRuleToggles.dynamicFactions
    ? 'У верхних ворот сменился связной Гильдии Счёта — в канцелярии готовят новое распоряжение.'
    : undefined;

  const raw = JSON.stringify(
    { narrative, suggestions, wound, resourceDelta, offscreenNote, mockMode: true },
    null,
    2,
  );

  return { narrative, suggestions, raw, wound, resourceDelta, offscreenNote };
}

function createAbortError(): DOMException {
  return new DOMException('Ход остановлен пользователем.', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function shouldRunJudgeCheck(
  inputText: string,
  mode: ActionMode,
  diceRoll: DiceRollRecord | undefined,
  difficulty: GameDifficulty = 'medium',
): boolean {
  if (mode === 'ooc') return false;
  if (difficulty === 'no_rules') return false;
  if (diceRoll) return true;
  const trimmed = inputText.trim();
  if (trimmed.length < 4) return false;
  // Skip trivial / calm / purely narrative actions (smart D100 only on risk/conflict/uncertainty)
  if (/^(жду|киваю|молчу|смотрю|слушаю|сажусь|встаю|привет|здравствуй|пока|иду дальше|осматриваюсь спокойно)\.?$/i.test(trimmed)) {
    return false;
  }
  const hasRiskOrCheck =
    /атак|удар|бой|схват|стрел|уклон|парир|взлом|укра|скрыт|крад|прыг|лез|бег|убед|уговор|обман|блеф|угроз|запуг|флирт|очар|обыск|расслед|улик|леч|риск|провер|попыта|залез|перепрыв|подслуш|выслед/i.test(
      trimmed,
    );
  return hasRiskOrCheck;
}

export async function runGameTurnPipeline(
  campaign: Campaign,
  apiSettings: ApiSettings,
  readingSettings: ReadingSettings,
  inputText: string,
  mode: ActionMode,
  diceRoll: DiceRollRecord | undefined,
  onStage?: PipelineProgressCallback,
  signal?: AbortSignal,
  world?: WorldSchema,
): Promise<TurnExecutionResult> {
  const hero = getHero(campaign);
  const snapshotBefore = makeSnapshot(campaign);
  const nextPlayerTurnNumber = campaign.turnCount + 1;
  const now = new Date().toISOString();

  // Stage 1: Queued
  throwIfAborted(signal);
  onStage?.({
    stage: 'queued',
    status: 'active',
    subtitle: `Ход ${nextPlayerTurnNumber} передан в обработку`,
  });
  await sleep(100, signal);
  onStage?.({
    stage: 'queued',
    status: 'done',
    subtitle: 'Снимок до хода сохранён',
  });

  // Stage 2: Scene participants
  throwIfAborted(signal);
  const sceneStart = Date.now();
  onStage?.({
    stage: 'scene',
    status: 'active',
    subtitle: 'Сверяем локацию и участников…',
  });
  await sleep(120, signal);
  const presentNames = campaign.characters
    .filter((c) => c.alive && c.inScene)
    .map((c) => c.name)
    .join(', ');
  const sceneNpcs = campaign.characters.filter((c) => c.alive && c.inScene && !c.isPlayer);
  const loveEval =
    mode !== 'ooc'
      ? evaluateLoveAtFirstSight(campaign, hero, sceneNpcs, nextPlayerTurnNumber)
      : { triggered: false, detail: 'Любовь с первого взгляда: пропущено (OOC)', gmOperations: [] as GmOperation[] };
  const adultStatus = evaluateAdultContentPrompt(campaign.modules).statusText;
  const focusStatus = buildWorldFocusPrompt(campaign, hero).statusText;
  const realismEvalStage = buildWorldRealismPrompt(campaign, hero, sceneNpcs, nextPlayerTurnNumber);
  const realismStatus = realismEvalStage.statusText;
  const pregIntimacyEval =
    mode !== 'ooc'
      ? evaluatePregnancyIntimacyConsequences(
          campaign,
          campaign.characters.filter((c) => c.alive && c.inScene),
          inputText,
          nextPlayerTurnNumber,
        )
      : {
          active: false,
          fatiguePenalty: 0,
          complicationRisk: 'none' as const,
          partnerReactionHint: '',
          promptInstruction: '',
          suggestedOperations: [] as GmOperation[],
        };

  const sceneSubtitle = presentNames || hero?.name || 'Герой';
  onStage?.({
    stage: 'scene',
    status: 'done',
    subtitle: `В сцене: ${sceneSubtitle}`,
  });

  const trace: PipelineStepTrace[] = [
    {
      id: makeId('st'),
      phase: 'pre',
      label: '1. Ход поставлен в очередь',
      detail: `Снимок состояния сохранён (ход ${nextPlayerTurnNumber}) · ${adultStatus}`,
      durationMs: 100,
      status: 'done',
    },
    {
      id: makeId('st'),
      phase: 'pre',
      label: '2. Определяем, кто в сцене',
      detail: `${sceneSubtitle} · ${focusStatus} · ${realismStatus} · ${loveEval.detail}`,
      durationMs: Math.max(24, Date.now() - sceneStart),
      status: loveEval.triggered ? 'warn' : 'done',
    },
  ];

  // Stage 3: Judge check (skippable by mode/rules/difficulty)
  throwIfAborted(signal);
  const judgeStart = Date.now();
  const diffConfig = getDifficultyConfig(campaign.modules);
  let resolvedRoll: DiceRollRecord | undefined =
    diffConfig.skipChecks ? undefined : diceRoll;
  const needsJudge = shouldRunJudgeCheck(inputText, mode, diceRoll, diffConfig.id);
  if (!needsJudge) {
    const skipReason =
      mode === 'ooc'
        ? 'Пропущено: режим OOC вне сцены'
        : diffConfig.skipChecks
          ? 'Пропущено: сложность «Без правил» — заявка идёт Рассказчику как есть'
          : 'Пропущено: действие не требует проверки';
    onStage?.({
      stage: 'judge',
      status: 'skipped',
      subtitle: skipReason,
    });
    trace.push({
      id: makeId('st'),
      phase: 'pre',
      label: '3. Судья проверяет действие',
      detail: skipReason,
      durationMs: 12,
      status: 'skipped',
    });
  } else {
    onStage?.({
      stage: 'judge',
      status: 'active',
      subtitle: diceRoll
        ? `Оцениваем бросок ${diceRoll.formula}…`
        : 'Бросаем d100 и считаем шанс…',
    });
    await sleep(420, signal);
    const baseDc = campaign.modules.worldRuleToggles.hardcoreWounds ? 60 : 52;
    const difficulty = Math.max(15, Math.min(95, baseDc + diffConfig.dcModifier));
    if (!diceRoll || diceRoll.formula.includes('d100')) {
      resolvedRoll = performSkillCheck(hero, inputText, {
        difficulty,
        existingRoll: diceRoll,
        hardcoreWounds: campaign.modules.worldRuleToggles.hardcoreWounds,
      });
    }
    const judgeSubtitle =
      resolvedRoll?.kind === 'check'
        ? `${resolvedRoll.success ? 'УСПЕХ' : 'Провал'} (${resolvedRoll.total} vs ${resolvedRoll.difficulty}, шанс ${resolvedRoll.chancePct}%)`
        : resolvedRoll
          ? `Бросок ${resolvedRoll.formula} = ${resolvedRoll.total}`
          : 'Состояние героя стабильное';
    onStage?.({
      stage: 'judge',
      status: 'done',
      subtitle: judgeSubtitle,
      roll: resolvedRoll,
    });
    const isSocialAction = /убед|уговор|флирт|очар|соблазн|говор|прош|торг|диплом|знаком|комплим/i.test(inputText);
    const socialBonusNote =
      isSocialAction && realismEvalStage.heroSocialBonusMid > 0
        ? ` · учёт внешности (+${realismEvalStage.heroSocialBonusMid}% к впечатлению)`
        : '';
    trace.push({
      id: makeId('st'),
      phase: 'pre',
      label: '3. Судья проверяет действие',
      detail: `${judgeSubtitle}${socialBonusNote}`,
      durationMs: Math.max(40, Date.now() - judgeStart),
      status: hero?.wound === 'severe' || resolvedRoll?.success === false ? 'warn' : 'done',
    });
  }

  // Stage 4: Wait for memory & lore
  throwIfAborted(signal);
  const memStart = Date.now();
  onStage?.({
    stage: 'memory',
    status: 'active',
    subtitle: 'Подбираем связанные карточки памяти и лор…',
  });
  await sleep(140, signal);
  const relevantMemories = selectPrioritizedMemories(campaign, hero, 6).length;
  const knownLoreCount = campaign.lore.filter((l) => l.known).length;
  const memSubtitle = `Карточек памяти: ${relevantMemories}${campaign.modules.worldRevolvesAroundYou ? ' (приоритет героя)' : ''} · фактов лора: ${knownLoreCount}`;
  onStage?.({
    stage: 'memory',
    status: 'done',
    subtitle: memSubtitle,
  });
  trace.push({
    id: makeId('st'),
    phase: 'pre',
    label: '4. Дожидаемся памяти',
    detail: memSubtitle,
    durationMs: Math.max(24, Date.now() - memStart),
    status: 'done',
  });

  const userTurn: TurnEntry = {
    id: makeId('turn'),
    turnNumber: nextPlayerTurnNumber,
    mode,
    author: mode === 'ooc' ? 'Игрок (OOC)' : hero?.name ?? 'Герой',
    text: inputText,
    timestamp: now,
    sessionNumber: campaign.currentSession,
    diceRoll: resolvedRoll,
    isPrivate: mode === 'private',
    snapshotBefore,
  };

  // Stage 5: Narrator writes
  throwIfAborted(signal);
  const genStart = Date.now();
  onStage?.({
    stage: 'writing',
    status: 'active',
    subtitle: hasUsableApiKey(apiSettings, 'game')
      ? 'Ждём ответ выбранной модели…'
      : 'Генерация локальным рассказчиком…',
  });

  let usedMock = false;
  let warning: string | undefined;
  let parsedNarrative = '';
  let suggestions: string[] = [];
  let rawResponse = '';
  let nextWound: WoundStage | undefined;
  let parsedFatal = false;
  let parsedDamageType: string | undefined;
  let parsedAoeAttack: { targetNames: string[]; baseStage: WoundStage; damageType?: string } | undefined;
  let parsedPendingCounters: { actorName: string; action: string }[] | undefined;
  let parsedCombatEnded = false;
  let resourceDelta: Record<string, number> | undefined;
  let offscreenNote: string | undefined;
  let newMemoryInput: { title: string; content: string } | undefined;
  let gmOperationsRaw: unknown;
  let parsedSmartDiceRoll: SmartDiceRoll | null | undefined;
  let parsedRomanceUpdates: RomanceUpdate[] | undefined;
  let parsedAbilityUpdates: AbilityUpdate[] | undefined;
  let parsedAppliedCalendarOutcomes: string[] | undefined;
  let parsedCharacterProgressUpdates: CharacterProgressUpdate[] | undefined;

  const canCallLive = hasUsableApiKey(apiSettings, 'game');
  let usedProfileDetail = 'Ответ получен от выбранной модели';

  if (canCallLive) {
    const checkSummary =
      resolvedRoll?.kind === 'check'
        ? ` [Проверка d100: база ${resolvedRoll.baseRoll} + ${resolvedRoll.statName} (${resolvedRoll.statValue}) + ${resolvedRoll.skillName} (${resolvedRoll.skillValue}) = ${resolvedRoll.total} против сложности ${resolvedRoll.difficulty} (шанс ${resolvedRoll.chancePct}%, маржа ${(resolvedRoll.margin ?? 0) >= 0 ? `+${resolvedRoll.margin}` : resolvedRoll.margin}) → ${resolvedRoll.success ? 'УСПЕХ' : 'ПРОВАЛ'}]`
        : resolvedRoll
          ? ` [Бросок ${resolvedRoll.formula}: ${resolvedRoll.total}]`
          : '';

    const history: LlmMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt(
          campaign,
          readingSettings,
          loveEval.narratorHint,
          nextPlayerTurnNumber,
          pregIntimacyEval.promptInstruction,
          world,
          inputText,
          { hideSecret: mode !== 'private' },
        ),
      },
      ...campaign.turns.slice(-6).map((t) => ({
        role: (t.mode === 'narrator' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: t.text,
      })),
      {
        role: 'user',
        content:
          mode === 'ooc'
            ? `[OOC] ${inputText}`
            : mode === 'private'
              ? `[Приватное действие] ${inputText}${checkSummary}`
              : `${inputText}${checkSummary}`,
      },
    ];

    const res = await sendWithFallback(apiSettings, history, 'game', signal);
    if (res.aborted) {
      throw createAbortError();
    }
    if (res.error) {
      if (apiSettings.allowMockFallback) {
        usedMock = true;
        warning = `${res.error} Использован локальный режим заглушки.`;
        const mock = buildMockNarrative(campaign, inputText, mode, resolvedRoll);
        parsedNarrative = mock.narrative;
        suggestions = mock.suggestions;
        rawResponse = mock.raw;
        nextWound = mock.wound;
        resourceDelta = mock.resourceDelta;
        offscreenNote = mock.offscreenNote;
      } else {
        throw new Error(res.error);
      }
    } else {
      rawResponse = res.raw;
      const parsed = parseNarratorOutput(res.text);
      parsedNarrative = parsed.narrative;
      suggestions = parsed.suggestions;
      nextWound = parsed.wound;
      parsedFatal = parsed.fatal === true;
      parsedDamageType = parsed.damageType;
      parsedAoeAttack = parsed.aoeAttack;
      parsedPendingCounters = parsed.pendingCounterActions;
      parsedCombatEnded = parsed.combatEnded === true;
      resourceDelta = parsed.resourceDelta;
      offscreenNote = parsed.offscreenNote;
      newMemoryInput = parsed.newMemory;
      gmOperationsRaw = parsed.gmOperations;
      parsedSmartDiceRoll = parsed.diceRoll;
      parsedRomanceUpdates = parsed.romanceUpdates;
      parsedAbilityUpdates = parsed.abilityUpdates;
      parsedAppliedCalendarOutcomes = parsed.appliedCalendarOutcomes;
      parsedCharacterProgressUpdates = parsed.characterProgressUpdates;
      const fallbackNote = res.usedFallback
        ? `Резервный ключ: переключение с «${res.fallbackFrom ?? 'основного'}» (${res.fallbackReason ?? 'ошибка'}) на «${res.usedProfileName ?? 'резервный'}».`
        : '';
      if (res.usedFallback) {
        usedProfileDetail = `Резервный профиль: ${res.usedProfileName ?? 'запасной ключ'}`;
      } else if (res.usedProfileName) {
        usedProfileDetail = `Ответ получен от «${res.usedProfileName}»`;
      }
      if (fallbackNote && parsed.parseError) {
        warning = `${fallbackNote} ${parsed.parseError}`;
      } else if (fallbackNote) {
        warning = fallbackNote;
      } else if (parsed.parseError) {
        warning = parsed.parseError;
      }
    }
  } else {
    usedMock = true;
    await sleep(320, signal);
    const mock = buildMockNarrative(campaign, inputText, mode, resolvedRoll);
    parsedNarrative = mock.narrative;
    suggestions = mock.suggestions;
    rawResponse = mock.raw;
    nextWound = mock.wound;
    resourceDelta = mock.resourceDelta;
    offscreenNote = mock.offscreenNote;
  }

  onStage?.({
    stage: 'writing',
    status: 'done',
    subtitle: usedMock ? 'Локальная заглушка' : usedProfileDetail,
  });

  trace.push({
    id: makeId('st'),
    phase: 'gen',
    label: '5. Рассказчик пишет',
    detail: usedMock ? 'Локальная заглушка (API-ключ не указан)' : usedProfileDetail,
    durationMs: Math.max(120, Date.now() - genStart),
    status: warning ? 'warn' : 'done',
  });

  // Stage 6: Apply consequences through State Mutation Engine
  throwIfAborted(signal);
  const consStart = Date.now();
  onStage?.({
    stage: 'consequences',
    status: 'active',
    subtitle: 'Применяем ранения, ресурсы, инвентарь, время и группу…',
  });
  await sleep(130, signal);

  const appliedDeltas: string[] = [];
  const previousHeroWound = hero?.wound ?? 'healthy';
  let mercyTriggered = false;
  let heroDied = false;
  let finalNarrative = parsedNarrative;
  let finalHeroWound: WoundStage = previousHeroWound;
  let finalHeroAlive = hero?.alive ?? true;
  const finalResourceTargets: { key: string; set: number; delta: number }[] = [];

  if (hero && mode !== 'ooc') {
    const updatedResources = hero.resources.map((r) => {
      const delta = resourceDelta?.[r.key];
      if (typeof delta !== 'number' || delta === 0) return r;
      const clamped = Math.min(Math.max(r.value + delta, r.min), r.max);
      finalResourceTargets.push({ key: r.key, set: clamped, delta: clamped - r.value });
      appliedDeltas.push(`${r.name} ${clamped - r.value >= 0 ? `+${clamped - r.value}` : clamped - r.value}`);
      return { ...r, value: clamped };
    });

    const primaryDepleted = updatedResources.some(
      (r) =>
        (r.key === 'hp' || r.key === 'stamina' || r.key === 'warmth' || r.key === 'water') &&
        r.value <= 0,
    );
    const fatalWound = nextWound === 'severe' && previousHeroWound === 'severe';
    const isLethalMoment = primaryDepleted || fatalWound || parsedFatal;

    if (isLethalMoment && hero.alive && diffConfig.id !== 'no_rules') {
      if (campaign.modules.mercyEnabled) {
        const effectiveMercy = getEffectiveMercyChance(campaign.modules);
        const mercyRoll = Math.floor(Math.random() * 100) + 1;
        if (mercyRoll <= effectiveMercy) {
          mercyTriggered = true;
          finalHeroWound = 'severe';
          finalHeroAlive = true;
          appliedDeltas.push(`Пощада (${mercyRoll} ≤ ${effectiveMercy}%)`);
          finalNarrative = `${parsedNarrative}\n\n[Пощада] В последний миг судьба отводит смертельный удар (бросок ${mercyRoll} против шанса ${effectiveMercy}%). Герой чудом остаётся в живых на грани сил.`;
          for (const r of updatedResources) {
            if (
              (r.key === 'hp' || r.key === 'stamina' || r.key === 'warmth' || r.key === 'water') &&
              r.value <= 0
            ) {
              const existingIdx = finalResourceTargets.findIndex((t) => t.key === r.key);
              if (existingIdx >= 0) {
                finalResourceTargets[existingIdx].set = 1;
              } else {
                finalResourceTargets.push({ key: r.key, set: 1, delta: 1 });
              }
            }
          }
        } else {
          appliedDeltas.push(`Пощада не сработала (${mercyRoll} > ${effectiveMercy}%)`);
          heroDied = true;
        }
      } else {
        heroDied = true;
      }

      if (heroDied) {
        finalHeroWound = 'severe';
        finalHeroAlive = false;
        finalNarrative = `${parsedNarrative}\n\n[Гибель] ${hero.name} не выдерживает этого удара.${
          campaign.modules.relayEnabled
            ? ' Модуль «Эстафета» включён: выберите или создайте наследника, чтобы продолжить историю в этом же мире.'
            : ' Вы можете откатить последний ход или передать историю наследнику.'
        }`;
      }
    } else if (nextWound && nextWound !== previousHeroWound && diffConfig.id !== 'no_rules') {
      const modRes = resolveWoundWithModifiers(hero, nextWound, parsedDamageType);
      finalHeroWound = modRes.finalStage;
      if (modRes.modifierNote) {
        appliedDeltas.push(`рана → ${finalHeroWound} (${modRes.modifierNote})`);
      } else {
        appliedDeltas.push(`рана → ${finalHeroWound}`);
      }
    }
  }

  const updatedMemories: MemoryCard[] = [...campaign.memories];
  if (newMemoryInput && newMemoryInput.title && newMemoryInput.content) {
    updatedMemories.unshift({
      id: makeId('mem'),
      title: newMemoryInput.title,
      content: newMemoryInput.content,
      compression: campaign.modules.compressionLevel,
      importance: 4,
      turnRange: `Ход ${nextPlayerTurnNumber + 1}`,
      tags: ['авто'],
      pinned: false,
      updatedAt: new Date().toISOString(),
    });
    appliedDeltas.push('новая память');
  }

  const updatedOffscreen: OffscreenEvent[] = [...campaign.offscreenEvents];
  if (offscreenNote && mode !== 'ooc') {
    updatedOffscreen.unshift({
      id: makeId('oe'),
      turnNumber: nextPlayerTurnNumber + 1,
      factionName: campaign.factions[0]?.name ?? 'Мир вокруг',
      summary: offscreenNote,
      impact: 'Учитывается в следующих сценах.',
    });
  }

  const nextHour = campaign.calendar.hour + (mode === 'ooc' ? 0 : 1);
  const nextDay = campaign.calendar.day + (nextHour >= 24 ? 1 : 0);

  // Build reversible Stage-6 State Mutation Engine operations for automatic consequences
  const autoConsequenceOps: GmOperation[] = [];
  if (hero && mode !== 'ooc') {
    if (finalHeroWound !== previousHeroWound || finalHeroAlive !== hero.alive) {
      autoConsequenceOps.push({
        id: makeId('op_con'),
        type: 'character.upsert',
        target: hero.id,
        summary: heroDied
          ? `Гибель героя ${hero.name}`
          : `Состояние ${hero.name}: ${finalHeroWound}`,
        critical: false,
        payload: {
          wound: finalHeroWound,
          alive: finalHeroAlive,
        },
      });
    }
    for (const rt of finalResourceTargets) {
      autoConsequenceOps.push({
        id: makeId('op_con'),
        type: 'character.resource',
        target: hero.id,
        summary: `Ресурс ${rt.key} → ${rt.set}`,
        critical: false,
        payload: { key: rt.key, set: rt.set },
      });
    }
  }
  if (mode !== 'ooc') {
    autoConsequenceOps.push({
      id: makeId('op_con'),
      type: 'calendar.update',
      target: 'calendar',
      summary: `Время хода: день ${nextDay}, ${String(nextHour % 24).padStart(2, '0')}:00`,
      critical: false,
      payload: { day: nextDay, hour: nextHour % 24 },
    });
  }
  if (loveEval.triggered && loveEval.gmOperations.length > 0) {
    autoConsequenceOps.push(...loveEval.gmOperations);
    appliedDeltas.push(`Любовь с первого взгляда: ${loveEval.targetNpc?.name ?? 'NPC'}`);
  }
  if (pregIntimacyEval.active && pregIntimacyEval.suggestedOperations.length > 0) {
    autoConsequenceOps.push(...pregIntimacyEval.suggestedOperations);
    appliedDeltas.push(
      `Беременность (близость): риск ${pregIntimacyEval.complicationRisk}, выносл. ${pregIntimacyEval.fatiguePenalty}`,
    );
  }
  if (mode !== 'ooc') {
    const realismForLibido = getWorldRealism(campaign.modules);
    if (realismForLibido.libidoEnabled) {
      const loweredInput = inputText.toLowerCase();
      const intimacyTriggered = INTIMACY_SCENE_RE.test(inputText);
      const isCombatTurn =
        mode === 'action' &&
        /атак|удар|бой|схват|выстрел|клинок|защит|уклон|сраж|враг|монстр/i.test(inputText);
      const isDayAdvance = nextDay > campaign.calendar.day;
      const inSceneNpcList = campaign.characters.filter((c) => c.alive && !c.isPlayer && c.inScene);
      const explicitlyNamedInScene = intimacyTriggered
        ? inSceneNpcList.filter((npc) => {
            const first = npc.name.split(/\s+/)[0]?.toLowerCase() ?? '';
            return first.length >= 2 && loweredInput.includes(first);
          })
        : [];
      const intimacyParticipantIds = new Set<string>(
        intimacyTriggered
          ? (explicitlyNamedInScene.length > 0 ? explicitlyNamedInScene : inSceneNpcList).map(
              (n) => n.id,
            )
          : [],
      );

      for (const npc of campaign.characters) {
        if (!npc.alive || npc.isPlayer) continue;
        const participatedInIntimacy = intimacyParticipantIds.has(npc.id);
        const libidoEval = evaluateLibidoDeltaForTurn(npc, realismForLibido, inputText, {
          isCombat: isCombatTurn,
          isDayAdvance,
          participatedInIntimacy,
        });
        if (libidoEval) {
          const boostLabel =
            libidoEval.relationshipTier === 'married'
              ? ' (брак)'
              : libidoEval.relationshipTier === 'in_relationship'
                ? ' (отношения)'
                : '';
          autoConsequenceOps.push({
            id: makeId('op_libido'),
            type: 'character.upsert',
            target: npc.id,
            summary: `Потребность ${npc.name}${boostLabel}: ${libidoEval.delta > 0 ? `+${libidoEval.delta}` : libidoEval.delta}% → ${libidoEval.nextLevel}%`,
            critical: false,
            payload: { libidoLevel: libidoEval.nextLevel },
          });
          appliedDeltas.push(
            `потребность ${npc.name}: ${libidoEval.nextLevel}% (${libidoEval.delta > 0 ? `+${libidoEval.delta}` : libidoEval.delta})`,
          );
        }
      }
    }
  }

  const nextNarratorTurnNumber = nextPlayerTurnNumber + 1;
  trace.push({
    id: makeId('st'),
    phase: 'post',
    label: '6. Применяем последствия',
    detail: mercyTriggered
      ? 'Сработал модуль «Пощада» — герой спасён'
      : heroDied
        ? 'Зафиксирована гибель героя — готова «Эстафета»'
        : `Мутаций этапа: ${autoConsequenceOps.length} · Дельт: ${appliedDeltas.length}`,
    durationMs: Math.max(20, Date.now() - consStart),
    status: heroDied || mercyTriggered ? 'warn' : 'done',
  });

  trace.push({
    id: makeId('st'),
    phase: 'session',
    label: 'Конец сессии и хронология',
    detail: `Сессия ${campaign.currentSession} · ходов: ${nextNarratorTurnNumber} · карточек памяти: ${updatedMemories.length} (${campaign.modules.compressionLevel})`,
    durationMs: 18,
    status: 'done',
  });

  const appearedCharacters =
    mode !== 'ooc'
      ? campaign.characters
          .filter((c) => {
            if (c.isPlayer || !c.alive) return false;
            const firstName = c.name.split(/\s+/)[0]?.toLowerCase() ?? '';
            return firstName.length >= 3 && finalNarrative.toLowerCase().includes(firstName);
          })
          .slice(0, 4)
          .map((c) => ({
            id: c.id,
            name: c.name,
            tag: c.inScene ? 'в сцене' : c.inParty ? 'группа' : c.title || 'NPC',
          }))
      : [];

  const inventoryChanges: { name: string; action: 'added' | 'consumed'; quantity?: number }[] = [];
  if (Array.isArray(gmOperationsRaw)) {
    for (const op of gmOperationsRaw) {
      if (op && typeof op === 'object' && (op as { type?: unknown }).type === 'character.inventory') {
        const p = (op as { payload?: Record<string, unknown> }).payload;
        const itemName = typeof p?.name === 'string' ? p.name.trim() : '';
        if (itemName) {
          inventoryChanges.push({
            name: itemName,
            action: p?.action === 'remove' ? 'consumed' : 'added',
            quantity: typeof p?.quantity === 'number' && Number.isFinite(p.quantity) ? p.quantity : 1,
          });
        }
      }
    }
  }

  // Apply AOE resolution, interrupt counter-actions of dead entities, tick cooldowns & instructions
  let workingCharacters = [...campaign.characters];
  let aoeResults: TurnEntry['aoeResults'];
  const abortedActions: string[] = [];
  const deadThisTurnIds = new Set<string>();
  const deadThisTurnNames = new Set<string>();

  if (heroDied && hero) {
    deadThisTurnIds.add(hero.id);
    deadThisTurnNames.add(hero.name.toLowerCase());
  }

  if (parsedAoeAttack && parsedAoeAttack.targetNames.length > 0 && mode !== 'ooc') {
    const matchedTargets = workingCharacters.filter((c) =>
      parsedAoeAttack.targetNames.some(
        (name) => c.name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(c.name.toLowerCase()),
      ),
    );
    if (matchedTargets.length > 0) {
      const aoeRes = resolveAoeAttack(matchedTargets, parsedAoeAttack.baseStage, parsedAoeAttack.damageType);
      aoeResults = aoeRes.results;
      workingCharacters = workingCharacters.map((c) => aoeRes.updatedCharacters.get(c.id) ?? c);
      for (const r of aoeRes.results) {
        if (r.abortedDeath) {
          deadThisTurnIds.add(r.targetId);
          deadThisTurnNames.add(r.targetName.toLowerCase());
        }
      }
      appliedDeltas.push(`AOE (${aoeRes.results.length} цел.)`);
    }
  }

  // Interrupt deferred/counter rolls and attacks if the entity transitioned to death this turn
  if (parsedPendingCounters && parsedPendingCounters.length > 0 && deadThisTurnIds.size > 0) {
    for (const pending of parsedPendingCounters) {
      const lowerActor = pending.actorName.toLowerCase();
      const matchedDead = Array.from(deadThisTurnNames).some(
        (dn) => dn.includes(lowerActor) || lowerActor.includes(dn),
      );
      if (matchedDead) {
        abortedActions.push(`${pending.actorName}: «${pending.action}» (прервано смертью)`);
      }
    }
  } else if (heroDied && hero && /контрата|ответн|брос/i.test(inputText)) {
    abortedActions.push(`${hero.name}: ответная атака/бросок прерваны гибелью`);
  }

  if (abortedActions.length > 0) {
    finalNarrative = `${finalNarrative}\n\n[Прервано] ${abortedActions.join(' · ')}.`;
    appliedDeltas.push(`прервано действий: ${abortedActions.length}`);
  }

  // Tick ability cooldowns, apply instant effects for invoked techniques, and prune expired instructions
  if (mode !== 'ooc') {
    const heroHit = finalHeroWound !== previousHeroWound && finalHeroWound !== 'healthy';
    const dayWrapped = nextHour >= 24;
    const lowerInput = inputText.toLowerCase();

    workingCharacters = workingCharacters.map((char) => {
      let updatedChar = char;

      if (char.isPlayer) {
        // Trigger cooldown and instant effect if player invoked a ready technique by name
        const nextTechs = updatedChar.techniques.map((t) => {
          const invoked = t.name.length >= 3 && lowerInput.includes(t.name.toLowerCase());
          if (invoked && isTechniqueReady(t)) {
            if (t.instantEffect) {
              const effName = t.instantEffectName?.trim() || `Эффект: ${t.name}`;
              updatedChar = {
                ...updatedChar,
                effects: [
                  ...updatedChar.effects,
                  {
                    id: makeId('eff_inst'),
                    name: effName,
                    kind: 'buff',
                    duration: 'На этот ход',
                    description: t.shortLine || t.description,
                  },
                ],
              };
              appliedDeltas.push(`мгновенный эффект «${effName}»`);
            }
            return triggerTechniqueCooldown(t);
          }
          return t;
        });
        updatedChar = { ...updatedChar, techniques: nextTechs };
      }

      updatedChar = tickAbilityCooldowns(updatedChar, 'turn');
      if (parsedCombatEnded) updatedChar = tickAbilityCooldowns(updatedChar, 'combat_end');
      if (dayWrapped) updatedChar = tickAbilityCooldowns(updatedChar, 'day_end');

      updatedChar = consumeInstructionsAfterEvent(updatedChar, 'turn').updated;
      if (char.isPlayer && heroHit) {
        updatedChar = consumeInstructionsAfterEvent(updatedChar, 'hit').updated;
      }
      if (parsedCombatEnded) {
        updatedChar = consumeInstructionsAfterEvent(updatedChar, 'combat_end').updated;
      }
      if (char.isPlayer && dayWrapped && campaign.modules.lifestyleEnabled) {
        const lifeRes = applyDailyLifestyleDeduction(updatedChar, campaign.modules, 1);
        if (lifeRes.updatedHero) {
          updatedChar = lifeRes.updatedHero;
          appliedDeltas.push(...lifeRes.deltas);
        }
      }
      if (char.isPlayer && (resolvedRoll || parsedSmartDiceRoll)) {
        const statKeys = Object.keys(updatedChar.stats ?? {});
        const skillKeys = Object.keys(updatedChar.skills ?? {});
        const targetStat =
          statKeys.find((k) => resolvedRoll?.statName && k.toLowerCase().includes(resolvedRoll.statName.toLowerCase())) ??
          statKeys[0];
        const targetSkill =
          skillKeys.find((k) => resolvedRoll?.skillName && k.toLowerCase().includes(resolvedRoll.skillName.toLowerCase())) ??
          skillKeys[0];
        const pseudoSchema = {
          stats: statKeys.map((k) => ({ key: k, name: k, min: 0, max: 99, defaultValue: 3, description: '' })),
          statTiers: DEFAULT_STAT_TIERS,
          skills: skillKeys.map((k) => ({ key: k, name: k, statKey: statKeys[0] ?? k, description: '' })),
          origins: [],
          combatStyles: [],
          weaknesses: [],
          profileZones: [],
        };
        const progRes = applyActionProgression(
          updatedChar,
          targetStat ? [targetStat] : [],
          targetSkill ? [targetSkill] : [],
          pseudoSchema,
          1,
        );
        if (progRes.changed) {
          updatedChar = progRes.character;
          appliedDeltas.push(...progRes.notices);
        }
      }
      return updatedChar;
    });
  }

  const narratorDiceRoll: DiceRollRecord | undefined =
    !resolvedRoll && parsedSmartDiceRoll
      ? {
          id: makeId('roll_ai'),
          formula: parsedSmartDiceRoll.formula,
          rolls: [parsedSmartDiceRoll.value],
          modifier: 0,
          total: parsedSmartDiceRoll.value,
          target: parsedSmartDiceRoll.target,
          difficulty: parsedSmartDiceRoll.target,
          success: parsedSmartDiceRoll.success,
          reason: parsedSmartDiceRoll.reason,
          label: parsedSmartDiceRoll.reason,
          kind: 'check',
          timestamp: now,
        }
      : undefined;

  const activeRomanceMode = getEffectiveRomanceMode(readingSettings);
  let appliedRomanceUpdates: RomanceUpdate[] | undefined;
  if (mode !== 'ooc') {
    const incomingUpdates: RomanceUpdate[] = [...(parsedRomanceUpdates ?? [])];
    if (activeRomanceMode !== 'off') {
      for (const npc of workingCharacters) {
        if (npc.isPlayer || !npc.alive || !npc.inScene) continue;
        if (incomingUpdates.some((u) => u.npcId === npc.id || u.npcId === npc.name)) continue;
        const crush = evaluateAutonomousCrushChance(npc, hero, activeRomanceMode, nextNarratorTurnNumber);
        if (crush.triggered) {
          incomingUpdates.push({
            npcId: npc.id,
            attractionDelta: crush.delta,
            newStage: 'curious',
            reason: crush.reason,
          });
        }
      }
    }
    if (incomingUpdates.length > 0) {
      const romRes = applyRomanceUpdatesToCharacters(workingCharacters, incomingUpdates, {
        heroId: hero?.id,
        mode: activeRomanceMode,
        turnNumber: nextNarratorTurnNumber,
      });
      workingCharacters = romRes.nextCharacters;
      if (romRes.appliedDeltas.length > 0) {
        appliedDeltas.push(...romRes.appliedDeltas);
        appliedRomanceUpdates = romRes.appliedUpdates;
      }
    }
    if (parsedAbilityUpdates && parsedAbilityUpdates.length > 0) {
      const abRes = applyAbilityUpdatesToCharacters(workingCharacters, parsedAbilityUpdates, {
        heroId: hero?.id,
      });
      workingCharacters = abRes.nextCharacters;
      if (abRes.appliedDeltas.length > 0) {
        appliedDeltas.push(...abRes.appliedDeltas);
      }
    }
  }

  const narratorTurn: TurnEntry = {
    id: makeId('turn'),
    turnNumber: nextNarratorTurnNumber,
    mode: mode === 'ooc' ? 'system' : 'narrator',
    author: mode === 'ooc' ? 'Ведущий' : 'Рассказчик',
    ...(narratorDiceRoll ? { diceRoll: narratorDiceRoll } : {}),
    text: finalNarrative,
    timestamp: new Date().toISOString(),
    sessionNumber: campaign.currentSession,
    suggestions: readingSettings.suggestReplies && mode !== 'ooc' && !heroDied ? suggestions : [],
    rawResponse,
    parseWarning: warning,
    appliedDeltas: appliedDeltas.length > 0 ? appliedDeltas : undefined,
    mercyTriggered,
    heroDied,
    pipelineTrace: trace,
    snapshotBefore,
    appearedCharacters: appearedCharacters.length > 0 ? appearedCharacters : undefined,
    inventoryChanges: inventoryChanges.length > 0 ? inventoryChanges : undefined,
    aoeResults,
    abortedActions: abortedActions.length > 0 ? abortedActions : undefined,
    romanceUpdates: appliedRomanceUpdates,
  };

  let updatedCampaign: Campaign = {
    ...campaign,
    updatedAt: new Date().toISOString(),
    turnCount: nextNarratorTurnNumber,
    playTimeMinutes: campaign.playTimeMinutes + (mode === 'ooc' ? 0 : 4),
    deathCount: heroDied ? campaign.deathCount + 1 : campaign.deathCount,
    characters: workingCharacters,
    turns: [...campaign.turns, userTurn, narratorTurn],
    memories: updatedMemories,
    offscreenEvents: updatedOffscreen.slice(0, 20),
    modules: {
      ...campaign.modules,
      mercyUsedCount: mercyTriggered
        ? (campaign.modules.mercyUsedCount ?? 0) + 1
        : campaign.modules.mercyUsedCount ?? 0,
      gachaSetupPending:
        mode !== 'ooc' && campaign.modules.gachaSetupPending
          ? false
          : campaign.modules.gachaSetupPending,
    },
  };

  let stage6Snapshot: Campaign['gmLastSnapshot'];
  if (autoConsequenceOps.length > 0) {
    const autoRes = applyGmOperations(updatedCampaign, autoConsequenceOps, 'turn', { world });
    updatedCampaign = autoRes.updated;
    stage6Snapshot = autoRes.snapshot;
  }

  if (mode !== 'ooc') {
    const calRes = advanceCalendarEventsOnTime(updatedCampaign, world, nextNarratorTurnNumber);
    if (
      calRes.triggeredSceneEvents.length > 0 ||
      calRes.archivedEvents.length > 0 ||
      calRes.spawnedEvents.length > 0
    ) {
      updatedCampaign = calRes.updated;
      if (calRes.notices.length > 0) {
        const calNotice = calRes.notices.join(' ');
        warning = warning ? `${warning} ${calNotice}` : calNotice;
      }
      if (calRes.appliedOutcomeDeltas.length > 0) {
        appliedDeltas.push(...calRes.appliedOutcomeDeltas);
      }
      if (calRes.triggeredSceneEvents.length > 0) {
        const sceneLines = calRes.triggeredSceneEvents
          .map(
            (ev) =>
              `• ${ev.title}: ${ev.reminder?.trim() || ev.description}${ev.adaptRule ? ` [Adapt: ${ev.adaptRule}]` : ''}`,
          )
          .join('\n');
        updatedCampaign = {
          ...updatedCampaign,
          turns: updatedCampaign.turns.map((t, idx) =>
            idx === updatedCampaign.turns.length - 1
              ? {
                  ...t,
                  text: `${t.text}\n\n— Календарное событие в сцене —\n${sceneLines}`,
                }
              : t,
          ),
        };
      }
    }

    // Apply AI-selected outcomes for playerInvolved calendar events (idempotent via outcome.applied)
    if (parsedAppliedCalendarOutcomes && parsedAppliedCalendarOutcomes.length > 0) {
      const outcomeIdSet = new Set(parsedAppliedCalendarOutcomes);
      const matchingEvents = (updatedCampaign.calendarEvents ?? []).filter((ev) =>
        (ev.outcomes ?? []).some((o) => !o.applied && outcomeIdSet.has(o.id)),
      );
      for (const ev of matchingEvents) {
        const outRes = applyCalendarEventOutcomes(updatedCampaign, ev.id, {
          world,
          outcomeIds: parsedAppliedCalendarOutcomes,
          turnNumber: nextNarratorTurnNumber,
          sourceLabel: `Сцена · «${ev.title}»`,
        });
        updatedCampaign = outRes.updated;
        if (outRes.appliedDeltas.length > 0) {
          appliedDeltas.push(...outRes.appliedDeltas);
        }
      }
    }

    // Apply optional dynamic characterProgressUpdates outside the calendar
    if (parsedCharacterProgressUpdates && parsedCharacterProgressUpdates.length > 0) {
      const progRes = applyCharacterProgressUpdates(updatedCampaign, parsedCharacterProgressUpdates, {
        world,
        turnNumber: nextNarratorTurnNumber,
        dateLabel: formatCampaignDateLabel(updatedCampaign, world),
      });
      updatedCampaign = progRes.updated;
      if (progRes.appliedDeltas.length > 0) {
        appliedDeltas.push(...progRes.appliedDeltas);
      }
    }

    // Automatic NPC time evolution: dynamic age, due canon milestones, and year-boundary inventory updates
    const evoRes = evolveCampaignNpcs(updatedCampaign, world, {
      source: updatedCampaign.calendar.year !== campaign.calendar.year ? 'time_skip' : 'canon_milestone',
      allowInventoryUpdate: updatedCampaign.calendar.year !== campaign.calendar.year,
      previousCalendar: campaign.calendar,
      turnNumber: nextNarratorTurnNumber,
    });
    if (evoRes.changesCount > 0 || evoRes.updated.characters !== updatedCampaign.characters) {
      updatedCampaign = evoRes.updated;
      if (evoRes.notices.length > 0) {
        const evoNotice = evoRes.notices.join(' ');
        warning = warning ? `${warning} ${evoNotice}` : evoNotice;
      }
      if (evoRes.milestoneChanges.length > 0) {
        appliedDeltas.push(...evoRes.milestoneChanges.map((m) => `веха: ${m}`));
      }
      if (evoRes.ageChanges.length > 0) {
        appliedDeltas.push(...evoRes.ageChanges.map((a) => `возраст: ${a}`));
      }
    }
  }

  if (gmOperationsRaw !== undefined) {
    const gmResult = processGmOperationsPacket(updatedCampaign, gmOperationsRaw, 'turn', world);
    updatedCampaign = stage6Snapshot
      ? { ...gmResult.updated, gmLastSnapshot: stage6Snapshot }
      : gmResult.updated;
    if (gmResult.notice) {
      warning = warning ? `${warning} ${gmResult.notice}` : gmResult.notice;
    }
  }

  // Monitor active pacts for breaches and trigger punishment scene atomically via State Mutation Engine
  if (mode !== 'ooc') {
    const pactHits = detectPactViolations(updatedCampaign, inputText, finalNarrative);
    if (pactHits.length > 0) {
      const punishmentBlocks: string[] = [];
      for (const hit of pactHits) {
        const res = triggerPactViolation(updatedCampaign, hit.pact.id, hit.reason);
        if (res.violation) {
          updatedCampaign = res.updated;
          punishmentBlocks.push(res.punishmentNarrative);
          appliedDeltas.push(`кара пакта «${hit.pact.title}»`);
          if (hit.pact.penaltySeverity === 'death') {
            heroDied = true;
          }
        }
      }
      if (punishmentBlocks.length > 0) {
        const extra = punishmentBlocks.join('\n\n');
        updatedCampaign = {
          ...updatedCampaign,
          turns: updatedCampaign.turns.map((t) =>
            t.id === narratorTurn.id
              ? {
                  ...t,
                  text: `${t.text}\n\n${extra}`,
                  heroDied: heroDied || t.heroDied,
                  appliedDeltas: [...appliedDeltas],
                }
              : t,
          ),
        };
      }
    }
  }

  onStage?.({
    stage: 'consequences',
    status: 'done',
    subtitle:
      appliedDeltas.length > 0
        ? `Применено: ${appliedDeltas.join(', ')}`
        : 'Время и журнал обновлены (доступен откат)',
  });

  return { updatedCampaign, usedMock, warning, mercyTriggered, heroDied };
}

export function applyRelayHeir(
  campaign: Campaign,
  heir:
    | { kind: 'existing'; characterId: string }
    | { kind: 'new'; name: string; title: string; bio: string },
): Campaign {
  const previousHero = getHero(campaign);
  const now = new Date().toISOString();
  let heirName = '';
  let nextCharacters: CharacterProfile[];

  if (heir.kind === 'existing') {
    const target = campaign.characters.find((c) => c.id === heir.characterId);
    heirName = target?.name ?? 'Наследник';
    nextCharacters = campaign.characters.map((c) => {
      if (c.id === heir.characterId) {
        return {
          ...c,
          isPlayer: true,
          inParty: true,
          inScene: true,
          alive: true,
          wound: c.wound === 'severe' ? 'wound' : c.wound,
          resources:
            c.resources.length > 0
              ? c.resources
              : (previousHero?.resources ?? []).map((r) => ({ ...r, value: Math.max(1, Math.round(r.max * 0.7)) })),
        };
      }
      if (c.isPlayer) {
        return { ...c, isPlayer: false, inParty: false, inScene: false, alive: false };
      }
      return c;
    });
  } else {
    heirName = heir.name.trim() || 'Новый наследник';
    const newHero: CharacterProfile = {
      id: makeId('heir'),
      name: heirName,
      title: heir.title.trim() || 'Преемник',
      isPlayer: true,
      inParty: true,
      inScene: true,
      portraitUrl: WORLD_IMAGES.protagonist,
      bio: heir.bio.trim() || `Принимает эстафету истории после гибели ${previousHero?.name ?? 'прежнего героя'}.`,
      personality: 'Решительный, помнит о судьбе предшественника.',
      appearance: 'Дорожная одежда и памятная вещь от прошлого героя.',
      wound: 'healthy',
      worldParams: previousHero?.worldParams ?? {},
      stats: previousHero ? { ...previousHero.stats } : { strength: 4, agility: 4, mind: 4, will: 4, presence: 4 },
      skills: previousHero ? { ...previousHero.skills } : {},
      equipment: {},
      inventory: [],
      resources: (previousHero?.resources ?? []).map((r) => ({ ...r, value: Math.max(1, Math.round(r.max * 0.75)) })),
      techniques: [],
      effects: [],
      locationId: campaign.currentLocationId,
      alive: true,
    };

    nextCharacters = [
      ...campaign.characters.map((c) =>
        c.isPlayer ? { ...c, isPlayer: false, inParty: false, inScene: false, alive: false } : c,
      ),
      newHero,
    ];
  }

  const nextTurnNum = campaign.turnCount + 1;
  const relayTurn: TurnEntry = {
    id: makeId('turn'),
    turnNumber: nextTurnNum,
    mode: 'narrator',
    author: 'Рассказчик',
    sessionNumber: campaign.currentSession,
    timestamp: now,
    text: `История продолжается. После гибели ${previousHero?.name ?? 'прежнего героя'} нить повествования принимает ${heirName}. Память мира, фракции и незавершённые дела остаются в силе.`,
    suggestions: [
      `Осматриваю место, где завершился путь ${previousHero?.name ?? 'предшественника'}.`,
      'Проверяю оставшиеся зацепки и решаю, с чего начать.',
      'Сообщаю ближайшим союзникам, что дело будет продолжено.',
    ],
  };

  return {
    ...campaign,
    updatedAt: now,
    turnCount: nextTurnNum,
    characters: nextCharacters,
    turns: [...campaign.turns, relayTurn],
    memories: [
      {
        id: makeId('mem'),
        title: `Эстафета: ${heirName}`,
        content: `После гибели ${previousHero?.name ?? 'героя'} кампанию продолжил(а) ${heirName}.`,
        compression: campaign.modules.compressionLevel,
        importance: 5,
        turnRange: `Ход ${nextTurnNum}`,
        tags: ['эстафета'],
        pinned: true,
        updatedAt: now,
      },
      ...campaign.memories,
    ],
  };
}

export async function runGmChatReply(
  campaign: Campaign,
  apiSettings: ApiSettings,
  userMessage: string,
  includeTurns: boolean,
): Promise<{
  text: string;
  rawResponse: string;
  usedMock: boolean;
  updatedCampaign: Campaign;
  mutationNotice?: string;
}> {
  const canCall = hasUsableApiKey(apiSettings, 'gm');
  if (canCall) {
    const context = includeTurns
      ? campaign.turns
          .slice(-5)
          .map((t) => `[${t.author}]: ${t.text}`)
          .join('\n')
      : '';
    const res = await sendWithFallback(
      apiSettings,
      [
        {
          role: 'system',
          content: [
            `Ты — Ведущий вне сцены для кампании «${campaign.title}» с доступом к игровому состоянию через операции.`,
            evaluateAdultContentPrompt(campaign.modules).promptInstruction,
            buildWorldFocusPrompt(campaign, getHero(campaign)).promptInstruction,
            buildWorldRealismPrompt(
              campaign,
              getHero(campaign),
              campaign.characters.filter((c) => c.alive && c.inScene && !c.isPlayer),
              campaign.turnCount + 1,
            ).promptInstruction,
            buildGmContext(campaign, campaign.turnCount + 1).promptBlock,
            'Отвечай лаконично по-русски. Если игрок просит изменить персонажей, память, лор, задания, фракции, слухи, календарь, карту или модули мира — верни JSON {"reply": "ответ игроку", "gmOperations": [...]}.',
            GM_OPERATIONS_PROMPT_SPEC,
          ].join('\n\n'),
        },
        ...(context ? [{ role: 'user' as const, content: `Последние ходы:\n${context}` }] : []),
        { role: 'user', content: userMessage },
      ],
      'gm',
    );
    if (!res.error) {
      let text = res.text;
      let rawOps: unknown;
      const fenced = res.text.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const candidate =
        fenced?.[1]?.trim() ??
        (res.text.includes('{') && res.text.includes('}')
          ? res.text.slice(res.text.indexOf('{'), res.text.lastIndexOf('}') + 1)
          : null);
      if (candidate) {
        try {
          const parsed: unknown = JSON.parse(candidate);
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            const rec = parsed as Record<string, unknown>;
            if (typeof rec.reply === 'string' && rec.reply.trim()) {
              text = rec.reply.trim();
            } else if (typeof rec.narrative === 'string' && rec.narrative.trim()) {
              text = rec.narrative.trim();
            } else if (typeof rec.message === 'string' && rec.message.trim()) {
              text = rec.message.trim();
            } else if (fenced) {
              // Strip fenced JSON command block when prose surrounds it
              const stripped = res.text.replace(fenced[0], '').trim();
              if (stripped) text = stripped;
            }
            if (rec.gmOperations !== undefined) {
              rawOps = rec.gmOperations;
            } else if (rec.operations !== undefined) {
              rawOps = rec.operations;
            } else if (rec.actions !== undefined) {
              rawOps = rec.actions;
            } else if (rec.action !== undefined) {
              rawOps = Array.isArray(rec.action) ? rec.action : [rec.action];
            }
          }
        } catch {
          // Treat malformed JSON as plain text safely
        }
      }

      if (rawOps !== undefined) {
        const result = processGmOperationsPacket(campaign, rawOps, 'gm-chat');
        return {
          text,
          rawResponse: res.raw,
          usedMock: false,
          updatedCampaign: result.updated,
          mutationNotice: result.notice,
        };
      }

      return { text, rawResponse: res.raw, usedMock: false, updatedCampaign: campaign };
    }
  }

  await sleep(260);
  const reply = `Понял запрос вне сцены: «${userMessage.slice(0, 100)}».${
    includeTurns
      ? ` Я просмотрел последние ходы (сейчас ${campaign.turnCount}) и учту это в следующей сцене.`
      : ' Ходы не прикреплялись — отвечаю только по общему контексту мира.'
  } При подключённом API-ключе в разделе «Настройки API» здесь будет отвечать выбранная модель Ведущего.`;
  return {
    text: reply,
    rawResponse: JSON.stringify({ mock: true, reply }, null, 2),
    usedMock: true,
    updatedCampaign: campaign,
  };
}

export function compressCampaignMemories(
  memories: MemoryCard[],
  level: CompressionLevel,
): MemoryCard[] {
  if (level === 'none' || memories.length === 0) return memories;
  const maxLen = level === 'hard' ? 68 : level === 'dense' ? 115 : 175;
  return memories.map((card) => {
    const clean = card.content.replace(/\s+/g, ' ').trim();
    const compressed =
      clean.length <= maxLen ? clean : `${clean.slice(0, maxLen).trim().replace(/[.,;:]+$/, '')}…`;
    return {
      ...card,
      content: compressed,
      compression: level,
      updatedAt: new Date().toISOString(),
    };
  });
}

export interface MemoryBudgetReport {
  pinnedChars: number;
  allMemoriesChars: number;
  recentTurnsChars: number;
  loreChars: number;
  totalChars: number;
  estimatedTokens: number;
  softLimitTokens: number;
  utilizationPct: number;
}

export function computeMemoryBudget(campaign: Campaign): MemoryBudgetReport {
  const pinnedChars = campaign.memories
    .filter((m) => m.pinned)
    .reduce((sum, m) => sum + m.title.length + m.content.length, 0);
  const allMemoriesChars = campaign.memories.reduce(
    (sum, m) => sum + m.title.length + m.content.length,
    0,
  );
  const recentTurnsChars = campaign.turns
    .slice(-6)
    .reduce((sum, t) => sum + t.text.length, 0);
  const loreChars = campaign.lore
    .filter((l) => l.known)
    .reduce((sum, l) => sum + l.title.length + l.content.length, 0);
  const totalChars = pinnedChars + recentTurnsChars + loreChars;
  // Rough Cyrillic token estimate (~2.6 chars per token)
  const estimatedTokens = Math.ceil(totalChars / 2.6);
  const softLimitTokens =
    campaign.modules.compressionLevel === 'hard'
      ? 1200
      : campaign.modules.compressionLevel === 'dense'
        ? 2200
        : campaign.modules.compressionLevel === 'gentle'
          ? 3600
          : 6000;
  const utilizationPct = Math.min(100, Math.round((estimatedTokens / softLimitTokens) * 100));

  return {
    pinnedChars,
    allMemoriesChars,
    recentTurnsChars,
    loreChars,
    totalChars,
    estimatedTokens,
    softLimitTokens,
    utilizationPct,
  };
}

export function rebuildWorldState(campaign: Campaign): {
  updated: Campaign;
  summary: string;
} {
  const now = new Date().toISOString();
  const validLocIds = new Set(campaign.locations.map((l) => l.id));
  const currentLocationId = validLocIds.has(campaign.currentLocationId)
    ? campaign.currentLocationId
    : campaign.locations[0]?.id ?? campaign.currentLocationId;
  const currentLoc = campaign.locations.find((l) => l.id === currentLocationId);

  let fixedChars = 0;
  const characters = campaign.characters.map((c) => {
    const locId = c.locationId && validLocIds.has(c.locationId)
      ? c.locationId
      : currentLocationId;
    if (locId !== c.locationId) fixedChars += 1;
    const inScene = c.alive ? (c.isPlayer ? true : locId === currentLocationId ? c.inScene : false) : false;
    return { ...c, locationId: locId, inScene };
  });

  let fixedFactions = 0;
  const factions = campaign.factions.map((fac, idx) => {
    const fallbackLoc = campaign.locations[idx % Math.max(1, campaign.locations.length)]?.id;
    const locId = fac.locationId && validLocIds.has(fac.locationId) ? fac.locationId : fallbackLoc;
    if (locId !== fac.locationId) fixedFactions += 1;
    const clampedInfluence = Math.min(Math.max(Math.round(fac.influence), 0), 100);
    const clampedAttitude = Math.min(Math.max(Math.round(fac.attitude), -100), 100);
    const locName = campaign.locations.find((l) => l.id === locId)?.name;
    return {
      ...fac,
      locationId: locId,
      influence: clampedInfluence,
      attitude: clampedAttitude,
      status: locName ? `Позиция: ${locName} · влияние ${clampedInfluence}%` : fac.status,
    };
  });

  const sessions = campaign.sessions.map((s, idx) =>
    idx === campaign.sessions.length - 1
      ? { ...s, turnTo: Math.max(s.turnFrom, campaign.turnCount) }
      : s,
  );

  const retiredCount = characters.filter((c) => !c.alive).length;
  const doneQuests = campaign.quests.filter((q) => q.status !== 'active').length;
  const severeThreats = characters.filter((c) => c.alive && c.wound === 'severe').length;
  const hostileFactions = factions.filter((f) => f.attitude < -20).length;
  const dueEvents = (campaign.calendarEvents ?? []).filter(
    (ev) => ev.status === 'scheduled' && ev.year <= campaign.calendar.year && ev.day <= campaign.calendar.day,
  ).length;
  const activeThreats = severeThreats + hostileFactions + dueEvents;
  const atmosphere = currentLoc?.atmosphere || campaign.sceneAtmosphere;

  return {
    updated: {
      ...campaign,
      updatedAt: now,
      currentLocationId,
      sceneAtmosphere: atmosphere,
      characters,
      factions,
      sessions,
    },
    summary: `Состояние пересобрано: локаций ${campaign.locations.length}, активных угроз ${activeThreats} (тяж. ранений: ${severeThreats}, вражд. фракций: ${hostileFactions}, наступивших событий: ${dueEvents}), персонажей обновлено ${fixedChars}, фракций привязано ${fixedFactions}, снятых с доски: ${retiredCount + doneQuests}.`,
  };
}

export interface BuilderDraft {
  name: string;
  title: string;
  race?: string;
  bio: string;
  personality: string;
  appearance: string;
  portraitUrl: string;
  avatarUrl?: string;
  worldParams: Record<string, string>;
  customWorldParams?: Record<string, CustomWorldParamEntry>;
  stats: Record<string, number>;
  skills: Record<string, number>;
  equipment: Partial<Record<EquipmentSlotKey, string>>;
  customEquipment?: Partial<Record<EquipmentSlotKey, EquipmentItem>>;
  customInventory?: EquipmentItem[];
  resources: Record<string, number>;
  customResources?: ResourceState[];
  selectedTechniqueIds: string[];
  customTechniques?: WorldTechniqueDef[];
  selectedQuestIds: string[];
  generateOpening: boolean;
  difficulty?: GameDifficulty;
  ironMan?: boolean;
  lifestyleEnabled?: boolean;
  familyTreeEnabled?: boolean;
  relayEnabled?: boolean;
  mercyEnabled?: boolean;
  mercyChance?: number;
  gachaSystem?: boolean;
  antiMetagame?: boolean;
  isVirgin?: boolean;
  partnersCount?: number;
  sexualHistoryNote?: string;
  sexualHistorySecret?: boolean;
  bodyMeasurements?: BodyMeasurements;
  bodySensitivity?: CharacterProfile['bodySensitivity'];
  relations?: CharacterProfile['relations'];
  originId?: string;
  combatStyleId?: string;
  weaknessId?: string;
  appearanceTags?: string[];
}

export function createCampaignFromBuilder(
  world: WorldSchema,
  draft: BuilderDraft,
): Campaign {
  const now = new Date().toISOString();
  const id = makeId('cmp');
  const eqMap: CharacterProfile['equipment'] = {};
  if (draft.customEquipment !== undefined) {
    (Object.keys(draft.customEquipment) as EquipmentSlotKey[]).forEach((slot) => {
      const customItem = draft.customEquipment?.[slot];
      if (customItem) eqMap[slot] = { ...customItem };
    });
  } else {
    (Object.keys(draft.equipment) as EquipmentSlotKey[]).forEach((slot) => {
      const itemId = draft.equipment[slot];
      const found = world.equipmentOptions[slot]?.find((i) => i.id === itemId);
      if (found) eqMap[slot] = { ...found };
    });
  }

  const allTechniquesPool = [...world.techniques, ...(draft.customTechniques ?? [])];
  const selectedTechniques = allTechniquesPool.filter((t) =>
    draft.selectedTechniqueIds.includes(t.id),
  );

  const heroResources: ResourceState[] =
    draft.customResources && draft.customResources.length > 0
      ? draft.customResources.map((r) => ({ ...r }))
      : world.resources.map((r) => ({
          key: r.key,
          name: r.name,
          unit: r.unit,
          min: r.min,
          max: r.max,
          value: draft.resources[r.key] ?? r.initial,
        }));

  const hero: CharacterProfile = {
    id: makeId('hero'),
    name: draft.name.trim() || 'Безымянный странник',
    title: draft.title.trim() || 'Путник',
    species: draft.race?.trim() || undefined,
    isPlayer: true,
    role: 'player',
    inParty: true,
    inScene: true,
    portraitUrl: draft.avatarUrl || draft.portraitUrl || '',
    avatarUrl: draft.avatarUrl || undefined,
    bio: draft.bio.trim() || 'История только начинается.',
    personality: draft.personality.trim() || 'Сдержанный и наблюдательный.',
    appearance: draft.appearance.trim() || 'Обычная дорожная одежда, внимательный взгляд.',
    wound: 'healthy',
    worldParams: draft.worldParams,
    customWorldParams:
      draft.customWorldParams && Object.keys(draft.customWorldParams).length > 0
        ? draft.customWorldParams
        : undefined,
    stats: draft.stats,
    skills: draft.skills,
    equipment: eqMap,
    inventory: draft.customInventory ? draft.customInventory.map((i) => ({ ...i })) : [],
    resources: heroResources,
    techniques: selectedTechniques,
    effects: (world.startingEffects ?? []).map((e) => ({ ...e })),
    isVirgin: sanitizeIsVirgin(draft.isVirgin),
    partnersCount: sanitizePartnersCount(draft.partnersCount),
    sexualHistoryNote: draft.sexualHistoryNote?.trim() || undefined,
    sexualHistorySecret: draft.sexualHistorySecret || undefined,
    bodyMeasurements: sanitizeBodyMeasurements(draft.bodyMeasurements),
    bodySensitivity: draft.bodySensitivity,
    relations: draft.relations,
    originId: draft.originId,
    combatStyleId: draft.combatStyleId,
    weaknessId: draft.weaknessId,
    appearanceTags: draft.appearanceTags,
    alive: true,
  };

  const quests = world.startingQuests
    .filter((q) => draft.selectedQuestIds.includes(q.id))
    .map((q) => ({
      id: q.id,
      title: q.title,
      description: q.hook,
      status: 'active' as const,
      progress: 'Начало пути.',
    }));

  const defaultLocations =
    world.startingLocations && world.startingLocations.length > 0
      ? world.startingLocations.map((loc) => ({
          ...loc,
          rooms: loc.rooms?.map((r) => ({ ...r })),
          storages: loc.storages?.map((s) => ({ ...s })),
          connections: [...loc.connections],
        }))
      : [
          {
            id: world.defaultLocation,
            name: 'Отправная точка',
            region: world.title,
            description: world.description,
            atmosphere: world.subtitle,
            x: 42,
            y: 52,
            discovered: true,
            connections: ['loc_outskirts'],
          },
          {
            id: 'loc_outskirts',
            name: 'Дальние рубежи',
            region: world.title,
            description: 'Неисследованная часть пути.',
            atmosphere: 'Пока неизвестно.',
            x: 72,
            y: 36,
            discovered: false,
            connections: [world.defaultLocation],
          },
        ];

  const startLocationId = defaultLocations.some((l) => l.id === world.defaultLocation)
    ? world.defaultLocation
    : defaultLocations[0]?.id ?? world.defaultLocation;

  const defaultFactions =
    world.startingFactions && world.startingFactions.length > 0
      ? world.startingFactions.map((f) => ({ ...f }))
      : [
          {
            id: 'fac_local',
            name: 'Местные жители',
            summary: 'Обыватели, ремесленники и держатели лавок.',
            attitude: 0,
            influence: 55,
            goal: 'Сохранить привычный порядок.',
            status: 'Наблюдают за приезжими.',
          },
        ];

  const dm = world.defaultModules;
  const customNote = [world.agentRules?.trim(), dm?.customPromptNote?.trim()]
    .filter(Boolean)
    .join('\n\n');

  const openingTurn: TurnEntry = {
    id: makeId('turn'),
    turnNumber: 1,
    mode: 'narrator',
    author: 'Рассказчик',
    sessionNumber: 1,
    timestamp: now,
    text: draft.generateOpening
      ? `${world.title} встречает ${hero.name} тишиной и переменчивым ветром. Ваше снаряжение проверено, в памяти — прежние причины идти вперёд, а впереди ждёт первая зацепка.${quests[0] ? `\n\n${quests[0].description}` : ''}`
      : `Кампания «${world.title}» создана. Опишите первое действие героя ${hero.name}, чтобы начать сцену.`,
    suggestions: [
      'Осматриваюсь вокруг и прикидываю ближайший ориентир.',
      'Проверяю снаряжение и намечаю первый шаг.',
      'Заговариваю с первым встречным, чтобы узнать свежие новости.',
    ],
  };

  return {
    id,
    worldId: world.id,
    title: `${world.title}: ${hero.name}`,
    subtitle: world.subtitle,
    backdropUrl: world.backdropUrl,
    createdAt: now,
    updatedAt: now,
    currentSession: 1,
    currentLocationId: startLocationId,
    calendar: {
      year: world.startingYear ?? 1,
      monthIndex: 0,
      day: world.startingDay ?? 1,
      hour: world.startingHour ?? 19,
      minute: world.startingMinute ?? 0,
      weather: world.startingWeather ?? 'Прохладный ветер, переменная облачность',
      seasonNote: world.calendarName,
    },
    calendarEvents: sanitizeCalendarEvents(
      world.calendarEvents ?? [],
      {
        year: world.startingYear ?? 1,
        monthIndex: 0,
        day: world.startingDay ?? 1,
        hour: world.startingHour ?? 19,
        minute: world.startingMinute ?? 0,
      },
      'world',
    ),
    sceneAtmosphere: world.tone ? `${world.description} (${world.tone})` : world.description,
    turnCount: 1,
    playTimeMinutes: 0,
    deathCount: 0,
    sessions: [
      {
        number: 1,
        title: 'Начало истории',
        summary: `${hero.name} начинает путь в мире «${world.title}».`,
        startedAt: now,
        turnFrom: 1,
        turnTo: 1,
      },
    ],
    characters: [{ ...hero, locationId: startLocationId }],
    quests,
    turns: [openingTurn],
    memories: [
      {
        id: makeId('mem'),
        title: 'Отправная точка',
        content: `${hero.name} (${hero.title}) вступает в мир «${world.title}». ${hero.bio}`,
        compression: dm?.compressionLevel ?? 'gentle',
        importance: 5,
        turnRange: 'Ход 1',
        tags: ['старт'],
        pinned: true,
        updatedAt: now,
      },
    ],
    factions: defaultFactions,
    offscreenEvents: [],
    locations: defaultLocations,
    lore: [
      {
        id: 'lore_start',
        title: world.calendarName,
        category: 'Устройство мира',
        content: world.description,
        known: true,
      },
    ],
    saves: [],
    gallery: [
      {
        id: makeId('gal'),
        title: world.title,
        caption: world.subtitle,
        url: world.backdropUrl,
        turnNumber: 1,
        kind: 'scene',
      },
      {
        id: makeId('gal'),
        title: hero.name,
        caption: hero.title,
        url: hero.portraitUrl,
        turnNumber: 1,
        kind: 'portrait',
      },
    ],
    gmChat: [
      {
        id: makeId('gm'),
        role: 'assistant',
        text: 'Кампания готова. Здесь можно задавать вопросы вне сцены и корректировать правила.',
        timestamp: now,
      },
    ],
    modules: {
      difficulty: draft.ironMan ? 'nightmare' : draft.difficulty ?? dm?.difficulty ?? 'medium',
      ironMan: Boolean(draft.ironMan),
      ironManLockedOut: false,
      lifestyleEnabled: draft.lifestyleEnabled ?? dm?.lifestyleEnabled ?? false,
      familyTreeEnabled: draft.familyTreeEnabled ?? dm?.familyTreeEnabled ?? false,
      relayEnabled: draft.relayEnabled ?? dm?.relayEnabled ?? true,
      mercyEnabled: draft.mercyEnabled ?? dm?.mercyEnabled ?? true,
      mercyChance: draft.mercyChance ?? dm?.mercyChance ?? 35,
      mercyUsedCount: 0,
      gachaSetupPending: Boolean(draft.gachaSystem ?? dm?.worldRuleToggles?.gachaSystem ?? false),
      compressionLevel: dm?.compressionLevel ?? 'gentle',
      worldRuleToggles: {
        antiMetagame: draft.antiMetagame ?? dm?.worldRuleToggles?.antiMetagame ?? true,
        gachaSystem: draft.gachaSystem ?? dm?.worldRuleToggles?.gachaSystem ?? false,
        hardcoreWounds: dm?.worldRuleToggles?.hardcoreWounds ?? false,
        slowTravel: dm?.worldRuleToggles?.slowTravel ?? true,
        scarceResources: dm?.worldRuleToggles?.scarceResources ?? false,
        dynamicFactions: dm?.worldRuleToggles?.dynamicFactions ?? true,
        dynamicReputation: dm?.worldRuleToggles?.dynamicReputation ?? true,
      },
      customPromptNote: customNote,
      adultContent: dm?.adultContent ? { ...dm.adultContent } : { enabled: false, frequency: 0 },
      loveAtFirstSight: dm?.loveAtFirstSight
        ? { ...dm.loveAtFirstSight }
        : {
            enabled: false,
            chance: 20,
            oppositeGenderOnly: true,
            cooldownTurns: 6,
            maxTriggers: 3,
            triggeredCount: 0,
            lastTriggeredTurn: -999,
          },
      worldRevolvesAroundYou: dm?.worldRevolvesAroundYou ?? false,
      realismSettings: sanitizeWorldRealism(dm?.realismSettings),
    },
  };
}

function buildFallbackNpcFromDescription(
  description: string,
  locationId: string,
): CharacterProfile {
  const clean = description.trim();
  const sentences = clean.split(/[.!?\n]+/).map((s) => s.trim()).filter(Boolean);
  const nameMatch = clean.match(/([А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+)?)/);
  const guessedName = nameMatch ? nameMatch[1] : 'Незнакомец';
  const title = sentences[0]
    ? sentences[0].slice(0, 56) + (sentences[0].length > 56 ? '…' : '')
    : 'Собран из описания';

  return {
    id: makeId('npc'),
    name: guessedName,
    title,
    isPlayer: false,
    inParty: false,
    inScene: false,
    portraitUrl: '',
    bio: clean,
    personality: sentences[1] ?? 'Сдержанный, хранит собственные мотивы.',
    appearance: sentences[0] ?? clean.slice(0, 140),
    wound: 'healthy',
    worldParams: {},
    stats: { strength: 4, agility: 4, mind: 5, will: 4, presence: 4 },
    skills: {},
    equipment: {},
    inventory: [],
    resources: [],
    techniques: [],
    effects: [],
    relationship: 'Нейтральный (0)',
    notes: 'Создан в фоне из текстового описания (локальная заглушка).',
    locationId,
    alive: true,
  };
}

export async function generateNpcFromDescription(
  campaign: Campaign,
  apiSettings: ApiSettings,
  description: string,
  targetLocationId: string,
  world?: WorldSchema,
): Promise<{ npc: CharacterProfile; usedMock: boolean }> {
  const trimmed = description.trim();
  if (trimmed && world) {
    const codexMatch = findCodexCharacterMatch(world, trimmed);
    if (codexMatch) {
      const existing = campaign.characters.find(
        (c) =>
          c.codexId === codexMatch.id ||
          c.name.toLowerCase() === codexMatch.name.toLowerCase(),
      );
      if (existing) {
        return {
          npc: syncCanonNpcOnEncounter(existing, codexMatch),
          usedMock: false,
        };
      }
      const created = instantiateCharacterFromCodex(codexMatch, campaign, world);
      return {
        npc: { ...created, locationId: targetLocationId || created.locationId },
        usedMock: false,
      };
    }
  }
  const canCall = hasUsableApiKey(apiSettings, 'game');

  if (canCall && trimmed) {
    const prompt: LlmMessage[] = [
      {
        role: 'system',
        content: [
          `Ты помогаешь заполнить карточку NPC для RPG-кампании «${campaign.title}».`,
          formatNpcGeneratorRealismPrompt(campaign),
          'Верни ТОЛЬКО JSON-объект без пояснений:',
          '{"name": "Имя Фамилия", "title": "Короткая роль", "bio": "1-2 предложения", "personality": "характер", "appearance": "внешность", "attractiveness": 50, "opennessStyle": 30, "physique": "телосложение", "relationship": "Нейтральный (0)", "notes": "заметка ведущему"}',
        ].join('\n'),
      },
      { role: 'user', content: `Описание NPC:\n${trimmed}` },
    ];

    const res = await sendWithFallback(apiSettings, prompt, 'game');
    if (!res.error && res.text) {
      const fenced = res.text.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const rawJson = fenced?.[1]?.trim() ?? res.text.slice(res.text.indexOf('{'), res.text.lastIndexOf('}') + 1);
      try {
        const parsed: unknown = JSON.parse(rawJson);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          const rec = parsed as Record<string, unknown>;
          const fallback = buildFallbackNpcFromDescription(trimmed, targetLocationId);
          return {
            usedMock: false,
            npc: buildFullNpcFromSchema(
              world,
              {
                ...fallback,
                name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : fallback.name,
                title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : fallback.title,
                bio: typeof rec.bio === 'string' && rec.bio.trim() ? rec.bio.trim() : fallback.bio,
                personality:
                  typeof rec.personality === 'string' && rec.personality.trim()
                    ? rec.personality.trim()
                    : fallback.personality,
                appearance:
                  typeof rec.appearance === 'string' && rec.appearance.trim()
                    ? rec.appearance.trim()
                    : fallback.appearance,
                attractiveness:
                  typeof rec.attractiveness === 'number' && Number.isFinite(rec.attractiveness)
                    ? Math.min(100, Math.max(0, Math.round(rec.attractiveness)))
                    : undefined,
                opennessStyle:
                  typeof rec.opennessStyle === 'number' && Number.isFinite(rec.opennessStyle)
                    ? Math.min(100, Math.max(0, Math.round(rec.opennessStyle)))
                    : undefined,
                physique:
                  typeof rec.physique === 'string' && rec.physique.trim()
                    ? rec.physique.trim()
                    : undefined,
                relationship:
                  typeof rec.relationship === 'string' && rec.relationship.trim()
                    ? rec.relationship.trim()
                    : fallback.relationship,
                notes:
                  typeof rec.notes === 'string' && rec.notes.trim()
                    ? rec.notes.trim()
                    : 'Сгенерирован моделью из текстового описания.',
              },
              { locationId: targetLocationId },
            ),
          };
        }
      } catch {
        // Malformed JSON falls back cleanly below
      }
    }
  }

  await sleep(750);
  return {
    npc: buildFullNpcFromSchema(
      world,
      buildFallbackNpcFromDescription(trimmed, targetLocationId),
      { locationId: targetLocationId },
    ),
    usedMock: true,
  };
}

/**
 * Fast session finalization: either builds a compressed summary (via compact LLM prompt or local digest)
 * or skips details completely, closing the current session and resetting scene/combat cooldowns.
 */
export async function runQuickSessionEnd(
  campaign: Campaign,
  apiSettings: ApiSettings,
  options?: { skipDetails?: boolean },
): Promise<{ updated: Campaign; summary: string; usedMock: boolean }> {
  const skipDetails = options?.skipDetails === true;
  const now = new Date().toISOString();
  const currentSessionNum = campaign.currentSession;
  const sessionTurns = campaign.turns.filter((t) => t.sessionNumber === currentSessionNum);
  let summary = '';
  let usedMock = true;

  if (skipDetails) {
    summary = `Сессия ${currentSessionNum} завершена в быстром режиме без детализации (ходов: ${sessionTurns.length}).`;
  } else {
    const canCall = hasUsableApiKey(apiSettings, 'gm');
    const digestInput = sessionTurns
      .slice(-8)
      .map((t) => `${t.author}: ${t.text.slice(0, 140)}`)
      .join('\n');

    if (canCall && digestInput) {
      const res = await sendWithFallback(
        apiSettings,
        [
          {
            role: 'system',
            content:
              'Сформулируй максимально сжатый итог игровой сессии на русском (2–3 коротких предложения, без воды и списков).',
          },
          { role: 'user', content: digestInput },
        ],
        'gm',
      );
      if (!res.error && res.text.trim()) {
        summary = res.text.trim().slice(0, 420);
        usedMock = false;
      }
    }

    if (!summary) {
      const lastTurn = sessionTurns[sessionTurns.length - 1];
      summary = lastTurn
        ? `Сессия ${currentSessionNum} завершена на ходе ${lastTurn.turnNumber}. Ключевая сцена: ${lastTurn.text.slice(0, 140)}${lastTurn.text.length > 140 ? '…' : ''}`
        : `Сессия ${currentSessionNum} завершена (ходов: ${sessionTurns.length}).`;
    }
  }

  const nextSessionNum = currentSessionNum + 1;
  const updatedSessions = campaign.sessions.map((s) =>
    s.number === currentSessionNum
      ? { ...s, summary, turnTo: Math.max(s.turnFrom, campaign.turnCount) }
      : s,
  );
  updatedSessions.push({
    number: nextSessionNum,
    title: `Сессия ${nextSessionNum}`,
    summary: 'Новая глава открыта.',
    startedAt: now,
    turnFrom: campaign.turnCount + 1,
    turnTo: campaign.turnCount + 1,
  });

  // Reset scene/combat cooldowns and combat-end instructions cleanly
  const resetCharacters = campaign.characters.map((c) => {
    const cooled = tickAbilityCooldowns(c, 'scene_end');
    return consumeInstructionsAfterEvent(cooled, 'combat_end').updated;
  });

  const updated: Campaign = {
    ...campaign,
    updatedAt: now,
    currentSession: nextSessionNum,
    sessions: updatedSessions,
    characters: resetCharacters,
    memories: [
      {
        id: makeId('mem_ses'),
        title: `Итоги сессии ${currentSessionNum}`,
        content: summary,
        compression: 'dense',
        importance: 4,
        turnRange: `Сессия ${currentSessionNum}`,
        tags: ['сессия'],
        pinned: true,
        updatedAt: now,
      },
      ...campaign.memories,
    ],
  };

  return { updated, summary, usedMock };
}

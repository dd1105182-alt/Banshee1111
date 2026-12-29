import { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Code2,
  Dices,
  FileSearch,
  Image as ImageIcon,
  Loader2,
  PanelRightOpen,
  RotateCcw,
  Send,
  SkipForward,
  Square,
  X,
} from 'lucide-react';
import type {
  ActionMode,
  ApiSettings,
  Campaign,
  CharacterProfile,
  CompressionLevel,
  DiceRollRecord,
  MediaAttachment,
  ReadingSettings,
  TurnEntry,
  TurnPipelineStageId,
  TurnStageStatus,
  TurnStageUpdate,
  WorldSchema,
  WoundStage,
} from '../types/index.ts';
import { rollDiceFormula } from '../services/dice.ts';
import {
  approvePendingBatch,
  rejectPendingBatch,
  rollbackLastGmMutation,
} from '../services/mutationEngine.ts';
import {
  applyRelayHeir,
  compressCampaignMemories,
  previewTurnPrompt,
  runGameTurnPipeline,
} from '../services/pipeline.ts';
import { getCharacterAvatar } from '../services/avatar.ts';
import {
  RESOURCE_RECOVERY_LABELS,
  getResourceColorMeta,
} from '../services/customItemReview.ts';
import { ArtGeneratorModal, type ArtMode } from './ArtGeneratorModal.tsx';
import { MediaAttachmentCard } from './MediaAttachmentCard.tsx';
import { SafeBackdrop, SafePortrait } from './shared/AvatarFallback.tsx';
import { ResourceGlyph } from './shared/CustomEntityHelpers.tsx';
import { NarrativeText, WOUND_LABELS } from './shared/NarrativeText.tsx';
import { getReadableQuestTitle } from '../services/wounds.ts';

interface GameTableViewProps {
  campaign: Campaign;
  world?: WorldSchema;
  apiSettings: ApiSettings;
  readingSettings: ReadingSettings;
  onUpdateCampaign: (next: Campaign) => void;
  onOpenGmChat: () => void;
  onOpenApiSettings?: () => void;
  onOpenCharacter?: (charId: string) => void;
  onNotice: (text: string) => void;
}

const WOUND_STAGES: WoundStage[] = ['healthy', 'scratch', 'wound', 'severe'];

function getColumnWidthClass(width: ReadingSettings['columnWidth']): string {
  if (width === 'narrow') return 'max-w-2xl';
  if (width === 'wide') return 'max-w-5xl';
  return 'max-w-3xl';
}

function getFontClass(font: ReadingSettings['font']): string {
  if (font === 'lora') return 'font-prose-lora';
  if (font === 'sans') return 'font-prose-sans';
  return 'font-prose-serif';
}

const PIPELINE_STAGES: { id: TurnPipelineStageId; label: string }[] = [
  { id: 'queued', label: '1. Ход поставлен в очередь' },
  { id: 'scene', label: '2. Определяем, кто в сцене' },
  { id: 'judge', label: '3. Судья проверяет действие' },
  { id: 'memory', label: '4. Дожидаемся памяти' },
  { id: 'writing', label: '5. Рассказчик пишет' },
  { id: 'consequences', label: '6. Применяем последствия' },
];

type StageStateMap = Record<TurnPipelineStageId, { status: TurnStageStatus; subtitle: string }>;

function createInitialStageStates(): StageStateMap {
  return {
    queued: { status: 'pending', subtitle: '' },
    scene: { status: 'pending', subtitle: '' },
    judge: { status: 'pending', subtitle: '' },
    memory: { status: 'pending', subtitle: '' },
    writing: { status: 'pending', subtitle: '' },
    consequences: { status: 'pending', subtitle: '' },
  };
}

function SkillCheckCard({ roll }: { roll: DiceRollRecord }) {
  if (roll.kind !== 'check') {
    return (
      <p className="text-xs font-mono-data text-accent pt-1">
        Кубик: {roll.formula} → [{roll.rolls.join(', ')}]
        {roll.modifier !== 0 && ` ${roll.modifier > 0 ? '+' : ''}${roll.modifier}`}
        {' = '}
        <strong className="text-primary">{roll.total}</strong>
        {roll.label ? ` · ${roll.label}` : ''}
      </p>
    );
  }

  const margin = roll.margin ?? 0;
  const statVal = roll.statValue ?? 0;
  const skillVal = roll.skillValue ?? 0;
  const statText = statVal >= 0 ? `+ ${statVal}` : `- ${Math.abs(statVal)}`;
  const skillText = `+ ${skillVal}`;

  return (
    <div className="p-3 rounded-lg bg-surface border border-hairline text-xs space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-secondary font-medium">{roll.label ?? 'Проверка d100'}</span>
        <span
          className={`font-mono-data font-semibold tracking-wide ${
            roll.success ? 'text-ok' : 'text-danger'
          }`}
        >
          {roll.success ? 'УСПЕХ' : 'провал'}
        </span>
      </div>
      <div className="font-mono-data text-primary break-words">
        {roll.baseRoll ?? roll.rolls[0] ?? 0} {statText} ({roll.statName ?? 'атрибут'}) {skillText} (
        {roll.skillName ?? 'навык'}) = <strong>{roll.total}</strong>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-data text-muted">
        <span>Сложность: {roll.difficulty ?? 55}</span>
        <span>Шанс: {roll.chancePct ?? 50}%</span>
        <span>Маржа: {margin >= 0 ? `+${margin}` : margin}</span>
      </div>
      {roll.woundPenaltyIgnored && roll.woundPenaltyIgnored !== 'none' && (
        <p className="text-[11px] text-ok">
          Штраф от ран игнорирован {roll.woundPenaltyIgnored === 'full' ? 'полностью' : 'частично'}
          {roll.woundPenaltySource ? ` (${roll.woundPenaltySource})` : ''}
          {typeof roll.woundPenaltyRaw === 'number' && typeof roll.woundPenaltyApplied === 'number'
            ? `: ${roll.woundPenaltyRaw} → ${roll.woundPenaltyApplied}`
            : ''}
        </p>
      )}
    </div>
  );
}

export function GameTableView({
  campaign,
  world,
  apiSettings,
  readingSettings,
  onUpdateCampaign,
  onOpenGmChat,
  onOpenApiSettings,
  onOpenCharacter,
  onNotice,
}: GameTableViewProps) {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ActionMode>('action');
  const [isSending, setIsSending] = useState(false);
  const [activeStageId, setActiveStageId] = useState<TurnPipelineStageId | null>(null);
  const [stageStates, setStageStates] = useState<StageStateMap>(createInitialStageStates);
  const [liveCheckRoll, setLiveCheckRoll] = useState<DiceRollRecord | null>(null);
  const [rollingNumber, setRollingNumber] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [diceOpen, setDiceOpen] = useState(false);
  const [diceFormula, setDiceFormula] = useState('1d20');
  const [pendingRoll, setPendingRoll] = useState<DiceRollRecord | null>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [autoFilledSuggestion, setAutoFilledSuggestion] = useState<string | null>(null);
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
  const [rawOpenId, setRawOpenId] = useState<string | null>(null);
  const [traceOpenId, setTraceOpenId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [inspectedChar, setInspectedChar] = useState<CharacterProfile | null>(null);
  const [drawerTab, setDrawerTab] = useState<'hero' | 'memory'>('hero');
  const [relayModalOpen, setRelayModalOpen] = useState(false);
  const [heirMode, setHeirMode] = useState<'existing' | 'new'>('existing');
  const [selectedHeirId, setSelectedHeirId] = useState('');
  const [newHeirName, setNewHeirName] = useState('');
  const [newHeirTitle, setNewHeirTitle] = useState('');
  const [newHeirBio, setNewHeirBio] = useState('');
  const [artModal, setArtModal] = useState<{
    mode: ArtMode;
    turnId?: string;
    targetId?: string;
    prompt?: string;
    negativePrompt?: string;
  } | null>(null);
  const [dryRunOpen, setDryRunOpen] = useState(false);
  const [dryRunHideSecret, setDryRunHideSecret] = useState(true);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hero = campaign.characters.find((c) => c.isPlayer) ?? campaign.characters[0];
  const currentLocation = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const lastNarratorTurn = [...campaign.turns].reverse().find((t) => t.mode === 'narrator');
  const activeProfile = apiSettings.profiles.find((p) => p.id === apiSettings.activeProfileId);
  const activeModelLabel =
    activeProfile && (activeProfile.apiKey.trim().length > 0 || activeProfile.preset === 'custom')
      ? activeProfile.modelId || activeProfile.name
      : 'Локальная заглушка';
  const totalPages = Math.max(1, Math.ceil(campaign.turns.length / 6));
  const isShowingSuggestions =
    input.trim().length === 0 || (autoFilledSuggestion !== null && input === autoFilledSuggestion);
  const suggestions =
    readingSettings.suggestReplies && isShowingSuggestions
      ? lastNarratorTurn?.suggestions ?? []
      : [];

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [campaign.turns.length, activeStageId, liveCheckRoll?.id]);

  // Smooth rolling number animation while Judge is evaluating d100
  useEffect(() => {
    const isRolling = isSending && activeStageId === 'judge' && stageStates.judge.status === 'active';
    if (!isRolling) {
      setRollingNumber(null);
      return;
    }
    setRollingNumber(Math.floor(Math.random() * 100) + 1);
    const interval = window.setInterval(() => {
      setRollingNumber(Math.floor(Math.random() * 100) + 1);
    }, 55);
    return () => window.clearInterval(interval);
  }, [isSending, activeStageId, stageStates.judge.status]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleStopGeneration = () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
  };

  const handleRoll = (formula: string) => {
    const rolled = rollDiceFormula(formula, `Бросок ${formula}`);
    if (!rolled) {
      onNotice('Формула кубика не распознана. Используйте вид 1d20 или 2d6+3.');
      return;
    }
    setPendingRoll(rolled);
    onNotice(`Выпало ${rolled.total} (${rolled.formula}: ${rolled.rolls.join(', ')})`);
  };

  const handleStageUpdate = (update: TurnStageUpdate) => {
    setActiveStageId(update.stage);
    setStageStates((prev) => ({
      ...prev,
      [update.stage]: {
        status: update.status,
        subtitle: update.subtitle ?? prev[update.stage].subtitle,
      },
    }));
    if (update.roll) {
      setLiveCheckRoll(update.roll);
    }
  };

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed || isSending) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setErrorBanner('');
    setIsSending(true);
    setStageStates(createInitialStageStates());
    setLiveCheckRoll(null);
    setActiveStageId('queued');

    try {
      const result = await runGameTurnPipeline(
        campaign,
        apiSettings,
        readingSettings,
        trimmed,
        mode,
        pendingRoll ?? undefined,
        handleStageUpdate,
        controller.signal,
        world,
      );
      onUpdateCampaign(result.updatedCampaign);
      setInput('');
      setPendingRoll(null);
      setSuggestionIndex(0);
      setAutoFilledSuggestion(null);
      if (result.warning) {
        onNotice(result.warning);
      }
      if (result.heroDied) {
        setRelayModalOpen(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStageStates((prev) => {
          const next = { ...prev };
          for (const st of PIPELINE_STAGES) {
            if (next[st.id].status === 'active') {
              next[st.id] = { status: 'cancelled', subtitle: 'Остановлено пользователем' };
            }
          }
          return next;
        });
        onNotice('Ход остановлен. Текст действия сохранён в поле ввода.');
      } else {
        setErrorBanner(err instanceof Error ? err.message : 'Ошибка выполнения хода.');
      }
    } finally {
      abortRef.current = null;
      setIsSending(false);
      setActiveStageId(null);
      setRollingNumber(null);
    }
  };

  const handleRollback = (turn: TurnEntry) => {
    const idx = campaign.turns.findIndex((t) => t.id === turn.id);
    if (idx <= 0) {
      onNotice('Нельзя откатить самый первый ход кампании.');
      return;
    }
    const kept = campaign.turns.slice(0, idx);
    const snap = turn.snapshotBefore;
    const nextChars = snap
      ? campaign.characters.map((c) => {
          const isTargetHero = snap.heroId ? c.id === snap.heroId : c.isPlayer;
          if (isTargetHero) {
            return {
              ...c,
              isPlayer: true,
              inParty: true,
              inScene: true,
              wound: snap.wound,
              resources: snap.resources,
              effects: snap.effects,
              alive: snap.alive ?? true,
            };
          }
          if (snap.heroId && c.isPlayer && c.id !== snap.heroId) {
            return { ...c, isPlayer: false };
          }
          return c;
        })
      : campaign.characters;

    const lastNum = kept[kept.length - 1]?.turnNumber ?? 1;
    onUpdateCampaign({
      ...campaign,
      turns: kept,
      turnCount: lastNum,
      deathCount: snap?.deathCount ?? campaign.deathCount,
      characters: nextChars,
      currentLocationId: snap?.locationId ?? campaign.currentLocationId,
      calendar: snap
        ? { ...campaign.calendar, day: snap.calendarDay, hour: snap.calendarHour }
        : campaign.calendar,
      quests: snap?.quests ?? campaign.quests,
      memories: snap?.memories ?? campaign.memories,
      offscreenEvents: snap?.offscreenEvents ?? campaign.offscreenEvents,
    });
    setRelayModalOpen(false);
    onNotice(`Выполнен откат к ходу ${lastNum} (сохранены ресурсы, память и события).`);
  };

  const handleRollbackLastTurn = () => {
    if (campaign.turns.length <= 1) {
      onNotice('Нечего откатывать — это первый ход.');
      return;
    }
    // Roll back the latest narrator turn together with its preceding player turn if paired
    const lastTurn = campaign.turns[campaign.turns.length - 1];
    const prevTurn = campaign.turns[campaign.turns.length - 2];
    const target =
      (lastTurn.mode === 'narrator' || lastTurn.mode === 'system') &&
      prevTurn &&
      (prevTurn.mode === 'action' || prevTurn.mode === 'private' || prevTurn.mode === 'ooc') &&
      campaign.turns.length > 2
        ? prevTurn
        : lastTurn;
    handleRollback(target);
  };

  const handleCompressQuick = () => {
    const level = campaign.modules.compressionLevel;
    onUpdateCampaign({
      ...campaign,
      memories: compressCampaignMemories(campaign.memories, level),
    });
    onNotice('Память сжата по текущему уровню.');
  };

  const handleTestMercyOrDeath = () => {
    if (!hero || !hero.alive) {
      setRelayModalOpen(true);
      return;
    }
    if (campaign.modules.mercyEnabled) {
      const roll = Math.floor(Math.random() * 100) + 1;
      if (roll <= campaign.modules.mercyChance) {
        onUpdateCampaign({
          ...campaign,
          characters: campaign.characters.map((c) =>
            c.id === hero.id ? { ...c, wound: 'severe' } : c,
          ),
        });
        onNotice(`Пощада сработала (${roll} ≤ ${campaign.modules.mercyChance}%) — герой выжил на пределе.`);
        return;
      }
      onNotice(`Пощада не сработала (${roll} > ${campaign.modules.mercyChance}%).`);
    }
    const snapBefore = {
      wound: hero.wound,
      resources: hero.resources.map((r) => ({ ...r })),
      effects: hero.effects.map((e) => ({ ...e })),
      locationId: campaign.currentLocationId,
      calendarDay: campaign.calendar.day,
      calendarHour: campaign.calendar.hour,
      quests: campaign.quests.map((q) => ({ ...q })),
      alive: hero.alive,
      heroId: hero.id,
      memories: campaign.memories.map((m) => ({ ...m })),
      offscreenEvents: campaign.offscreenEvents.map((e) => ({ ...e })),
      deathCount: campaign.deathCount,
    };
    const nextNum = campaign.turnCount + 1;
    const deathTurn: TurnEntry = {
      id: `turn_mercy_${Date.now()}`,
      turnNumber: nextNum,
      mode: 'system',
      author: 'Проверка Пощады',
      text: `${hero.name} не выдерживает смертельный удар. Выберите наследника по модулю «Эстафета» или откатите этот ход.`,
      timestamp: new Date().toISOString(),
      sessionNumber: campaign.currentSession,
      heroDied: true,
      snapshotBefore: snapBefore,
    };
    onUpdateCampaign({
      ...campaign,
      turnCount: nextNum,
      deathCount: campaign.deathCount + 1,
      turns: [...campaign.turns, deathTurn],
      characters: campaign.characters.map((c) =>
        c.id === hero.id ? { ...c, alive: false, wound: 'severe' } : c,
      ),
    });
    setRelayModalOpen(true);
  };

  const handleConfirmRelay = () => {
    const livingNpcs = campaign.characters.filter((c) => !c.isPlayer && c.alive);
    if (heirMode === 'existing') {
      const targetId = selectedHeirId || livingNpcs[0]?.id;
      if (!targetId) {
        onNotice('Нет подходящего NPC — создайте нового наследника.');
        return;
      }
      onUpdateCampaign(applyRelayHeir(campaign, { kind: 'existing', characterId: targetId }));
    } else {
      onUpdateCampaign(
        applyRelayHeir(campaign, {
          kind: 'new',
          name: newHeirName,
          title: newHeirTitle,
          bio: newHeirBio,
        }),
      );
      setNewHeirName('');
      setNewHeirTitle('');
      setNewHeirBio('');
    }
    setRelayModalOpen(false);
    onNotice('Эстафета передана наследнику — кампания продолжается.');
  };

  const handleAdjustHeroWound = (wound: WoundStage) => {
    if (!hero) return;
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) => (c.id === hero.id ? { ...c, wound } : c)),
    });
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && suggestions.length > 0 && isShowingSuggestions) {
      e.preventDefault();
      const nextIdx =
        autoFilledSuggestion === null
          ? suggestionIndex % suggestions.length
          : (suggestionIndex + 1) % suggestions.length;
      const chosen = suggestions[nextIdx];
      setInput(chosen);
      setSuggestionIndex(nextIdx);
      setAutoFilledSuggestion(chosen);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const activeStageMeta = activeStageId
    ? PIPELINE_STAGES.find((s) => s.id === activeStageId)
    : undefined;
  const activeStageLabel = activeStageMeta?.label ?? 'Ход идёт';

  return (
    <div className="relative h-full flex flex-col overflow-hidden">
      {/* Optional Atmospheric Backdrop */}
      {readingSettings.showBackdrops && campaign.backdropUrl && (
        <div className="pointer-events-none fixed inset-0 z-0 opacity-[0.16]">
          <SafeBackdrop src={campaign.backdropUrl} alt={campaign.title} className="w-full h-full object-cover" />
          <div className="absolute inset-0" style={{ backgroundColor: 'var(--scrim-bg)' }} />
        </div>
      )}

      {/* Scene Subheader Strip */}
      <div className="relative z-10 border-b border-hairline bg-canvas/85 backdrop-blur-sm px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <p className="text-xs text-muted truncate">
            {currentLocation?.name ?? 'Текущая сцена'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            День {campaign.calendar.day}, {String(campaign.calendar.hour).padStart(2, '0')}:00
            <span className="mx-1.5 hidden sm:inline" aria-hidden="true">·</span>
            <span className="hidden sm:inline">{campaign.calendar.weather}</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {campaign.turns.length > 1 && (
            <button
              type="button"
              onClick={handleRollbackLastTurn}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs text-secondary hover:text-danger hover:bg-danger-soft rounded-lg transition-colors whitespace-nowrap shrink-0"
              title="Откатить последний ход по сохранённому снимку"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Откатить последний ход</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenGmChat}
            className="px-2.5 sm:px-3 py-1.5 text-xs text-secondary hover:text-primary hover:bg-surface rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Чат с Ведущим
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 pl-1.5 pr-3 py-1 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors whitespace-nowrap shrink-0"
          >
            {hero ? (
              <SafePortrait
                src={getCharacterAvatar(hero)}
                alt={hero.name}
                name={hero.name}
                className="w-5 h-5 rounded-md"
              />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5 ml-1.5" />
            )}
            Герой
          </button>
        </div>
      </div>

      {/* Main Scrollable Narrative Feed */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:pb-8">
        <div className={`${getColumnWidthClass(readingSettings.columnWidth)} mx-auto space-y-8`}>
          {campaign.turns.map((turn) => {
            const isNarrator = turn.mode === 'narrator';
            const isSystem = turn.mode === 'system';
            return (
              <article
                key={turn.id}
                className={`space-y-3 ${
                  isNarrator
                    ? ''
                    : isSystem
                      ? 'p-4 rounded-xl bg-surface border border-hairline'
                      : 'p-4 sm:p-5 rounded-xl bg-elevated border border-hairline'
                }`}
              >
                <header className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {readingSettings.showPortraits && turn.mode === 'action' && hero && (
                      <SafePortrait
                        src={getCharacterAvatar(hero)}
                        alt={hero.name}
                        name={hero.name}
                        className="w-7 h-7"
                      />
                    )}
                    <p className="text-xs text-muted truncate">
                      <span className={isNarrator ? 'font-medium text-accent' : 'font-medium text-primary'}>
                        {turn.author}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono-data">Ход {turn.turnNumber}</span>
                      {turn.mode === 'private' && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="text-warn">приватно</span>
                        </>
                      )}
                      {turn.mode === 'ooc' && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>вне сцены</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {turn.pipelineTrace && (
                      <button
                        type="button"
                        onClick={() => setTraceOpenId((id) => (id === turn.id ? null : turn.id))}
                        className="p-1.5 rounded-md text-muted hover:text-primary hover:bg-surface transition-colors text-[11px] inline-flex items-center gap-1"
                        title="Этапы конвейера"
                      >
                        {traceOpenId === turn.id ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">Конвейер</span>
                      </button>
                    )}
                    {turn.rawResponse && (
                      <button
                        type="button"
                        onClick={() => setRawOpenId((id) => (id === turn.id ? null : turn.id))}
                        className={`px-2 py-1 rounded-md text-[11px] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                          turn.parseWarning
                            ? 'bg-warn-soft text-warn font-medium'
                            : 'text-muted hover:text-primary hover:bg-surface'
                        }`}
                        title="Показать сырой ответ модели"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Показать сырой ответ</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setArtModal({ mode: 'scene', turnId: turn.id })}
                      className="p-1.5 rounded-md text-muted hover:text-accent hover:bg-surface transition-colors"
                      title="Сгенерировать арт для этого сообщения"
                      aria-label="Сгенерировать арт для этого сообщения"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                    </button>
                    {turn.turnNumber > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRollback(turn)}
                        className="p-1.5 rounded-md text-muted hover:text-danger hover:bg-danger-soft transition-colors"
                        title="Откатить к этому ходу"
                        aria-label="Откатить к этому ходу"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </header>

                <div
                  className={isNarrator ? getFontClass(readingSettings.font) : 'font-prose-sans'}
                  style={{ fontSize: `${readingSettings.fontSize}px` }}
                >
                  <NarrativeText
                    text={turn.text}
                    characters={campaign.characters}
                    highlightNames={readingSettings.highlightNames}
                    showPortraits={readingSettings.showPortraits}
                    onInspectCharacter={setInspectedChar}
                  />
                </div>

                {(turn.parseWarning || (turn.appliedDeltas && turn.appliedDeltas.length > 0)) && (
                  <p className="text-[11px] text-muted leading-relaxed">
                    {turn.appliedDeltas && turn.appliedDeltas.length > 0 && (
                      <span className="mr-2">
                        Применено: {turn.appliedDeltas.join(' · ')}
                      </span>
                    )}
                    {turn.parseWarning && (
                      <span className="text-warn">{turn.parseWarning}</span>
                    )}
                  </p>
                )}

                {turn.diceRoll && <SkillCheckCard roll={turn.diceRoll} />}

                {turn.attachments && turn.attachments.length > 0 && (
                  <div className="space-y-2">
                    {turn.attachments.map((att) => (
                      <MediaAttachmentCard
                        key={att.id}
                        attachment={att}
                        onRegenerate={(a) =>
                          setArtModal({
                            mode: a.kind,
                            turnId: turn.id,
                            targetId: a.targetId,
                            prompt: a.prompt,
                            negativePrompt: a.negativePrompt,
                          })
                        }
                        onEditPrompt={(a) =>
                          setArtModal({
                            mode: a.kind,
                            turnId: turn.id,
                            targetId: a.targetId,
                            prompt: a.prompt,
                            negativePrompt: a.negativePrompt,
                          })
                        }
                        onSetAvatar={(a, dataUrl) => {
                          if (!a.targetId) return;
                          onUpdateCampaign({
                            ...campaign,
                            characters: campaign.characters.map((ch) =>
                              ch.id === a.targetId
                                ? { ...ch, avatarUrl: dataUrl, portraitUrl: dataUrl }
                                : ch,
                            ),
                            updatedAt: new Date().toISOString(),
                          });
                          onNotice(`Аватар «${a.targetName || 'персонажа'}» обновлён.`);
                        }}
                      />
                    ))}
                  </div>
                )}

                {((turn.appearedCharacters && turn.appearedCharacters.length > 0) ||
                  (turn.inventoryChanges && turn.inventoryChanges.length > 0)) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {turn.appearedCharacters && turn.appearedCharacters.length > 0 && (
                      <div className="p-3 rounded-lg bg-surface border border-hairline space-y-2">
                        <p className="text-[11px] font-medium text-muted">В сцене появились</p>
                        <div className="flex flex-wrap gap-1.5">
                          {turn.appearedCharacters.map((entry) => {
                            const char = campaign.characters.find((c) => c.id === entry.id);
                            return (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => {
                                  if (onOpenCharacter) {
                                    onOpenCharacter(entry.id);
                                  } else if (char) {
                                    setInspectedChar(char);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 text-xs rounded-md bg-elevated border border-hairline hover:border-[var(--accent)] text-primary transition-colors"
                              >
                                <SafePortrait
                                  src={getCharacterAvatar(char)}
                                  alt={entry.name}
                                  name={entry.name}
                                  className="w-5 h-5 rounded-sm"
                                />
                                <span className="font-medium">{entry.name}</span>
                                {entry.tag && (
                                  <span className="text-[10px] text-accent">{entry.tag}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {turn.inventoryChanges && turn.inventoryChanges.length > 0 && (
                      <div className="p-3 rounded-lg bg-surface border border-hairline space-y-2">
                        <p className="text-[11px] font-medium text-muted">Инвентарь</p>
                        <div className="flex flex-wrap gap-1.5">
                          {turn.inventoryChanges.map((item, idx) => {
                            const isAdded = item.action === 'added';
                            const qty = item.quantity ?? 1;
                            return (
                              <span
                                key={`${item.name}_${idx}`}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono-data rounded-md border ${
                                  isAdded
                                    ? 'bg-ok-soft border-hairline text-ok'
                                    : 'bg-danger-soft border-hairline text-danger'
                                }`}
                              >
                                <span>{isAdded ? `+${qty}` : `−${qty}`}</span>
                                <span className="font-sans">{item.name}</span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {turn.aoeResults && turn.aoeResults.length > 0 && (
                  <div className="p-3 rounded-lg bg-surface border border-hairline space-y-2 text-xs">
                    <p className="text-[11px] font-medium text-muted">AOE-атака: результаты по целям</p>
                    <div className="flex flex-wrap gap-2">
                      {turn.aoeResults.map((res) => (
                        <span
                          key={res.targetId}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border ${
                            res.abortedDeath
                              ? 'bg-danger-soft border-hairline text-danger'
                              : 'bg-elevated border-hairline text-primary'
                          }`}
                        >
                          <strong className="font-medium">{res.targetName}:</strong>
                          <span>
                            {WOUND_LABELS[res.finalStage]}
                            {res.modifierNote ? ` (${res.modifierNote})` : ''}
                            {res.abortedDeath ? ' · погиб' : ''}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {turn.abortedActions && turn.abortedActions.length > 0 && (
                  <div className="p-3 rounded-lg bg-danger-soft border border-hairline text-xs text-danger space-y-1">
                    <p className="font-medium">Прервано из-за гибели на этом ходу</p>
                    {turn.abortedActions.map((msg, i) => (
                      <p key={i} className="text-[11px]">
                        {msg}
                      </p>
                    ))}
                  </div>
                )}

                {traceOpenId === turn.id && turn.pipelineTrace && (
                  <div className="p-3.5 rounded-lg bg-surface border border-hairline space-y-2">
                    <p className="text-xs font-medium text-primary">Этапы конвейера хода</p>
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {turn.pipelineTrace.map((stepItem) => (
                        <div key={stepItem.id} className="py-1.5 flex items-baseline justify-between gap-4 text-xs">
                          <span className="text-primary">
                            {stepItem.label}
                            <span className="text-muted ml-2">{stepItem.detail}</span>
                          </span>
                          <span className="font-mono-data text-muted shrink-0">{stepItem.durationMs} мс</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {rawOpenId === turn.id && turn.rawResponse && (
                  <div className="p-3.5 rounded-lg bg-surface border border-hairline space-y-2">
                    <p className="text-xs font-medium text-primary">Сырой ответ модели</p>
                    <pre className="text-xs font-mono-data text-secondary overflow-x-auto whitespace-pre-wrap break-words max-h-60">
                      {turn.rawResponse}
                    </pre>
                  </div>
                )}
              </article>
            );
          })}

          {/* 6-Stage "Ход идёт" Card with Stop (AbortController) & Live d100 Roll */}
          {isSending && (
            <div className="p-5 rounded-xl bg-surface border border-hairline space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm font-medium text-primary min-w-0">
                  <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                  <span className="truncate">Ход идёт · {activeStageLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-danger-soft hover:text-danger text-secondary transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Остановить
                </button>
              </div>

              <div className="space-y-2">
                {PIPELINE_STAGES.map((st) => {
                  const info = stageStates[st.id];
                  return (
                    <div key={st.id} className="flex items-start gap-2.5 text-xs">
                      <span className="mt-0.5 shrink-0">
                        {info.status === 'done' ? (
                          <Check className="w-3.5 h-3.5 text-ok" />
                        ) : info.status === 'active' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                        ) : info.status === 'skipped' ? (
                          <SkipForward className="w-3.5 h-3.5 text-muted" />
                        ) : info.status === 'cancelled' ? (
                          <Ban className="w-3.5 h-3.5 text-danger" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-muted/60" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={
                            info.status === 'active'
                              ? 'text-primary font-medium'
                              : info.status === 'done'
                                ? 'text-primary'
                                : 'text-muted'
                          }
                        >
                          {st.label}
                        </p>
                        {info.subtitle && (
                          <p className="text-[11px] text-secondary leading-snug mt-0.5">
                            {info.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {rollingNumber !== null && (
                <div className="p-3 rounded-lg bg-elevated border border-[var(--accent)] flex items-center justify-between gap-3 text-xs">
                  <span className="text-secondary">Бросок d100 · проверка действия…</span>
                  <span className="font-mono-data text-lg font-semibold text-accent tabular-nums">
                    {rollingNumber}
                  </span>
                </div>
              )}

              {rollingNumber === null && liveCheckRoll && (
                <SkillCheckCard roll={liveCheckRoll} />
              )}
            </div>
          )}

          {errorBanner && (
            <div className="p-4 rounded-xl bg-danger-soft text-danger text-sm flex items-start justify-between gap-3">
              <span>{errorBanner}</span>
              <button type="button" onClick={() => setErrorBanner('')} aria-label="Скрыть ошибку">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div ref={feedEndRef} />
        </div>
      </div>

      {/* Composer Dock */}
      <div className="relative z-10 border-t border-hairline bg-canvas/95 backdrop-blur-sm px-3 sm:px-6 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pt-3 sm:pb-3 shrink-0">
        <div className={`${getColumnWidthClass(readingSettings.columnWidth)} mx-auto space-y-2`}>
          {/* Pending GM Mutations & Quick Rollback */}
          {((campaign.gmPendingBatches?.length ?? 0) > 0 || campaign.gmLastSnapshot) && (
            <div className={(campaign.gmPendingBatches?.length ?? 0) > 0 ? 'space-y-1.5' : ''}>
              {(campaign.gmPendingBatches ?? []).map((batch) => (
                <div
                  key={batch.id}
                  className="p-3 rounded-lg bg-surface border border-[var(--accent)] text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-primary">
                      Правки Ведущего ожидают подтверждения ({batch.operations.length}) · {batch.reason}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateCampaign(approvePendingBatch(campaign, batch.id));
                          onNotice(`Применено правок Ведущего: ${batch.operations.length}.`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent font-medium"
                      >
                        <Check className="w-3 h-3" />
                        Применить
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateCampaign(rejectPendingBatch(campaign, batch.id));
                          onNotice('Пакет правок Ведущего отклонён.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
                      >
                        <X className="w-3 h-3" />
                        Отклонить
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] text-secondary space-y-0.5">
                    {batch.operations.slice(0, 4).map((op) => (
                      <p key={op.id} className="truncate">
                        <span className="font-mono-data text-accent">{op.type}</span> · {op.target}: {op.summary}
                      </p>
                    ))}
                    {batch.operations.length > 4 && (
                      <p className="text-muted">…и ещё {batch.operations.length - 4}</p>
                    )}
                  </div>
                </div>
              ))}
              {campaign.gmLastSnapshot && (
                <div className="flex flex-nowrap items-center justify-between gap-2 min-w-0 leading-tight text-[11px] text-muted">
                  <span className="truncate min-w-0">
                    Последний пакет правок: {campaign.gmLastSnapshot.summary}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const res = rollbackLastGmMutation(campaign);
                      if (res.ok) onUpdateCampaign(res.updated);
                      onNotice(res.message);
                    }}
                    className="inline-flex items-center gap-1 text-secondary hover:text-primary whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span>
                      Откатить<span className="hidden sm:inline"> правки последнего хода</span>
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3 Hero-Voice Reply Suggestions (collapsible, compact on mobile) */}
          {suggestions.length > 0 && !isSending && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setSuggestionsExpanded((prev) => !prev)}
                aria-expanded={suggestionsExpanded}
                className="w-full flex items-center justify-between gap-2 text-[11px] text-muted hover:text-primary transition-colors py-0.5"
              >
                <span className="inline-flex items-center gap-1 truncate">
                  {suggestionsExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    Варианты хода голосом героя ({suggestions.length})
                    <span className="hidden sm:inline"> · Tab — перебор</span>
                  </span>
                </span>
                <span className="text-secondary shrink-0">
                  {suggestionsExpanded ? 'Свернуть' : 'Показать'}
                </span>
              </button>
              {suggestionsExpanded && (
                <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-3 gap-1.5 pr-0.5">
                  {suggestions.map((text, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setInput(text);
                        setSuggestionIndex(idx);
                        setAutoFilledSuggestion(null);
                      }}
                      className={`text-left px-2.5 py-1.5 text-xs rounded-lg border transition-colors leading-snug line-clamp-2 ${
                        idx === suggestionIndex
                          ? 'border-[var(--accent)] bg-accent-soft text-primary'
                          : 'border-hairline bg-surface text-secondary hover:text-primary hover:bg-theme-hover'
                      }`}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Attached Manual Dice Roll Chip */}
          {pendingRoll && (
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setPendingRoll(null)}
                className="text-xs font-mono-data text-accent hover:underline"
              >
                Прикреплён бросок {pendingRoll.formula}: {pendingRoll.total} ×
              </button>
            </div>
          )}

          {/* Dice Roller Bar */}
          {diceOpen && (
            <div className="p-3 rounded-xl bg-surface border border-hairline flex flex-wrap items-center gap-2">
              {['1d6', '1d10', '1d20', '2d6+1', '1d100'].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => handleRoll(f)}
                  className="px-3 py-1.5 text-xs font-mono-data rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                >
                  {f}
                </button>
              ))}
              <div className="flex items-center gap-1.5 ml-auto">
                <input
                  type="text"
                  value={diceFormula}
                  onChange={(e) => setDiceFormula(e.target.value)}
                  className="w-24 px-2.5 py-1.5 text-xs font-mono-data rounded-lg bg-elevated border border-hairline text-primary"
                  placeholder="1d20+2"
                />
                <button
                  type="button"
                  onClick={() => handleRoll(diceFormula)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-accent"
                >
                  Бросить
                </button>
              </div>
            </div>
          )}

          {/* Input Box */}
          <div className="rounded-xl border border-hairline bg-surface p-2.5 space-y-2 focus-within:border-[var(--accent)] transition-colors">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => {
                const nextValue = e.target.value;
                setInput(nextValue);
                if (autoFilledSuggestion !== null && nextValue !== autoFilledSuggestion) {
                  setAutoFilledSuggestion(null);
                }
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={
                mode === 'ooc'
                  ? 'Заметка вне сцены (OOC) для Ведущего…'
                  : mode === 'private'
                    ? 'Тайное действие, скрытое от остальных персонажей…'
                    : 'Опишите действие или реплику героя… (Ctrl+Enter — отправить)'
              }
              className="w-full resize-none bg-transparent text-sm text-primary placeholder:text-muted focus:outline-none px-1.5"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'action', label: 'Действие' },
                    { id: 'private', label: 'Приватное' },
                    { id: 'ooc', label: 'OOC' },
                  ] as { id: ActionMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={`px-2.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      mode === item.id
                        ? 'bg-elevated text-primary font-medium'
                        : 'text-muted hover:text-primary'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDiceOpen((o) => !o)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    diceOpen ? 'bg-accent-soft text-accent' : 'text-muted hover:text-primary'
                  }`}
                >
                  <Dices className="w-3.5 h-3.5" />
                  Кубики
                </button>
                <button
                  type="button"
                  onClick={() => setArtModal({ mode: 'scene', turnId: lastNarratorTurn?.id })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md text-muted hover:text-accent hover:bg-elevated transition-colors whitespace-nowrap shrink-0"
                  title="Сгенерировать арт"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Арт
                </button>
                <button
                  type="button"
                  onClick={() => setDryRunOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md text-muted hover:text-primary hover:bg-elevated transition-colors whitespace-nowrap shrink-0"
                  title="Сухой прогон промпта (оценка токенов до отправки)"
                >
                  <FileSearch className="w-3.5 h-3.5" />
                  Промпт
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={isSending || !input.trim()}
                className="ml-auto inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-accent disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                Отправить
              </button>
            </div>
          </div>

          {/* Compact Footer Status Bar: Resources, Turn/Page Counter & Active Model */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono-data text-muted px-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {hero?.resources.map((res) => {
                const colorMeta = getResourceColorMeta(res.color);
                const titleParts = [
                  res.unit ? `Ед.: ${res.unit}` : '',
                  res.recoveryRule
                    ? `Восстановление: ${RESOURCE_RECOVERY_LABELS[res.recoveryRule]}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <span
                    key={res.key}
                    title={titleParts || undefined}
                    className="inline-flex items-center gap-1 text-secondary"
                  >
                    {res.icon && res.icon !== 'none' && (
                      <ResourceGlyph
                        iconId={res.icon}
                        className={`w-3 h-3 shrink-0 ${colorMeta.textClass}`}
                      />
                    )}
                    <span className="font-sans text-muted">{res.name}:</span>
                    <span className={`font-medium ${res.color ? colorMeta.textClass : 'text-primary'}`}>
                      {res.value}/{res.max}
                    </span>
                  </span>
                );
              })}
              {hero && (
                <span className="text-secondary">
                  <span className="font-sans text-muted mr-1">Состояние:</span>
                  <span className={hero.wound === 'healthy' ? 'text-ok' : hero.wound === 'severe' ? 'text-danger' : 'text-warn'}>
                    {WOUND_LABELS[hero.wound]}
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 ml-auto">
              <span>
                Ход {campaign.turnCount} · стр. {totalPages}/{totalPages}
              </span>
              <span className="truncate max-w-[200px]" title={activeModelLabel}>
                Модель: <span className="text-primary">{activeModelLabel}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Hero Drawer */}
      {drawerOpen && hero && (
        <aside
          className="fixed right-0 top-14 bottom-0 z-30 w-full max-w-sm bg-elevated border-l border-hairline overflow-y-auto p-5 space-y-6"
          aria-label="Быстрая шторка героя"
        >
          <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
            <div className="flex items-center gap-3 min-w-0">
              {readingSettings.showPortraits && (
                <SafePortrait
                  src={getCharacterAvatar(hero)}
                  alt={hero.name}
                  name={hero.name}
                  className="w-14 h-14"
                />
              )}
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-semibold text-primary truncate">{hero.name}</h2>
                <p className="text-xs text-muted truncate">{hero.title}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-theme-hover"
              aria-label="Закрыть шторку героя"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-surface border border-hairline">
              <button
                type="button"
                onClick={() => setDrawerTab('hero')}
                className={`flex-1 py-1.5 text-xs rounded-md transition-colors ${
                  drawerTab === 'hero' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
                }`}
              >
                Герой
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('memory')}
                className={`flex-1 py-1.5 text-xs rounded-md transition-colors ${
                  drawerTab === 'memory' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
                }`}
              >
                Память ({campaign.memories.length})
              </button>
            </div>

            {drawerTab === 'hero' ? (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-primary">Шкала ран</p>
                    <button
                      type="button"
                      onClick={handleTestMercyOrDeath}
                      className="text-[11px] text-danger hover:underline"
                    >
                      {hero.alive ? 'Проверить Пощаду' : 'Выбрать наследника'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {WOUND_STAGES.map((stageKey) => (
                      <button
                        key={stageKey}
                        type="button"
                        onClick={() => handleAdjustHeroWound(stageKey)}
                        className={`px-3 py-2 text-xs rounded-lg border transition-colors ${
                          hero.wound === stageKey
                            ? stageKey === 'severe'
                              ? 'bg-danger-soft text-danger border-[var(--danger)] font-medium'
                              : stageKey === 'healthy'
                                ? 'bg-ok-soft text-ok border-[var(--ok)] font-medium'
                                : 'bg-warn-soft text-warn border-[var(--warn)] font-medium'
                            : 'bg-surface border-hairline text-secondary hover:text-primary'
                        }`}
                      >
                        {WOUND_LABELS[stageKey]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Party */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-primary">Группа и сцена</p>
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {campaign.characters
                      .filter((c) => c.inParty || c.inScene)
                      .map((member) => (
                        <div key={member.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-primary font-medium">{member.name}</span>
                          <span className="text-muted">
                            {member.isPlayer ? (member.alive ? 'Игрок' : 'погиб') : member.inScene ? 'в сцене' : 'в группе'}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Active Quests */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-primary">Активные задания</p>
                  {campaign.quests.filter((q) => q.status === 'active').length === 0 ? (
                    <p className="text-xs text-muted">Активных заданий нет.</p>
                  ) : (
                    <div className="space-y-3">
                      {campaign.quests
                        .filter((q) => q.status === 'active')
                        .map((quest) => {
                          const detail = quest.progress.trim() || quest.description.trim();
                          return (
                            <div key={quest.id} className="space-y-1 p-2.5 rounded-lg bg-elevated border border-hairline">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-medium text-primary leading-snug">
                                  {getReadableQuestTitle(quest)}
                                </p>
                                <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-[10px] text-accent shrink-0">
                                  Активно
                                </span>
                              </div>
                              {detail && (
                                <p className="text-xs text-secondary leading-relaxed">{detail}</p>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>

                {/* Effects */}
                {hero.effects.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-primary">Состояния</p>
                    <div className="space-y-2">
                      {hero.effects.map((ef) => (
                        <div key={ef.id} className="text-xs">
                          <p className={ef.kind === 'buff' ? 'text-ok font-medium' : 'text-warn font-medium'}>
                            {ef.name} · {ef.duration}
                          </p>
                          <p className="text-secondary mt-0.5">{ef.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {inspectedChar && inspectedChar.id !== hero.id && (
                  <div className="pt-4 border-t border-hairline space-y-1.5">
                    <p className="text-xs font-semibold text-primary">Выбран персонаж</p>
                    <p className="text-sm text-primary">{inspectedChar.name}</p>
                    <p className="text-xs text-secondary">{inspectedChar.bio}</p>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-primary">Сжатие памяти</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'gentle', label: 'Бережный' },
                        { id: 'dense', label: 'Плотный' },
                        { id: 'hard', label: 'Жёсткий' },
                        { id: 'none', label: 'Без сжатия' },
                      ] as { id: CompressionLevel; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateCampaign({
                            ...campaign,
                            modules: { ...campaign.modules, compressionLevel: opt.id },
                          })
                        }
                        className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                          campaign.modules.compressionLevel === opt.id
                            ? 'bg-accent border-transparent font-medium'
                            : 'bg-surface border-hairline text-secondary hover:text-primary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleCompressQuick}
                    className="w-full py-1.5 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary"
                  >
                    Сжать память сейчас
                  </button>
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-primary">Карточки памяти</p>
                  {campaign.memories.slice(0, 6).map((m) => (
                    <div key={m.id} className="p-3 rounded-lg bg-surface border border-hairline space-y-1">
                      <p className="text-xs font-medium text-primary">{m.title}</p>
                      <p className="text-[11px] text-secondary leading-relaxed">{m.content}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5 border-t border-hairline pt-4">
                  <p className="text-xs font-semibold text-primary">Жизнь за кадром</p>
                  {campaign.offscreenEvents.length === 0 ? (
                    <p className="text-xs text-muted">Пока без новых слухов.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {campaign.offscreenEvents.slice(0, 5).map((ev) => (
                        <div key={ev.id} className="text-xs space-y-0.5">
                          <p className="text-muted font-mono-data">
                            Ход {ev.turnNumber} · {ev.factionName}
                          </p>
                          <p className="text-secondary leading-relaxed">{ev.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}

      {/* Relay Heir Modal (Эстафета после гибели героя) */}
      {(relayModalOpen || (hero && !hero.alive)) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Эстафета после гибели героя"
        >
          <div className="w-full max-w-lg rounded-2xl bg-elevated border border-strong p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-semibold text-primary">
                Эстафета: продолжить историю
              </h2>
              <p className="text-xs text-secondary leading-relaxed">
                {hero?.name ?? 'Герой'} погиб(ла). Вы можете откатить последний ход или выбрать наследника в этом же мире — память, фракции и задания сохранятся.
              </p>
            </div>

            <div className="inline-flex p-1 rounded-lg bg-surface border border-hairline">
              <button
                type="button"
                onClick={() => setHeirMode('existing')}
                className={`px-3 py-1.5 text-xs rounded-md ${heirMode === 'existing' ? 'bg-accent font-medium' : 'text-secondary'}`}
              >
                Выбрать NPC
              </button>
              <button
                type="button"
                onClick={() => setHeirMode('new')}
                className={`px-3 py-1.5 text-xs rounded-md ${heirMode === 'new' ? 'bg-accent font-medium' : 'text-secondary'}`}
              >
                Создать наследника
              </button>
            </div>

            {heirMode === 'existing' ? (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {campaign.characters.filter((c) => !c.isPlayer && c.alive).length === 0 ? (
                  <p className="text-xs text-muted">В мире нет живых NPC — переключитесь на создание нового наследника.</p>
                ) : (
                  campaign.characters
                    .filter((c) => !c.isPlayer && c.alive)
                    .map((npc) => (
                      <button
                        key={npc.id}
                        type="button"
                        onClick={() => setSelectedHeirId(npc.id)}
                        className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                          (selectedHeirId || campaign.characters.find((c) => !c.isPlayer && c.alive)?.id) === npc.id
                            ? 'bg-accent-soft border-[var(--accent)]'
                            : 'bg-surface border-hairline hover:bg-theme-hover'
                        }`}
                      >
                        <p className="font-medium text-primary">{npc.name}</p>
                        <p className="text-muted mt-0.5">{npc.title}</p>
                      </button>
                    ))
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  value={newHeirName}
                  onChange={(e) => setNewHeirName(e.target.value)}
                  placeholder="Имя наследника"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary"
                />
                <input
                  type="text"
                  value={newHeirTitle}
                  onChange={(e) => setNewHeirTitle(e.target.value)}
                  placeholder="Роль / титул"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary"
                />
                <textarea
                  rows={2}
                  value={newHeirBio}
                  onChange={(e) => setNewHeirBio(e.target.value)}
                  placeholder="Краткая связь с прошлым героем или мотив…"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={handleRollbackLastTurn}
                className="px-3.5 py-2 text-xs rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary"
              >
                Откатить ход
              </button>
              <button
                type="button"
                onClick={handleConfirmRelay}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-accent"
              >
                Передать эстафету
              </button>
            </div>
          </div>
        </div>
      )}

      {artModal && (
        <ArtGeneratorModal
          campaign={campaign}
          world={world}
          apiSettings={apiSettings}
          initialMode={artModal.mode}
          initialTurnId={artModal.turnId}
          initialTargetId={artModal.targetId}
          initialPrompt={artModal.prompt}
          initialNegativePrompt={artModal.negativePrompt}
          onOpenApiSettings={onOpenApiSettings}
          onNotice={onNotice}
          onClose={() => setArtModal(null)}
          onAttach={(attachment: MediaAttachment, targetTurnId) => {
            const turnId = targetTurnId ?? lastNarratorTurn?.id ?? campaign.turns[campaign.turns.length - 1]?.id;
            const nextTurns = turnId
              ? campaign.turns.map((t) =>
                  t.id === turnId
                    ? { ...t, attachments: [...(t.attachments ?? []), attachment] }
                    : t,
                )
              : campaign.turns;
            const nextChars =
              (attachment.kind === 'hero' || attachment.kind === 'npc') && attachment.targetId
                ? campaign.characters.map((ch) =>
                    ch.id === attachment.targetId
                      ? { ...ch, attachments: [...(ch.attachments ?? []), attachment] }
                      : ch,
                  )
                : campaign.characters;
            onUpdateCampaign({
              ...campaign,
              turns: nextTurns,
              characters: nextChars,
              updatedAt: new Date().toISOString(),
            });
          }}
        />
      )}

      {dryRunOpen && (() => {
        const preview = previewTurnPrompt(campaign, readingSettings, input, world, {
          hideSecret: dryRunHideSecret,
        });
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Сухой прогон промпта"
          >
            <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-canvas border border-hairline overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 border-b border-hairline bg-surface flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSearch className="w-4 h-4 text-accent" />
                  <h2 className="font-display text-lg font-semibold text-primary">
                    Сухой прогон промпта
                  </h2>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dryRunHideSecret}
                      onChange={(e) => setDryRunHideSecret(e.target.checked)}
                    />
                    Скрыть isSecret
                  </label>
                  <button
                    type="button"
                    onClick={() => setDryRunOpen(false)}
                    className="p-1 rounded text-muted hover:text-primary"
                    aria-label="Закрыть предпросмотр"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="px-5 py-2.5 bg-elevated border-b border-hairline flex flex-wrap gap-4 text-xs text-secondary">
                <span>
                  Токенов (оценка): <strong className="font-mono-data text-primary">{preview.estimatedTokens}</strong>
                </span>
                <span>
                  Расширений по триггеру: <strong className="text-primary">{preview.matchedExtensions.length}</strong>
                  {preview.matchedExtensions.length > 0 ? ` (${preview.matchedExtensions.join(', ')})` : ''}
                </span>
                <span>
                  Лор по триггеру: <strong className="text-primary">{preview.matchedLore.length}</strong>
                </span>
                <span>
                  Скрыто секретов: <strong className="text-primary">{preview.hiddenFilteredCount}</strong>
                </span>
              </div>
              <pre className="flex-1 overflow-auto p-5 text-[11px] font-mono-data text-secondary whitespace-pre-wrap leading-relaxed">
                {preview.prompt}
              </pre>
              <div className="px-5 py-3 border-t border-hairline bg-surface flex justify-end">
                <button
                  type="button"
                  onClick={() => setDryRunOpen(false)}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg bg-accent"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

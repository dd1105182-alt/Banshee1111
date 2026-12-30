import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type ApiSettings,
  type Campaign,
  type CharacterProfile,
  type CharacterSheetTab,
  type ChronicleTab,
  type CodexCharacterEntry,
  type CompressionLevel,
  type FontId,
  type GmControlMode,
  type ReadingSettings,
  type RomanceLevel,
  type ThemeId,
  type WorldSchema,
  type WorldTechniqueDef,
} from '../types/index.ts';
import {
  GM_CONTROL_MODE_LABELS,
  approvePendingBatch,
  rejectPendingBatch,
  rollbackAuditEntry,
  rollbackLastGmMutation,
} from '../services/mutationEngine.ts';
import { ManualGmPanel } from './ManualGmPanel.tsx';
import {
  compressCampaignMemories,
  computeMemoryBudget,
  generateNpcFromDescription,
  rebuildWorldState,
  runQuickSessionEnd,
} from '../services/pipeline.ts';
import { COOLDOWN_TYPE_LABELS } from '../services/combat.ts';
import { TECHNIQUE_TYPE_LABELS } from '../services/customItemReview.ts';
import {
  applyDailyLifestyleDeduction,
  shouldShowFamilyTreeTab,
} from '../services/gameRules.ts';
import { getCharacterAvatar } from '../services/avatar.ts';
import {
  CUSTOM_PARAM_STATUS_META,
  type CustomParamContext,
} from '../services/worldParamReview.ts';
import { WORLD_RULE_MODULES } from '../data/worldModules.ts';
import { SafeBackdrop, SafePortrait } from './shared/AvatarFallback.tsx';
import { WOUND_LABELS } from './shared/NarrativeText.tsx';
import { getReadableQuestTitle, getWoundStatusSummary } from '../services/wounds.ts';
import { ROMANCE_MODE_DESCRIPTIONS } from '../services/romance.ts';
import {
  exportCharacterAsJson,
  getCurrentDateOrder,
  instantiateCharacterFromCodex,
} from '../services/canonTimeline.ts';
import { CharacterCodexSidebar } from './CharacterCodexSidebar.tsx';
import { CharacterLifePanel } from './CharacterLifePanel.tsx';
import { advanceCalendarEventsOnTime } from '../services/calendarEvents.ts';
import {
  EVOLUTION_SOURCE_RU_LABELS,
  evolveCampaignNpcs,
  normalizeCalendarState,
  revertCharacterChronologyEntry,
} from '../services/npcEvolution.ts';
import { TimelineBookmarksPanel } from './TimelineBookmarksPanel.tsx';
import { AbilityIcon } from './shared/AbilityIcons.tsx';
import { GmReviewBadge } from './shared/CustomEntityHelpers.tsx';
import { CustomGearEditor } from './CustomGearEditor.tsx';
import { NewAbilityModal } from './NewAbilityModal.tsx';
import { FamilyTreePanel } from './FamilyTreePanel.tsx';
import { JsonExamplesMenu } from './JsonExamplesMenu.tsx';
import {
  CollapsibleModulesPanel,
  DifficultyAndIronManPanel,
} from './StartRulesPanel.tsx';
import {
  CharacterFormTab,
  CharacterFullEditor,
  EquipmentModifiersPanel,
} from './CharacterEditorPanels.tsx';
import { LocationDetailsEditor } from './LocationDetailsEditor.tsx';
import { WorldCalendarPanel } from './WorldCalendarPanel.tsx';
import { WorldSwitchesPanel } from './WorldSwitchesPanel.tsx';
import { WorldRealismPanel } from './WorldRealismPanel.tsx';
import { RumorsPanel } from './RumorsPanel.tsx';
import { buildRealismSummaryLine } from '../services/worldSwitches.ts';
import { PactsPanel } from './PactsPanel.tsx';
import { PACT_SEVERITY_LABELS, PACT_STATUS_LABELS } from '../services/pacts.ts';

/* ---------------- OVERVIEW TAB ---------------- */

interface OverviewTabProps {
  campaign: Campaign;
  world: WorldSchema | undefined;
  onJumpToPlay: () => void;
  onExportCampaign: () => void;
  onImportCampaign: (raw: string) => void;
}

export function OverviewTab({
  campaign,
  world,
  onJumpToPlay,
  onExportCampaign,
  onImportCampaign,
}: OverviewTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hero = campaign.characters.find((c) => c.isPlayer);
  const totalWords = campaign.turns.reduce(
    (sum, t) => sum + t.text.trim().split(/\s+/).filter(Boolean).length,
    0,
  );
  const activeQuests = campaign.quests.filter((q) => q.status === 'active').length;
  const diceRollsCount = campaign.turns.filter((t) => Boolean(t.diceRoll)).length;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      onImportCampaign(content);
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline pb-6">
        <div>
          <p className="text-xs text-muted">{world?.title ?? 'Мир кампании'}</p>
          <h1 className="mt-1 font-display text-4xl font-semibold text-primary">{campaign.title}</h1>
          <p className="mt-2 text-sm text-secondary max-w-2xl">{campaign.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportCampaign}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Бэкап кампании JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Импорт кампании
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={onJumpToPlay}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
          >
            К игровому столу
          </button>
        </div>
      </div>

      {/* Игра в цифрах */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-primary">Игра в цифрах</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'Ходов сыграно', value: String(campaign.turnCount) },
            { label: 'Написано слов', value: totalWords.toLocaleString('ru-RU') },
            { label: 'Карточек памяти', value: String(campaign.memories.length) },
            { label: 'Активных заданий', value: String(activeQuests) },
            { label: 'Бросков кубиков', value: String(diceRollsCount) },
            { label: 'Сессий и глав', value: String(campaign.sessions.length) },
            { label: 'Времени в игре', value: `${campaign.playTimeMinutes} мин` },
            { label: 'Потерь / эстафет', value: String(campaign.deathCount) },
          ].map((stat) => (
            <div key={stat.label} className="p-4 rounded-xl bg-surface border border-hairline">
              <p className="text-xs text-muted">{stat.label}</p>
              <p className="mt-2 font-mono-data text-2xl font-semibold text-primary">{stat.value}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Книжная полка */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-primary">Книжная полка</h2>
          <p className="text-xs text-muted font-mono-data">
            Глав: {campaign.sessions.length} · Записей в галерее: {campaign.gallery.length}
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {campaign.sessions.map((session) => (
            <article key={session.number} className="p-5 rounded-xl bg-surface border border-hairline space-y-2">
              <p className="text-xs text-muted font-mono-data">
                Глава {session.number}
                <span className="mx-1.5" aria-hidden="true">·</span>
                Ходы {session.turnFrom}–{session.turnTo}
              </p>
              <h3 className="font-display text-2xl font-semibold text-primary">{session.title}</h3>
              <p className="text-xs text-secondary leading-relaxed">{session.summary}</p>
            </article>
          ))}
        </div>
      </section>

      {hero && (
        <section className="p-5 rounded-xl bg-surface border border-hairline flex flex-col sm:flex-row sm:items-center gap-5">
          <SafePortrait src={getCharacterAvatar(hero)} alt={hero.name} name={hero.name} className="w-20 h-20" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-primary">{hero.name}</p>
            <p className="text-xs text-muted">
              {hero.title}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {WOUND_LABELS[hero.wound]}
            </p>
            <p className="text-xs text-secondary max-w-2xl leading-relaxed">{hero.bio}</p>
            {Object.keys(hero.worldParams).length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                {Object.entries(hero.worldParams).map(([key, label]) => {
                  const custom = hero.customWorldParams?.[key];
                  const groupLabel =
                    custom?.groupLabel ??
                    world?.worldParams.find((g) => g.key === key)?.label ??
                    key;
                  return (
                    <span
                      key={key}
                      className="px-2 py-0.5 rounded-md bg-elevated border border-hairline text-secondary"
                      title={custom?.description || undefined}
                    >
                      <span className="text-muted">{groupLabel}:</span>{' '}
                      <span className="text-primary font-medium">{label}</span>
                      {custom?.bonus ? <span className="text-accent"> ({custom.bonus})</span> : null}
                      {custom && (
                        <span className="ml-1 text-muted">
                          · {CUSTOM_PARAM_STATUS_META[custom.status].label}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------------- CHARACTERS TAB ---------------- */

interface CharactersTabProps {
  campaign: Campaign;
  world: WorldSchema | undefined;
  apiSettings: ApiSettings;
  onUpdateCampaign: (next: Campaign) => void;
  onUpdateCharacterById?: (
    charId: string,
    updater: (prev: CharacterProfile) => CharacterProfile,
  ) => void;
  onSaveWorld?: (world: WorldSchema) => void;
  onNotice: (msg: string) => void;
  initialCharacterId?: string | null;
  onConsumeInitialCharacter?: () => void;
  romanceMode?: RomanceLevel;
}

export function CharactersTab({
  campaign,
  world,
  apiSettings,
  onUpdateCampaign,
  onUpdateCharacterById,
  onSaveWorld,
  onNotice,
  initialCharacterId,
  onConsumeInitialCharacter,
  romanceMode = 'off',
}: CharactersTabProps) {
  const [section, setSection] = useState<'list' | 'locations'>('list');
  const [selectedId, setSelectedId] = useState<string>(() =>
    initialCharacterId && campaign.characters.some((c) => c.id === initialCharacterId)
      ? initialCharacterId
      : campaign.characters[0]?.id ?? '',
  );
  const lastConsumedInitRef = useRef<string | null>(null);
  const lastCampaignIdRef = useRef<string>(campaign.id);

  // One-shot navigation focus: apply initialCharacterId ONLY when a new ID is passed,
  // never re-triggering on campaign.characters edits.
  useEffect(() => {
    if (!initialCharacterId) {
      lastConsumedInitRef.current = null;
      return;
    }
    if (lastConsumedInitRef.current === initialCharacterId) return;
    if (campaign.characters.some((c) => c.id === initialCharacterId)) {
      lastConsumedInitRef.current = initialCharacterId;
      setSection('list');
      setSelectedId(initialCharacterId);
      onConsumeInitialCharacter?.();
    }
  }, [initialCharacterId, campaign.characters, onConsumeInitialCharacter]);

  // Only fall back to characters[0] when switching campaign or when the selected
  // character was actually deleted — never during active editing.
  useEffect(() => {
    const campaignChanged = lastCampaignIdRef.current !== campaign.id;
    lastCampaignIdRef.current = campaign.id;
    const stillExists = campaign.characters.some((c) => c.id === selectedId);
    if (campaignChanged || !stillExists) {
      const nextId =
        initialCharacterId && campaign.characters.some((c) => c.id === initialCharacterId)
          ? initialCharacterId
          : campaign.characters[0]?.id ?? '';
      if (nextId !== selectedId) {
        setSelectedId(nextId);
      }
    }
  }, [campaign.id, campaign.characters, selectedId, initialCharacterId]);

  const patchCharacterById = (
    charId: string,
    updater: (prev: CharacterProfile) => CharacterProfile,
  ) => {
    if (onUpdateCharacterById) {
      onUpdateCharacterById(charId, updater);
      return;
    }
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) => (c.id === charId ? updater(c) : c)),
    });
  };
  const [sheetTab, setSheetTab] = useState<CharacterSheetTab>('who');
  const [abilityModalOpen, setAbilityModalOpen] = useState(false);
  const [editingAbility, setEditingAbility] = useState<WorldTechniqueDef | undefined>(undefined);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [npcGenOpen, setNpcGenOpen] = useState(false);
  const [npcDesc, setNpcDesc] = useState('');
  const [npcLocId, setNpcLocId] = useState(campaign.currentLocationId);
  const [npcGenerating, setNpcGenerating] = useState(false);

  const handleIntroduceCodexEntry = (entry: CodexCharacterEntry) => {
    const existing = campaign.characters.find(
      (c) =>
        c.codexId === entry.id ||
        c.name.toLowerCase() === entry.name.toLowerCase(),
    );
    const nextDiscovered = Array.from(
      new Set([...(campaign.discoveredCodexIds ?? []), entry.id]),
    );
    if (existing) {
      onUpdateCampaign({
        ...campaign,
        discoveredCodexIds: nextDiscovered,
        characters: campaign.characters.map((c) =>
          c.id === existing.id ? { ...c, inScene: true } : c,
        ),
      });
      setSelectedId(existing.id);
      onNotice(`Персонаж «${existing.name}» открыт и переведён в сцену.`);
      return;
    }
    const created = instantiateCharacterFromCodex(entry, campaign, world);
    onUpdateCampaign({
      ...campaign,
      discoveredCodexIds: nextDiscovered,
      characters: [...campaign.characters, created],
    });
    setSelectedId(created.id);
    onNotice(`Персонаж канона «${created.name}» введён в сцену.`);
  };

  const active = campaign.characters.find((c) => c.id === selectedId) ?? campaign.characters[0];
  const canShowFamilyTab = shouldShowFamilyTreeTab(campaign.modules, active);

  const reviewContext: CustomParamContext = {
    difficulty: campaign.modules.ironMan
      ? 'nightmare'
      : campaign.modules.difficulty ?? 'medium',
    ironMan: Boolean(campaign.modules.ironMan),
    lifestyleEnabled: Boolean(campaign.modules.lifestyleEnabled),
    familyTreeEnabled: Boolean(campaign.modules.familyTreeEnabled),
    gachaSystem: Boolean(campaign.modules.worldRuleToggles.gachaSystem),
    antiMetagame: Boolean(campaign.modules.worldRuleToggles.antiMetagame),
  };


  const toggleScene = (id: string) => {
    patchCharacterById(id, (c) => ({ ...c, inScene: !c.inScene }));
  };

  const handleAddAbilityToActive = (
    ability: WorldTechniqueDef,
    saveToWorldCatalog = false,
  ) => {
    if (!active) return;
    const existsOnChar = active.techniques.some((t) => t.id === ability.id);
    const nextTechniques = existsOnChar
      ? active.techniques.map((t) => (t.id === ability.id ? ability : t))
      : [...active.techniques, ability];

    const existingCatalog = campaign.abilityCatalog ?? [];
    const nextCatalog = saveToWorldCatalog
      ? existingCatalog.some((t) => t.id === ability.id)
        ? existingCatalog.map((t) => (t.id === ability.id ? ability : t))
        : [...existingCatalog, ability]
      : existingCatalog;

    onUpdateCampaign({
      ...campaign,
      abilityCatalog: saveToWorldCatalog ? nextCatalog : campaign.abilityCatalog,
      characters: campaign.characters.map((c) =>
        c.id === active.id ? { ...c, techniques: nextTechniques } : c,
      ),
    });

    if (saveToWorldCatalog && world && onSaveWorld) {
      const nextWorldTechs = world.techniques.some((t) => t.id === ability.id)
        ? world.techniques.map((t) => (t.id === ability.id ? ability : t))
        : [...world.techniques, ability];
      onSaveWorld({ ...world, techniques: nextWorldTechs });
    }

    setAbilityModalOpen(false);
    setEditingAbility(undefined);
    onNotice(
      existsOnChar
        ? `Приём «${ability.name}» обновлён.`
        : saveToWorldCatalog
          ? `Приём «${ability.name}» добавлен и сохранён в каталог мира.`
          : `Добавлен приём «${ability.name}».`,
    );
  };

  const handleRemoveAbility = (abilityId: string) => {
    if (!active) return;
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) =>
        c.id === active.id
          ? { ...c, techniques: c.techniques.filter((t) => t.id !== abilityId) }
          : c,
      ),
    });
  };

  const handleGenerateNpc = async () => {
    const trimmed = npcDesc.trim();
    if (!trimmed || npcGenerating) return;
    setNpcGenerating(true);
    setNpcGenOpen(false);
    setNpcDesc('');
    onNotice('Запущена фоновая генерация NPC по описанию…');

    try {
      const { npc, usedMock } = await generateNpcFromDescription(
        campaign,
        apiSettings,
        trimmed,
        npcLocId,
        world,
      );
      const existsIdx = campaign.characters.findIndex((c) => c.id === npc.id);
      const nextCharacters =
        existsIdx >= 0
          ? campaign.characters.map((c) => (c.id === npc.id ? npc : c))
          : [...campaign.characters, npc];
      onUpdateCampaign({
        ...campaign,
        characters: nextCharacters,
      });
      setSelectedId(npc.id);
      setSection('list');
      onNotice(
        existsIdx >= 0
          ? `Каноничный NPC «${npc.name}» уже есть — возвращён в сцену без дубликата.`
          : usedMock
            ? `NPC «${npc.name}» создан из описания (локальный шаблон).`
            : `NPC «${npc.name}» сгенерирован моделью и добавлен.`,
      );
    } finally {
      setNpcGenerating(false);
    }
  };

  const existingCategories = Array.from(
    new Set([
      ...(world?.techniques.map((t) => t.category) ?? []),
      ...(active?.techniques.map((t) => t.category) ?? []),
    ]),
  );

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-primary">Персонажи</h1>
          <p className="mt-1 text-sm text-secondary">
            Участники истории, отметка присутствия в сцене, умения и привязка к локациям.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex p-1 rounded-lg bg-surface border border-hairline">
            <button
              type="button"
              onClick={() => setSection('list')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                section === 'list' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
              }`}
            >
              Список ({campaign.characters.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('locations')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                section === 'locations' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
              }`}
            >
              Локации ({campaign.locations.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setNpcLocId(campaign.currentLocationId);
              setNpcGenOpen((open) => !open);
            }}
            disabled={npcGenerating}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {npcGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                Генерация NPC…
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                Заполнить из описания
              </>
            )}
          </button>

          <JsonExamplesMenu world={world} defaultPreviewKind="player" onNotice={onNotice} compact />
        </div>
      </div>

      {/* Inline Background NPC Generator */}
      {npcGenOpen && (
        <div className="p-5 rounded-xl bg-surface border border-[var(--accent)] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-primary">Заполнить NPC из описания</h2>
              <p className="text-xs text-secondary mt-0.5">
                Опишите персонажа свободным текстом — карточка соберётся в фоне, не мешая работе.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNpcGenOpen(false)}
              className="p-1 rounded-md text-muted hover:text-primary"
              aria-label="Скрыть форму"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <textarea
            rows={3}
            value={npcDesc}
            onChange={(e) => setNpcDesc(e.target.value)}
            placeholder="Например: Виктор Салль, одноглазый лоцман лет пятидесяти. Носит просмолённый плащ, знает скрытые отмели северного мола, недоверчив к приезжим чиновникам."
            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <label className="text-secondary" htmlFor="npc-loc-select">
                Локация:
              </label>
              <select
                id="npc-loc-select"
                value={npcLocId}
                onChange={(e) => setNpcLocId(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              >
                {campaign.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerateNpc()}
              disabled={!npcDesc.trim() || npcGenerating}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Создать в фоне
            </button>
          </div>
        </div>
      )}

      {section === 'locations' ? (
        <LocationDetailsEditor
          campaign={campaign}
          onUpdateCampaign={onUpdateCampaign}
          onSelectCharacter={(id) => {
            setSelectedId(id);
            setSection('list');
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <CharacterCodexSidebar
            characters={campaign.characters}
            world={world}
            discoveredCodexIds={campaign.discoveredCodexIds ?? []}
            activeCharacterId={active?.id}
            currentDateOrder={getCurrentDateOrder(campaign, world)}
            onSelectCharacter={(id) => setSelectedId(id)}
            onIntroduceCodexEntry={handleIntroduceCodexEntry}
          />

          {active && (
            <div
              key={active.id}
              className="lg:col-span-8 p-6 rounded-xl bg-surface border border-hairline space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-hairline pb-5">
                <div className="flex items-center gap-4">
                  <SafePortrait src={getCharacterAvatar(active)} alt={active.name} name={active.name} className="w-20 h-20" />
                  <div>
                    <h2 className="font-display text-3xl font-semibold text-primary">{active.name}</h2>
                    <p className="text-sm text-secondary">
                      {active.title}
                      {active.species?.trim() ? ` · ${active.species.trim()}` : ''}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Состояние: {getWoundStatusSummary(active).label}
                      {active.relationship ? ` · ${active.relationship}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      exportCharacterAsJson(active, world);
                      onNotice(`Экспортирован JSON персонажа «${active.name}».`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Экспорт JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleScene(active.id)}
                    className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary whitespace-nowrap"
                  >
                    {active.inScene ? 'Убрать из сцены' : 'Вернуть в сцену'}
                  </button>
                </div>
              </div>

              {/* Character Sheet 6 Banshee Sub-tabs */}
              <div className="inline-flex flex-wrap gap-0.5 p-1 rounded-lg bg-elevated border border-hairline">
                {(
                  [
                    { id: 'who', label: 'Кто это' },
                    { id: 'family', label: `Семья (${(active.relations?.length ?? 0) + (active.family?.length ?? 0)})` },
                    { id: 'form', label: 'Форма' },
                    { id: 'items', label: `Вещи (${active.inventory.length})` },
                    { id: 'abilities', label: `Умения (${active.techniques.length})` },
                    { id: 'life', label: 'Жизнь' },
                  ] as { id: CharacterSheetTab; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSheetTab(tab.id)}
                    className={`px-3 py-1.5 text-xs rounded-md transition-colors ${
                      sheetTab === tab.id ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {sheetTab === 'who' ? (
                <CharacterFullEditor
                  section="who"
                  character={active}
                  allCharacters={campaign.characters}
                  world={world}
                  worldCruelty={campaign.modules.realismSettings?.worldCrueltyAndThreats ?? 25}
                  allowPhysiqueStatBonus={Boolean(
                    campaign.modules.realismSettings?.allowPhysiqueStatBonus,
                  )}
                  realismSettings={campaign.modules.realismSettings}
                  antiMetagame={campaign.modules.worldRuleToggles.antiMetagame}
                  romanceMode={romanceMode}
                  onChange={(nextChar) =>
                    patchCharacterById(active.id, () => nextChar)
                  }
                />
              ) : sheetTab === 'family' ? (
                <div className="space-y-6">
                  {canShowFamilyTab && (
                    <FamilyTreePanel
                      campaign={campaign}
                      character={active}
                      onUpdateCampaign={onUpdateCampaign}
                    />
                  )}
                  <CharacterFullEditor
                    section="family"
                    character={active}
                    allCharacters={campaign.characters}
                    world={world}
                    worldCruelty={campaign.modules.realismSettings?.worldCrueltyAndThreats ?? 25}
                    allowPhysiqueStatBonus={Boolean(
                      campaign.modules.realismSettings?.allowPhysiqueStatBonus,
                    )}
                    realismSettings={campaign.modules.realismSettings}
                    antiMetagame={campaign.modules.worldRuleToggles.antiMetagame}
                    romanceMode={romanceMode}
                    onChange={(nextChar) =>
                      patchCharacterById(active.id, () => nextChar)
                    }
                  />
                </div>
              ) : sheetTab === 'form' ? (
                <CharacterFormTab
                  character={active}
                  world={world}
                  apiSettings={apiSettings}
                  reviewContext={reviewContext}
                  currentTurn={campaign.turnCount}
                  currentDateLabel={`День ${campaign.calendar.day}, ${String(campaign.calendar.hour).padStart(2, '0')}:00`}
                  onOpenBody={() => {
                    setSheetTab('who');
                    window.setTimeout(() => {
                      const el = document.querySelector('[data-body-section="true"]');
                      if (el instanceof HTMLElement) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }
                    }, 50);
                  }}
                  onChange={(nextChar) =>
                    patchCharacterById(active.id, () => nextChar)
                  }
                />
              ) : sheetTab === 'items' ? (
                <div className="space-y-4">
                  <CustomGearEditor
                    equipment={active.equipment}
                    inventory={active.inventory}
                    world={world}
                    apiSettings={apiSettings}
                    reviewContext={reviewContext}
                    heading="Снаряжение и инвентарь"
                    onChange={({ equipment, inventory }) =>
                      patchCharacterById(active.id, (c) => ({ ...c, equipment, inventory }))
                    }
                  />
                  <EquipmentModifiersPanel
                    character={active}
                    onChange={(nextChar) =>
                      patchCharacterById(active.id, () => nextChar)
                    }
                  />
                </div>
              ) : sheetTab === 'life' ? (
                <div className="space-y-6">
                  <CharacterLifePanel
                    character={active}
                    defaultDateLabel={`День ${campaign.calendar.day}, ${campaign.calendar.year} г.`}
                    calendar={campaign.calendar}
                    world={world}
                    onChange={(nextChar) =>
                      patchCharacterById(active.id, () => nextChar)
                    }
                    onRevertEntry={(entryId) => {
                      const res = revertCharacterChronologyEntry(campaign, active.id, entryId);
                      if (res.reverted) {
                        onUpdateCampaign(res.updated);
                      }
                      onNotice(res.notice);
                    }}
                  />
                  <CharacterFullEditor
                    section="life"
                    character={active}
                    allCharacters={campaign.characters}
                    world={world}
                    worldCruelty={campaign.modules.realismSettings?.worldCrueltyAndThreats ?? 25}
                    allowPhysiqueStatBonus={Boolean(
                      campaign.modules.realismSettings?.allowPhysiqueStatBonus,
                    )}
                    realismSettings={campaign.modules.realismSettings}
                    antiMetagame={campaign.modules.worldRuleToggles.antiMetagame}
                    romanceMode={romanceMode}
                    onChange={(nextChar) =>
                      patchCharacterById(active.id, () => nextChar)
                    }
                  />
                </div>
              ) : (
                <div className="space-y-5">
                  <CharacterFullEditor
                    section="abilities"
                    character={active}
                    allCharacters={campaign.characters}
                    world={world}
                    worldCruelty={campaign.modules.realismSettings?.worldCrueltyAndThreats ?? 25}
                    allowPhysiqueStatBonus={Boolean(
                      campaign.modules.realismSettings?.allowPhysiqueStatBonus,
                    )}
                    realismSettings={campaign.modules.realismSettings}
                    antiMetagame={campaign.modules.worldRuleToggles.antiMetagame}
                    romanceMode={romanceMode}
                    onChange={(nextChar) =>
                      patchCharacterById(active.id, () => nextChar)
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-hairline">
                    <p className="text-xs text-secondary">
                      Активные приёмы и способности персонажа для проверок судьи и рассказчика.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCatalogOpen((o) => !o)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary whitespace-nowrap shrink-0"
                      >
                        {catalogOpen ? 'Скрыть каталог мира' : 'Выбрать из каталога мира'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAbility(undefined);
                          setAbilityModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Добавить приём
                      </button>
                    </div>
                  </div>

                  {/* World Catalog Picker */}
                  {catalogOpen && world && (
                    <div className="p-4 rounded-xl bg-elevated border border-hairline space-y-3">
                      <p className="text-xs font-semibold text-primary">
                        Каталог мира «{world.title}»
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {world.techniques.map((tech) => {
                          const owned = active.techniques.some((t) => t.id === tech.id);
                          return (
                            <button
                              key={tech.id}
                              type="button"
                              disabled={owned}
                              onClick={() => handleAddAbilityToActive(tech)}
                              className={`text-left p-3 rounded-lg border transition-colors ${
                                owned
                                  ? 'bg-surface border-hairline opacity-65 cursor-default'
                                  : 'bg-surface border-hairline hover:border-[var(--accent)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-medium text-primary inline-flex items-center gap-1.5">
                                  <AbilityIcon iconId={tech.icon} className="w-3.5 h-3.5 text-accent" />
                                  {tech.name}
                                </span>
                                {owned ? (
                                  <Check className="w-3.5 h-3.5 text-ok shrink-0" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5 text-muted shrink-0" />
                                )}
                              </div>
                              <p className="mt-1 text-[11px] text-muted">
                                {tech.category} · Цена: {tech.cost}
                              </p>
                              <p className="mt-1 text-[11px] text-secondary leading-snug">
                                {tech.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Character Abilities List */}
                  {active.techniques.length === 0 ? (
                    <p className="py-6 text-sm text-secondary text-center border border-dashed border-hairline rounded-xl">
                      У персонажа пока нет умений. Выберите из каталога мира или создайте новую способность.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {active.techniques.map((tech) => (
                        <article
                          key={tech.id}
                          className="p-4 rounded-xl bg-elevated border border-hairline space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="p-1.5 rounded-lg bg-surface border border-hairline text-accent shrink-0 mt-0.5">
                                <AbilityIcon iconId={tech.icon} className="w-4 h-4" />
                              </span>
                              <div className="min-w-0">
                                <h3 className="text-sm font-semibold text-primary truncate">
                                  {tech.name}
                                </h3>
                                <p className="text-[11px] text-muted">
                                  {tech.category}
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  Цена: {tech.cost}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAbility(tech);
                                  setAbilityModalOpen(true);
                                }}
                                className="p-1 rounded-md text-muted hover:text-primary"
                                aria-label={`Редактировать умение ${tech.name}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveAbility(tech.id)}
                                className="p-1 rounded-md text-muted hover:text-danger"
                                aria-label={`Удалить умение ${tech.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-xs text-secondary leading-relaxed">
                            {tech.shortLine || tech.description}
                          </p>

                          {(tech.techniqueType || (tech.tags && tech.tags.length > 0) || tech.gmReview) && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              {tech.techniqueType && (
                                <span className="px-2 py-0.5 rounded bg-surface border border-hairline text-primary">
                                  {TECHNIQUE_TYPE_LABELS[tech.techniqueType]}
                                </span>
                              )}
                              {tech.tags?.map((tag) => (
                                <span
                                  key={tag}
                                  className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-muted"
                                >
                                  #{tag}
                                </span>
                              ))}
                              <GmReviewBadge review={tech.gmReview} />
                            </div>
                          )}

                          {(tech.checkStat || tech.rollBonus || tech.sceneBonus || tech.damageModifier) && (
                            <p className="text-[11px] font-mono-data text-accent leading-snug">
                              {tech.checkStat
                                ? `Проверка: ${tech.checkStat}${tech.checkSkill ? ` / ${tech.checkSkill}` : ''}`
                                : ''}
                              {tech.damageModifier
                                ? `${tech.checkStat ? ' · ' : ''}Мод.: ${tech.damageModifier}`
                                : ''}
                              {tech.rollBonus ? `${tech.checkStat || tech.damageModifier ? ' · ' : ''}На бросок: ${tech.rollBonus}` : ''}
                              {tech.sceneBonus ? `${tech.checkStat || tech.damageModifier || tech.rollBonus ? ' · ' : ''}На сцену: ${tech.sceneBonus}` : ''}
                            </p>
                          )}

                          {((tech.cooldownType && tech.cooldownType !== 'none') ||
                            tech.instantEffect ||
                            tech.isAoe) && (
                            <div className="flex flex-wrap gap-1.5 text-[10px]">
                              {tech.cooldownType && tech.cooldownType !== 'none' && (
                                <span className="px-2 py-0.5 rounded bg-surface border border-hairline text-secondary font-mono-data">
                                  {COOLDOWN_TYPE_LABELS[tech.cooldownType]}
                                  {tech.cooldownType === 'turns' && tech.cooldownTurns
                                    ? ` (${tech.cooldownTurns})`
                                    : ''}
                                  {(tech.cooldownRemaining ?? 0) > 0
                                    ? ` · ост. ${tech.cooldownRemaining}`
                                    : ' · готово'}
                                </span>
                              )}
                              {tech.instantEffect && (
                                <span className="px-2 py-0.5 rounded bg-ok-soft text-ok">
                                  Мгновенный эффект
                                </span>
                              )}
                              {tech.isAoe && (
                                <span className="px-2 py-0.5 rounded bg-warn-soft text-warn">
                                  AOE
                                </span>
                              )}
                            </div>
                          )}

                          {tech.judgeEffect && (
                            <p className="text-[11px] text-secondary pt-1 border-t border-hairline">
                              <strong className="text-primary font-medium">Судье:</strong> {tech.judgeEffect}
                            </p>
                          )}
                          {tech.narratorNote && (
                            <p className="text-[11px] text-secondary">
                              <strong className="text-primary font-medium">Рассказчику:</strong> {tech.narratorNote}
                            </p>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {abilityModalOpen && active && (
        <NewAbilityModal
          world={world}
          resources={active.resources}
          existingCategories={existingCategories}
          initialAbility={editingAbility}
          apiSettings={apiSettings}
          reviewContext={reviewContext}
          canSaveToWorldCatalog={Boolean(world && onSaveWorld)}
          onClose={() => {
            setAbilityModalOpen(false);
            setEditingAbility(undefined);
          }}
          onCreate={handleAddAbilityToActive}
        />
      )}
    </div>
  );
}

/* ---------------- CHRONICLE TAB ---------------- */

interface ChronicleTabViewProps {
  campaign: Campaign;
  apiSettings?: ApiSettings;
  onUpdateCampaign: (next: Campaign) => void;
  onNotice: (msg: string) => void;
  initialSubTab?: ChronicleTab | null;
  initialFactionId?: string | null;
}

const COMPRESSION_LABELS: Record<CompressionLevel, string> = {
  none: 'Без сжатия',
  gentle: 'Бережный',
  dense: 'Плотный',
  hard: 'Жёсткий',
};

export function ChronicleTabView({
  campaign,
  apiSettings,
  onUpdateCampaign,
  onNotice,
  initialSubTab,
  initialFactionId,
}: ChronicleTabViewProps) {
  const [sub, setSub] = useState<ChronicleTab>(initialSubTab ?? 'memory');
  const [endingSession, setEndingSession] = useState(false);

  useEffect(() => {
    if (initialSubTab) {
      setSub(initialSubTab);
    }
  }, [initialSubTab, initialFactionId]);
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemContent, setNewMemContent] = useState('');
  const [saveLabel, setSaveLabel] = useState('');
  const [galTitle, setGalTitle] = useState('');
  const [galCaption, setGalCaption] = useState('');
  const [galUrl, setGalUrl] = useState('');

  const handleCompressNow = () => {
    const level = campaign.modules.compressionLevel;
    const compressed = compressCampaignMemories(campaign.memories, level);
    onUpdateCampaign({ ...campaign, memories: compressed });
    onNotice(`Память сжата (режим: ${COMPRESSION_LABELS[level]}).`);
  };

  const handleAddMemory = () => {
    if (!newMemTitle.trim() || !newMemContent.trim()) return;
    onUpdateCampaign({
      ...campaign,
      memories: [
        {
          id: `mem_${Date.now()}`,
          title: newMemTitle.trim(),
          content: newMemContent.trim(),
          compression: campaign.modules.compressionLevel,
          importance: 4,
          turnRange: `Ход ${campaign.turnCount}`,
          tags: ['ручная'],
          pinned: false,
          updatedAt: new Date().toISOString(),
        },
        ...campaign.memories,
      ],
    });
    setNewMemTitle('');
    setNewMemContent('');
  };

  const handleSimulateFactions = () => {
    const nextTurn = campaign.turnCount;
    const updatedFactions = campaign.factions.map((fac) => {
      const delta = Math.floor(Math.random() * 11) - 5;
      return {
        ...fac,
        influence: Math.min(Math.max(fac.influence + delta, 10), 100),
      };
    });
    const chosen = updatedFactions[Math.floor(Math.random() * updatedFactions.length)];
    const event = {
      id: `oe_${Date.now()}`,
      turnNumber: nextTurn,
      factionName: chosen?.name ?? 'Мир',
      summary: `${chosen?.name ?? 'Фракция'} обновила расстановку сил в городе за кадром.`,
      impact: 'Изменилось влияние на ближайшие сцены.',
    };
    onUpdateCampaign({
      ...campaign,
      factions: updatedFactions,
      offscreenEvents: [event, ...campaign.offscreenEvents],
    });
    onNotice('Просчитан шаг симуляции фракций.');
  };

  const handleStitch = () => {
    const chapters = campaign.sessions
      .map((s) => `Глава ${s.number} «${s.title}» (ходы ${s.turnFrom}–${s.turnTo}): ${s.summary}`)
      .join('\n');
    const pinnedFacts = campaign.memories
      .filter((m) => m.pinned)
      .slice(0, 6)
      .map((m) => `— ${m.title}: ${m.content}`)
      .join('\n');
    const summary = [
      `Кампания: ${campaign.title} (${campaign.turnCount} ходов, ${campaign.sessions.length} сессий).`,
      chapters ? `\nХронология глав:\n${chapters}` : '',
      pinnedFacts ? `\nЗакреплённые факты памяти:\n${pinnedFacts}` : '',
      campaign.quests[0]?.progress ? `\nТекущая зацепка: ${campaign.quests[0].progress}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    onUpdateCampaign({ ...campaign, lastStitchSummary: summary });
    onNotice('Склейка летописи обновлена.');
  };

  const handleDownloadStitch = () => {
    const content = campaign.lastStitchSummary || 'Склейка ещё не сформирована.';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `banshee-stitch-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyStitch = async () => {
    const content = campaign.lastStitchSummary;
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      onNotice('Текст склейки скопирован в буфер обмена.');
    } catch {
      onNotice('Не удалось скопировать текст — используйте кнопку «Скачать .txt».');
    }
  };

  const handleAddGalleryItem = () => {
    const url = galUrl.trim();
    const title = galTitle.trim();
    if (!url || !title) {
      onNotice('Укажите название и ссылку на изображение.');
      return;
    }
    const isSafeUrl =
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      url.startsWith('/') ||
      url.startsWith('data:image/');
    if (!isSafeUrl) {
      onNotice('Поддерживаются только http(s)-ссылки, относительные пути или data:image.');
      return;
    }
    onUpdateCampaign({
      ...campaign,
      gallery: [
        {
          id: `gal_${Date.now()}`,
          title,
          caption: galCaption.trim() || `Ход ${campaign.turnCount}`,
          url,
          turnNumber: campaign.turnCount,
          kind: 'scene',
        },
        ...campaign.gallery,
      ],
    });
    setGalTitle('');
    setGalCaption('');
    setGalUrl('');
    onNotice('Иллюстрация добавлена в галерею.');
  };

  const handleCreateSave = () => {
    const label = saveLabel.trim() || `Точка на ходе ${campaign.turnCount}`;
    const locName = campaign.locations.find((l) => l.id === campaign.currentLocationId)?.name ?? 'Сцена';
    onUpdateCampaign({
      ...campaign,
      saves: [
        {
          id: `save_${Date.now()}`,
          label,
          turnNumber: campaign.turnCount,
          timestamp: new Date().toISOString(),
          locationName: locName,
          summary: `Сохранено вручную в локации «${locName}».`,
        },
        ...campaign.saves,
      ],
    });
    setSaveLabel('');
    onNotice(`Создано сохранение «${label}».`);
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-primary">Летопись</h1>
          <p className="mt-1 text-sm text-secondary">Сессии, память, фракции, склейка глав, сохранения и галерея.</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {(
            [
              { id: 'sessions', label: 'Сессии' },
              { id: 'memory', label: 'Память' },
              { id: 'factions', label: 'Фракции' },
              { id: 'rumors', label: 'Слухи и молва' },
              { id: 'stitch', label: 'Склейка' },
              { id: 'saves', label: 'Сохранения' },
              { id: 'gallery', label: 'Галерея' },
            ] as { id: ChronicleTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSub(t.id)}
              className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                sub === t.id ? 'bg-accent font-medium' : 'bg-surface text-secondary hover:text-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sub === 'sessions' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-surface border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-primary">
                Быстрое завершение сессии {campaign.currentSession}
              </p>
              <p className="text-xs text-muted mt-0.5">
                Закрывает текущую главу, сбрасывает боевые/сценовые кулдауны и временные инструкции.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                disabled={endingSession}
                onClick={async () => {
                  setEndingSession(true);
                  try {
                    const fallbackSettings: ApiSettings = apiSettings ?? {
                      profiles: [],
                      activeProfileId: '',
                      useProxy: false,
                      fallbackEnabled: false,
                      useCustomGmProfile: false,
                      gmProfileId: '',
                      allowMockFallback: true,
                    };
                    const res = await runQuickSessionEnd(campaign, fallbackSettings);
                    onUpdateCampaign(res.updated);
                    onNotice(
                      res.usedMock
                        ? 'Сессия завершена со сжатой сводкой (локально).'
                        : 'Сессия завершена со сжатой сводкой модели.',
                    );
                  } finally {
                    setEndingSession(false);
                  }
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-50 whitespace-nowrap"
              >
                {endingSession ? 'Завершение…' : 'Сжатые итоги'}
              </button>
              <button
                type="button"
                disabled={endingSession}
                onClick={async () => {
                  setEndingSession(true);
                  try {
                    const fallbackSettings: ApiSettings = apiSettings ?? {
                      profiles: [],
                      activeProfileId: '',
                      useProxy: false,
                      fallbackEnabled: false,
                      useCustomGmProfile: false,
                      gmProfileId: '',
                      allowMockFallback: true,
                    };
                    const res = await runQuickSessionEnd(campaign, fallbackSettings, {
                      skipDetails: true,
                    });
                    onUpdateCampaign(res.updated);
                    onNotice('Сессия завершена в быстром режиме (детали пропущены).');
                  } finally {
                    setEndingSession(false);
                  }
                }}
                className="px-3.5 py-2 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary disabled:opacity-50 whitespace-nowrap"
              >
                Пропустить детали
              </button>
            </div>
          </div>

          {campaign.sessions.map((s) => (
            <article key={s.number} className="p-5 rounded-xl bg-surface border border-hairline space-y-1.5">
              <p className="text-xs text-muted font-mono-data">
                Сессия {s.number} · Ходы {s.turnFrom}–{s.turnTo}
              </p>
              <h2 className="font-display text-2xl font-semibold text-primary">{s.title}</h2>
              <p className="text-sm text-secondary">{s.summary}</p>
            </article>
          ))}
        </div>
      )}

      {sub === 'memory' && (
        campaign.modules.ironMan ? (
          <div className="p-8 rounded-xl bg-surface border border-[var(--danger)] text-center space-y-2">
            <Lock className="w-6 h-6 text-danger mx-auto" />
            <h2 className="text-base font-semibold text-primary">Карточки памяти закрыты (Iron Man)</h2>
            <p className="text-xs text-secondary max-w-md mx-auto leading-relaxed">
              В режиме Iron Man память кампании скрыта в интерфейсе до снятия режима в настройках игры. Вся история продолжает сохраняться и использоваться моделью.
            </p>
          </div>
        ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-surface border border-hairline">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-secondary mr-1">Уровень сжатия:</span>
              {(['gentle', 'dense', 'hard', 'none'] as CompressionLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() =>
                    onUpdateCampaign({
                      ...campaign,
                      modules: { ...campaign.modules, compressionLevel: lvl },
                    })
                  }
                  className={`px-3 py-1.5 text-xs rounded-lg transition-colors ${
                    campaign.modules.compressionLevel === lvl
                      ? 'bg-accent font-medium'
                      : 'bg-elevated text-secondary hover:text-primary'
                  }`}
                >
                  {COMPRESSION_LABELS[lvl]}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleCompressNow}
              className="px-4 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary whitespace-nowrap shrink-0"
            >
              Сжать память сейчас
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {campaign.memories.map((mem) => (
              <article key={mem.id} className="p-5 rounded-xl bg-surface border border-hairline space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-primary">{mem.title}</h3>
                    <p className="text-xs text-muted">
                      {mem.turnRange}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {COMPRESSION_LABELS[mem.compression]}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Важность {mem.importance}/5
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign({
                          ...campaign,
                          memories: campaign.memories.map((m) =>
                            m.id === mem.id ? { ...m, pinned: !m.pinned } : m,
                          ),
                        })
                      }
                      className={`p-1.5 rounded-md ${mem.pinned ? 'text-accent bg-accent-soft' : 'text-muted hover:text-primary'}`}
                      aria-label="Закрепить карточку памяти"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign({
                          ...campaign,
                          memories: campaign.memories.filter((m) => m.id !== mem.id),
                        })
                      }
                      className="p-1.5 rounded-md text-muted hover:text-danger"
                      aria-label="Удалить карточку памяти"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-secondary leading-relaxed">{mem.content}</p>
              </article>
            ))}
          </div>

          <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
            <h3 className="text-sm font-semibold text-primary">Добавить карточку памяти</h3>
            <input
              type="text"
              value={newMemTitle}
              onChange={(e) => setNewMemTitle(e.target.value)}
              placeholder="Заголовок факта…"
              className="w-full px-3 py-2 text-sm rounded-lg bg-elevated border border-hairline text-primary"
            />
            <textarea
              rows={2}
              value={newMemContent}
              onChange={(e) => setNewMemContent(e.target.value)}
              placeholder="Короткое описание для контекста модели…"
              className="w-full px-3 py-2 text-sm rounded-lg bg-elevated border border-hairline text-primary"
            />
            <button
              type="button"
              onClick={handleAddMemory}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-accent"
            >
              Сохранить карточку
            </button>
          </div>
        </div>
        )
      )}

      {sub === 'factions' && (
        <div className="space-y-8">
          <div className="flex justify-between items-center">
            <p className="text-sm text-secondary">Влияние, отношение к герою и события за кадром.</p>
            <button
              type="button"
              onClick={handleSimulateFactions}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
            >
              Сдвиг фракций
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {campaign.factions.map((fac) => (
              <div
                key={fac.id}
                className={`p-5 rounded-xl bg-surface border space-y-3 ${
                  initialFactionId === fac.id ? 'border-[var(--accent)] bg-accent-soft' : 'border-hairline'
                }`}
              >
                <h3 className="font-display text-2xl font-semibold text-primary">{fac.name}</h3>
                <p className="text-xs text-secondary leading-relaxed">{fac.summary}</p>
                <div className="space-y-1 text-xs font-mono-data">
                  <div className="flex justify-between">
                    <span className="font-sans text-muted">Отношение</span>
                    <span className={fac.attitude >= 0 ? 'text-ok' : 'text-danger'}>
                      {fac.attitude > 0 ? `+${fac.attitude}` : fac.attitude}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-muted">Влияние</span>
                    <span className="text-primary">{fac.influence}%</span>
                  </div>
                </div>
                <p className="text-xs text-muted pt-2 border-t border-hairline">{fac.status}</p>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-primary">Жизнь за кадром</h2>
            <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-hairline">
              {campaign.offscreenEvents.map((ev) => (
                <div key={ev.id} className="py-3.5 space-y-1">
                  <p className="text-xs text-muted font-mono-data">
                    Ход {ev.turnNumber} · {ev.factionName}
                  </p>
                  <p className="text-sm text-primary">{ev.summary}</p>
                  <p className="text-xs text-secondary">{ev.impact}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {sub === 'rumors' && (
        <RumorsPanel
          campaign={campaign}
          onUpdateCampaign={onUpdateCampaign}
          onNotice={onNotice}
        />
      )}

      {sub === 'stitch' && (
        <div className="p-6 rounded-xl bg-surface border border-hairline space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-primary">Склейка глав и пересказ</h2>
              <p className="text-xs text-muted mt-0.5">
                Собирает единый пересказ по сессиям, закреплённой памяти и текущим заданиям.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {campaign.lastStitchSummary && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyStitch()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Копировать
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadStitch}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Скачать .txt
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleStitch}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-accent"
              >
                Пересобрать склейку
              </button>
            </div>
          </div>
          <p className="text-sm text-secondary leading-relaxed whitespace-pre-line">
            {campaign.lastStitchSummary || 'Склейка ещё не сформирована.'}
          </p>
        </div>
      )}

      {sub === 'saves' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={saveLabel}
              onChange={(e) => setSaveLabel(e.target.value)}
              placeholder="Название контрольной точки…"
              className="flex-1 px-3.5 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary"
            />
            <button
              type="button"
              onClick={handleCreateSave}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Сохранить точку
            </button>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-xl bg-surface">
            {campaign.saves.length === 0 ? (
              <p className="p-6 text-sm text-secondary">Сохранённых точек пока нет.</p>
            ) : (
              campaign.saves.map((save) => (
                <div key={save.id} className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-primary">{save.label}</p>
                    <p className="text-xs text-muted font-mono-data">
                      Ход {save.turnNumber} · {save.locationName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNotice(`Контрольная точка «${save.label}» отмечена.`)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Открыть
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {sub === 'gallery' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-surface border border-hairline grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs text-muted mb-1" htmlFor="gal-title">
                Название сцены
              </label>
              <input
                id="gal-title"
                type="text"
                value={galTitle}
                onChange={(e) => setGalTitle(e.target.value)}
                placeholder="Ночной причал"
                className="w-full px-3 py-2 text-xs rounded-lg bg-elevated border border-hairline text-primary"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs text-muted mb-1" htmlFor="gal-url">
                URL изображения
              </label>
              <input
                id="gal-url"
                type="text"
                value={galUrl}
                onChange={(e) => setGalUrl(e.target.value)}
                placeholder="https://…"
                className="w-full px-3 py-2 text-xs font-mono-data rounded-lg bg-elevated border border-hairline text-primary"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs text-muted mb-1" htmlFor="gal-caption">
                Подпись
              </label>
              <input
                id="gal-caption"
                type="text"
                value={galCaption}
                onChange={(e) => setGalCaption(e.target.value)}
                placeholder="Короткая заметка…"
                className="w-full px-3 py-2 text-xs rounded-lg bg-elevated border border-hairline text-primary"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleAddGalleryItem}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-accent whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {campaign.gallery.map((item) => (
              <figure key={item.id} className="rounded-xl overflow-hidden bg-surface border border-hairline flex flex-col">
                <div className="aspect-[4/3] overflow-hidden border-b border-hairline">
                  <SafeBackdrop src={item.url} alt={item.title} className="w-full h-full object-cover" />
                </div>
                <figcaption className="p-4 flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-primary truncate">{item.title}</p>
                    <p className="text-xs text-secondary">{item.caption}</p>
                    <p className="text-[11px] text-muted font-mono-data">Ход {item.turnNumber}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCampaign({
                        ...campaign,
                        gallery: campaign.gallery.filter((g) => g.id !== item.id),
                      })
                    }
                    className="p-1.5 rounded-md text-muted hover:text-danger shrink-0"
                    aria-label={`Удалить ${item.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- WORLD TAB ---------------- */

interface WorldTabProps {
  campaign: Campaign;
  world: WorldSchema | undefined;
  apiSettings?: ApiSettings;
  onUpdateCampaign: (next: Campaign) => void;
  onSaveWorld?: (world: WorldSchema) => void;
  onNotice?: (msg: string) => void;
}

export function WorldTab({ campaign, world, apiSettings, onUpdateCampaign, onSaveWorld, onNotice }: WorldTabProps) {
  const [worldSub, setWorldSub] = useState<'world' | 'timeline' | 'pacts'>('world');
  const loc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
  const monthName = world?.months[campaign.calendar.monthIndex % world.months.length] ?? 'Месяц';
  const calendarEvents = campaign.calendarEvents ?? [];
  const retiredChars = campaign.characters.filter((c) => !c.alive);
  const retiredQuests = campaign.quests.filter((q) => q.status !== 'active');
  const activePactCount = (campaign.pacts ?? []).filter((p) => p.status === 'active').length;

  const handleRebuild = () => {
    const { updated, summary } = rebuildWorldState(campaign);
    onUpdateCampaign(updated);
    onNotice?.(summary);
  };

  const [allowEvolveInventory, setAllowEvolveInventory] = useState(true);

  const handleAdvanceTime = (hours: number, options?: { months?: number; years?: number }) => {
    const monthsPerYear = Math.max(1, world?.months.length ?? 12);
    const nextCalendar = normalizeCalendarState(
      {
        ...campaign.calendar,
        year: campaign.calendar.year + Math.round(options?.years ?? 0),
        monthIndex: campaign.calendar.monthIndex + Math.round(options?.months ?? 0),
        hour: campaign.calendar.hour + Math.round(hours),
      },
      monthsPerYear,
      30,
    );
    const approxDays =
      Math.floor(hours / 24) +
      Math.round(options?.months ?? 0) * 30 +
      Math.round(options?.years ?? 0) * monthsPerYear * 30;

    let working: Campaign = {
      ...campaign,
      calendar: nextCalendar,
    };
    const noticeParts: string[] = [];

    if (approxDays > 0 && campaign.modules.lifestyleEnabled) {
      const hero = working.characters.find((c) => c.isPlayer);
      const lifeRes = applyDailyLifestyleDeduction(hero, working.modules, approxDays);
      if (lifeRes.updatedHero && hero) {
        working = {
          ...working,
          characters: working.characters.map((c) =>
            c.id === hero.id ? lifeRes.updatedHero! : c,
          ),
        };
      }
      if (lifeRes.deltas.length > 0) {
        noticeParts.push(lifeRes.deltas.join(', '));
      }
    }

    const calRes = advanceCalendarEventsOnTime(working, world, working.turnCount);
    working = calRes.updated;
    if (calRes.notices.length > 0) {
      noticeParts.push(...calRes.notices);
    }

    const evoRes = evolveCampaignNpcs(working, world, {
      source: 'time_skip',
      allowInventoryUpdate: allowEvolveInventory,
      previousCalendar: campaign.calendar,
      turnNumber: working.turnCount,
    });
    working = evoRes.updated;
    if (evoRes.notices.length > 0) {
      noticeParts.push(...evoRes.notices);
    }

    onUpdateCampaign(working);
    const skipLabel = options?.years
      ? `+${options.years} г.`
      : options?.months
        ? `+${options.months} мес.`
        : approxDays > 0
          ? `+${approxDays} сут.`
          : `+${hours} ч.`;
    onNotice?.(
      noticeParts.length > 0
        ? `Таймскип (${skipLabel}): ${noticeParts.join(' · ')}`
        : `Время сдвинуто (${skipLabel}).`,
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-primary">Мир вокруг</h1>
          <p className="mt-1 text-sm text-secondary">
            Обстановка сцены, календарь событий, контракты/пакты и архив «Снятые с доски».
          </p>
        </div>
        {worldSub === 'world' && (
          <button
            type="button"
            onClick={handleRebuild}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Пересобрать состояние
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setWorldSub('world')}
          className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
            worldSub === 'world'
              ? 'border-[var(--accent)] bg-accent-soft text-accent'
              : 'border-hairline bg-surface text-secondary hover:text-primary'
          }`}
        >
          Обзор мира
        </button>
        <button
          type="button"
          onClick={() => setWorldSub('timeline')}
          className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
            worldSub === 'timeline'
              ? 'border-[var(--accent)] bg-accent-soft text-accent'
              : 'border-hairline bg-surface text-secondary hover:text-primary'
          }`}
        >
          Таймлайн и старт
        </button>
        <button
          type="button"
          onClick={() => setWorldSub('pacts')}
          className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
            worldSub === 'pacts'
              ? 'border-[var(--accent)] bg-accent-soft text-accent'
              : 'border-hairline bg-surface text-secondary hover:text-primary'
          }`}
        >
          Пакты ({campaign.pacts?.length ?? 0}
          {activePactCount > 0 ? ` · активных: ${activePactCount}` : ''})
        </button>
      </div>

      {worldSub === 'timeline' ? (
        <TimelineBookmarksPanel
          campaign={campaign}
          world={world}
          onUpdateCampaign={onUpdateCampaign}
          onSaveWorld={onSaveWorld}
          onNotice={onNotice}
        />
      ) : worldSub === 'pacts' ? (
        <PactsPanel
          campaign={campaign}
          apiSettings={apiSettings}
          onUpdateCampaign={onUpdateCampaign}
          onNotice={onNotice}
        />
      ) : (
        <div className="space-y-10">
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-2">
          <p className="text-xs text-muted">Обстановка сцены</p>
          <h2 className="font-display text-2xl font-semibold text-primary">{loc?.name ?? 'Неизвестно'}</h2>
          <p className="text-sm text-secondary leading-relaxed">{campaign.sceneAtmosphere}</p>
          <p className="text-xs text-muted pt-1">
            В сцене:{' '}
            {campaign.characters.filter((c) => c.alive && c.inScene).map((c) => c.name).join(', ') || 'никого не отмечено'}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
          <div>
            <p className="text-xs text-muted">Календарь · {world?.calendarName ?? 'Летоисчисление'}</p>
            <p className="font-display text-2xl font-semibold text-primary">
              {campaign.calendar.day} {monthName}, {campaign.calendar.year} год
            </p>
            <p className="text-sm text-secondary font-mono-data">
              Время: {String(campaign.calendar.hour).padStart(2, '0')}:00
            </p>
            <p className="text-xs text-muted mt-0.5">{campaign.calendar.weather}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleAdvanceTime(1)}
              className="px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              +1 час
            </button>
            <button
              type="button"
              onClick={() => handleAdvanceTime(6)}
              className="px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              +6 часов
            </button>
            <button
              type="button"
              onClick={() => handleAdvanceTime(24)}
              className="px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              +1 день
            </button>
            <button
              type="button"
              onClick={() => handleAdvanceTime(24 * 7)}
              className="px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              +7 дн.
            </button>
            <button
              type="button"
              onClick={() => handleAdvanceTime(0, { months: 1 })}
              className="px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              +1 мес.
            </button>
            <button
              type="button"
              onClick={() => handleAdvanceTime(0, { years: 1 })}
              className="px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-accent"
            >
              +1 год
            </button>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-secondary cursor-pointer ml-1">
              <input
                type="checkbox"
                checked={allowEvolveInventory}
                onChange={(e) => setAllowEvolveInventory(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Обновлять инвентарь NPC (без ручных)
            </label>
          </div>
        </div>
      </section>

      {/* Calendar of Events (Month Grid + Board/Archive + New Event Modal) */}
      <WorldCalendarPanel
        campaign={campaign}
        world={world}
        onUpdateCampaign={onUpdateCampaign}
        onNotice={onNotice}
      />

      {campaign.modules.ironMan ? (
        <section className="p-6 rounded-xl bg-surface border border-[var(--danger)] flex items-start gap-3">
          <Lock className="w-5 h-5 text-danger shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-primary">Замыслы мира и скрытые события закрыты (Iron Man)</h2>
            <p className="text-xs text-secondary leading-relaxed">
              В режиме Iron Man события за кадром и скрытые замыслы мира недоступны для просмотра. Они продолжают развиваться самостоятельно.
            </p>
          </div>
        </section>
      ) : (
        campaign.offscreenEvents.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-primary">Недавние события за кадром</h2>
            <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-xl bg-surface">
              {campaign.offscreenEvents.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className={`p-4 flex items-start justify-between gap-3 ${ev.reverted ? 'opacity-55' : ''}`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-data text-muted">
                      <span>Ход {ev.turnNumber} · {ev.factionName}</span>
                      {ev.source && (
                        <span className="px-1.5 py-0.5 rounded bg-elevated border border-hairline text-[10px] text-accent">
                          {EVOLUTION_SOURCE_RU_LABELS[ev.source]} ({ev.source})
                        </span>
                      )}
                      {ev.reverted && (
                        <span className="px-1.5 py-0.5 rounded bg-elevated border border-hairline text-[10px] text-warning">
                          Откачено
                        </span>
                      )}
                    </div>
                    <p className={`text-sm text-primary ${ev.reverted ? 'line-through' : ''}`}>
                      {ev.summary}
                    </p>
                    <p className="text-xs text-secondary">{ev.impact}</p>
                  </div>
                  {ev.characterId && ev.chronologyEntryId && !ev.reverted && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = revertCharacterChronologyEntry(
                          campaign,
                          ev.characterId!,
                          ev.chronologyEntryId!,
                        );
                        if (res.reverted) {
                          onUpdateCampaign(res.updated);
                        }
                        onNotice?.(res.notice);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-elevated border border-hairline text-[11px] text-secondary hover:text-primary shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Откатить
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )
      )}

      {/* Lore */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-primary">Что известно</h2>
        <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-xl bg-surface">
          {campaign.lore.map((entry) => (
            <div key={entry.id} className="p-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs text-muted">
                  {entry.category}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  {entry.known ? 'Известно герою' : 'Скрытая тайна'}
                </p>
                <h3 className="text-sm font-semibold text-primary">{entry.title}</h3>
                <p className="text-xs text-secondary leading-relaxed">
                  {entry.known ? entry.content : 'Эта запись ещё не открыта по ходу истории.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateCampaign({
                    ...campaign,
                    lore: campaign.lore.map((l) => (l.id === entry.id ? { ...l, known: !l.known } : l)),
                  })
                }
                className="p-2 rounded-lg text-muted hover:text-primary hover:bg-theme-hover shrink-0"
                title={entry.known ? 'Скрыть' : 'Раскрыть'}
              >
                {entry.known ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Retired / Off the Board Archive */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-primary">Снятые с доски</h2>
        <p className="text-xs text-secondary">
          Архив выбывших персонажей, закрытых заданий и снятых событий календаря.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-surface border border-hairline space-y-2.5">
            <p className="text-xs font-semibold text-primary">
              Выбывшие персонажи ({retiredChars.length})
            </p>
            {retiredChars.length === 0 ? (
              <p className="text-xs text-muted">Все персонажи ещё в игре.</p>
            ) : (
              retiredChars.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-secondary truncate">
                    {ch.name} · {ch.title}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCampaign({
                        ...campaign,
                        characters: campaign.characters.map((c) =>
                          c.id === ch.id ? { ...c, alive: true, wound: 'wound' } : c,
                        ),
                      })
                    }
                    className="text-accent hover:underline shrink-0"
                  >
                    Вернуть
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="p-4 rounded-xl bg-surface border border-hairline space-y-2.5">
            <p className="text-xs font-semibold text-primary">
              Завершённые и проваленные задания ({retiredQuests.length})
            </p>
            {retiredQuests.length === 0 ? (
              <p className="text-xs text-muted">Снятых заданий пока нет.</p>
            ) : (
              retiredQuests.map((q) => (
                <div key={q.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-secondary truncate">
                    {getReadableQuestTitle(q)} · {q.status === 'completed' ? 'завершено' : 'провалено'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCampaign({
                        ...campaign,
                        quests: campaign.quests.map((item) =>
                          item.id === q.id ? { ...item, status: 'active' } : item,
                        ),
                      })
                    }
                    className="text-accent hover:underline shrink-0"
                  >
                    Вернуть
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="p-4 rounded-xl bg-surface border border-hairline space-y-2.5">
            <p className="text-xs font-semibold text-primary">
              Снятые события календаря ({calendarEvents.filter((e) => e.status === 'archived').length})
            </p>
            {calendarEvents.filter((e) => e.status === 'archived').length === 0 ? (
              <p className="text-xs text-muted">Архивных событий пока нет.</p>
            ) : (
              calendarEvents
                .filter((e) => e.status === 'archived')
                .map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-secondary truncate">
                      {ev.title} · дн. {ev.day}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign({
                          ...campaign,
                          calendarEvents: calendarEvents.map((item) =>
                            item.id === ev.id ? { ...item, status: 'scheduled' } : item,
                          ),
                        })
                      }
                      className="text-accent hover:underline shrink-0"
                    >
                      Вернуть
                    </button>
                  </div>
                ))
            )}
          </div>
        </div>
      </section>
        </div>
      )}
    </div>
  );
}

/* ---------------- MAP TAB ---------------- */

interface MapTabProps {
  campaign: Campaign;
  onUpdateCampaign: (next: Campaign) => void;
  onNotice: (msg: string) => void;
  onOpenCharacter?: (charId: string) => void;
  onOpenFaction?: (factionId: string) => void;
}

export function MapTab({
  campaign,
  onUpdateCampaign,
  onNotice,
  onOpenCharacter,
  onOpenFaction,
}: MapTabProps) {
  const [selectedId, setSelectedId] = useState(campaign.currentLocationId);
  const selected = campaign.locations.find((l) => l.id === selectedId) ?? campaign.locations[0];

  const getCharsAt = (locId: string) =>
    campaign.characters.filter((c) => c.alive && (c.locationId ?? campaign.currentLocationId) === locId);

  const getFactionsAt = (locId: string) =>
    campaign.factions.filter(
      (f, idx) => (f.locationId ?? campaign.locations[idx % Math.max(1, campaign.locations.length)]?.id) === locId,
    );

  const handleTravel = (locId: string) => {
    const target = campaign.locations.find((l) => l.id === locId);
    if (!target) return;
    onUpdateCampaign({
      ...campaign,
      currentLocationId: locId,
      locations: campaign.locations.map((l) => (l.id === locId ? { ...l, discovered: true } : l)),
      characters: campaign.characters.map((c) =>
        c.isPlayer ? { ...c, locationId: locId } : c,
      ),
      sceneAtmosphere: target.atmosphere,
    });
    onNotice(`Переход в локацию «${target.name}».`);
  };

  const handleMoveCharacter = (charId: string, locId: string) => {
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) =>
        c.id === charId
          ? { ...c, locationId: locId, inScene: locId === campaign.currentLocationId }
          : c,
      ),
    });
  };

  const handleMoveFaction = (factionId: string, locId: string) => {
    const target = campaign.locations.find((l) => l.id === locId);
    onUpdateCampaign({
      ...campaign,
      factions: campaign.factions.map((f) =>
        f.id === factionId
          ? { ...f, locationId: locId, status: target ? `Позиция: ${target.name}` : f.status }
          : f,
      ),
    });
  };

  const selectedChars = selected ? getCharsAt(selected.id) : [];
  const selectedFactions = selected ? getFactionsAt(selected.id) : [];

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="border-b border-hairline pb-4">
        <h1 className="font-display text-3xl font-semibold text-primary">Карта</h1>
        <p className="mt-1 text-sm text-secondary">
          Узлы маршрута, позиции персонажей и присутствие фракций.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 aspect-[16/10] rounded-2xl bg-surface border border-hairline relative overflow-hidden">
          <svg viewBox="0 0 100 100" className="w-full h-full">
            <path d="M5,78 Q35,60 55,75 T95,60" fill="none" stroke="var(--border-hairline)" strokeWidth="0.4" />
            <path d="M10,30 Q40,12 68,28 T95,22" fill="none" stroke="var(--border-hairline)" strokeWidth="0.4" />
            {campaign.locations.map((loc) =>
              loc.connections.map((targetId) => {
                const target = campaign.locations.find((l) => l.id === targetId);
                if (!target || loc.id > target.id) return null;
                return (
                  <line
                    key={`${loc.id}_${target.id}`}
                    x1={loc.x}
                    y1={loc.y}
                    x2={target.x}
                    y2={target.y}
                    stroke="var(--border-strong)"
                    strokeWidth="0.45"
                    strokeDasharray={loc.discovered && target.discovered ? undefined : '1.5 1.5'}
                  />
                );
              }),
            )}
            {campaign.locations.map((loc) => {
              const isCurrent = loc.id === campaign.currentLocationId;
              const isSelected = loc.id === selected?.id;
              const charCount = getCharsAt(loc.id).length;
              const facCount = getFactionsAt(loc.id).length;
              return (
                <g
                  key={loc.id}
                  onClick={() => setSelectedId(loc.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={loc.x}
                    cy={loc.y}
                    r={isCurrent ? 2.8 : 2.1}
                    fill={isCurrent ? 'var(--accent)' : loc.discovered ? 'var(--bg-elevated)' : 'var(--bg-canvas)'}
                    stroke={isSelected || isCurrent ? 'var(--accent)' : 'var(--text-secondary)'}
                    strokeWidth="0.7"
                  />
                  <text
                    x={loc.x}
                    y={loc.y + 5.2}
                    textAnchor="middle"
                    fontSize="2.7"
                    fill={loc.discovered ? 'var(--text-primary)' : 'var(--text-muted)'}
                    className="select-none"
                  >
                    {loc.discovered ? loc.name : 'Неизвестное место'}
                  </text>
                  {(charCount > 0 || facCount > 0) && (
                    <text
                      x={loc.x}
                      y={loc.y + 8.4}
                      textAnchor="middle"
                      fontSize="2.0"
                      fill="var(--text-secondary)"
                      className="select-none"
                    >
                      {charCount > 0 ? `перс: ${charCount}` : ''}
                      {charCount > 0 && facCount > 0 ? ' · ' : ''}
                      {facCount > 0 ? `фракц: ${facCount}` : ''}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {selected && (
          <div className="lg:col-span-4 p-5 rounded-2xl bg-surface border border-hairline space-y-4 self-start">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-accent mt-1 shrink-0" />
              <div>
                <p className="text-xs text-muted">{selected.region}</p>
                <h2 className="font-display text-2xl font-semibold text-primary">
                  {selected.discovered ? selected.name : 'Неизвестная область'}
                </h2>
              </div>
            </div>
            <p className="text-sm text-secondary leading-relaxed">{selected.description}</p>
            <p className="text-xs text-muted">{selected.atmosphere}</p>

            <div className="pt-2 border-t border-hairline space-y-1.5 text-xs">
              <p className="font-medium text-primary">Персонажи и группа здесь ({selectedChars.length})</p>
              {selectedChars.length === 0 ? (
                <p className="text-muted">Никого не отмечено.</p>
              ) : (
                selectedChars.map((ch) => (
                  <div key={ch.id} className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenCharacter?.(ch.id)}
                      className="text-left text-secondary hover:text-accent transition-colors truncate"
                    >
                      {ch.name}{' '}
                      <span className="text-muted">
                        · {ch.isPlayer ? 'герой' : ch.inParty ? 'группа' : 'NPC'}
                      </span>
                    </button>
                    {onOpenCharacter && (
                      <button
                        type="button"
                        onClick={() => onOpenCharacter(ch.id)}
                        className="text-[11px] text-accent hover:underline shrink-0"
                      >
                        Карточка
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-hairline space-y-1.5 text-xs">
              <p className="font-medium text-primary">Фракции здесь ({selectedFactions.length})</p>
              {selectedFactions.length === 0 ? (
                <p className="text-muted">Влияние не закреплено.</p>
              ) : (
                selectedFactions.map((fac) => (
                  <div key={fac.id} className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenFaction?.(fac.id)}
                      className="text-left text-secondary hover:text-accent transition-colors truncate"
                    >
                      {fac.name} <span className="text-muted font-mono-data">· {fac.influence}%</span>
                    </button>
                    {onOpenFaction && (
                      <button
                        type="button"
                        onClick={() => onOpenFaction(fac.id)}
                        className="text-[11px] text-accent hover:underline shrink-0"
                      >
                        Открыть
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {selected.id === campaign.currentLocationId ? (
              <p className="text-xs font-medium text-accent pt-2">Вы находитесь здесь</p>
            ) : (
              <button
                type="button"
                onClick={() => handleTravel(selected.id)}
                className="w-full px-4 py-2 text-xs font-medium rounded-lg bg-accent"
              >
                Перейти сюда
              </button>
            )}
          </div>
        )}
      </div>

      {/* Positions Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
          <h2 className="text-sm font-semibold text-primary">Позиции персонажей и группы</h2>
          <div className="divide-y divide-[var(--border-hairline)]">
            {campaign.characters
              .filter((c) => c.alive)
              .map((ch) => (
                <div key={ch.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenCharacter?.(ch.id)}
                    className="text-left text-primary hover:text-accent font-medium truncate transition-colors"
                  >
                    {ch.name}
                    {ch.inParty && !ch.isPlayer ? (
                      <span className="text-muted font-normal ml-1.5">· группа</span>
                    ) : null}
                  </button>
                  <select
                    aria-label={`Локация персонажа ${ch.name}`}
                    value={ch.locationId ?? campaign.currentLocationId}
                    onChange={(e) => handleMoveCharacter(ch.id, e.target.value)}
                    className="px-2.5 py-1 rounded-md bg-elevated border border-hairline text-secondary"
                  >
                    {campaign.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
          <h2 className="text-sm font-semibold text-primary">Позиции фракций</h2>
          <div className="divide-y divide-[var(--border-hairline)]">
            {campaign.factions.map((fac, idx) => (
              <div key={fac.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenFaction?.(fac.id)}
                  className="text-left text-primary hover:text-accent font-medium truncate transition-colors"
                >
                  {fac.name} <span className="text-muted font-mono-data font-normal">· {fac.influence}%</span>
                </button>
                <select
                  aria-label={`Локация фракции ${fac.name}`}
                  value={fac.locationId ?? campaign.locations[idx % Math.max(1, campaign.locations.length)]?.id ?? ''}
                  onChange={(e) => handleMoveFaction(fac.id, e.target.value)}
                  className="px-2.5 py-1 rounded-md bg-elevated border border-hairline text-secondary"
                >
                  {campaign.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- GAME SETTINGS TAB ---------------- */

interface GameSettingsTabProps {
  campaign: Campaign;
  readingSettings: ReadingSettings;
  onUpdateCampaign: (next: Campaign) => void;
  onUpdateReading: (next: ReadingSettings) => void;
  onNotice?: (msg: string) => void;
}

const THEME_OPTIONS: { id: ThemeId; label: string }[] = [
  { id: 'noir', label: 'Тёмный гримуар' },
  { id: 'parchment', label: 'Пергамент' },
  { id: 'nordic', label: 'Север' },
  { id: 'light', label: 'Светлая бумага' },
];

const FONT_OPTIONS: { id: FontId; label: string }[] = [
  { id: 'serif', label: 'Source Serif' },
  { id: 'lora', label: 'Lora' },
  { id: 'sans', label: 'Manrope' },
];

export function GameSettingsTab({
  campaign,
  readingSettings,
  onUpdateCampaign,
  onUpdateReading,
  onNotice,
}: GameSettingsTabProps) {
  const [realismAdvancedOpen, setRealismAdvancedOpen] = useState(false);
  const [realismEditUnlocked, setRealismEditUnlocked] = useState(false);
  const budget = computeMemoryBudget(campaign);
  const tracedTurns = campaign.turns.filter((t) => t.pipelineTrace && t.pipelineTrace.length > 0);
  const latestTraced = tracedTurns[tracedTurns.length - 1];
  const latestRawTurn = [...campaign.turns].reverse().find((t) => Boolean(t.rawResponse));
  const toggleRule = (key: keyof Campaign['modules']['worldRuleToggles']) => {
    onUpdateCampaign({
      ...campaign,
      modules: {
        ...campaign.modules,
        worldRuleToggles: {
          ...campaign.modules.worldRuleToggles,
          [key]: !campaign.modules.worldRuleToggles[key],
        },
      },
    });
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-10">
      <div className="border-b border-hairline pb-4">
        <h1 className="font-display text-3xl font-semibold text-primary">Настройки игры и чтения</h1>
        <p className="mt-1 text-sm text-secondary">Внешний вид ленты, чувствительный раздел и модули правил кампании.</p>
      </div>

      {/* Reading & Appearance */}
      <section className="space-y-6 pb-8 border-b border-hairline">
        <h2 className="text-base font-semibold text-primary">Чтение и вид</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <span className="text-xs text-secondary block">Тема оформления</span>
            <div className="grid grid-cols-2 gap-2">
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdateReading({ ...readingSettings, theme: t.id })}
                  className={`px-3 py-2 text-xs rounded-lg border transition-colors ${
                    readingSettings.theme === t.id
                      ? 'bg-accent border-transparent font-medium'
                      : 'bg-surface border-hairline text-secondary hover:text-primary'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs text-secondary block">Шрифт рассказа</span>
            <div className="grid grid-cols-3 gap-2">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onUpdateReading({ ...readingSettings, font: f.id })}
                  className={`px-3 py-2 text-xs rounded-lg border transition-colors ${
                    readingSettings.font === f.id
                      ? 'bg-accent border-transparent font-medium'
                      : 'bg-surface border-hairline text-secondary hover:text-primary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-secondary">Размер текста</span>
              <span className="font-mono-data text-primary">{readingSettings.fontSize} px</span>
            </div>
            <input
              type="range"
              min={14}
              max={22}
              step={1}
              value={readingSettings.fontSize}
              onChange={(e) =>
                onUpdateReading({ ...readingSettings, fontSize: Number(e.target.value) })
              }
              className="w-full accent-[var(--accent)]"
            />
          </div>

          <div className="space-y-2">
            <span className="text-xs text-secondary block">Ширина колонки</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'narrow', label: 'Узкая' },
                  { id: 'medium', label: 'Средняя' },
                  { id: 'wide', label: 'Широкая' },
                ] as { id: ReadingSettings['columnWidth']; label: string }[]
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onUpdateReading({ ...readingSettings, columnWidth: w.id })}
                  className={`px-3 py-2 text-xs rounded-lg border transition-colors ${
                    readingSettings.columnWidth === w.id
                      ? 'bg-accent border-transparent font-medium'
                      : 'bg-surface border-hairline text-secondary hover:text-primary'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          {[
            {
              key: 'showBackdrops' as const,
              label: 'Задники сцены',
              desc: 'Показывать атмосферное изображение позади ленты.',
            },
            {
              key: 'showPortraits' as const,
              label: 'Портреты',
              desc: 'Показывать портреты в карточках и шторке героя.',
            },
            {
              key: 'highlightNames' as const,
              label: 'Отмечать имена персонажей',
              desc: 'Пунктир под именами, карточка по наведению и клику.',
            },
            {
              key: 'suggestReplies' as const,
              label: 'Предлагать варианты хода',
              desc: '3 реплики голосом героя над полем ввода (Tab для перебора).',
            },
          ].map((item) => (
            <label key={item.key} className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={readingSettings[item.key]}
                onChange={(e) =>
                  onUpdateReading({ ...readingSettings, [item.key]: e.target.checked })
                }
                className="mt-1 accent-[var(--accent)]"
              />
              <span>
                <span className="text-sm font-medium text-primary block">{item.label}</span>
                <span className="text-xs text-secondary block">{item.desc}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* Sensitive Section */}
      <section className="space-y-4 pb-8 border-b border-hairline">
        <div>
          <h2 className="text-base font-semibold text-primary">Чувствительный раздел</h2>
          <p className="text-xs text-secondary mt-0.5">
            Изменение применяется со следующего хода.
          </p>
        </div>
        <div className="space-y-2">
          <span className="text-xs text-secondary block">Романтические сцены</span>
          {(() => {
            const activeRomanceMode: RomanceLevel =
              readingSettings.romanceScenesMode ?? readingSettings.romanceLevel ?? 'off';
            return (
              <>
                <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-lg bg-surface border border-hairline">
                  {(
                    [
                      { id: 'off', label: 'Выключено' },
                      { id: 'medium', label: 'Средне' },
                      { id: 'on', label: 'Включено' },
                    ] as { id: RomanceLevel; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateReading({
                          ...readingSettings,
                          romanceLevel: opt.id,
                          romanceScenesMode: opt.id,
                        })
                      }
                      className={`px-4 py-1.5 text-xs rounded-md transition-colors ${
                        activeRomanceMode === opt.id
                          ? 'bg-accent font-medium'
                          : 'text-secondary hover:text-primary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  {ROMANCE_MODE_DESCRIPTIONS[activeRomanceMode]}
                </p>
              </>
            );
          })()}
        </div>
      </section>

      {/* Difficulty, Iron Man & Collapsible Modules */}
      <section className="space-y-5">
        <h2 className="text-base font-semibold text-primary">Сложность, режим и модули</h2>

        <DifficultyAndIronManPanel
          mode="settings"
          difficulty={campaign.modules.ironMan ? 'nightmare' : campaign.modules.difficulty ?? 'medium'}
          ironMan={Boolean(campaign.modules.ironMan)}
          ironManLockedOut={Boolean(campaign.modules.ironManLockedOut)}
          onChangeDifficulty={(next) =>
            onUpdateCampaign({
              ...campaign,
              modules: {
                ...campaign.modules,
                difficulty: campaign.modules.ironMan ? 'nightmare' : next,
              },
            })
          }
          onToggleIronMan={(next) => {
            if (!next && campaign.modules.ironMan) {
              onUpdateCampaign({
                ...campaign,
                modules: {
                  ...campaign.modules,
                  ironMan: false,
                  ironManLockedOut: true,
                },
              });
              onNotice?.('Режим Iron Man снят навсегда для этой кампании.');
            }
          }}
        />

        <CollapsibleModulesPanel
          mode="settings"
          defaultOpen
          value={{
            lifestyleEnabled: Boolean(campaign.modules.lifestyleEnabled),
            familyTreeEnabled: Boolean(campaign.modules.familyTreeEnabled),
            relayEnabled: campaign.modules.relayEnabled,
            mercyEnabled: campaign.modules.mercyEnabled,
            mercyChance: campaign.modules.mercyChance,
            mercyUsedCount: campaign.modules.mercyUsedCount,
            gachaSystem: campaign.modules.worldRuleToggles.gachaSystem,
            antiMetagame: campaign.modules.worldRuleToggles.antiMetagame,
          }}
          onChange={(patch) =>
            onUpdateCampaign({
              ...campaign,
              modules: {
                ...campaign.modules,
                lifestyleEnabled: patch.lifestyleEnabled ?? campaign.modules.lifestyleEnabled,
                familyTreeEnabled: patch.familyTreeEnabled ?? campaign.modules.familyTreeEnabled,
                relayEnabled: patch.relayEnabled ?? campaign.modules.relayEnabled,
                mercyEnabled: patch.mercyEnabled ?? campaign.modules.mercyEnabled,
                mercyChance: patch.mercyChance ?? campaign.modules.mercyChance,
              },
            })
          }
        />

        <div className="space-y-2 pt-2">
          <p className="text-xs text-muted">Дополнительные правила мира</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {WORLD_RULE_MODULES.filter((r) => r.id !== 'gachaSystem' && r.id !== 'antiMetagame').map((rule) => {
            const enabled = campaign.modules.worldRuleToggles[rule.id];
            return (
              <label
                key={rule.id}
                className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                  enabled
                    ? 'bg-accent-soft border-[var(--accent)]'
                    : 'bg-surface border-hairline hover:bg-theme-hover'
                }`}
              >
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={() => toggleRule(rule.id)}
                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                />
                <span className="min-w-0 space-y-1">
                  <span className="text-sm font-medium text-primary block leading-snug">
                    {rule.label}
                  </span>
                  <span className="text-xs text-secondary block leading-relaxed">
                    {rule.description}
                  </span>
                  <span className="text-[11px] font-mono-data text-accent block pt-0.5 leading-snug">
                    {rule.modifiers}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        </div>

        <WorldSwitchesPanel
          campaign={campaign}
          onUpdateCampaign={onUpdateCampaign}
        />

        <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-primary">18+ и реализм мира</p>
              <p className="text-[11px] font-mono-data text-muted leading-snug">
                {buildRealismSummaryLine(campaign.modules)}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setRealismAdvancedOpen((prev) => {
                  const next = !prev;
                  if (!next) setRealismEditUnlocked(false);
                  return next;
                })
              }
              className="px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary shrink-0"
            >
              {realismAdvancedOpen ? 'Скрыть дополнительно' : 'Дополнительно'}
            </button>
          </div>

          {realismAdvancedOpen && (
            <div className="pt-2 border-t border-hairline space-y-3">
              {!realismEditUnlocked ? (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-elevated border border-hairline">
                  <p className="text-[11px] text-secondary leading-snug">
                    Параметры скопированы из настроек мира при старте. Правка меняет только эту кампанию.
                  </p>
                  <button
                    type="button"
                    onClick={() => setRealismEditUnlocked(true)}
                    className="px-3 py-1.5 rounded-lg border border-[var(--accent)] bg-accent-soft text-accent font-medium shrink-0"
                  >
                    Изменить для кампании
                  </button>
                </div>
              ) : (
                <WorldRealismPanel
                  title="Изменить реализм для этой кампании"
                  value={campaign.modules.realismSettings}
                  showDetailedHints
                  onChange={(next) =>
                    onUpdateCampaign({
                      ...campaign,
                      modules: {
                        ...campaign.modules,
                        realismSettings: next,
                      },
                    })
                  }
                />
              )}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs text-secondary mb-1.5" htmlFor="custom-prompt-note">
            Дополнительные указания Ведущему
          </label>
          <textarea
            id="custom-prompt-note"
            rows={2}
            value={campaign.modules.customPromptNote}
            onChange={(e) =>
              onUpdateCampaign({
                ...campaign,
                modules: { ...campaign.modules, customPromptNote: e.target.value },
              })
            }
            placeholder="Стиль прозы, темп сцен, запрещённые штампы…"
            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-surface border border-hairline text-primary"
          />
        </div>
      </section>
      {/* Diagnostics: Pipeline Log, Memory Budget, Raw Model Response */}
      <section className="space-y-6 pt-8 border-t border-hairline">
        <div>
          <h2 className="text-base font-semibold text-primary">Отладка и бюджет памяти</h2>
          <p className="text-xs text-secondary mt-0.5">
            Этапы последнего хода (до ответа, после ответа, конец сессии), оценка контекста и сырой ответ модели.
          </p>
        </div>

        {/* Memory Budget */}
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-primary">Бюджет памяти контекста</p>
              <p className="text-xs font-mono-data text-muted mt-0.5">
                ≈ {budget.estimatedTokens} / {budget.softLimitTokens} токенов ({budget.utilizationPct}%)
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onUpdateCampaign({
                  ...campaign,
                  memories: compressCampaignMemories(campaign.memories, campaign.modules.compressionLevel),
                });
                onNotice?.('Память сжата по текущему режиму.');
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              Сжать память сейчас
            </button>
          </div>

          <div className="h-2 rounded-full bg-elevated overflow-hidden">
            <div
              className={`h-full transition-all ${
                budget.utilizationPct >= 85
                  ? 'bg-[var(--danger)]'
                  : budget.utilizationPct >= 60
                    ? 'bg-[var(--warn)]'
                    : 'bg-[var(--accent)]'
              }`}
              style={{ width: `${budget.utilizationPct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-data">
            <div>
              <p className="font-sans text-muted">Закреплённая память</p>
              <p className="text-primary mt-0.5">{budget.pinnedChars} симв.</p>
            </div>
            <div>
              <p className="font-sans text-muted">Последние 6 ходов</p>
              <p className="text-primary mt-0.5">{budget.recentTurnsChars} симв.</p>
            </div>
            <div>
              <p className="font-sans text-muted">Известный лор</p>
              <p className="text-primary mt-0.5">{budget.loreChars} симв.</p>
            </div>
            <div>
              <p className="font-sans text-muted">Вся память ({campaign.memories.length})</p>
              <p className="text-primary mt-0.5">{budget.allMemoriesChars} симв.</p>
            </div>
          </div>
        </div>

        {/* Turn Stage Log */}
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-4">
          <p className="text-sm font-medium text-primary">
            Лог этапов хода {latestTraced ? `(ход ${latestTraced.turnNumber})` : ''}
          </p>
          {!latestTraced?.pipelineTrace ? (
            <p className="text-xs text-muted">
              Отправьте ход на игровом столе, чтобы увидеть этапы «до ответа», «после ответа» и «конец сессии».
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  { id: 'pre', label: 'До ответа' },
                  { id: 'post', label: 'После ответа' },
                  { id: 'session', label: 'Конец сессии' },
                ] as const
              ).map((group) => {
                const items =
                  group.id === 'pre'
                    ? (latestTraced.pipelineTrace ?? []).filter((s) => s.phase === 'pre' || s.phase === 'gen')
                    : (latestTraced.pipelineTrace ?? []).filter((s) => s.phase === group.id);
                return (
                  <div key={group.id} className="p-3.5 rounded-lg bg-elevated border border-hairline space-y-2">
                    <p className="text-xs font-semibold text-accent">{group.label}</p>
                    {items.length === 0 ? (
                      <p className="text-[11px] text-muted">Нет записей.</p>
                    ) : (
                      items.map((st) => (
                        <div key={st.id} className="text-xs space-y-0.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-primary font-medium">{st.label}</span>
                            <span className="font-mono-data text-[11px] text-muted shrink-0">
                              {st.durationMs} мс
                            </span>
                          </div>
                          <p className="text-[11px] text-secondary leading-snug">{st.detail}</p>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Last Raw Model Response */}
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-primary">
              Последний сырой ответ модели {latestRawTurn ? `(ход ${latestRawTurn.turnNumber})` : ''}
            </p>
            {latestRawTurn?.rawResponse && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(latestRawTurn.rawResponse ?? '');
                    onNotice?.('Сырой ответ скопирован.');
                  } catch {
                    onNotice?.('Не удалось скопировать сырой ответ.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
              >
                <Copy className="w-3.5 h-3.5" />
                Копировать
              </button>
            )}
          </div>
          {latestRawTurn?.parseWarning && (
            <p className="text-xs text-warn">{latestRawTurn.parseWarning}</p>
          )}
          {campaign.lastGmPacket && (
            <div className="p-3 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono-data">
              <span className="font-sans text-secondary">Операции Ведущего:</span>
              <span className="text-ok">применено: {campaign.lastGmPacket.acceptedCount}</span>
              <span className="text-warn">ожидает: {campaign.lastGmPacket.pendingCount}</span>
              <span className={campaign.lastGmPacket.rejected.length > 0 ? 'text-danger' : 'text-muted'}>
                отклонено: {campaign.lastGmPacket.rejected.length}
              </span>
            </div>
          )}
          <pre className="p-3.5 rounded-lg bg-elevated border border-hairline text-xs font-mono-data text-secondary overflow-x-auto whitespace-pre-wrap break-words max-h-64">
            {latestRawTurn?.rawResponse || 'Ответов от модели пока не было.'}
          </pre>
        </div>

        <ManualGmPanel
          campaign={campaign}
          onUpdateCampaign={onUpdateCampaign}
          onNotice={onNotice}
        />

        {/* GM State Mutation Access Control, Audit Log & Packet Debugger */}
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-primary">
                Доступ Ведущего к игровому состоянию
              </p>
              <p className="text-xs text-secondary mt-0.5">
                Ведущий может менять персонажей, задания, фракции, память, лор, календарь, карту и модули мира. BYOK-ключи, профили провайдеров, прокси и настройки безопасности строго заблокированы.
              </p>
            </div>
            <button
              type="button"
              disabled={!campaign.gmLastSnapshot}
              onClick={() => {
                const res = rollbackLastGmMutation(campaign);
                if (res.ok) onUpdateCampaign(res.updated);
                onNotice?.(res.message);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Откатить правки последнего хода
            </button>
          </div>

          <div className="space-y-2">
            <span className="text-xs text-secondary block">Режим контроля правок Ведущего</span>
            <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-lg bg-elevated border border-hairline">
              {(['auto', 'confirm_critical', 'suggest_only'] as GmControlMode[]).map((mode) => {
                const currentMode: GmControlMode = campaign.gmControlMode ?? 'confirm_critical';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateCampaign({ ...campaign, gmControlMode: mode })}
                    className={`px-3 py-1.5 text-xs rounded-md transition-colors ${
                      currentMode === mode
                        ? 'bg-accent font-medium'
                        : 'text-secondary hover:text-primary'
                    }`}
                  >
                    {GM_CONTROL_MODE_LABELS[mode]}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted">
              «Подтверждать критичные» применяет обычные правки сразу, а удаление/архив сущностей, смену модулей и пакеты от 4 операций отправляет на подтверждение.
            </p>
          </div>

          {(campaign.gmPendingBatches?.length ?? 0) > 0 && (
            <div className="space-y-2 pt-3 border-t border-hairline">
              <p className="text-xs font-medium text-accent">
                Ожидают подтверждения ({campaign.gmPendingBatches?.length ?? 0})
              </p>
              {(campaign.gmPendingBatches ?? []).map((batch) => (
                <div
                  key={batch.id}
                  className="p-3.5 rounded-lg bg-elevated border border-[var(--accent)] space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-primary">
                      {batch.reason} · {batch.source === 'gm-chat' ? 'Чат с Ведущим' : `Ход ${batch.turnNumber}`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateCampaign(approvePendingBatch(campaign, batch.id));
                          onNotice?.(`Применено правок Ведущего: ${batch.operations.length}.`);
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
                          onNotice?.('Пакет правок отклонён.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary"
                      >
                        <X className="w-3 h-3" />
                        Отклонить
                      </button>
                    </div>
                  </div>
                  <ul className="space-y-1 text-[11px] text-secondary">
                    {batch.operations.map((op) => (
                      <li key={op.id}>
                        <span className="font-mono-data text-accent">{op.type}</span> · {op.target}: {op.summary}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {/* Audit Journal */}
          <div className="space-y-2 pt-3 border-t border-hairline">
            <p className="text-xs font-medium text-primary">
              Журнал правок Ведущего ({campaign.gmAuditLog?.length ?? 0})
            </p>
            {(campaign.gmAuditLog?.length ?? 0) === 0 ? (
              <p className="text-xs text-muted">
                Правок от Ведущего пока не было. Когда модель вернёт пакет операций, история изменений появится здесь.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-hairline)] rounded-lg border border-hairline bg-elevated">
                {(campaign.gmAuditLog ?? []).map((entry) => {
                  const statusMeta =
                    entry.status === 'applied'
                      ? { label: 'Применено', cls: 'text-ok' }
                      : entry.status === 'pending'
                        ? { label: 'Ожидает', cls: 'text-warn' }
                        : entry.status === 'rolled_back'
                          ? { label: 'Откачено', cls: 'text-accent' }
                          : { label: 'Отклонено', cls: 'text-danger' };
                  return (
                    <div key={entry.id} className="p-3 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-primary font-medium">
                          <span className={statusMeta.cls}>{statusMeta.label}</span>
                          {' · '}
                          <span className="font-mono-data text-accent">{entry.type}</span>
                          {' · '}
                          {entry.target}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-data text-[11px] text-muted">
                            {entry.agent ? `${entry.agent} · ` : ''}
                            {entry.source === 'gm-chat' ? 'Чат с Ведущим' : `Ход ${entry.turnNumber}`} ·{' '}
                            {new Date(entry.timestamp).toLocaleTimeString('ru-RU', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {entry.status === 'applied' && entry.snapshotJson && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = rollbackAuditEntry(campaign, entry.id);
                                if (res.ok) {
                                  onUpdateCampaign(res.updated);
                                }
                                onNotice?.(res.message);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Откатить
                            </button>
                          )}
                        </div>
                      </div>
                      {entry.path && (
                        <p className="text-[11px] font-mono-data text-muted break-words">
                          Путь: {entry.path}
                        </p>
                      )}
                      <p className="text-secondary">{entry.summary}</p>
                      {entry.reason && entry.reason !== entry.summary && (
                        <p className="text-[11px] text-muted">Причина: {entry.reason}</p>
                      )}
                      <p className="text-[11px] font-mono-data text-muted break-words">
                        {entry.before} → {entry.after}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Last GM Operations Packet & Rejections */}
          <div className="space-y-3 pt-3 border-t border-hairline">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-primary">Последний пакет операций Ведущего</p>
              {campaign.lastGmPacket?.rawPacket && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(campaign.lastGmPacket?.rawPacket ?? '');
                      onNotice?.('Пакет операций скопирован.');
                    } catch {
                      onNotice?.('Не удалось скопировать пакет операций.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Копировать
                </button>
              )}
            </div>

            {!campaign.lastGmPacket ? (
              <p className="text-xs text-muted">Пакеты операций от Ведущего ещё не поступали.</p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-4 text-xs font-mono-data">
                  <span className="text-muted">
                    Источник:{' '}
                    <span className="font-sans text-primary">
                      {campaign.lastGmPacket.source === 'gm-chat' ? 'Чат с Ведущим' : 'Игровой ход'}
                    </span>
                  </span>
                  <span className="text-ok">Принято: {campaign.lastGmPacket.acceptedCount}</span>
                  <span className="text-warn">Ожидает: {campaign.lastGmPacket.pendingCount}</span>
                  <span className={campaign.lastGmPacket.rejected.length > 0 ? 'text-danger' : 'text-muted'}>
                    Отклонено: {campaign.lastGmPacket.rejected.length}
                  </span>
                </div>

                {campaign.lastGmPacket.rejected.length > 0 && (
                  <div className="p-3 rounded-lg bg-danger-soft text-danger text-xs space-y-1">
                    <p className="font-medium">Причины отклонения невалидных правок:</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {campaign.lastGmPacket.rejected.map((rej, idx) => (
                        <li key={`${rej.rawType}_${idx}`}>
                          <span className="font-mono-data">{rej.rawType}</span>: {rej.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <pre className="p-3.5 rounded-lg bg-elevated border border-hairline text-xs font-mono-data text-secondary overflow-x-auto whitespace-pre-wrap break-words max-h-56">
                  {campaign.lastGmPacket.rawPacket}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Pacts, Verdicts & Violations Debug Panel */}
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-primary">
              Отладка пактов и нарушений ({campaign.pacts?.length ?? 0})
            </p>
            <span className="text-xs font-mono-data text-muted">
              Нарушений: {campaign.pactViolations?.length ?? 0}
            </span>
          </div>
          {(campaign.pacts?.length ?? 0) === 0 ? (
            <p className="text-xs text-muted">Контракты и пакты в этой кампании пока не созданы.</p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-hairline bg-elevated">
              {(campaign.pacts ?? []).map((p) => (
                <div key={p.id} className="p-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-primary">
                      {p.title}{' '}
                      <span className="font-mono-data text-accent">
                        [{PACT_STATUS_LABELS[p.status]}]
                      </span>
                    </span>
                    <span className="font-mono-data text-[11px] text-muted">
                      кара: {PACT_SEVERITY_LABELS[p.penaltySeverity]}
                      {p.penaltyHidden ? ' (скрыта)' : ''}
                    </span>
                  </div>
                  {p.verdict && (
                    <p className="text-[11px] text-secondary">
                      Вердикт ({p.verdict.decision}, индекс {p.verdict.score}): {p.verdict.reasoning}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
          {(campaign.pactViolations?.length ?? 0) > 0 && (
            <div className="pt-2 border-t border-hairline space-y-1.5">
              <p className="text-xs font-medium text-danger">История нарушений</p>
              {(campaign.pactViolations ?? []).map((v) => (
                <p key={v.id} className="text-[11px] font-mono-data text-secondary">
                  Ход {v.turnNumber} · {v.pactTitle} · {PACT_SEVERITY_LABELS[v.severity]}
                  {v.wasHidden ? ' [скрытая раскрыта]' : ''} — {v.reason}
                </p>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

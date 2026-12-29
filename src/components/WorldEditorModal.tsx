import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ApiSettings,
  CampaignModules,
  CompressionLevel,
  FactionState,
  LocationStorage,
  StatusEffect,
  WorldLocation,
  WorldResourceDef,
  WorldSchema,
  WorldTechniqueDef,
} from '../types/index.ts';
import { WORLD_IMAGES } from '../data/worlds.ts';
import { WORLD_RULE_MODULES } from '../data/worldModules.ts';
import {
  ADULT_FREQUENCY_PRESETS,
  DEFAULT_ADULT_CONTENT,
  DEFAULT_LOVE_AT_FIRST_SIGHT,
  describeAdultFrequency,
} from '../services/worldSwitches.ts';
import {
  DEFAULT_WORLD_MODULES,
  exportWorldAsJson,
  parseWorldFromTextWithGm,
} from '../services/worlds.ts';
import { HelpTip } from './StartRulesPanel.tsx';
import { WorldRealismPanel } from './WorldRealismPanel.tsx';
import {
  CanonCultureTab,
  EconomyVowsTab,
  PowerSystemTab,
  StyleJsonTab,
} from './WorldEditorSections.tsx';
import { WORLD_PRESETS } from '../services/worldPresets.ts';
import { WorldNpcCodexTab } from './WorldNpcCodexTab.tsx';

const WORLD_RULE_SHORT_DESC: Record<keyof CampaignModules['worldRuleToggles'], string> = {
  antiMetagame: 'Убирает всезнание NPC/фракций и не раскрывает имена незнакомцев раньше времени.',
  gachaSystem: 'Подключает крутки, редкие события и системные окна/вставки.',
  hardcoreWounds: 'Усиливает штрафы и эскалацию травм.',
  slowTravel: 'Добавляет вес путешествиям, погоде и привалам.',
  scarceResources: 'Ужесточает расход припасов, валюты и экипировки.',
  dynamicFactions: 'Фракции меняют влияние и планы даже без участия героя.',
  dynamicReputation: 'Включает ленту слухов и молвы с распространением по локациям и свидетелям.',
};

interface WorldEditorModalProps {
  initialWorld: WorldSchema;
  isNew: boolean;
  apiSettings?: ApiSettings;
  onSave: (world: WorldSchema) => void;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

type EditorTab = 'base' | 'power' | 'factions' | 'economy' | 'canon' | 'npcs' | 'locations' | 'style';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

const BACKDROP_PRESETS = [
  { label: 'Гавань', url: WORLD_IMAGES.ashmoor },
  { label: 'Крепость', url: WORLD_IMAGES.frosthold },
  { label: 'Шпиль', url: WORLD_IMAGES.spire },
];

export function WorldEditorModal({
  initialWorld,
  isNew,
  apiSettings,
  onSave,
  onClose,
  onNotice,
}: WorldEditorModalProps) {
  const [tab, setTab] = useState<EditorTab>('base');
  const [showDetailedHints, setShowDetailedHints] = useState(false);
  const [world, setWorld] = useState<WorldSchema>(() => ({
    ...initialWorld,
    startingLocations: initialWorld.startingLocations?.length
      ? initialWorld.startingLocations.map((l) => ({
          ...l,
          rooms: l.rooms?.map((r) => ({ ...r })) ?? [],
          storages: l.storages?.map((s) => ({ ...s })) ?? [],
        }))
      : [
          {
            id: initialWorld.defaultLocation || makeId('loc'),
            name: 'Отправная точка',
            region: initialWorld.title,
            description: initialWorld.description,
            atmosphere: initialWorld.subtitle,
            x: 45,
            y: 50,
            discovered: true,
            connections: [],
            rooms: [],
            storages: [],
          },
        ],
    startingFactions: initialWorld.startingFactions?.length
      ? initialWorld.startingFactions.map((f) => ({ ...f }))
      : [],
    startingEffects: initialWorld.startingEffects?.map((e) => ({ ...e })) ?? [],
    defaultModules: {
      ...DEFAULT_WORLD_MODULES,
      ...(initialWorld.defaultModules ?? {}),
      worldRuleToggles: {
        ...DEFAULT_WORLD_MODULES.worldRuleToggles,
        ...(initialWorld.defaultModules?.worldRuleToggles ?? {}),
      },
      adultContent: {
        ...DEFAULT_ADULT_CONTENT,
        ...(initialWorld.defaultModules?.adultContent ?? {}),
      },
      loveAtFirstSight: {
        ...DEFAULT_LOVE_AT_FIRST_SIGHT,
        ...(initialWorld.defaultModules?.loveAtFirstSight ?? {}),
      },
    },
  }));
  const [monthsText, setMonthsText] = useState(world.months.join(', '));
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [parsing, setParsing] = useState(false);

  const dm: CampaignModules = {
    ...DEFAULT_WORLD_MODULES,
    ...(world.defaultModules ?? {}),
    worldRuleToggles: {
      ...DEFAULT_WORLD_MODULES.worldRuleToggles,
      ...(world.defaultModules?.worldRuleToggles ?? {}),
    },
    adultContent: {
      ...DEFAULT_ADULT_CONTENT,
      ...(world.defaultModules?.adultContent ?? {}),
    },
    loveAtFirstSight: {
      ...DEFAULT_LOVE_AT_FIRST_SIGHT,
      ...(world.defaultModules?.loveAtFirstSight ?? {}),
    },
  };

  const updateModules = (patch: Partial<CampaignModules>) => {
    setWorld((prev) => ({
      ...prev,
      defaultModules: { ...dm, ...patch },
    }));
  };

  const handleParseText = async () => {
    if (!importText.trim()) {
      onNotice?.('Вставьте описание мира из заметок или Banshee.');
      return;
    }
    setParsing(true);
    try {
      const res = await parseWorldFromTextWithGm(importText, apiSettings);
      const parsed = res.world;
      setWorld((prev) => ({
        ...parsed,
        id: prev.id,
        isCustom: true,
        defaultModules: parsed.defaultModules ?? prev.defaultModules,
        startingEffects: parsed.startingEffects ?? prev.startingEffects,
      }));
      setMonthsText(parsed.months.join(', '));
      setImportOpen(false);
      setImportText('');
      onNotice?.(
        res.warning
          ? res.warning
          : res.usedLiveModel
            ? 'Текст разобран выбранной моделью — проверьте поля перед сохранением.'
            : 'Текст разобран локально — проверьте поля перед сохранением.',
      );
    } finally {
      setParsing(false);
    }
  };

  const handleSave = () => {
    const cleanTitle = world.title.trim();
    if (!cleanTitle) {
      onNotice?.('Укажите название мира.');
      setTab('base');
      return;
    }
    const parsedMonths = monthsText
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    const locs = world.startingLocations ?? [];
    const finalWorld: WorldSchema = {
      ...world,
      title: cleanTitle,
      subtitle: world.subtitle.trim() || world.genre || 'Авторский сеттинг',
      months: parsedMonths.length > 0 ? parsedMonths : ['Месяц 1'],
      defaultLocation: locs.some((l) => l.id === world.defaultLocation)
        ? world.defaultLocation
        : locs[0]?.id ?? world.defaultLocation,
      isCustom: true,
      updatedAt: new Date().toISOString(),
    };
    onSave(finalWorld);
  };

  const locations = world.startingLocations ?? [];
  const factions = world.startingFactions ?? [];
  const resources = world.resources;
  const techniques = world.techniques;
  const effects = world.startingEffects ?? [];

  const updateLocation = (id: string, patch: Partial<WorldLocation>) => {
    setWorld((prev) => ({
      ...prev,
      startingLocations: (prev.startingLocations ?? []).map((l) =>
        l.id === id ? { ...l, ...patch } : l,
      ),
    }));
  };

  const addStorage = (locId: string) => {
    const newStorage: LocationStorage = {
      id: makeId('stor'),
      name: 'Новое хранилище',
      description: '',
      contents: '',
    };
    setWorld((prev) => ({
      ...prev,
      startingLocations: (prev.startingLocations ?? []).map((l) =>
        l.id === locId ? { ...l, storages: [...(l.storages ?? []), newStorage] } : l,
      ),
    }));
  };

  const updateFaction = (id: string, patch: Partial<FactionState>) => {
    setWorld((prev) => ({
      ...prev,
      startingFactions: (prev.startingFactions ?? []).map((f) =>
        f.id === id ? { ...f, ...patch } : f,
      ),
    }));
  };

  const updateResource = (idx: number, patch: Partial<WorldResourceDef>) => {
    setWorld((prev) => ({
      ...prev,
      resources: prev.resources.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    }));
  };

  const updateTechnique = (id: string, patch: Partial<WorldTechniqueDef>) => {
    setWorld((prev) => ({
      ...prev,
      techniques: prev.techniques.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  };

  const updateEffect = (id: string, patch: Partial<StatusEffect>) => {
    setWorld((prev) => ({
      ...prev,
      startingEffects: (prev.startingEffects ?? []).map((e) =>
        e.id === id ? { ...e, ...patch } : e,
      ),
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Редактор мира"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-canvas border border-hairline overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-hairline flex flex-wrap items-center justify-between gap-3 shrink-0 bg-surface">
          <div>
            <h2 className="font-display text-2xl font-semibold text-primary">
              {isNew ? 'Создать мир' : `Редактировать мир: ${world.title}`}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Сохраняется локально и сразу доступен в 9-шаговом конструкторе героя.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              Из текста
            </button>
            <button
              type="button"
              onClick={() => exportWorldAsJson(world)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
              title="Экспорт мира в JSON"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-theme-hover"
              aria-label="Закрыть редактор мира"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Text Import Drawer */}
        {importOpen && (
          <div className="px-5 py-4 border-b border-hairline bg-elevated space-y-2.5 shrink-0">
            <p className="text-xs font-medium text-primary">
              Импорт из текста / заметок (формат Banshee)
            </p>
            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Название: ...\nЖанр: ...\nТон: ...\nВалюта: ...\nКалендарь: ...\nМесяцы: ...\nЛокации: ...\nФракции: ...\nУмения: ...\nПравила: ...\nОписание мира...'}
              className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-xs text-primary"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={parsing}
                onClick={() => void handleParseText()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-accent disabled:opacity-60"
              >
                {parsing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Разобрать в поля мира
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-hairline bg-surface text-secondary"
              >
                Отмена
              </button>
            </div>
          </div>
        )}

        {/* Sub-tabs */}
        <div className="px-5 py-2.5 border-b border-hairline flex gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-canvas">
          {(
            [
              { id: 'base', label: 'База' },
              { id: 'power', label: `Силовая система (${techniques.length})` },
              { id: 'factions', label: `Фракции и законы (${factions.length})` },
              { id: 'economy', label: `Экономика и клятвы (${(world.vows ?? []).length})` },
              { id: 'canon', label: `Канон и события (${(world.worldExtensions ?? []).length})` },
              { id: 'npcs', label: `NPC мира (${(world.codexCharacters ?? []).length})` },
              { id: 'locations', label: `Локации и связи (${locations.length})` },
              { id: 'style', label: 'Стиль и JSON' },
            ] as { id: EditorTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'border-[var(--accent)] bg-accent-soft text-accent font-medium'
                  : 'border-hairline bg-surface text-secondary hover:text-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'base' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-surface border border-hairline space-y-2">
                <p className="text-xs font-medium text-primary">Быстрый старт: готовые пресеты мира</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {WORLD_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        const built = preset.build();
                        setWorld((prev) => ({
                          ...built,
                          id: prev.id,
                          isCustom: true,
                        }));
                        setMonthsText(built.months.join(', '));
                        onNotice?.(`Загружен пресет «${built.title}». Проверьте вкладки перед сохранением.`);
                      }}
                      className="text-left p-2.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-xs transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                        <Sparkles className="w-3.5 h-3.5 text-accent" />
                        {preset.label}
                      </span>
                      <span className="block text-[11px] text-muted mt-0.5 leading-snug">
                        {preset.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1 text-xs">
                  <span className="text-muted">Название мира</span>
                  <input
                    value={world.title}
                    onChange={(e) => setWorld((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-sm text-primary"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted">Жанр</span>
                  <input
                    value={world.genre}
                    onChange={(e) => setWorld((prev) => ({ ...prev, genre: e.target.value }))}
                    placeholder="Тёмное фэнтези, киберпанк, хоррор…"
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-sm text-primary"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="text-muted">Подзаголовок / краткий слоган</span>
                <input
                  value={world.subtitle}
                  onChange={(e) => setWorld((prev) => ({ ...prev, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-sm text-primary"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-muted">Тон повествования</span>
                <input
                  value={world.tone ?? ''}
                  onChange={(e) => setWorld((prev) => ({ ...prev, tone: e.target.value }))}
                  placeholder="Мрачный, ироничный, приключенческий, реалистичный…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-sm text-primary"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-muted">Описание мира</span>
                <textarea
                  rows={5}
                  value={world.description}
                  onChange={(e) => setWorld((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-sm text-primary leading-relaxed"
                />
              </label>
              <div className="space-y-2 text-xs">
                <span className="text-muted">Обложка мира (URL или пресет)</span>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={world.backdropUrl}
                    onChange={(e) => setWorld((prev) => ({ ...prev, backdropUrl: e.target.value }))}
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-surface border border-hairline text-xs text-primary"
                  />
                  {BACKDROP_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setWorld((prev) => ({ ...prev, backdropUrl: preset.url }))}
                      className="px-3 py-2 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'locations' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-secondary">
                  Стартовые локации и хранилища автоматически попадут на карту новой кампании.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setWorld((prev) => ({
                      ...prev,
                      startingLocations: [
                        ...(prev.startingLocations ?? []),
                        {
                          id: makeId('loc'),
                          name: 'Новая локация',
                          region: prev.title,
                          description: '',
                          atmosphere: '',
                          x: 50,
                          y: 50,
                          discovered: true,
                          connections: [],
                          rooms: [],
                          storages: [],
                        },
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-accent shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Локация
                </button>
              </div>

              {locations.map((loc) => (
                <div key={loc.id} className="p-4 rounded-xl bg-surface border border-hairline space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-secondary">
                      <input
                        type="radio"
                        name="defaultLocation"
                        checked={world.defaultLocation === loc.id}
                        onChange={() => setWorld((prev) => ({ ...prev, defaultLocation: loc.id }))}
                      />
                      Стартовая точка
                    </label>
                    {locations.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setWorld((prev) => ({
                            ...prev,
                            startingLocations: (prev.startingLocations ?? []).filter((l) => l.id !== loc.id),
                          }))
                        }
                        className="text-muted hover:text-danger inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Удалить
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      value={loc.name}
                      onChange={(e) => updateLocation(loc.id, { name: e.target.value })}
                      placeholder="Название локации"
                      className="px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                    <input
                      value={loc.region}
                      onChange={(e) => updateLocation(loc.id, { region: e.target.value })}
                      placeholder="Регион"
                      className="px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </div>
                  <input
                    value={loc.atmosphere}
                    onChange={(e) => updateLocation(loc.id, { atmosphere: e.target.value })}
                    placeholder="Атмосфера"
                    className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                  <textarea
                    rows={2}
                    value={loc.description}
                    onChange={(e) => updateLocation(loc.id, { description: e.target.value })}
                    placeholder="Описание локации"
                    className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={loc.dangerLevel ?? 'safe'}
                      onChange={(e) =>
                        updateLocation(loc.id, {
                          dangerLevel: e.target.value as WorldLocation['dangerLevel'],
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    >
                      <option value="safe">Безопасно</option>
                      <option value="caution">Осторожно</option>
                      <option value="dangerous">Опасно</option>
                      <option value="deadly">Смертельно</option>
                    </select>
                    <input
                      value={loc.anomaly ?? ''}
                      onChange={(e) => updateLocation(loc.id, { anomaly: e.target.value })}
                      placeholder="Аномалия / правило локации"
                      className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                    <input
                      value={loc.rumorHint ?? ''}
                      onChange={(e) => updateLocation(loc.id, { rumorHint: e.target.value })}
                      placeholder="Слух / зацепка"
                      className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-muted">Связи с другими локациями (ID через запятую или клик):</span>
                    <div className="flex flex-wrap gap-1.5">
                      {locations
                        .filter((other) => other.id !== loc.id)
                        .map((other) => {
                          const linked = (loc.connections ?? []).includes(other.id);
                          return (
                            <button
                              key={other.id}
                              type="button"
                              onClick={() => {
                                const current = loc.connections ?? [];
                                updateLocation(loc.id, {
                                  connections: linked
                                    ? current.filter((c) => c !== other.id)
                                    : [...current, other.id],
                                });
                              }}
                              className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                                linked
                                  ? 'border-[var(--accent)] bg-accent-soft text-accent font-medium'
                                  : 'border-hairline bg-elevated text-secondary hover:text-primary'
                              }`}
                            >
                              {linked ? '↔ ' : '+ '}
                              {other.name}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-hairline space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-muted font-medium">Хранилища ({loc.storages?.length ?? 0})</span>
                      <button
                        type="button"
                        onClick={() => addStorage(loc.id)}
                        className="text-accent hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Добавить хранилище
                      </button>
                    </div>
                    {(loc.storages ?? []).map((stor) => (
                      <div key={stor.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <input
                          value={stor.name}
                          onChange={(e) =>
                            updateLocation(loc.id, {
                              storages: (loc.storages ?? []).map((s) =>
                                s.id === stor.id ? { ...s, name: e.target.value } : s,
                              ),
                            })
                          }
                          placeholder="Название (сундук, склад…)"
                          className="sm:col-span-4 px-2.5 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                        <input
                          value={stor.contents}
                          onChange={(e) =>
                            updateLocation(loc.id, {
                              storages: (loc.storages ?? []).map((s) =>
                                s.id === stor.id ? { ...s, contents: e.target.value } : s,
                              ),
                            })
                          }
                          placeholder="Содержимое"
                          className="sm:col-span-7 px-2.5 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateLocation(loc.id, {
                              storages: (loc.storages ?? []).filter((s) => s.id !== stor.id),
                            })
                          }
                          className="sm:col-span-1 flex justify-end text-muted hover:text-danger"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'factions' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-secondary">
                  Стартовые фракции и силы мира.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setWorld((prev) => ({
                      ...prev,
                      startingFactions: [
                        ...(prev.startingFactions ?? []),
                        {
                          id: makeId('fac'),
                          name: 'Новая фракция',
                          summary: '',
                          attitude: 0,
                          influence: 50,
                          goal: '',
                          status: 'Активна',
                        },
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-accent shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Фракция
                </button>
              </div>
              {factions.length === 0 ? (
                <p className="text-xs text-muted">Пока нет фракций — будет создана нейтральная стартовая группа.</p>
              ) : (
                factions.map((fac) => (
                  <div key={fac.id} className="p-4 rounded-xl bg-surface border border-hairline space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        value={fac.name}
                        onChange={(e) => updateFaction(fac.id, { name: e.target.value })}
                        placeholder="Название фракции"
                        className="flex-1 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-medium"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setWorld((prev) => ({
                            ...prev,
                            startingFactions: (prev.startingFactions ?? []).filter((f) => f.id !== fac.id),
                          }))
                        }
                        className="text-muted hover:text-danger p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      value={fac.summary}
                      onChange={(e) => updateFaction(fac.id, { summary: e.target.value })}
                      placeholder="Краткое описание"
                      className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        value={fac.goal}
                        onChange={(e) => updateFaction(fac.id, { goal: e.target.value })}
                        placeholder="Цель"
                        className="sm:col-span-1 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                      />
                      <label className="flex items-center gap-2 text-muted">
                        Отнош.:
                        <input
                          type="number"
                          min={-100}
                          max={100}
                          value={fac.attitude}
                          onChange={(e) =>
                            updateFaction(fac.id, {
                              attitude: Math.min(100, Math.max(-100, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-20 px-2 py-1 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>
                      <label className="flex items-center gap-2 text-muted">
                        Влияние:
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={fac.influence}
                          onChange={(e) =>
                            updateFaction(fac.id, {
                              influence: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-20 px-2 py-1 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={fac.internalRift ?? ''}
                        onChange={(e) => updateFaction(fac.id, { internalRift: e.target.value })}
                        placeholder="Внутренний раскол / конфликт"
                        className="px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                      />
                      <input
                        value={fac.outsiderStance ?? ''}
                        onChange={(e) => updateFaction(fac.id, { outsiderStance: e.target.value })}
                        placeholder="Отношение к чужакам"
                        className="px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                      />
                    </div>
                    <label className="block space-y-1">
                      <span className="text-muted flex items-center justify-between">
                        <span>Репутация игрока у фракции</span>
                        <span className="font-mono-data text-primary">{fac.playerReputation ?? fac.attitude}</span>
                      </span>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        value={fac.playerReputation ?? fac.attitude}
                        onChange={(e) =>
                          updateFaction(fac.id, { playerReputation: Number(e.target.value) })
                        }
                        className="w-full accent-[var(--accent)]"
                      />
                    </label>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'canon' && (
            <div className="space-y-5 text-xs">
              <CanonCultureTab
                world={world}
                onChangeCanon={(canonMode, canonNotes) =>
                  setWorld((prev) => ({ ...prev, canonMode, canonNotes }))
                }
                onChangeCulture={(culture) => setWorld((prev) => ({ ...prev, culture }))}
                onChangeExtensions={(worldExtensions) =>
                  setWorld((prev) => ({ ...prev, worldExtensions }))
                }
              />
              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
                <p className="text-sm font-medium text-primary">Календарь мира</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-muted">Название летоисчисления</span>
                    <input
                      value={world.calendarName}
                      onChange={(e) => setWorld((prev) => ({ ...prev, calendarName: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted">Стартовая погода</span>
                    <input
                      value={world.startingWeather ?? ''}
                      onChange={(e) => setWorld((prev) => ({ ...prev, startingWeather: e.target.value }))}
                      placeholder="Ясно, лёгкий ветер"
                      className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-muted">Месяцы (через запятую)</span>
                  <input
                    value={monthsText}
                    onChange={(e) => setMonthsText(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>
                <div className="grid grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="text-muted">Стартовый год</span>
                    <input
                      type="number"
                      value={world.startingYear ?? 1}
                      onChange={(e) =>
                        setWorld((prev) => ({ ...prev, startingYear: Number(e.target.value) || 1 }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted">День</span>
                    <input
                      type="number"
                      min={1}
                      value={world.startingDay ?? 1}
                      onChange={(e) =>
                        setWorld((prev) => ({
                          ...prev,
                          startingDay: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted">Час</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={world.startingHour ?? 12}
                      onChange={(e) =>
                        setWorld((prev) => ({
                          ...prev,
                          startingHour: Math.min(23, Math.max(0, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {tab === 'economy' && (
            <div className="space-y-5 text-xs">
              <EconomyVowsTab
                world={world}
                onChangeEconomy={(economy) => setWorld((prev) => ({ ...prev, economy }))}
                onChangeVows={(vows) => setWorld((prev) => ({ ...prev, vows }))}
              />
              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-primary">Валюта и счётчики ресурсов</p>
                  <button
                    type="button"
                    onClick={() =>
                      setWorld((prev) => ({
                        ...prev,
                        resources: [
                          ...prev.resources,
                          {
                            key: makeId('res'),
                            name: 'Новый ресурс',
                            unit: 'ед.',
                            min: 0,
                            max: 100,
                            initial: 10,
                            description: '',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-accent"
                  >
                    <Plus className="w-3 h-3" /> Ресурс
                  </button>
                </div>
                <label className="block space-y-1">
                  <span className="text-muted">Основная валюта мира</span>
                  <input
                    value={world.currencyName ?? ''}
                    onChange={(e) => setWorld((prev) => ({ ...prev, currencyName: e.target.value }))}
                    placeholder="Серебряные марки, кредиты, золото…"
                    className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>
                <div className="space-y-2">
                  {resources.map((res, idx) => (
                    <div key={`${res.key}_${idx}`} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        value={res.name}
                        onChange={(e) => updateResource(idx, { name: e.target.value })}
                        placeholder="Название"
                        className="col-span-4 px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                      />
                      <input
                        value={res.unit}
                        onChange={(e) => updateResource(idx, { unit: e.target.value })}
                        placeholder="Ед."
                        className="col-span-2 px-2 py-1.5 rounded bg-elevated border border-hairline text-primary"
                      />
                      <input
                        type="number"
                        value={res.initial}
                        onChange={(e) => updateResource(idx, { initial: Number(e.target.value) || 0 })}
                        title="Старт"
                        className="col-span-2 px-2 py-1.5 rounded bg-elevated border border-hairline text-primary font-mono-data"
                      />
                      <input
                        type="number"
                        value={res.max}
                        onChange={(e) => updateResource(idx, { max: Number(e.target.value) || 10 })}
                        title="Максимум"
                        className="col-span-3 px-2 py-1.5 rounded bg-elevated border border-hairline text-primary font-mono-data"
                      />
                      <button
                        type="button"
                        disabled={resources.length <= 1}
                        onClick={() =>
                          setWorld((prev) => ({
                            ...prev,
                            resources: prev.resources.filter((_, i) => i !== idx),
                          }))
                        }
                        className="col-span-1 flex justify-end text-muted hover:text-danger disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'factions' && (
            <div className="space-y-4 text-xs pt-2 border-t border-hairline">
              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-primary">Базовые модули и переключатели мира</p>
                  <button
                    type="button"
                    onClick={() => setShowDetailedHints((v) => !v)}
                    aria-expanded={showDetailedHints}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-elevated text-[11px] text-secondary hover:text-primary transition-colors whitespace-nowrap shrink-0"
                  >
                    {showDetailedHints ? 'Свернуть подсказки' : 'Подробнее'}
                    {showDetailedHints ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-start gap-2 text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dm.relayEnabled}
                      onChange={(e) => updateModules({ relayEnabled: e.target.checked })}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 space-y-0.5">
                      <span className="inline-flex items-center gap-1 font-medium">
                        Эстафета
                        <HelpTip
                          label="Эстафета"
                          text="После смерти героя игра продолжается за другого персонажа этого же мира (наследника, соперника и т.д.)."
                        />
                      </span>
                      <span className="block text-[11px] text-muted leading-snug line-clamp-2">
                        После смерти героя игра продолжается за другого персонажа мира.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2 text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dm.mercyEnabled}
                      onChange={(e) => updateModules({ mercyEnabled: e.target.checked })}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 space-y-0.5">
                      <span className="inline-flex items-center gap-1 font-medium">
                        Пощада ({dm.mercyChance}%)
                        <HelpTip
                          label="Пощада"
                          text="Враги решают, добивать ли павшего героя; с каждой пощадой шанс спасения становится ниже."
                        />
                      </span>
                      <span className="block text-[11px] text-muted leading-snug line-clamp-2">
                        Враги решают, добивать ли павшего героя; с каждой пощадой шанс ниже.
                      </span>
                    </span>
                  </label>

                  <div className="space-y-1 min-w-0">
                    <div className="inline-flex items-center gap-1 font-medium text-primary">
                      <span>Сжатие</span>
                      <HelpTip
                        label="Сжатие"
                        text="Степень сжатия старых ходов и карточек памяти для экономии контекста модели."
                      />
                    </div>
                    <select
                      value={dm.compressionLevel}
                      onChange={(e) => updateModules({ compressionLevel: e.target.value as CompressionLevel })}
                      className="w-full px-2.5 py-1 rounded bg-elevated border border-hairline text-primary"
                    >
                      <option value="none">Сжатие: нет</option>
                      <option value="gentle">Сжатие: мягкое</option>
                      <option value="dense">Сжатие: плотное</option>
                      <option value="hard">Сжатие: жёсткое</option>
                    </select>
                    <p className="text-[11px] text-muted leading-snug line-clamp-2">
                      Степень сжатия старых ходов и памяти для экономии контекста.
                    </p>
                  </div>
                </div>

                {dm.mercyEnabled && (
                  <label className="block space-y-1 pt-1">
                    <span className="text-muted">Базовый шанс пощады: {dm.mercyChance}%</span>
                    <input
                      type="range"
                      min={5}
                      max={90}
                      value={dm.mercyChance}
                      onChange={(e) => updateModules({ mercyChance: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5 border-t border-hairline">
                  {WORLD_RULE_MODULES.map((mod) => {
                    const shortText = WORLD_RULE_SHORT_DESC[mod.id] ?? mod.description;
                    return (
                      <label
                        key={mod.id}
                        className="flex items-start gap-2 text-primary cursor-pointer p-2 rounded-lg bg-elevated/60 border border-hairline/70"
                      >
                        <input
                          type="checkbox"
                          checked={dm.worldRuleToggles[mod.id]}
                          onChange={(e) =>
                            updateModules({
                              worldRuleToggles: {
                                ...dm.worldRuleToggles,
                                [mod.id]: e.target.checked,
                              },
                            })
                          }
                          className="mt-0.5 shrink-0"
                        />
                        <span className="min-w-0 space-y-0.5">
                          <span className="inline-flex items-center gap-1 font-medium text-primary leading-snug">
                            <span>{mod.label}</span>
                            <HelpTip
                              label={mod.label}
                              text={`${mod.description} (${mod.modifiers})`}
                            />
                          </span>
                          <span
                            className={`block text-[11px] text-muted leading-snug ${
                              showDetailedHints ? '' : 'line-clamp-2'
                            }`}
                          >
                            {showDetailedHints ? mod.description : shortText}
                          </span>
                          {showDetailedHints && (
                            <span className="block text-[10px] font-mono-data text-accent pt-0.5 leading-snug">
                              {mod.modifiers}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 3 World Switches */}
              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
                <p className="text-sm font-medium text-primary">Специальные переключатели</p>
                <div className="space-y-2">
                  <label className="flex items-start gap-2 text-primary font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dm.adultContent?.enabled ?? false}
                      onChange={(e) =>
                        updateModules({
                          adultContent: {
                            enabled: e.target.checked,
                            frequency: e.target.checked ? Math.max(15, dm.adultContent?.frequency ?? 0) : 0,
                          },
                        })
                      }
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 space-y-0.5 font-normal">
                      <span className="inline-flex items-center gap-1 font-medium text-primary">
                        18+ контент в мире
                        <HelpTip
                          label="18+ контент в мире"
                          text="Разрешает откровенные и жёсткие сцены и задаёт частоту их появления в событиях и описаниях."
                        />
                      </span>
                      <span
                        className={`block text-[11px] text-muted leading-snug ${
                          showDetailedHints ? '' : 'line-clamp-2'
                        }`}
                      >
                        Разрешает откровенные/жёсткие сцены и задаёт частоту их появления в событиях и описаниях.
                      </span>
                    </span>
                  </label>
                  {(dm.adultContent?.enabled ?? false) && (
                    <div className="pl-5 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {ADULT_FREQUENCY_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              updateModules({
                                adultContent: {
                                  enabled: preset.value > 0,
                                  frequency: preset.value,
                                },
                              })
                            }
                            className="px-2.5 py-1 rounded border border-hairline bg-elevated text-secondary hover:text-primary"
                          >
                            {preset.label} ({preset.value}%)
                          </button>
                        ))}
                      </div>
                      <p className="text-muted">
                        Частота: {dm.adultContent?.frequency ?? 0}% — {describeAdultFrequency(dm.adultContent?.frequency ?? 0)}
                      </p>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={dm.adultContent?.frequency ?? 0}
                        onChange={(e) =>
                          updateModules({
                            adultContent: {
                              enabled: Number(e.target.value) > 0,
                              frequency: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-hairline space-y-2">
                  <label className="flex items-start gap-2 text-primary font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dm.loveAtFirstSight?.enabled ?? false}
                      onChange={(e) =>
                        updateModules({
                          loveAtFirstSight: {
                            ...(dm.loveAtFirstSight ?? DEFAULT_LOVE_AT_FIRST_SIGHT),
                            enabled: e.target.checked,
                          },
                        })
                      }
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 space-y-0.5 font-normal">
                      <span className="inline-flex items-center gap-1 font-medium text-primary">
                        Любовь с первого взгляда ({dm.loveAtFirstSight?.chance ?? 20}%)
                        <HelpTip
                          label="Любовь с первого взгляда"
                          text="При появлении нового NPC противоположного пола с указанным шансом добавляет связь влюблённости к герою."
                        />
                      </span>
                      <span
                        className={`block text-[11px] text-muted leading-snug ${
                          showDetailedHints ? '' : 'line-clamp-2'
                        }`}
                      >
                        При появлении нового NPC противоположного пола с указанным шансом добавляет связь влюблённости к герою.
                      </span>
                    </span>
                  </label>
                  {(dm.loveAtFirstSight?.enabled ?? false) && (
                    <div className="pl-5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-muted">Шанс %</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={dm.loveAtFirstSight?.chance ?? 20}
                          onChange={(e) =>
                            updateModules({
                              loveAtFirstSight: {
                                ...(dm.loveAtFirstSight ?? DEFAULT_LOVE_AT_FIRST_SIGHT),
                                chance: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                              },
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-muted">Кулдаун (ходы)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={dm.loveAtFirstSight?.cooldownTurns ?? 6}
                          onChange={(e) =>
                            updateModules({
                              loveAtFirstSight: {
                                ...(dm.loveAtFirstSight ?? DEFAULT_LOVE_AT_FIRST_SIGHT),
                                cooldownTurns: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-secondary pt-4">
                        <input
                          type="checkbox"
                          checked={dm.loveAtFirstSight?.oppositeGenderOnly ?? true}
                          onChange={(e) =>
                            updateModules({
                              loveAtFirstSight: {
                                ...(dm.loveAtFirstSight ?? DEFAULT_LOVE_AT_FIRST_SIGHT),
                                oppositeGenderOnly: e.target.checked,
                              },
                            })
                          }
                        />
                        Только противоп. пол
                      </label>
                    </div>
                  )}
                </div>

                <label className="pt-2 border-t border-hairline flex items-start gap-2 text-primary font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dm.worldRevolvesAroundYou ?? false}
                    onChange={(e) => updateModules({ worldRevolvesAroundYou: e.target.checked })}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0 space-y-0.5 font-normal">
                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                      Мир крутится вокруг тебя
                      <HelpTip
                        label="Мир крутится вокруг тебя"
                        text="Смещает фокус сцен, слухов и реакций фракций на героя; при выключении мир развивается автономно."
                      />
                    </span>
                    <span
                      className={`block text-[11px] text-muted leading-snug ${
                        showDetailedHints ? '' : 'line-clamp-2'
                      }`}
                    >
                      Смещает фокус сцен, слухов и реакций фракций на героя; при выключении мир развивается автономно.
                    </span>
                  </span>
                </label>
              </div>

              <WorldRealismPanel
                value={dm.realismSettings}
                showDetailedHints={showDetailedHints}
                onChange={(next) => updateModules({ realismSettings: next })}
              />

              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-2">
                <p className="text-sm font-medium text-primary">Правила и инструкции агентов</p>
                <textarea
                  rows={4}
                  value={world.agentRules ?? ''}
                  onChange={(e) => setWorld((prev) => ({ ...prev, agentRules: e.target.value }))}
                  placeholder="Постоянные инструкции для Ведущего, Рассказчика и Судьи в этом мире (законы магии, табу, стиль прозы…)"
                  className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary leading-relaxed"
                />
              </div>
            </div>
          )}

          {tab === 'power' && (
            <div className="space-y-5 text-xs">
              <PowerSystemTab
                world={world}
                onChange={(powerSystem) => setWorld((prev) => ({ ...prev, powerSystem }))}
              />
              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-primary">Стартовые умения ({techniques.length})</p>
                  <button
                    type="button"
                    onClick={() =>
                      setWorld((prev) => ({
                        ...prev,
                        techniques: [
                          ...prev.techniques,
                          {
                            id: makeId('tech'),
                            name: 'Новое умение',
                            category: 'Навык',
                            cost: '1 фокус',
                            description: '',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-accent"
                  >
                    <Plus className="w-3 h-3" /> Умение
                  </button>
                </div>
                {techniques.map((t) => (
                  <div key={t.id} className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                    <div className="flex gap-2 items-center">
                      <input
                        value={t.name}
                        onChange={(e) => updateTechnique(t.id, { name: e.target.value })}
                        placeholder="Название"
                        className="flex-1 px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                      />
                      <input
                        value={t.category}
                        onChange={(e) => updateTechnique(t.id, { category: e.target.value })}
                        placeholder="Категория"
                        className="w-28 px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                      />
                      <input
                        value={t.cost}
                        onChange={(e) => updateTechnique(t.id, { cost: e.target.value })}
                        placeholder="Цена"
                        className="w-24 px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setWorld((prev) => ({
                            ...prev,
                            techniques: prev.techniques.filter((item) => item.id !== t.id),
                          }))
                        }
                        className="text-muted hover:text-danger p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      value={t.description}
                      onChange={(e) => updateTechnique(t.id, { description: e.target.value })}
                      placeholder="Описание эффекта"
                      className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                    />
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-primary">Стартовые эффекты ({effects.length})</p>
                  <button
                    type="button"
                    onClick={() =>
                      setWorld((prev) => ({
                        ...prev,
                        startingEffects: [
                          ...(prev.startingEffects ?? []),
                          {
                            id: makeId('eff'),
                            name: 'Новый эффект',
                            kind: 'buff',
                            duration: 'Постоянно',
                            description: '',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-accent"
                  >
                    <Plus className="w-3 h-3" /> Эффект
                  </button>
                </div>
                {effects.length === 0 ? (
                  <p className="text-muted">Стартовых эффектов нет — добавьте при необходимости.</p>
                ) : (
                  effects.map((eff) => (
                    <div key={eff.id} className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                      <div className="flex flex-wrap gap-2 items-center">
                        <input
                          value={eff.name}
                          onChange={(e) => updateEffect(eff.id, { name: e.target.value })}
                          placeholder="Название"
                          className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                        />
                        <select
                          value={eff.kind}
                          onChange={(e) =>
                            updateEffect(eff.id, { kind: e.target.value as 'buff' | 'debuff' })
                          }
                          className="px-2 py-1 rounded bg-surface border border-hairline text-primary"
                        >
                          <option value="buff">Бафф</option>
                          <option value="debuff">Дебафф</option>
                        </select>
                        <input
                          value={eff.duration}
                          onChange={(e) => updateEffect(eff.id, { duration: e.target.value })}
                          placeholder="Длительность"
                          className="w-28 px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setWorld((prev) => ({
                              ...prev,
                              startingEffects: (prev.startingEffects ?? []).filter((x) => x.id !== eff.id),
                            }))
                          }
                          className="text-muted hover:text-danger p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        value={eff.description}
                        onChange={(e) => updateEffect(eff.id, { description: e.target.value })}
                        placeholder="Описание"
                        className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'npcs' && (
            <WorldNpcCodexTab
              world={world}
              apiSettings={apiSettings}
              onChange={(next) => setWorld(next)}
              onNotice={onNotice}
            />
          )}

          {tab === 'style' && (
            <StyleJsonTab
              world={world}
              onChangeStyle={(artStyle, negativePrompt) =>
                setWorld((prev) => ({ ...prev, artStyle, negativePrompt }))
              }
              onApplyPreset={(built) => {
                setWorld((prev) => ({ ...built, id: prev.id, isCustom: true }));
                setMonthsText(built.months.join(', '));
                onNotice?.(`Загружен пресет «${built.title}». Проверьте вкладки перед сохранением.`);
              }}
              onNotice={onNotice}
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-hairline bg-surface flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 text-xs font-medium rounded-lg bg-accent"
          >
            {isNew ? 'Создать мир' : 'Сохранить изменения'}
          </button>
        </div>
      </div>
    </div>
  );
}

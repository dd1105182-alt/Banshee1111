import { useEffect, useState } from 'react';
import {
  Download,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ApiSettings,
  CodexCharacterEntry,
  CodexCharacterRole,
  CodexStage,
  InventoryItem,
  NpcSpawnMode,
  WorldSchema,
  WoundSlots,
  WoundStage,
} from '../types/index.ts';
import {
  CODEX_ROLE_LABELS,
  CODEX_STAGE_LABELS,
  NPC_SPAWN_MODE_LABELS,
  exportWorldNpcAsJson,
  generateWorldNpcsWithAi,
  importWorldNpcFromJson,
} from '../services/canonTimeline.ts';
import {
  getEffectiveCreationSchema,
  getStatMasteryInfo,
} from '../services/creationSchema.ts';
import {
  WOUND_SLOT_CONFIG,
  clampWoundSlots,
  createEmptyWoundSlots,
  deriveWoundStageFromSlots,
} from '../services/wounds.ts';
import { AbilityEditorPanel } from './AbilityEditorPanel.tsx';
import { IntimateBodyBlock } from './IntimateBodyBlock.tsx';
import { JsonExamplesMenu } from './JsonExamplesMenu.tsx';
import { NpcInventoryEditor } from './NpcInventoryEditor.tsx';
import { NpcMilestonesEditor } from './NpcMilestonesEditor.tsx';
import {
  sanitizeAbilityList,
  techniqueToAbilityEntry,
} from '../services/abilitiesAndBlueprint.ts';
import { sanitizeInventoryList } from '../services/inventoryItems.ts';

interface WorldNpcCodexTabProps {
  world: WorldSchema;
  apiSettings?: ApiSettings;
  onChange: (next: WorldSchema) => void;
  onNotice?: (msg: string) => void;
}

const ROLE_FILTERS: { id: 'all' | CodexCharacterRole; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'key', label: 'Ключевые' },
  { id: 'secondary', label: 'Второстепенные' },
  { id: 'background', label: 'Фоновые' },
  { id: 'notable', label: 'Незаурядные' },
];

const STAGE_OPTIONS: CodexStage[] = ['early', 'mid', 'late', 'manga', 'ln'];
const SPAWN_OPTIONS: NpcSpawnMode[] = ['in_world', 'start_location', 'party'];
const WOUND_STAGE_LABELS: Record<WoundStage, string> = {
  healthy: 'Здоров',
  scratch: 'Царапина',
  wound: 'Ранение',
  severe: 'Тяжёлое',
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function CommaListInput({
  itemKey,
  values,
  placeholder,
  onCommit,
}: {
  itemKey: string;
  values: string[];
  placeholder: string;
  onCommit: (next: string[]) => void;
}) {
  const [raw, setRaw] = useState(values.join(', '));

  useEffect(() => {
    setRaw(values.join(', '));
  }, [itemKey]); // Reset only when switching selected NPC

  return (
    <input
      type="text"
      value={raw}
      onChange={(e) => {
        const text = e.target.value;
        setRaw(text);
        onCommit(
          text
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
      }}
      placeholder={placeholder}
      className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
    />
  );
}

export function WorldNpcCodexTab({
  world,
  apiSettings,
  onChange,
  onNotice,
}: WorldNpcCodexTabProps) {
  const list = world.codexCharacters ?? [];
  const schema = getEffectiveCreationSchema(world);
  const locations = world.startingLocations ?? [];
  const locationDatalistId = `world_npc_locs_${world.id}`;

  const [selectedId, setSelectedId] = useState<string>(() => list[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | CodexCharacterRole>('all');
  const [stageFilter, setStageFilter] = useState<'all' | CodexStage>('all');

  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiCount, setAiCount] = useState<1 | 3 | 5>(3);
  const [aiHint, setAiHint] = useState('');
  const [generating, setGenerating] = useState(false);

  const selected = list.find((item) => item.id === selectedId) ?? list[0];

  const query = search.trim().toLowerCase();
  const filtered = list.filter((entry) => {
    if (roleFilter !== 'all' && entry.role !== roleFilter) return false;
    if (stageFilter !== 'all' && entry.stage !== stageFilter) return false;
    if (query) {
      return (
        entry.name.toLowerCase().includes(query) ||
        entry.title.toLowerCase().includes(query) ||
        (entry.aliases ?? []).some((a) => a.toLowerCase().includes(query)) ||
        (entry.spoilerArc ?? '').toLowerCase().includes(query) ||
        (entry.defaultLocation ?? '').toLowerCase().includes(query)
      );
    }
    return true;
  });

  const setList = (nextList: CodexCharacterEntry[]) => {
    onChange({
      ...world,
      codexCharacters: nextList,
    });
  };

  const patchSelected = (patch: Partial<CodexCharacterEntry>) => {
    if (!selected) return;
    setList(list.map((entry) => (entry.id === selected.id ? { ...entry, ...patch } : entry)));
  };

  const handleCreateNpc = () => {
    const defaultStats: Record<string, number> = {};
    for (const s of schema.stats) {
      defaultStats[s.key] = s.defaultValue;
    }
    const defaultSkills: Record<string, number> = {};
    for (const sk of schema.skills) {
      defaultSkills[sk.key] = 0;
    }
    const created: CodexCharacterEntry = {
      id: makeId('cdx'),
      name: `Новый NPC ${list.length + 1}`,
      title: 'Житель мира',
      role: 'secondary',
      stage: 'early',
      statusAtStart: 'Активен в текущем районе',
      defaultLocation: locations[0]?.name ?? world.defaultLocation,
      stats: defaultStats,
      skills: defaultSkills,
      woundStatus: 'healthy',
      woundSlots: createEmptyWoundSlots(),
      discovered: false,
      spawnMode: 'in_world',
      isSecret: false,
      lockRelations: false,
    };
    setList([...list, created]);
    setSelectedId(created.id);
    onNotice?.(`Создан NPC «${created.name}».`);
  };

  const handleDeleteNpc = (id: string) => {
    const target = list.find((e) => e.id === id);
    const next = list.filter((e) => e.id !== id);
    setList(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? '');
    }
    if (target) {
      onNotice?.(`NPC «${target.name}» удалён из кодекса мира.`);
    }
  };

  const handleGenerateAi = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const { entries, usedFallback } = await generateWorldNpcsWithAi(
        world,
        apiSettings,
        aiCount,
        aiHint,
      );
      const next = [...list, ...entries];
      setList(next);
      if (entries[0]) {
        setSelectedId(entries[0].id);
      }
      setAiPanelOpen(false);
      setAiHint('');
      onNotice?.(
        usedFallback
          ? `Сгенерировано NPC: ${entries.length} (локальный шаблон по схеме мира).`
          : `Модель создала NPC по правилам мира: ${entries.length}.`,
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleImportJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      const { entry, error } = importWorldNpcFromJson(raw);
      if (error || !entry) {
        onNotice?.(error ?? 'Не удалось импортировать NPC.');
        return;
      }
      setList([...list, entry]);
      setSelectedId(entry.id);
      onNotice?.(`Импортирован NPC «${entry.name}».`);
    } catch {
      onNotice?.('Ошибка чтения JSON-файла.');
    }
  };

  const handleUpdateWoundSlot = (key: keyof WoundSlots, rawValue: number) => {
    if (!selected) return;
    const current = clampWoundSlots(selected.woundSlots ?? createEmptyWoundSlots());
    const nextSlots = clampWoundSlots({
      ...current,
      [key]: Math.min(WOUND_SLOT_CONFIG[key].maxSlots, Math.max(0, Math.round(rawValue))),
    });
    patchSelected({
      woundSlots: nextSlots,
      woundStatus: deriveWoundStageFromSlots(nextSlots),
    });
  };

  return (
    <div className="space-y-4">
      <datalist id={locationDatalistId}>
        {locations.map((loc) => (
          <option key={loc.id} value={loc.name} />
        ))}
      </datalist>

      {/* Toolbar */}
      <div className="p-3.5 rounded-xl bg-surface border border-hairline flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <p className="text-xs font-semibold text-primary">
            Кодекс NPC мира ({list.length})
          </p>
          <p className="text-[11px] text-muted mt-0.5">
            Каноничные персонажи подтягиваются в сцену по ID, имени и псевдонимам без дубликатов.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCreateNpc}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5" />
            Новый NPC
          </button>

          <button
            type="button"
            onClick={() => setAiPanelOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
          >
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            Сгенерировать NPC
          </button>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Импорт JSON
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                void handleImportJson(file);
                e.target.value = '';
              }}
            />
          </label>

          <JsonExamplesMenu world={world} defaultPreviewKind="npc" onNotice={onNotice} compact />
        </div>
      </div>

      {/* Collapsible AI generation panel */}
      {aiPanelOpen && (
        <div className="p-3.5 rounded-xl bg-surface border border-[var(--accent)] space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-primary">
              Генерация NPC по правилам мира ({schema.stats.length} стат., {schema.skills.length} навык.)
            </span>
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-elevated border border-hairline">
              {([1, 3, 5] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setAiCount(cnt)}
                  className={`px-2.5 py-1 rounded-md text-[11px] transition-colors ${
                    aiCount === cnt
                      ? 'bg-accent font-medium'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  {cnt} шт.
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={aiHint}
            onChange={(e) => setAiHint(e.target.value)}
            placeholder="Пожелание к арке, фракциям или ролям (например: наставник академии, шпион гильдии, торговец редкостями)…"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateAi()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent font-medium disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {generating ? 'Создание…' : `Сгенерировать ${aiCount} NPC`}
            </button>
            <button
              type="button"
              onClick={() => setAiPanelOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-secondary"
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* Main master-detail grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left column: Search, filters, NPC list */}
        <div className="lg:col-span-4 space-y-3">
          <div className="p-3 rounded-xl bg-surface border border-hairline space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Имя, псевдоним, арка…"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {ROLE_FILTERS.map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setRoleFilter(rf.id)}
                  className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                    roleFilter === rf.id
                      ? 'border-[var(--accent)] bg-accent-soft text-accent font-medium'
                      : 'border-hairline bg-elevated text-secondary hover:text-primary'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>

            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as 'all' | CodexStage)}
              aria-label="Фильтр по стадии сюжета"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary"
            >
              <option value="all">Все стадии / арки</option>
              {STAGE_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {CODEX_STAGE_LABELS[st]}
                </option>
              ))}
            </select>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] rounded-xl bg-surface border border-hairline overflow-hidden max-h-[560px] overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="p-4 text-xs text-muted">
                {list.length === 0
                  ? 'В кодексе мира пока нет NPC. Нажмите «Новый NPC», сгенерируйте или импортируйте JSON.'
                  : 'Нет NPC по выбранным фильтрам.'}
              </p>
            ) : (
              filtered.map((entry) => {
                const isSelected = selected?.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedId(entry.id)}
                    className={`w-full text-left p-3 space-y-1 transition-colors ${
                      isSelected ? 'bg-elevated' : 'hover:bg-theme-hover'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-primary truncate">
                        {entry.name}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-canvas border border-hairline text-muted shrink-0">
                        {CODEX_ROLE_LABELS[entry.role]}
                      </span>
                    </div>
                    {entry.title && (
                      <p className="text-[11px] text-secondary truncate">{entry.title}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                      <span>{CODEX_STAGE_LABELS[entry.stage]}</span>
                      {entry.spawnMode === 'party' && (
                        <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent">
                          В отряде
                        </span>
                      )}
                      {entry.spawnMode === 'start_location' && (
                        <span className="px-1.5 py-0.5 rounded bg-canvas border border-hairline text-primary">
                          На старте
                        </span>
                      )}
                      {entry.isSecret && (
                        <span className="px-1.5 py-0.5 rounded bg-canvas border border-hairline text-warn">
                          Секрет
                        </span>
                      )}
                      {entry.discovered && (
                        <span className="px-1.5 py-0.5 rounded bg-canvas border border-hairline text-ok">
                          Открыт
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right column: Full master-detail NPC editor */}
        <div className="lg:col-span-8">
          {!selected ? (
            <div className="p-8 rounded-xl bg-surface border border-hairline text-center text-xs text-muted">
              Выберите NPC из списка слева или создайте нового.
            </div>
          ) : (
            <div
              key={selected.id}
              className="p-4 rounded-xl bg-surface border border-hairline space-y-4 text-xs"
            >
              {/* Header + Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-hairline">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-primary truncate">{selected.name}</p>
                  <p className="text-[11px] text-muted font-mono">ID: {selected.id}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      exportWorldNpcAsJson(selected, world);
                      onNotice?.(`Экспортирован NPC «${selected.name}».`);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Экспорт JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteNpc(selected.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-danger"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Удалить
                  </button>
                </div>
              </div>

              {/* Identity grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-muted">Имя</span>
                  <input
                    type="text"
                    value={selected.name}
                    onChange={(e) => patchSelected({ name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Псевдонимы (через запятую)</span>
                  <CommaListInput
                    itemKey={`${selected.id}:aliases`}
                    values={selected.aliases ?? []}
                    placeholder="Прозвище, титул, кодовое имя"
                    onCommit={(aliases) =>
                      patchSelected({ aliases: aliases.length > 0 ? aliases : undefined })
                    }
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Титул / роль в истории</span>
                  <input
                    type="text"
                    value={selected.title}
                    onChange={(e) => patchSelected({ title: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Важность</span>
                  <select
                    value={selected.role}
                    onChange={(e) => patchSelected({ role: e.target.value as CodexCharacterRole })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  >
                    {(Object.keys(CODEX_ROLE_LABELS) as CodexCharacterRole[]).map((role) => (
                      <option key={role} value={role}>
                        {CODEX_ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Стадия / арка</span>
                  <select
                    value={selected.stage}
                    onChange={(e) => patchSelected({ stage: e.target.value as CodexStage })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  >
                    {STAGE_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {CODEX_STAGE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Появление на старте</span>
                  <select
                    value={selected.spawnMode ?? 'in_world'}
                    onChange={(e) => patchSelected({ spawnMode: e.target.value as NpcSpawnMode })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  >
                    {SPAWN_OPTIONS.map((sm) => (
                      <option key={sm} value={sm}>
                        {NPC_SPAWN_MODE_LABELS[sm]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Пол</span>
                  <input
                    type="text"
                    value={selected.gender ?? ''}
                    onChange={(e) => patchSelected({ gender: e.target.value || undefined })}
                    placeholder="Мужской / Женский / Иное"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Возраст на старте</span>
                  <input
                    type="number"
                    min={0}
                    value={selected.ageAtStart ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      patchSelected({
                        ageAtStart: raw === '' ? undefined : Math.max(0, Math.round(Number(raw))),
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Год рождения (для авто-возраста)</span>
                  <input
                    type="number"
                    value={selected.birthYear ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      patchSelected({
                        birthYear: raw === '' ? undefined : Math.round(Number(raw)),
                      });
                    }}
                    placeholder={`Напр. ${(world.startingYear ?? 1) - (selected.ageAtStart ?? 20)}`}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Вид / раса</span>
                  <input
                    type="text"
                    value={selected.species ?? ''}
                    onChange={(e) => patchSelected({ species: e.target.value || undefined })}
                    placeholder="Человек, ёкай, маг…"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Локация по умолчанию</span>
                  <input
                    type="text"
                    list={locationDatalistId}
                    value={selected.defaultLocation ?? ''}
                    onChange={(e) =>
                      patchSelected({ defaultLocation: e.target.value || undefined })
                    }
                    placeholder="Из стартовых локаций или своя"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Арка-спойлер (метка)</span>
                  <input
                    type="text"
                    value={selected.spoilerArc ?? ''}
                    onChange={(e) => patchSelected({ spoilerArc: e.target.value || undefined })}
                    placeholder="Например: Арка 2 / Том 4"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Доступен с dateOrder</span>
                  <input
                    type="number"
                    value={selected.availableFromDate ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      patchSelected({
                        availableFromDate: raw === '' ? undefined : Math.round(Number(raw)),
                      });
                    }}
                    placeholder="Пусто = без ограничения"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>
              </div>

              {/* Visibility & locks */}
              <div className="flex flex-wrap gap-4 p-2.5 rounded-lg bg-elevated border border-hairline">
                <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selected.discovered)}
                    onChange={(e) => patchSelected({ discovered: e.target.checked })}
                  />
                  Открыт на старте (discovered)
                </label>
                <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selected.isSecret)}
                    onChange={(e) => patchSelected({ isSecret: e.target.checked })}
                  />
                  Секретная карточка
                </label>
                <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selected.lockRelations)}
                    onChange={(e) => patchSelected({ lockRelations: e.target.checked })}
                  />
                  Блокировать автоизменение отношений
                </label>
              </div>

              {/* Narrative fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-muted">Статус на старте</span>
                  <input
                    type="text"
                    value={selected.statusAtStart}
                    onChange={(e) => patchSelected({ statusAtStart: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Внешность</span>
                  <textarea
                    rows={2}
                    value={selected.appearance ?? ''}
                    onChange={(e) => patchSelected({ appearance: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Характер</span>
                  <textarea
                    rows={2}
                    value={selected.personality ?? ''}
                    onChange={(e) => patchSelected({ personality: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-muted">Биография</span>
                  <textarea
                    rows={3}
                    value={selected.bio ?? ''}
                    onChange={(e) => patchSelected({ bio: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Манера речи</span>
                  <textarea
                    rows={2}
                    value={selected.speechStyle ?? ''}
                    onChange={(e) => patchSelected({ speechStyle: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Скрытые цели</span>
                  <textarea
                    rows={2}
                    value={selected.hiddenGoals ?? ''}
                    onChange={(e) => patchSelected({ hiddenGoals: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Распорядок дня</span>
                  <textarea
                    rows={2}
                    value={selected.scheduleSummary ?? ''}
                    onChange={(e) => patchSelected({ scheduleSummary: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-muted">Семья и связи происхождения</span>
                  <textarea
                    rows={2}
                    value={selected.familySummary ?? ''}
                    onChange={(e) => patchSelected({ familySummary: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </label>
              </div>

              {/* World-schema stats with mastery tiers (unlocked NPC cap) */}
              <div className="p-3 rounded-xl bg-elevated border border-hairline space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-primary">
                    Характеристики по схеме мира (тиры мастерства)
                  </p>
                  <span className="text-[10px] text-muted">
                    Для NPC и боссов порог расширен (до{' '}
                    {Math.max(
                      999,
                      ...schema.stats.map((s) => s.max),
                      ...(schema.statTiers ?? []).map((t) => t.max),
                      world.maxStatCap ?? 0,
                    )}
                    )
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {schema.stats.map((stat) => {
                    const npcStatCap = Math.max(
                      999,
                      stat.max,
                      ...(schema.statTiers ?? []).map((t) => t.max),
                      world.maxStatCap ?? 0,
                    );
                    const minBound = Math.min(stat.min, 0);
                    const value = selected.stats?.[stat.key] ?? stat.defaultValue;
                    const mastery = getStatMasteryInfo(stat.name, value, schema.statTiers);
                    return (
                      <div
                        key={stat.key}
                        className="p-2 rounded-lg bg-surface border border-hairline space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-primary truncate">{stat.name}</span>
                          <input
                            type="number"
                            min={minBound}
                            max={npcStatCap}
                            value={value}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              const nextVal = Math.min(
                                npcStatCap,
                                Math.max(minBound, Math.round(Number.isFinite(parsed) ? parsed : 0)),
                              );
                              patchSelected({
                                stats: { ...(selected.stats ?? {}), [stat.key]: nextVal },
                              });
                            }}
                            className="w-20 px-2 py-0.5 text-right rounded bg-elevated border border-hairline text-primary font-mono-data"
                          />
                        </div>
                        <input
                          type="range"
                          min={minBound}
                          max={Math.max(stat.max, 100, value)}
                          value={value}
                          onChange={(e) => {
                            const nextVal = Math.min(
                              npcStatCap,
                              Math.max(minBound, Math.round(Number(e.target.value) || 0)),
                            );
                            patchSelected({
                              stats: { ...(selected.stats ?? {}), [stat.key]: nextVal },
                            });
                          }}
                          className="w-full accent-[var(--accent)] h-1"
                        />
                        <p className="text-[10px] text-accent">
                          {mastery.tier.label}
                          <span className="text-muted"> · база {stat.min}–{stat.max}, лимит NPC {npcStatCap}</span>
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Skills (unlocked NPC cap) */}
              {schema.skills.length > 0 && (
                <div className="p-3 rounded-xl bg-elevated border border-hairline space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-primary">Навыки мира</p>
                    <span className="text-[10px] text-muted">
                      До {Math.max(999, world.maxStatCap ?? 0)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {schema.skills.map((sk) => {
                      const npcSkillCap = Math.max(999, world.maxStatCap ?? 0);
                      const val = selected.skills?.[sk.key] ?? 0;
                      return (
                        <label
                          key={sk.key}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline"
                        >
                          <span className="text-[11px] text-secondary truncate">{sk.name}</span>
                          <input
                            type="number"
                            min={0}
                            max={npcSkillCap}
                            value={val}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              const nextVal = Math.min(
                                npcSkillCap,
                                Math.max(0, Math.round(Number.isFinite(parsed) ? parsed : 0)),
                              );
                              patchSelected({
                                skills: { ...(selected.skills ?? {}), [sk.key]: nextVal },
                              });
                            }}
                            className="w-16 px-1.5 py-0.5 text-right rounded bg-elevated border border-hairline text-primary font-mono-data"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Structured Abilities & Techniques */}
              <AbilityEditorPanel
                title="Способности и техники NPC"
                compact
                entries={
                  selected.abilities && selected.abilities.length > 0
                    ? selected.abilities
                    : sanitizeAbilityList(selected.techniques ?? [])
                }
                catalog={(world.techniques ?? []).map((t, i) => techniqueToAbilityEntry(t, i))}
                resources={world.resources}
                stats={schema.stats}
                exportSlug={selected.name}
                onNotice={onNotice}
                onChange={(nextAbilities) =>
                  patchSelected({
                    abilities: nextAbilities.length > 0 ? nextAbilities : undefined,
                    techniques:
                      nextAbilities.length > 0
                        ? nextAbilities.map((ab) => ab.name)
                        : undefined,
                  })
                }
              />

              {/* Structured Inventory */}
              <NpcInventoryEditor
                items={
                  selected.inventory && selected.inventory.length > 0
                    ? selected.inventory
                    : sanitizeInventoryList(selected.items ?? [])
                }
                stats={schema.stats}
                exportSlug={selected.name}
                onNotice={onNotice}
                onChange={(nextInventory: InventoryItem[]) =>
                  patchSelected({
                    inventory: nextInventory.length > 0 ? nextInventory : undefined,
                    items:
                      nextInventory.length > 0
                        ? nextInventory.map((it) => it.name)
                        : undefined,
                  })
                }
              />

              {/* Health / Wound slots */}
              <div className="p-3 rounded-xl bg-elevated border border-hairline space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-primary">Здоровье и слоты ранений</span>
                  <select
                    value={selected.woundStatus ?? 'healthy'}
                    onChange={(e) =>
                      patchSelected({ woundStatus: e.target.value as WoundStage })
                    }
                    className="px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                  >
                    {(Object.keys(WOUND_STAGE_LABELS) as WoundStage[]).map((ws) => (
                      <option key={ws} value={ws}>
                        {WOUND_STAGE_LABELS[ws]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(['scratch', 'wound', 'severe'] as const).map((slotKey) => {
                    const meta = WOUND_SLOT_CONFIG[slotKey];
                    const cur = selected.woundSlots?.[slotKey] ?? 0;
                    return (
                      <label
                        key={slotKey}
                        className="p-2 rounded-lg bg-surface border border-hairline space-y-1"
                      >
                        <span className="text-[11px] text-secondary block">
                          {meta.label} (0–{meta.maxSlots})
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={meta.maxSlots}
                          value={cur}
                          onChange={(e) =>
                            handleUpdateWoundSlot(slotKey, Number(e.target.value) || 0)
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Shared intimate life & body measurements block */}
              <div className="p-3 rounded-xl bg-elevated border border-hairline">
                <IntimateBodyBlock
                  gender={selected.gender}
                  value={{
                    isVirgin: selected.isVirgin,
                    partnersCount: selected.partnersCount,
                    sexualHistoryNote: selected.sexualHistoryNote,
                    sexualHistorySecret: selected.sexualHistorySecret,
                    bodyMeasurements:
                      selected.bodyMeasurements ??
                      (selected.profileZones && selected.profileZones.length > 0
                        ? {
                            isSecret: selected.isSecret === true,
                            zones: selected.profileZones.map((z) => ({
                              id: z.id,
                              label: z.label,
                              value: z.value,
                              isSecret: z.isSecret === true,
                            })),
                          }
                        : undefined),
                  }}
                  onChange={(patch) => {
                    const nextBm =
                      'bodyMeasurements' in patch
                        ? patch.bodyMeasurements
                        : selected.bodyMeasurements;
                    patchSelected({
                      ...patch,
                      ...('bodyMeasurements' in patch
                        ? {
                            profileZones:
                              nextBm?.zones && nextBm.zones.length > 0
                                ? nextBm.zones.map((z) => ({
                                    id: z.id,
                                    label: z.label,
                                    value: z.value,
                                    isSecret: z.isSecret === true,
                                  }))
                                : undefined,
                          }
                        : {}),
                    });
                  }}
                />
              </div>

              {/* Canon Milestones (time evolution) */}
              <NpcMilestonesEditor
                milestones={selected.npcMilestones ?? []}
                months={world.months ?? []}
                startingYear={world.startingYear ?? 1}
                stats={schema.stats}
                resources={world.resources}
                onNotice={onNotice}
                onChange={(nextMilestones) =>
                  patchSelected({
                    npcMilestones: nextMilestones.length > 0 ? nextMilestones : undefined,
                  })
                }
              />

              {/* Relations */}
              <div className="p-3 rounded-xl bg-elevated border border-hairline space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-primary">
                    Стартовые отношения ({(selected.relations ?? []).length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      patchSelected({
                        relations: [
                          ...(selected.relations ?? []),
                          { targetName: '', facets: ['Знаком'], note: '', isSecret: false },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface border border-hairline text-[11px] text-primary hover:bg-theme-hover"
                  >
                    <Plus className="w-3 h-3" />
                    Связь
                  </button>
                </div>

                {(selected.relations ?? []).length === 0 ? (
                  <p className="text-[11px] text-muted">Связи с другими NPC не заданы.</p>
                ) : (
                  <div className="space-y-2">
                    {(selected.relations ?? []).map((rel, idx) => (
                      <div
                        key={`${selected.id}:rel:${idx}`}
                        className="p-2 rounded-lg bg-surface border border-hairline space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={rel.targetName}
                            onChange={(e) => {
                              const next = [...(selected.relations ?? [])];
                              next[idx] = { ...next[idx], targetName: e.target.value };
                              patchSelected({ relations: next });
                            }}
                            placeholder="Имя другого персонажа"
                            className="flex-1 min-w-[140px] px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                          />
                          <div className="flex-1 min-w-[140px]">
                            <CommaListInput
                              itemKey={`${selected.id}:relfacets:${idx}`}
                              values={rel.facets}
                              placeholder="Грани (до 3): Друг, Наставник"
                              onCommit={(facets) => {
                                const next = [...(selected.relations ?? [])];
                                next[idx] = { ...next[idx], facets: facets.slice(0, 3) };
                                patchSelected({ relations: next });
                              }}
                            />
                          </div>
                          <label className="inline-flex items-center gap-1 text-[11px] text-secondary cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(rel.isSecret)}
                              onChange={(e) => {
                                const next = [...(selected.relations ?? [])];
                                next[idx] = { ...next[idx], isSecret: e.target.checked };
                                patchSelected({ relations: next });
                              }}
                            />
                            Секрет
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              patchSelected({
                                relations: (selected.relations ?? []).filter((_, i) => i !== idx),
                              })
                            }
                            className="p-1 text-muted hover:text-danger"
                            aria-label="Удалить связь"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={rel.note ?? ''}
                          onChange={(e) => {
                            const next = [...(selected.relations ?? [])];
                            next[idx] = { ...next[idx], note: e.target.value || undefined };
                            patchSelected({ relations: next });
                          }}
                          placeholder="Пояснение к связи"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

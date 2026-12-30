import { useState } from 'react';
import {
  BookOpen,
  Download,
  Lock,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AbilityEntry,
  AbilityKind,
  AbilityResourceCost,
  WorldResourceDef,
  WorldStatDef,
} from '../types/index.ts';
import {
  ABILITY_COST_MODE_LABELS,
  ABILITY_KIND_LABELS,
  createEmptyAbilityEntry,
  exportAbilitiesAsJson,
  formatAbilityCost,
  importAbilitiesFromJson,
} from '../services/abilitiesAndBlueprint.ts';

interface AbilityEditorPanelProps {
  title?: string;
  entries: AbilityEntry[];
  catalog?: AbilityEntry[];
  resources?: WorldResourceDef[];
  stats?: WorldStatDef[];
  onChange: (next: AbilityEntry[]) => void;
  onNotice?: (msg: string) => void;
  exportSlug?: string;
  compact?: boolean;
}

const ABILITY_KINDS: AbilityKind[] = ['active', 'passive', 'technique', 'domain', 'vow'];

export function AbilityEditorPanel({
  title = 'Способности и техники',
  entries,
  catalog = [],
  resources = [],
  stats = [],
  onChange,
  onNotice,
  exportSlug = 'abilities',
  compact = false,
}: AbilityEditorPanelProps) {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string>('');

  const defaultResource = resources[0]?.name ?? 'Энергия';

  const handleAddBlank = () => {
    const created = createEmptyAbilityEntry(defaultResource);
    onChange([...entries, created]);
    setExpandedId(created.id);
    onNotice?.('Добавлена заготовка новой способности.');
  };

  const handlePickFromCatalog = (item: AbilityEntry) => {
    if (entries.some((e) => e.id === item.id || e.name.toLowerCase() === item.name.toLowerCase())) {
      onNotice?.(`«${item.name}» уже добавлена.`);
      return;
    }
    const copy: AbilityEntry = {
      ...item,
      resourceCost: item.resourceCost ? { ...item.resourceCost } : undefined,
      activation: item.activation ? { ...item.activation } : undefined,
    };
    onChange([...entries, copy]);
    onNotice?.(`Добавлена способность «${item.name}» из каталога мира.`);
  };

  const handlePatch = (id: string, patch: Partial<AbilityEntry>) => {
    onChange(entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  };

  const handleRemove = (id: string) => {
    const target = entries.find((e) => e.id === id);
    onChange(entries.filter((entry) => entry.id !== id));
    if (expandedId === id) setExpandedId('');
    if (target) onNotice?.(`Способность «${target.name}» удалена.`);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      const res = importAbilitiesFromJson(raw);
      if (res.error || res.entries.length === 0) {
        onNotice?.(res.error ?? 'Не удалось импортировать способности.');
        return;
      }
      onChange([...entries, ...res.entries]);
      setExpandedId(res.entries[0].id);
      onNotice?.(`Импортировано способностей: ${res.entries.length}.`);
    } catch {
      onNotice?.('Ошибка чтения JSON-файла способностей.');
    }
  };

  const availableFromCatalog = catalog.filter(
    (c) => !entries.some((e) => e.id === c.id || e.name.toLowerCase() === c.name.toLowerCase()),
  );

  return (
    <div className={`${compact ? 'p-3' : 'p-4'} rounded-xl bg-surface border border-hairline space-y-3 text-xs`}>
      {/* Header toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-primary`}>
          {title} ({entries.length})
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {catalog.length > 0 && (
            <button
              type="button"
              onClick={() => setCatalogOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary text-[11px]"
            >
              <BookOpen className="w-3 h-3 text-accent" />
              Из каталога ({availableFromCatalog.length})
            </button>
          )}

          <button
            type="button"
            onClick={handleAddBlank}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent font-medium text-[11px]"
          >
            <Plus className="w-3 h-3" />
            Своя
          </button>

          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary text-[11px] cursor-pointer">
            <Upload className="w-3 h-3" />
            Импорт JSON
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                void handleImportFile(f);
                e.target.value = '';
              }}
            />
          </label>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                exportAbilitiesAsJson(entries, exportSlug);
                onNotice?.(`Экспортировано способностей: ${entries.length}.`);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary text-[11px]"
            >
              <Download className="w-3 h-3" />
              Экспорт списка
            </button>
          )}
        </div>
      </div>

      {/* World catalog picker */}
      {catalogOpen && catalog.length > 0 && (
        <div className="p-2.5 rounded-lg bg-elevated border border-hairline space-y-2">
          <p className="text-[11px] text-muted">
            Выберите готовую способность из каталога мира (`abilityCatalog`):
          </p>
          {availableFromCatalog.length === 0 ? (
            <p className="text-[11px] text-secondary">Все способности каталога уже добавлены.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
              {availableFromCatalog.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handlePickFromCatalog(item)}
                  className="text-left p-2 rounded-lg bg-surface border border-hairline hover:border-[var(--accent)] transition-colors space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-medium text-primary truncate">{item.name}</span>
                    <span className="text-[10px] text-accent shrink-0">
                      {ABILITY_KIND_LABELS[item.kind]}
                    </span>
                  </div>
                  <p className="text-[10px] text-muted truncate">
                    {item.tier ? `${item.tier} · ` : ''}
                    {formatAbilityCost(item.resourceCost)}
                    {item.effectSummary ? ` — ${item.effectSummary}` : ''}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Entries list */}
      {entries.length === 0 ? (
        <p className="text-[11px] text-muted">
          Способности не заданы. Выберите из каталога мира, создайте свою или импортируйте JSON.
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((entry) => {
            const isExpanded = expandedId === entry.id;
            const cost = entry.resourceCost ?? {
              resource: defaultResource,
              amount: 0,
              mode: 'onActivate' as AbilityResourceCost['mode'],
            };
            const act = entry.activation ?? {};

            return (
              <div
                key={entry.id}
                className="rounded-lg bg-elevated border border-hairline overflow-hidden"
              >
                {/* Compact summary row */}
                <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId((prev) => (prev === entry.id ? '' : entry.id))}
                    className="flex-1 min-w-[160px] text-left space-y-0.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-primary">{entry.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-[10px] text-accent">
                        {ABILITY_KIND_LABELS[entry.kind]}
                      </span>
                      {entry.tier && (
                        <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-[10px] text-secondary">
                          {entry.tier}
                        </span>
                      )}
                      {entry.school && (
                        <span className="text-[10px] text-muted">· {entry.school}</span>
                      )}
                      {entry.isSecret && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface border border-hairline text-[10px] text-warn">
                          <Lock className="w-2.5 h-2.5" />
                          секрет
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted truncate">
                      {formatAbilityCost(entry.resourceCost)}
                      {entry.effectSummary ? ` — ${entry.effectSummary}` : ' — нажмите, чтобы настроить'}
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        exportAbilitiesAsJson([entry], entry.name);
                        onNotice?.(`Экспортирована способность «${entry.name}».`);
                      }}
                      title="Экспорт одной способности в JSON"
                      className="p-1.5 rounded text-muted hover:text-primary hover:bg-surface"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(entry.id)}
                      title="Удалить способность"
                      className="p-1.5 rounded text-muted hover:text-danger hover:bg-surface"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Expanded structured editor */}
                {isExpanded && (
                  <div className="px-3 pb-3 pt-2 border-t border-hairline space-y-2.5 bg-surface/60">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <label className="space-y-1 block sm:col-span-2">
                        <span className="text-muted text-[11px]">Название</span>
                        <input
                          type="text"
                          value={entry.name}
                          onChange={(e) => handlePatch(entry.id, { name: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Тип (kind)</span>
                        <select
                          value={entry.kind}
                          onChange={(e) =>
                            handlePatch(entry.id, { kind: e.target.value as AbilityKind })
                          }
                          className="w-full px-2 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        >
                          {ABILITY_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {ABILITY_KIND_LABELS[k]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Тир / ранг</span>
                        <input
                          type="text"
                          value={entry.tier ?? ''}
                          onChange={(e) =>
                            handlePatch(entry.id, { tier: e.target.value || undefined })
                          }
                          placeholder="Ранг 1 / S-класс"
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Школа / источник</span>
                        <input
                          type="text"
                          value={entry.school ?? ''}
                          onChange={(e) =>
                            handlePatch(entry.id, { school: e.target.value || undefined })
                          }
                          placeholder="Школа теней, Клятва…"
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Ресурс</span>
                        <input
                          type="text"
                          list={`res_list_${entry.id}`}
                          value={cost.resource}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              resourceCost: { ...cost, resource: e.target.value },
                            })
                          }
                          placeholder={defaultResource}
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                        {resources.length > 0 && (
                          <datalist id={`res_list_${entry.id}`}>
                            {resources.map((r) => (
                              <option key={r.key} value={r.name} />
                            ))}
                          </datalist>
                        )}
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Стоимость</span>
                        <input
                          type="number"
                          min={0}
                          value={cost.amount}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              resourceCost: {
                                ...cost,
                                amount: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Режим траты</span>
                        <select
                          value={cost.mode}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              resourceCost: {
                                ...cost,
                                mode: e.target.value as AbilityResourceCost['mode'],
                              },
                            })
                          }
                          className="w-full px-2 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        >
                          {(Object.keys(ABILITY_COST_MODE_LABELS) as AbilityResourceCost['mode'][]).map(
                            (modeKey) => (
                              <option key={modeKey} value={modeKey}>
                                {ABILITY_COST_MODE_LABELS[modeKey]}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                    </div>

                    {/* Activation fields */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Триггер / активация</span>
                        <input
                          type="text"
                          value={act.trigger ?? ''}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              activation: { ...act, trigger: e.target.value || undefined },
                            })
                          }
                          placeholder="Действие, реакция…"
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Дистанция</span>
                        <input
                          type="text"
                          value={act.range ?? ''}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              activation: { ...act, range: e.target.value || undefined },
                            })
                          }
                          placeholder="На себя / 10 м / касание"
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Кулдаун</span>
                        <input
                          type="text"
                          value={act.cooldown ?? ''}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              activation: { ...act, cooldown: e.target.value || undefined },
                            })
                          }
                          placeholder="3 хода / раз в сцену"
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-muted text-[11px]">Проверка стата</span>
                        <input
                          type="text"
                          list={`stat_list_${entry.id}`}
                          value={act.checkStat ?? ''}
                          onChange={(e) =>
                            handlePatch(entry.id, {
                              activation: { ...act, checkStat: e.target.value || undefined },
                            })
                          }
                          placeholder={stats[0]?.name ?? 'Воля / Ловкость'}
                          className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                        />
                        {stats.length > 0 && (
                          <datalist id={`stat_list_${entry.id}`}>
                            {stats.map((s) => (
                              <option key={s.key} value={s.name} />
                            ))}
                          </datalist>
                        )}
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="text-muted text-[11px]">
                        Эффект для движка и ИИ (effectSummary — что меняет в бою/сцене/D100)
                      </span>
                      <textarea
                        rows={2}
                        value={entry.effectSummary}
                        onChange={(e) => handlePatch(entry.id, { effectSummary: e.target.value })}
                        placeholder="+15 к броску атаки в темноте; сбивает стойку цели на 1 ход…"
                        className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                      />
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-muted text-[11px]">
                        Цена, побочки, риск отката (drawbacks)
                      </span>
                      <input
                        type="text"
                        value={entry.drawbacks ?? ''}
                        onChange={(e) =>
                          handlePatch(entry.id, { drawbacks: e.target.value || undefined })
                        }
                        placeholder="Откат: 1 царапина при провале; усталость на 2 хода…"
                        className="w-full px-2.5 py-1.5 rounded bg-elevated border border-hairline text-primary"
                      />
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={Boolean(entry.isSecret)}
                        onChange={(e) => handlePatch(entry.id, { isSecret: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                      <span className="text-primary text-[11px]">
                        Скрытая способность (isSecret — не показывать в открытом промпте)
                      </span>
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

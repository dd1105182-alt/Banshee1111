import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  EyeOff,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  AbilityEntry,
  CodexStage,
  InventoryItem,
  NpcMilestone,
  WorldResourceDef,
  WorldStatDef,
} from '../types/index.ts';
import { CODEX_STAGE_LABELS } from '../services/canonTimeline.ts';
import { AbilityEditorPanel } from './AbilityEditorPanel.tsx';
import { NpcInventoryEditor } from './NpcInventoryEditor.tsx';

interface NpcMilestonesEditorProps {
  milestones: NpcMilestone[];
  months: string[];
  startingYear?: number;
  stats?: WorldStatDef[];
  resources?: WorldResourceDef[];
  onChange: (next: NpcMilestone[]) => void;
  onNotice?: (msg: string) => void;
}

const STAGE_OPTIONS: CodexStage[] = ['early', 'mid', 'late', 'manga', 'ln'];

function makeId(): string {
  return `ms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function NpcMilestonesEditor({
  milestones,
  months,
  startingYear = 1,
  stats = [],
  resources = [],
  onChange,
  onNotice,
}: NpcMilestonesEditorProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [removeItemsDraft, setRemoveItemsDraft] = useState<Record<string, string>>({});
  const [removeAbilitiesDraft, setRemoveAbilitiesDraft] = useState<Record<string, string>>({});

  const toggle = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const patch = (id: string, delta: Partial<NpcMilestone>) => {
    onChange(milestones.map((m) => (m.id === id ? { ...m, ...delta } : m)));
  };

  const handleAdd = () => {
    const created: NpcMilestone = {
      id: makeId(),
      title: `Веха ${milestones.length + 1}`,
      triggerYear: startingYear + 1,
      triggerMonthIndex: 0,
      triggerDay: 1,
      canonWeight: 0.9,
      isSecret: false,
    };
    onChange([...milestones, created]);
    setExpanded((prev) => ({ ...prev, [created.id]: true }));
  };

  const handleRemove = (id: string) => {
    onChange(milestones.filter((m) => m.id !== id));
    setExpanded((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  return (
    <div className="p-3 rounded-xl bg-elevated border border-hairline space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-accent" />
          <span className="font-semibold text-primary">
            Канонные вехи развития ({milestones.length})
          </span>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface border border-hairline text-[11px] text-primary hover:bg-theme-hover"
        >
          <Plus className="w-3 h-3" />
          Веха
        </button>
      </div>

      {milestones.length === 0 ? (
        <p className="text-[11px] text-muted">
          Вехи не заданы. Можно привязать смену титула, статуса, способностей (AbilityEntry) и предметов к году/дате календаря с весом канона.
        </p>
      ) : (
        <div className="space-y-2">
          {milestones.map((ms) => {
            const isOpen = Boolean(expanded[ms.id]);
            const monthLabel =
              typeof ms.triggerMonthIndex === 'number' && months[ms.triggerMonthIndex]
                ? months[ms.triggerMonthIndex]
                : undefined;
            const dateBadge = [
              typeof ms.triggerDay === 'number' ? `${ms.triggerDay}` : '',
              monthLabel ?? '',
              typeof ms.triggerYear === 'number' ? `${ms.triggerYear} г.` : '',
            ]
              .filter(Boolean)
              .join(' ');
            const removeItemsVal =
              removeItemsDraft[ms.id] ?? (ms.inventoryDelta?.removeNames ?? []).join(', ');
            const removeAbilitiesVal =
              removeAbilitiesDraft[ms.id] ?? (ms.removeAbilityNames ?? []).join(', ');

            return (
              <div
                key={ms.id}
                className="rounded-lg bg-surface border border-hairline overflow-hidden"
              >
                <div className="px-2.5 py-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggle(ms.id)}
                    className="text-muted hover:text-primary shrink-0"
                    aria-label={isOpen ? 'Свернуть веху' : 'Раскрыть веху'}
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggle(ms.id)}
                    className="flex-1 min-w-0 text-left flex flex-wrap items-center gap-1.5"
                  >
                    <span className="font-medium text-primary truncate">{ms.title}</span>
                    {dateBadge && (
                      <span className="text-[10px] font-mono-data text-accent">
                        · {dateBadge}
                      </span>
                    )}
                    <span className="text-[10px] text-muted">
                      · канон {Math.round(ms.canonWeight * 100)}%
                    </span>
                    {ms.isSecret && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-accent">
                        <EyeOff className="w-3 h-3" />
                        Секрет
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(ms.id)}
                    className="p-1 text-muted hover:text-danger shrink-0"
                    aria-label="Удалить веху"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isOpen && (
                  <div className="px-2.5 pb-3 pt-2 border-t border-hairline space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Название вехи</span>
                        <input
                          type="text"
                          value={ms.title}
                          onChange={(e) => patch(ms.id, { title: e.target.value })}
                          placeholder="Пробуждение техники / Повышение"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Этап (опционально)</span>
                        <select
                          value={ms.stage ?? ''}
                          onChange={(e) =>
                            patch(ms.id, {
                              stage: (e.target.value || undefined) as CodexStage | undefined,
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        >
                          <option value="">Без смены этапа</option>
                          {STAGE_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {CODEX_STAGE_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Год срабатывания</span>
                        <input
                          type="number"
                          value={ms.triggerYear ?? ''}
                          onChange={(e) =>
                            patch(ms.id, {
                              triggerYear:
                                e.target.value === ''
                                  ? undefined
                                  : Math.round(Number(e.target.value)),
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Месяц</span>
                        <select
                          value={ms.triggerMonthIndex ?? 0}
                          onChange={(e) =>
                            patch(ms.id, {
                              triggerMonthIndex: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        >
                          {(months.length > 0 ? months : ['Месяц 1']).map((mName, idx) => (
                            <option key={`${mName}_${idx}`} value={idx}>
                              {mName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">День</span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={ms.triggerDay ?? 1}
                          onChange={(e) =>
                            patch(ms.id, {
                              triggerDay: Math.min(31, Math.max(1, Math.round(Number(e.target.value) || 1))),
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary font-mono-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">
                          Вес канона ({Math.round(ms.canonWeight * 100)}%)
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={ms.canonWeight}
                          onChange={(e) =>
                            patch(ms.id, { canonWeight: Number(e.target.value) })
                          }
                          className="w-full accent-[var(--accent)] mt-2"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Новый титул</span>
                        <input
                          type="text"
                          value={ms.newTitle ?? ''}
                          onChange={(e) =>
                            patch(ms.id, { newTitle: e.target.value || undefined })
                          }
                          placeholder="Капитан стражи"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Новый статус</span>
                        <input
                          type="text"
                          value={ms.newStatus ?? ''}
                          onChange={(e) =>
                            patch(ms.id, { newStatus: e.target.value || undefined })
                          }
                          placeholder="Принял командование гарнизоном"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="text-[11px] text-muted">Примечание для хронологии</span>
                      <textarea
                        rows={2}
                        value={ms.note ?? ''}
                        onChange={(e) =>
                          patch(ms.id, { note: e.target.value || undefined })
                        }
                        placeholder="Что произошло и почему это изменило персонажа..."
                        className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary resize-y"
                      />
                    </label>

                    {/* Structured AbilityEntry additions */}
                    <AbilityEditorPanel
                      title="Добавить способности по вехе (AbilityEntry)"
                      compact
                      entries={ms.addAbilities ?? []}
                      resources={resources}
                      stats={stats}
                      exportSlug={`${ms.title}_abilities`}
                      onNotice={onNotice}
                      onChange={(nextAbilities: AbilityEntry[]) =>
                        patch(ms.id, {
                          addAbilities: nextAbilities.length > 0 ? nextAbilities : undefined,
                        })
                      }
                    />

                    <label className="space-y-1 block">
                      <span className="text-[11px] text-muted">
                        Удалить способности (названия через запятую)
                      </span>
                      <input
                        type="text"
                        value={removeAbilitiesVal}
                        onChange={(e) =>
                          setRemoveAbilitiesDraft((prev) => ({
                            ...prev,
                            [ms.id]: e.target.value,
                          }))
                        }
                        onBlur={() => {
                          const list = (removeAbilitiesDraft[ms.id] ?? '')
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          patch(ms.id, {
                            removeAbilityNames: list.length > 0 ? list : undefined,
                          });
                          setRemoveAbilitiesDraft((prev) => {
                            const next = { ...prev };
                            delete next[ms.id];
                            return next;
                          });
                        }}
                        placeholder="Старая техника…"
                        className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                      />
                    </label>

                    {/* Optional Inventory Delta */}
                    <NpcInventoryEditor
                      items={ms.inventoryDelta?.add ?? []}
                      stats={stats}
                      exportSlug={`${ms.title}_items`}
                      onNotice={onNotice}
                      onChange={(nextAdd: InventoryItem[]) => {
                        const prevRemove = ms.inventoryDelta?.removeNames;
                        patch(ms.id, {
                          inventoryDelta:
                            nextAdd.length > 0 || (prevRemove && prevRemove.length > 0)
                              ? {
                                  add: nextAdd.length > 0 ? nextAdd : undefined,
                                  removeNames: prevRemove,
                                }
                              : undefined,
                        });
                      }}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex-1 min-w-[200px] space-y-1">
                        <span className="text-[11px] text-muted">
                          Убрать предметы (не трогает ручные/isCustom)
                        </span>
                        <input
                          type="text"
                          value={removeItemsVal}
                          onChange={(e) =>
                            setRemoveItemsDraft((prev) => ({
                              ...prev,
                              [ms.id]: e.target.value,
                            }))
                          }
                          onBlur={() => {
                            const list = (removeItemsDraft[ms.id] ?? '')
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const prevAdd = ms.inventoryDelta?.add;
                            patch(ms.id, {
                              inventoryDelta:
                                list.length > 0 || (prevAdd && prevAdd.length > 0)
                                  ? {
                                      add: prevAdd,
                                      removeNames: list.length > 0 ? list : undefined,
                                    }
                                  : undefined,
                            });
                            setRemoveItemsDraft((prev) => {
                              const next = { ...prev };
                              delete next[ms.id];
                              return next;
                            });
                          }}
                          placeholder="Учебный клинок, Старая форма…"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>

                      <label className="inline-flex items-center gap-1.5 text-[11px] text-secondary cursor-pointer pt-4">
                        <input
                          type="checkbox"
                          checked={Boolean(ms.isSecret)}
                          onChange={(e) => patch(ms.id, { isSecret: e.target.checked })}
                        />
                        Секретная веха (скрыть детали)
                      </label>
                    </div>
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

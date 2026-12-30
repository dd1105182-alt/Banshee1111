import { useMemo } from 'react';
import { Award, CheckCircle2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  CalendarOutcome,
  CalendarOutcomeKind,
  CalendarOutcomeOperation,
  CharacterProfile,
  WorldSchema,
} from '../types/index.ts';
import {
  CALENDAR_OUTCOME_KIND_LABELS,
  CALENDAR_OUTCOME_OP_LABELS,
  createEmptyCalendarOutcome,
  formatCalendarOutcomeBadge,
  formatCalendarOutcomeTarget,
  isSameTargetNpc,
} from '../services/calendarOutcomes.ts';

interface NpcOption {
  id: string;
  name: string;
  groupLabel: string;
}

interface CalendarOutcomesEditorProps {
  outcomes: CalendarOutcome[];
  world: WorldSchema | undefined;
  campaignCharacters?: CharacterProfile[];
  campaignFactions?: { id: string; name: string }[];
  onChange: (next: CalendarOutcome[]) => void;
}

const KIND_OPTIONS: CalendarOutcomeKind[] = [
  'stat',
  'title',
  'ability',
  'item',
  'effect',
  'reputation',
  'custom',
];

const OP_OPTIONS: CalendarOutcomeOperation[] = ['add', 'set', 'remove'];

export function buildOutcomeLabels(
  world: WorldSchema | undefined,
  campaignCharacters?: CharacterProfile[],
  campaignFactions?: { id: string; name: string }[],
): {
  statLabels: Record<string, string>;
  abilityLabels: Record<string, string>;
  factionLabels: Record<string, string>;
  npcLabels: Record<string, string>;
} {
  const statLabels: Record<string, string> = {};
  for (const s of world?.creationSchema?.stats ?? []) {
    statLabels[s.key] = s.name;
  }
  const abilityLabels: Record<string, string> = {};
  for (const ab of world?.characterBlueprint?.abilityCatalog ?? []) {
    abilityLabels[ab.id] = ab.name;
  }
  for (const t of world?.techniques ?? []) {
    if (!abilityLabels[t.id]) abilityLabels[t.id] = t.name;
  }
  const factionLabels: Record<string, string> = {};
  for (const f of campaignFactions ?? []) {
    factionLabels[f.id] = f.name;
  }
  for (const f of world?.startingFactions ?? []) {
    if (!factionLabels[f.id]) factionLabels[f.id] = f.name;
  }
  const npcLabels: Record<string, string> = {};
  for (const c of campaignCharacters ?? []) {
    npcLabels[c.id] = c.name;
    if (c.codexId) npcLabels[c.codexId] = c.name;
  }
  for (const c of world?.codexCharacters ?? []) {
    if (!npcLabels[c.id]) npcLabels[c.id] = c.name;
  }
  return { statLabels, abilityLabels, factionLabels, npcLabels };
}

export function CalendarOutcomesEditor({
  outcomes,
  world,
  campaignCharacters,
  campaignFactions,
  onChange,
}: CalendarOutcomesEditorProps) {
  const stats = world?.creationSchema?.stats ?? [];
  const abilities = useMemo(() => {
    const map = new Map<string, string>();
    for (const ab of world?.characterBlueprint?.abilityCatalog ?? []) {
      map.set(ab.id, ab.name);
    }
    for (const t of world?.techniques ?? []) {
      if (!map.has(t.id)) map.set(t.id, t.name);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [world]);

  const factions = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of campaignFactions ?? []) {
      map.set(f.id, f.name);
    }
    for (const f of world?.startingFactions ?? []) {
      if (!map.has(f.id)) map.set(f.id, f.name);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [world, campaignFactions]);

  const npcOptions = useMemo<NpcOption[]>(() => {
    const seen = new Set<string>();
    const list: NpcOption[] = [];
    for (const c of campaignCharacters ?? []) {
      if (c.isPlayer) continue;
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      list.push({ id: c.id, name: c.name, groupLabel: c.inScene ? 'в сцене' : 'кампания' });
    }
    for (const c of world?.codexCharacters ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      list.push({ id: c.id, name: c.name, groupLabel: 'мир' });
    }
    return list;
  }, [world, campaignCharacters]);

  const handleAdd = () => {
    const fresh = createEmptyCalendarOutcome(stats[0]?.key ?? '');
    onChange([...outcomes, fresh]);
  };

  const updateRow = (id: string, patch: Partial<CalendarOutcome>) => {
    onChange(outcomes.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removeRow = (id: string) => {
    onChange(outcomes.filter((row) => row.id !== id));
  };

  const handleKindChange = (row: CalendarOutcome, nextKind: CalendarOutcomeKind) => {
    let nextKey = '';
    let nextOp: CalendarOutcomeOperation = row.operation;
    let nextValue: CalendarOutcome['value'] = '';
    if (nextKind === 'stat') {
      nextKey = stats[0]?.key ?? '';
      nextOp = 'add';
      nextValue = 1;
    } else if (nextKind === 'ability') {
      nextKey = abilities[0]?.id ?? '';
      nextOp = 'add';
      nextValue = abilities[0]?.name ?? '';
    } else if (nextKind === 'reputation') {
      nextKey = factions[0]?.id ?? '';
      nextOp = 'add';
      nextValue = 10;
    } else if (nextKind === 'title') {
      nextOp = 'set';
      nextValue = '';
    } else {
      nextOp = 'add';
      nextValue = '';
    }
    updateRow(row.id, { kind: nextKind, key: nextKey, operation: nextOp, value: nextValue });
  };

  const encodeTarget = (target: CalendarOutcome['target']): string => {
    if (target === 'player') return 'player';
    if (target === 'party') return 'party';
    return `npc:${target.npcId}`;
  };

  const decodeTarget = (val: string): CalendarOutcome['target'] => {
    if (val === 'player' || val === 'party') return val;
    if (val.startsWith('npc:')) return { npcId: val.slice(4) };
    return 'player';
  };

  return (
    <div className="p-3 rounded-xl bg-surface border border-hairline space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Award className="w-3.5 h-3.5 text-accent" />
          <p className="font-semibold text-primary text-[11px]">
            Прокачка и награды при наступлении ({outcomes.length})
          </p>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent text-[11px] font-medium hover:opacity-90"
        >
          <Plus className="w-3 h-3" />
          + изменение
        </button>
      </div>

      {outcomes.length === 0 ? (
        <p className="text-[11px] text-muted">
          Награды не заданы. Нажмите «+ изменение», чтобы привязать рост характеристик, титулы, способности, предметы, эффекты или репутацию.
        </p>
      ) : (
        <div className="space-y-2">
          {outcomes.map((row) => {
            const npcTargetId = isSameTargetNpc(row.target);
            const numericKind = row.kind === 'stat' || row.kind === 'reputation';
            const valueText =
              typeof row.value === 'object' ? JSON.stringify(row.value) : String(row.value ?? '');

            return (
              <div
                key={row.id}
                className="p-2.5 rounded-lg bg-elevated border border-hairline space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  {/* Target */}
                  <label className="sm:col-span-4 space-y-0.5 block">
                    <span className="text-[10px] text-muted">Цель</span>
                    <select
                      value={encodeTarget(row.target)}
                      onChange={(e) => updateRow(row.id, { target: decodeTarget(e.target.value) })}
                      className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                    >
                      <option value="player">Герой</option>
                      <option value="party">Вся группа</option>
                      {npcOptions.map((npc) => (
                        <option key={npc.id} value={`npc:${npc.id}`}>
                          {npc.name} ({npc.groupLabel})
                        </option>
                      ))}
                      {npcTargetId && !npcOptions.some((n) => n.id === npcTargetId) && (
                        <option value={`npc:${npcTargetId}`}>{npcTargetId}</option>
                      )}
                    </select>
                  </label>

                  {/* Kind */}
                  <label className="sm:col-span-4 space-y-0.5 block">
                    <span className="text-[10px] text-muted">Тип</span>
                    <select
                      value={row.kind}
                      onChange={(e) =>
                        handleKindChange(row, e.target.value as CalendarOutcomeKind)
                      }
                      className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                    >
                      {KIND_OPTIONS.map((k) => (
                        <option key={k} value={k}>
                          {CALENDAR_OUTCOME_KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {/* Operation */}
                  <label className="sm:col-span-3 space-y-0.5 block">
                    <span className="text-[10px] text-muted">Действие</span>
                    <select
                      value={row.operation}
                      onChange={(e) =>
                        updateRow(row.id, {
                          operation: e.target.value as CalendarOutcomeOperation,
                        })
                      }
                      className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                    >
                      {OP_OPTIONS.map((op) => (
                        <option key={op} value={op}>
                          {CALENDAR_OUTCOME_OP_LABELS[op]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="sm:col-span-1 flex items-end justify-end">
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      className="p-1.5 rounded text-muted hover:text-danger"
                      aria-label="Удалить изменение"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  {/* Key (with world dropdown when applicable) */}
                  <label className="sm:col-span-5 space-y-0.5 block">
                    <span className="text-[10px] text-muted">
                      {row.kind === 'stat'
                        ? 'Характеристика (из схемы мира)'
                        : row.kind === 'ability'
                          ? 'Способность (из каталога)'
                          : row.kind === 'reputation'
                            ? 'Фракция'
                            : 'Ключ / поле'}
                    </span>
                    {row.kind === 'stat' && stats.length > 0 ? (
                      <select
                        value={row.key}
                        onChange={(e) => updateRow(row.id, { key: e.target.value })}
                        className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                      >
                        {!stats.some((s) => s.key === row.key) && row.key && (
                          <option value={row.key}>{row.key}</option>
                        )}
                        {stats.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.name} ({s.key})
                          </option>
                        ))}
                      </select>
                    ) : row.kind === 'ability' && abilities.length > 0 ? (
                      <select
                        value={row.key}
                        onChange={(e) => {
                          const found = abilities.find((a) => a.id === e.target.value);
                          updateRow(row.id, {
                            key: e.target.value,
                            value: found?.name ?? row.value,
                          });
                        }}
                        className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                      >
                        <option value="">— своя / выберите —</option>
                        {abilities.map((ab) => (
                          <option key={ab.id} value={ab.id}>
                            {ab.name}
                          </option>
                        ))}
                      </select>
                    ) : row.kind === 'reputation' && factions.length > 0 ? (
                      <select
                        value={row.key}
                        onChange={(e) => updateRow(row.id, { key: e.target.value })}
                        className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                      >
                        {!factions.some((f) => f.id === row.key) && row.key && (
                          <option value={row.key}>{row.key}</option>
                        )}
                        {factions.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={row.key}
                        onChange={(e) => updateRow(row.id, { key: e.target.value })}
                        placeholder={
                          row.kind === 'title'
                            ? 'title'
                            : row.kind === 'item'
                              ? 'id или категория'
                              : row.kind === 'effect'
                                ? 'buff / debuff'
                                : 'название поля'
                        }
                        className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                      />
                    )}
                  </label>

                  {/* Value */}
                  <label className="sm:col-span-4 space-y-0.5 block">
                    <span className="text-[10px] text-muted">
                      {numericKind ? 'Значение (число)' : 'Значение (текст или JSON)'}
                    </span>
                    {numericKind ? (
                      <input
                        type="number"
                        value={typeof row.value === 'number' ? row.value : Number(row.value) || 0}
                        onChange={(e) =>
                          updateRow(row.id, { value: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary font-mono-data text-[11px]"
                      />
                    ) : (
                      <input
                        type="text"
                        value={valueText}
                        onChange={(e) => {
                          const rawVal = e.target.value;
                          if (rawVal.trim().startsWith('{')) {
                            try {
                              const parsed: unknown = JSON.parse(rawVal);
                              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                                updateRow(row.id, { value: parsed as Record<string, unknown> });
                                return;
                              }
                            } catch {
                              // Keep raw string while user is typing JSON
                            }
                          }
                          updateRow(row.id, { value: rawVal });
                        }}
                        placeholder={
                          row.kind === 'title'
                            ? 'Ученик меча'
                            : row.kind === 'item'
                              ? 'Клинок рассвета (или JSON)'
                              : row.kind === 'effect'
                                ? 'Благословение ветра'
                                : 'Значение'
                        }
                        className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                      />
                    )}
                  </label>

                  {/* Condition label */}
                  <label className="sm:col-span-3 space-y-0.5 block">
                    <span className="text-[10px] text-muted">Условие исхода</span>
                    <input
                      type="text"
                      value={row.conditionLabel ?? ''}
                      onChange={(e) => updateRow(row.id, { conditionLabel: e.target.value })}
                      placeholder="победа / провал…"
                      className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                    />
                  </label>
                </div>

                {row.applied && (
                  <div className="flex items-center justify-between gap-2 pt-1 text-[10px]">
                    <span className="inline-flex items-center gap-1 text-ok">
                      <CheckCircle2 className="w-3 h-3" />
                      Выдано{row.appliedAtDate ? ` · ${row.appliedAtDate}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateRow(row.id, {
                          applied: false,
                          appliedAtDate: undefined,
                          appliedTurn: undefined,
                        })
                      }
                      className="inline-flex items-center gap-1 text-muted hover:text-primary"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Сбросить отметку
                    </button>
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

interface CalendarOutcomeBadgesProps {
  outcomes: CalendarOutcome[];
  world: WorldSchema | undefined;
  campaignCharacters?: CharacterProfile[];
  campaignFactions?: { id: string; name: string }[];
  onManualApply?: () => void;
  manualApplyLabel?: string;
}

export function CalendarOutcomeBadges({
  outcomes,
  world,
  campaignCharacters,
  campaignFactions,
  onManualApply,
  manualApplyLabel = 'Применить вручную',
}: CalendarOutcomeBadgesProps) {
  const labels = useMemo(
    () => buildOutcomeLabels(world, campaignCharacters, campaignFactions),
    [world, campaignCharacters, campaignFactions],
  );

  if (outcomes.length === 0) return null;

  const hasPending = outcomes.some((o) => !o.applied);
  const allApplied = outcomes.every((o) => o.applied);

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      {outcomes.map((out) => (
        <span
          key={out.id}
          title={`${formatCalendarOutcomeTarget(out.target, labels.npcLabels)}${out.conditionLabel ? ` · при: ${out.conditionLabel}` : ''}`}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono-data ${
            out.applied
              ? 'border-hairline bg-canvas text-ok'
              : 'border-hairline bg-elevated text-primary'
          }`}
        >
          {out.applied && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
          {formatCalendarOutcomeBadge(out, labels)}
          {out.conditionLabel && (
            <span className="text-muted font-sans">({out.conditionLabel})</span>
          )}
        </span>
      ))}
      {allApplied ? (
        <span className="px-2 py-0.5 rounded bg-canvas border border-hairline text-ok text-[10px] font-medium">
          Выдано
        </span>
      ) : (
        hasPending &&
        onManualApply && (
          <button
            type="button"
            onClick={onManualApply}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--accent)] bg-accent-soft text-accent text-[10px] font-medium hover:opacity-90"
          >
            <Award className="w-2.5 h-2.5" />
            {manualApplyLabel}
          </button>
        )
      )}
    </div>
  );
}

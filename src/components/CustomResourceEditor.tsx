import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import type {
  ApiSettings,
  GmBalanceReview,
  ResourceRecoveryRule,
  ResourceState,
  WorldSchema,
} from '../types/index.ts';
import {
  RESOURCE_COLOR_OPTIONS,
  RESOURCE_ICON_OPTIONS,
  RESOURCE_RECOVERY_LABELS,
  getResourceColorMeta,
  reviewCustomEntityWithGm,
} from '../services/customItemReview.ts';
import type { CustomParamContext } from '../services/worldParamReview.ts';
import { GmReviewBadge, GmReviewControl, ResourceGlyph } from './shared/CustomEntityHelpers.tsx';

interface CustomResourceEditorProps {
  resources: ResourceState[];
  world?: WorldSchema;
  apiSettings?: ApiSettings;
  reviewContext?: CustomParamContext;
  heading?: string;
  onChange: (next: ResourceState[]) => void;
}

interface EditingResourceState {
  originalKey?: string;
  name: string;
  value: number;
  max: number;
  min: number;
  unit: string;
  color: string;
  icon: string;
  recoveryRule: ResourceRecoveryRule;
  isCustom: boolean;
  gmReview?: GmBalanceReview;
}

function emptyResource(): EditingResourceState {
  return {
    name: '',
    value: 10,
    max: 10,
    min: 0,
    unit: '',
    color: 'accent',
    icon: 'zap',
    recoveryRule: 'manual',
    isCustom: true,
  };
}

function toEditingState(res: ResourceState): EditingResourceState {
  return {
    originalKey: res.key,
    name: res.name,
    value: res.value,
    max: res.max,
    min: res.min,
    unit: res.unit,
    color: res.color ?? 'accent',
    icon: res.icon ?? 'none',
    recoveryRule: res.recoveryRule ?? 'manual',
    isCustom: Boolean(res.isCustom),
    gmReview: res.gmReview,
  };
}

export function CustomResourceEditor({
  resources,
  world,
  apiSettings,
  reviewContext,
  heading = 'Ресурсы и счётчики',
  onChange,
}: CustomResourceEditorProps) {
  const [editor, setEditor] = useState<EditingResourceState | null>(null);
  const [reviewing, setReviewing] = useState(false);

  const handleSave = () => {
    if (!editor || !editor.name.trim()) return;
    const min = Math.round(editor.min) || 0;
    const max = Math.max(min, Math.round(editor.max) || min + 1);
    const value = Math.min(Math.max(Math.round(editor.value) || 0, min), max);
    const key =
      editor.originalKey ??
      `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    const saved: ResourceState = {
      key,
      name: editor.name.trim(),
      value,
      min,
      max,
      unit: editor.unit.trim(),
      color: editor.color || undefined,
      icon: editor.icon && editor.icon !== 'none' ? editor.icon : undefined,
      recoveryRule: editor.recoveryRule,
      isCustom: editor.isCustom,
      gmReview: editor.gmReview,
    };

    if (editor.originalKey) {
      onChange(resources.map((r) => (r.key === editor.originalKey ? saved : r)));
    } else {
      onChange([...resources, saved]);
    }
    setEditor(null);
  };

  const handleReviewResource = async () => {
    if (!editor || !editor.name.trim()) return;
    setReviewing(true);
    try {
      const review = await reviewCustomEntityWithGm(
        'resource',
        world,
        {
          name: editor.name,
          description: `Счётчик ресурса (${RESOURCE_RECOVERY_LABELS[editor.recoveryRule]}).`,
          cost: `${editor.value}/${editor.max} ${editor.unit}`.trim(),
          extra: `Восстановление: ${RESOURCE_RECOVERY_LABELS[editor.recoveryRule]}. Мин: ${editor.min}, макс: ${editor.max}.`,
        },
        reviewContext,
        apiSettings,
      );
      setEditor((prev) => (prev ? { ...prev, gmReview: review } : null));
    } finally {
      setReviewing(false);
    }
  };

  const handleAcceptSuggestion = () => {
    if (!editor?.gmReview) return;
    const nextMaxMatch = editor.gmReview.suggestedCost?.match(/(\d+)\s*$/);
    const nextMax = nextMaxMatch ? Math.max(editor.min, Number(nextMaxMatch[1])) : editor.max;
    setEditor({
      ...editor,
      name: editor.gmReview.suggestedName || editor.name,
      max: nextMax,
      value: Math.min(editor.value, nextMax),
      gmReview: {
        status: 'approved',
        reason: 'Правка Ведущего принята.',
        appliedAdjustment: true,
      },
    });
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">{heading}</h3>
        <button
          type="button"
          onClick={() => setEditor(emptyResource())}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Добавить ресурс
        </button>
      </div>

      {resources.length === 0 ? (
        <p className="text-muted py-2">
          Ресурсов нет. Добавьте ману, выносливость, патроны, дух или волю.
        </p>
      ) : (
        <div className="space-y-2">
          {resources.map((res) => {
            const colorMeta = getResourceColorMeta(res.color);
            return (
              <div
                key={res.key}
                className="p-2.5 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {res.icon && res.icon !== 'none' ? (
                    <ResourceGlyph
                      iconId={res.icon}
                      className={`w-4 h-4 shrink-0 ${colorMeta.textClass}`}
                    />
                  ) : (
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${colorMeta.dotClass}`}
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-primary truncate">{res.name}</span>
                      {res.unit && <span className="text-[10px] text-muted">({res.unit})</span>}
                      <GmReviewBadge review={res.gmReview} />
                    </div>
                    <p className="text-[10px] text-muted">
                      Восстановление: {RESOURCE_RECOVERY_LABELS[res.recoveryRule ?? 'manual']}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 font-mono-data shrink-0">
                  <input
                    type="number"
                    value={res.value}
                    onChange={(e) =>
                      onChange(
                        resources.map((r) =>
                          r.key === res.key
                            ? {
                                ...r,
                                value: Math.min(
                                  Math.max(Number(e.target.value) || 0, r.min),
                                  r.max,
                                ),
                              }
                            : r,
                        ),
                      )
                    }
                    className="w-14 px-2 py-1 rounded-md bg-surface border border-hairline text-primary text-center"
                    aria-label={`Текущее значение ${res.name}`}
                  />
                  <span className="text-muted">/</span>
                  <input
                    type="number"
                    value={res.max}
                    onChange={(e) =>
                      onChange(
                        resources.map((r) => {
                          if (r.key !== res.key) return r;
                          const nextMax = Math.max(r.min, Number(e.target.value) || 1);
                          return {
                            ...r,
                            max: nextMax,
                            value: Math.min(r.value, nextMax),
                          };
                        }),
                      )
                    }
                    className="w-14 px-2 py-1 rounded-md bg-surface border border-hairline text-primary text-center"
                    aria-label={`Максимум ${res.name}`}
                  />
                  <button
                    type="button"
                    onClick={() => setEditor(toEditingState(res))}
                    className="p-1 text-muted hover:text-primary"
                    aria-label={`Редактировать ресурс ${res.name}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(resources.filter((r) => r.key !== res.key))}
                    className="p-1 text-muted hover:text-danger"
                    aria-label={`Удалить ресурс ${res.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={editor.originalKey ? 'Редактировать ресурс' : 'Новый ресурс'}
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-elevated border border-strong p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <h3 className="font-display text-xl font-semibold text-primary">
                  {editor.originalKey ? 'Редактировать ресурс' : 'Новый ресурс / счётчик'}
                </h3>
                <p className="text-[11px] text-secondary">
                  Сразу появится в полосе счётчиков, приёмах и пактах.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="p-1 rounded-md text-muted hover:text-primary"
                aria-label="Закрыть"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="sm:col-span-2 space-y-1 block">
                  <span className="text-muted">Название</span>
                  <input
                    type="text"
                    value={editor.name}
                    onChange={(e) =>
                      setEditor({ ...editor, name: e.target.value, gmReview: undefined })
                    }
                    placeholder="Мана, выносливость, патроны…"
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Ед. изм.</span>
                  <input
                    type="text"
                    value={editor.unit}
                    onChange={(e) => setEditor({ ...editor, unit: e.target.value })}
                    placeholder="ед., шт."
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="space-y-1 block">
                  <span className="text-muted">Текущее</span>
                  <input
                    type="number"
                    value={editor.value}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        value: Number(e.target.value) || 0,
                        gmReview: undefined,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Максимум</span>
                  <input
                    type="number"
                    value={editor.max}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        max: Number(e.target.value) || 1,
                        gmReview: undefined,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Минимум</span>
                  <input
                    type="number"
                    value={editor.min}
                    onChange={(e) =>
                      setEditor({ ...editor, min: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-muted">Правило восстановления</span>
                <select
                  value={editor.recoveryRule}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      recoveryRule: e.target.value as ResourceRecoveryRule,
                      gmReview: undefined,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                >
                  {(Object.keys(RESOURCE_RECOVERY_LABELS) as ResourceRecoveryRule[]).map((key) => (
                    <option key={key} value={key}>
                      {RESOURCE_RECOVERY_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="text-muted block">Цвет</span>
                  <div className="flex flex-wrap gap-1.5">
                    {RESOURCE_COLOR_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEditor({ ...editor, color: opt.id })}
                        title={opt.label}
                        className={`p-1.5 rounded-lg border transition-colors ${
                          editor.color === opt.id
                            ? 'border-[var(--accent)] bg-accent-soft'
                            : 'border-hairline bg-surface'
                        }`}
                      >
                        <span className={`block w-3.5 h-3.5 rounded-full ${opt.dotClass}`} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-muted block">Иконка</span>
                  <select
                    value={editor.icon}
                    onChange={(e) => setEditor({ ...editor, icon: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                  >
                    {RESOURCE_ICON_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <GmReviewControl
                review={editor.gmReview}
                reviewing={reviewing}
                disabled={!editor.name.trim()}
                onReview={() => void handleReviewResource()}
                onAcceptSuggestion={handleAcceptSuggestion}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="px-4 py-2 rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!editor.name.trim()}
                onClick={handleSave}
                className="px-4 py-2 rounded-lg bg-accent font-medium disabled:opacity-50"
              >
                {editor.originalKey ? 'Сохранить' : 'Добавить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

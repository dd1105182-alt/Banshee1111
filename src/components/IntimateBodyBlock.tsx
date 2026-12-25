import { useState } from 'react';
import { Lock, Plus, Trash2, Unlock } from 'lucide-react';
import type { BodyMeasurements, BodyMeasurementZone } from '../types/index.ts';
import {
  DEFAULT_BODY_MEASUREMENT_ZONES,
  createDefaultBodyMeasurementZones,
} from '../data/fetishCatalog.ts';

export interface IntimateBodyValue {
  isVirgin?: boolean;
  partnersCount?: number;
  sexualHistoryNote?: string;
  sexualHistorySecret?: boolean;
  bodyMeasurements?: BodyMeasurements;
}

interface IntimateBodyBlockProps {
  value: IntimateBodyValue;
  gender?: string;
  onChange: (patch: Partial<IntimateBodyValue>) => void;
  title?: string;
  locks?: Record<string, boolean>;
  onToggleLock?: (key: string) => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function FieldLockBtn({
  locked,
  label,
  onToggle,
}: {
  locked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={locked ? `Замок включён (${label})` : `Заблокировать от перезаписи ИИ (${label})`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border transition-colors shrink-0 ${
        locked
          ? 'border-[var(--accent)] bg-accent/15 text-accent font-medium'
          : 'border-hairline bg-surface text-muted hover:text-primary'
      }`}
    >
      {locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
      {locked ? 'Замок' : 'Открыто'}
    </button>
  );
}

export function IntimateBodyBlock({
  value,
  gender,
  onChange,
  title = 'Половая жизнь и параметры тела',
  locks,
  onToggleLock,
}: IntimateBodyBlockProps) {
  const [newZoneLabel, setNewZoneLabel] = useState('');
  const [newZoneValue, setNewZoneValue] = useState('');

  const bm: BodyMeasurements = value.bodyMeasurements ?? {};
  const zones: BodyMeasurementZone[] = bm.zones ?? [];
  const lowerGender = (gender ?? '').toLowerCase();
  const isMaleHint = /^(м|муж|male|m\b|пар|юнош|мужчин)/.test(lowerGender);
  const intimatePlaceholder = isMaleHint
    ? 'Длина / обхват / особенность (напр., 17 см / 13 см)'
    : 'Размер, форма, особенности (или длина/обхват)';

  const patchBm = (partial: Partial<BodyMeasurements>) => {
    onChange({ bodyMeasurements: { ...bm, ...partial } });
  };

  const handleAddZone = () => {
    const label = newZoneLabel.trim();
    if (!label) return;
    if (zones.some((z) => z.label.toLowerCase() === label.toLowerCase())) return;
    patchBm({
      zones: [
        ...zones,
        {
          id: makeId('bmz'),
          label,
          value: newZoneValue.trim(),
          isCustom: true,
        },
      ],
    });
    setNewZoneLabel('');
    setNewZoneValue('');
  };

  const virginSelectVal =
    value.isVirgin === true ? 'yes' : value.isVirgin === false ? 'no' : 'unset';

  return (
    <div className="p-3.5 rounded-xl bg-surface border border-hairline space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-primary">{title}</p>
        {(value.sexualHistorySecret || bm.isSecret || zones.some((z) => z.isSecret)) && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-hairline text-[10px] text-muted">
            <Lock className="w-2.5 h-2.5" />
            Часть данных скрыта от других
          </span>
        )}
      </div>

      {/* Sexual history */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Девственность</span>
              {onToggleLock && (
                <FieldLockBtn
                  locked={Boolean(locks?.isVirgin)}
                  label="isVirgin"
                  onToggle={() => onToggleLock('isVirgin')}
                />
              )}
            </div>
            <select
              value={virginSelectVal}
              onChange={(e) => {
                const v = e.target.value;
                onChange({
                  isVirgin: v === 'yes' ? true : v === 'no' ? false : undefined,
                });
              }}
              aria-label="Девственность"
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            >
              <option value="unset">Не указано</option>
              <option value="yes">Да (девственник / девственница)</option>
              <option value="no">Нет</option>
            </select>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Число партнёров</span>
              {onToggleLock && (
                <FieldLockBtn
                  locked={Boolean(locks?.partnersCount)}
                  label="partnersCount"
                  onToggle={() => onToggleLock('partnersCount')}
                />
              )}
            </div>
            <input
              type="number"
              min={0}
              max={9999}
              value={typeof value.partnersCount === 'number' ? value.partnersCount : ''}
              onChange={(e) => {
                const raw = e.target.value;
                onChange({
                  partnersCount: raw === '' ? undefined : Math.max(0, Math.round(Number(raw) || 0)),
                });
              }}
              placeholder="Не указано (0, 1, 2…)"
              aria-label="Число партнёров"
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted">Заметка об опыте</span>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 text-[11px] text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(value.sexualHistorySecret)}
                  onChange={(e) => onChange({ sexualHistorySecret: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Скрыто (isSecret)
              </label>
              {onToggleLock && (
                <FieldLockBtn
                  locked={Boolean(locks?.sexualHistoryNote)}
                  label="sexualHistoryNote"
                  onToggle={() => onToggleLock('sexualHistoryNote')}
                />
              )}
            </div>
          </div>
          <textarea
            rows={2}
            value={value.sexualHistoryNote ?? ''}
            onChange={(e) => onChange({ sexualHistoryNote: e.target.value })}
            placeholder="Краткая заметка об опыте, первой связи или отношении к теме…"
            className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </div>
      </div>

      {/* Body measurements */}
      <div className="pt-2.5 border-t border-hairline space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-primary">Параметры и размеры тела</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1 text-[11px] text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(bm.isSecret)}
                onChange={(e) => patchBm({ isSecret: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              Скрыто (isSecret)
            </label>
            {onToggleLock && (
              <FieldLockBtn
                locked={Boolean(locks?.bodyMeasurements)}
                label="bodyMeasurements"
                onToggle={() => onToggleLock('bodyMeasurements')}
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1 block">
            <span className="text-muted">Грудь</span>
            <input
              type="text"
              value={bm.chest ?? ''}
              onChange={(e) => patchBm({ chest: e.target.value })}
              placeholder="Напр., 92 см / 3 размер / широкая"
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-muted">Ягодицы / бёдра</span>
            <input
              type="text"
              value={bm.glutesHips ?? ''}
              onChange={(e) => patchBm({ glutesHips: e.target.value })}
              placeholder="Напр., 96 см / подтянутые"
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1 block sm:col-span-2">
            <span className="text-muted">Интимные зоны (с учётом пола/анатомии)</span>
            <input
              type="text"
              value={bm.intimate ?? ''}
              onChange={(e) => patchBm({ intimate: e.target.value })}
              placeholder={intimatePlaceholder}
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1 block sm:col-span-2">
            <span className="text-muted">Дополнительная заметка к параметрам</span>
            <input
              type="text"
              value={bm.intimateNote ?? ''}
              onChange={(e) => patchBm({ intimateNote: e.target.value })}
              placeholder="Особенности строения, шрамы, татуировки…"
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
        </div>

        {/* Custom & preset body zones */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted">Отдельные зоны (шея, губы, талия, руки, ноги и свои)</span>
            {zones.length === 0 && (
              <button
                type="button"
                onClick={() => patchBm({ zones: createDefaultBodyMeasurementZones() })}
                className="px-2 py-0.5 rounded border border-hairline bg-elevated hover:bg-theme-hover text-[11px] text-primary"
              >
                Добавить базовые зоны
              </button>
            )}
          </div>

          {zones.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {zones.map((z) => {
                const preset = DEFAULT_BODY_MEASUREMENT_ZONES.find((p) => p.id === z.id);
                return (
                  <div
                    key={z.id}
                    className="p-2 rounded-lg bg-elevated border border-hairline space-y-1"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-primary font-medium truncate">
                        {z.label}
                        {z.isCustom ? ' · своя' : ''}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            patchBm({
                              zones: zones.map((item) =>
                                item.id === z.id ? { ...item, isSecret: !item.isSecret } : item,
                              ),
                            })
                          }
                          title={z.isSecret ? 'Сделать открытой' : 'Скрыть зону'}
                          className={`p-0.5 rounded ${z.isSecret ? 'text-accent' : 'text-muted hover:text-primary'}`}
                        >
                          <Lock className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            patchBm({ zones: zones.filter((item) => item.id !== z.id) })
                          }
                          aria-label={`Удалить зону ${z.label}`}
                          className="text-muted hover:text-danger p-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={z.value}
                      onChange={(e) =>
                        patchBm({
                          zones: zones.map((item) =>
                            item.id === z.id ? { ...item, value: e.target.value } : item,
                          ),
                        })
                      }
                      placeholder={preset?.placeholder ?? 'Размер или описание…'}
                      className="w-full px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
            <input
              type="text"
              value={newZoneLabel}
              onChange={(e) => setNewZoneLabel(e.target.value)}
              placeholder="Своя зона (ключицы, плечи…)"
              className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
            <input
              type="text"
              value={newZoneValue}
              onChange={(e) => setNewZoneValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddZone();
                }
              }}
              placeholder="Размер / заметка"
              className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
            <button
              type="button"
              onClick={handleAddZone}
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Зона
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

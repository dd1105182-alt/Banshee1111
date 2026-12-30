import { useState } from 'react';
import { CalendarDays, Lock, Plus, RotateCcw, Trash2, Unlock } from 'lucide-react';
import type {
  CalendarState,
  CharacterChronologyEntry,
  CharacterProfile,
  WorldSchema,
} from '../types/index.ts';
import {
  EVOLUTION_SOURCE_RU_LABELS,
  computeCharacterCurrentAge,
  isNpcEvolutionLocked,
} from '../services/npcEvolution.ts';

interface CharacterLifePanelProps {
  character: CharacterProfile;
  defaultDateLabel: string;
  calendar?: CalendarState;
  world?: WorldSchema;
  onChange: (next: CharacterProfile) => void;
  onRevertEntry?: (entryId: string) => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function CharacterLifePanel({
  character,
  defaultDateLabel,
  calendar,
  world,
  onChange,
  onRevertEntry,
}: CharacterLifePanelProps) {
  const [dateLabel, setDateLabel] = useState(defaultDateLabel);
  const [note, setNote] = useState('');

  const chronology = character.chronology ?? [];
  const currentAge = calendar
    ? computeCharacterCurrentAge(character, calendar, world)
    : character.age;
  const evolutionLocked = isNpcEvolutionLocked(character);

  const handleToggleEvolutionLock = () => {
    const nextLocked = !evolutionLocked;
    onChange({
      ...character,
      manualOverrides: {
        ...(character.manualOverrides ?? {}),
        lockEvolution: nextLocked,
      },
    });
  };

  const handleAdd = () => {
    const cleanNote = note.trim();
    if (!cleanNote) return;
    const entry: CharacterChronologyEntry = {
      id: makeId('chr'),
      dateLabel: dateLabel.trim() || defaultDateLabel,
      note: cleanNote,
    };
    onChange({
      ...character,
      chronology: [entry, ...chronology],
    });
    setNote('');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Dynamic Age & Evolution Lock */}
      <div className="p-3 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-primary">
              Возраст:{' '}
              <span className="font-mono-data text-accent">
                {currentAge !== undefined ? `${currentAge} лет` : 'не задан'}
              </span>
            </span>
            {typeof character.birthYear === 'number' && (
              <span className="text-[11px] text-muted font-mono-data">
                (р. {character.birthYear} г.)
              </span>
            )}
            {character.birthYear === undefined && typeof character.ageAtStart === 'number' && (
              <span className="text-[11px] text-muted">
                (на старте: {character.ageAtStart})
              </span>
            )}
          </div>
          <p className="text-[11px] text-muted">
            Авто-эволюция пересчитывает возраст и канонные вехи при смене года/таймскипе.
            {character.manualOverrides?.lockRelations && ' · lockRelations активен.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleEvolutionLock}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] transition-colors ${
            evolutionLocked
              ? 'border-[var(--accent)] bg-accent-soft text-accent'
              : 'border-hairline bg-surface text-secondary hover:text-primary'
          }`}
        >
          {evolutionLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          {evolutionLocked ? 'Авто-эволюция на паузе' : 'Авто-эволюция включена'}
        </button>
      </div>

      {/* Chronology */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-accent" />
          <h3 className="text-sm font-semibold text-primary">
            Хронология персонажа ({chronology.length})
          </h3>
        </div>
        {chronology.length === 0 ? (
          <p className="text-muted">Записей хронологии пока нет.</p>
        ) : (
          <div className="space-y-2">
            {chronology.map((entry) => {
              const sourceLabel = entry.evolutionSource
                ? `${EVOLUTION_SOURCE_RU_LABELS[entry.evolutionSource]} (${entry.evolutionSource})`
                : entry.source;
              const canRevert =
                Boolean(onRevertEntry) && Boolean(entry.revertSnapshot) && !entry.reverted;

              return (
                <div
                  key={entry.id}
                  className={`p-3 rounded-lg bg-elevated border border-hairline flex items-start justify-between gap-3 ${
                    entry.reverted ? 'opacity-55' : ''
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <p className="font-mono-data text-[11px] text-accent">{entry.dateLabel}</p>
                      {sourceLabel && (
                        <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-[10px] text-muted font-mono-data">
                          {sourceLabel}
                        </span>
                      )}
                      {entry.reverted && (
                        <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-[10px] text-warning">
                          Откачено
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-secondary leading-relaxed ${
                        entry.reverted ? 'line-through' : ''
                      }`}
                    >
                      {entry.note}
                    </p>
                    {entry.reason && (
                      <p className="text-[10px] text-muted">Причина: {entry.reason}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {canRevert && (
                      <button
                        type="button"
                        onClick={() => onRevertEntry?.(entry.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface border border-hairline text-[10px] text-secondary hover:text-primary"
                        title="Откатить это авто-изменение по снимку"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Откатить
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...character,
                          chronology: chronology.filter((c) => c.id !== entry.id),
                        })
                      }
                      className="text-muted hover:text-danger shrink-0 p-1"
                      aria-label="Удалить запись хронологии"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={dateLabel}
            onChange={(e) => setDateLabel(e.target.value)}
            placeholder="Дата / арка"
            className="sm:col-span-4 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
          />
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder="Ключевое событие из жизни персонажа…"
            className="sm:col-span-6 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <button
            type="button"
            onClick={handleAdd}
            disabled={!note.trim()}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-accent font-medium disabled:opacity-45"
          >
            <Plus className="w-3.5 h-3.5" />
            Добавить
          </button>
        </div>
      </div>

      {/* Freeform Notes */}
      <div className="space-y-2 pt-3 border-t border-hairline">
        <label className="text-sm font-semibold text-primary block" htmlFor={`notes_${character.id}`}>
          Личные заметки и статус
        </label>
        <textarea
          id={`notes_${character.id}`}
          rows={4}
          value={character.notes ?? ''}
          onChange={(e) => onChange({ ...character, notes: e.target.value })}
          placeholder="Секреты, привычки, обещания, детали сюжета…"
          className="w-full px-3.5 py-2.5 rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
        />
      </div>
    </div>
  );
}

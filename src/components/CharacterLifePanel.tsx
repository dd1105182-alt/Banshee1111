import { useState } from 'react';
import { CalendarDays, Plus, Trash2 } from 'lucide-react';
import type { CharacterChronologyEntry, CharacterProfile } from '../types/index.ts';

interface CharacterLifePanelProps {
  character: CharacterProfile;
  defaultDateLabel: string;
  onChange: (next: CharacterProfile) => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function CharacterLifePanel({
  character,
  defaultDateLabel,
  onChange,
}: CharacterLifePanelProps) {
  const [dateLabel, setDateLabel] = useState(defaultDateLabel);
  const [note, setNote] = useState('');

  const chronology = character.chronology ?? [];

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
            {chronology.map((entry) => (
              <div
                key={entry.id}
                className="p-3 rounded-lg bg-elevated border border-hairline flex items-start justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="font-mono-data text-[11px] text-accent">{entry.dateLabel}</p>
                  <p className="text-secondary leading-relaxed">{entry.note}</p>
                </div>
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
            ))}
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

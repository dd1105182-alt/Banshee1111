import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { CalendarOutcome, Campaign, WorldCalendarEvent, WorldSchema } from '../types/index.ts';
import { applyCalendarEventOutcomes } from '../services/calendarOutcomes.ts';
import { CalendarOutcomeBadges, CalendarOutcomesEditor } from './CalendarOutcomesEditor.tsx';

interface WorldCalendarPanelProps {
  campaign: Campaign;
  world: WorldSchema | undefined;
  onUpdateCampaign: (next: Campaign) => void;
  onNotice?: (msg: string) => void;
}

const RECURRENCE_LABELS: Record<NonNullable<WorldCalendarEvent['recurrence']>, string> = {
  once: 'Разовый',
  none: 'Разовое',
  daily: 'Каждый день',
  weekly: 'Раз в неделю',
  monthly: 'Каждый месяц',
  yearly: 'Каждый год',
  custom: 'Свой период',
};

function matchesDay(
  ev: WorldCalendarEvent,
  day: number,
  monthIndex: number,
  year: number,
): boolean {
  const rec = ev.recurrence ?? 'none';
  if (rec === 'daily') return true;
  if (rec === 'weekly') return (day - ev.day) % 7 === 0 && day >= ev.day;
  if (rec === 'monthly') return ev.day === day;
  if (rec === 'yearly') return ev.day === day && ev.monthIndex === monthIndex;
  return ev.day === day && ev.monthIndex === monthIndex && ev.year === year;
}

export function WorldCalendarPanel({
  campaign,
  world,
  onUpdateCampaign,
  onNotice,
}: WorldCalendarPanelProps) {
  const [boardTab, setBoardTab] = useState<'board' | 'archive'>('board');
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [day, setDay] = useState(campaign.calendar.day);
  const [monthIndex, setMonthIndex] = useState(campaign.calendar.monthIndex);
  const [year, setYear] = useState(campaign.calendar.year);
  const [hour, setHour] = useState(campaign.calendar.hour);
  const [minute, setMinute] = useState(0);
  const [recurrence, setRecurrence] = useState<NonNullable<WorldCalendarEvent['recurrence']>>('none');
  const [checkCondition, setCheckCondition] = useState('');
  const [heroParticipates, setHeroParticipates] = useState(false);
  const [outcomes, setOutcomes] = useState<CalendarOutcome[]>([]);

  const calendarEvents = campaign.calendarEvents ?? [];
  const activeEvents = calendarEvents.filter((e) => e.status !== 'archived');
  const archivedEvents = calendarEvents.filter((e) => e.status === 'archived');
  const monthNames = world?.months ?? ['Месяц'];
  const currentMonth = monthNames[campaign.calendar.monthIndex % monthNames.length] ?? 'Месяц';
  const daysInMonth = 30;

  const handleCreateEvent = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const nextEvent: WorldCalendarEvent = {
      id: `cev_${Date.now()}`,
      title: cleanTitle,
      description: description.trim() || 'Запланированное событие мира.',
      day: Math.min(Math.max(Math.round(day) || 1, 1), 31),
      monthIndex: Math.max(0, monthIndex),
      year: Math.max(0, year),
      hour: Math.min(Math.max(Math.round(hour) || 0, 0), 23),
      minute: Math.min(Math.max(Math.round(minute) || 0, 0), 59),
      recurrence,
      checkCondition: checkCondition.trim() || undefined,
      heroParticipates,
      factionName: campaign.factions[0]?.name,
      status: 'scheduled',
      outcomes,
    };
    onUpdateCampaign({
      ...campaign,
      calendarEvents: [nextEvent, ...calendarEvents],
    });
    setTitle('');
    setDescription('');
    setCheckCondition('');
    setHeroParticipates(false);
    setRecurrence('none');
    setOutcomes([]);
    setModalOpen(false);
    onNotice?.(`Событие «${cleanTitle}» добавлено в календарь.`);
  };

  const handleManualApply = (ev: WorldCalendarEvent) => {
    const res = applyCalendarEventOutcomes(campaign, ev.id, {
      world,
      turnNumber: campaign.turnCount,
      sourceLabel: `Вручную · «${ev.title}»`,
      forceAll: true,
    });
    onUpdateCampaign(res.updated);
    if (res.appliedDeltas.length > 0) {
      onNotice?.(`Выдано по «${ev.title}»: ${res.appliedDeltas.join('; ')}`);
    } else if (res.skipped.length > 0) {
      onNotice?.(`Пропущено: ${res.skipped.join(' ')}`);
    } else {
      onNotice?.('Все награды этого события уже выданы.');
    }
  };

  const listToRender = boardTab === 'board' ? activeEvents : archivedEvents;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-semibold text-primary">Календарь событий · {currentMonth}</h2>
          <div className="inline-flex p-1 rounded-lg bg-surface border border-hairline text-xs">
            <button
              type="button"
              onClick={() => setBoardTab('board')}
              className={`px-3 py-1 rounded-md transition-colors ${
                boardTab === 'board' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
              }`}
            >
              На доске ({activeEvents.length})
            </button>
            <button
              type="button"
              onClick={() => setBoardTab('archive')}
              className={`px-3 py-1 rounded-md transition-colors ${
                boardTab === 'archive' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
              }`}
            >
              Архив ({archivedEvents.length})
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setDay(campaign.calendar.day);
            setMonthIndex(campaign.calendar.monthIndex);
            setYear(campaign.calendar.year);
            setHour(campaign.calendar.hour);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-accent shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Новое событие
        </button>
      </div>

      {/* Month Grid */}
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-2">
        <div className="grid grid-cols-7 gap-1 text-[10px] font-mono-data text-muted text-center">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
            const isToday = d === campaign.calendar.day;
            const dayEvents = activeEvents.filter((ev) =>
              matchesDay(ev, d, campaign.calendar.monthIndex, campaign.calendar.year),
            );
            return (
              <div
                key={d}
                className={`min-h-[52px] p-1.5 rounded-lg border text-[11px] flex flex-col gap-0.5 ${
                  isToday
                    ? 'border-[var(--accent)] bg-accent-soft'
                    : 'border-hairline bg-elevated/45'
                }`}
              >
                <span className={`font-mono-data ${isToday ? 'text-accent font-semibold' : 'text-muted'}`}>
                  {d}
                </span>
                {dayEvents.slice(0, 2).map((ev) => (
                  <span
                    key={ev.id}
                    className={`truncate text-[10px] leading-tight ${
                      ev.recurrence && ev.recurrence !== 'none' ? 'text-warn' : 'text-primary'
                    }`}
                    title={ev.title}
                  >
                    {ev.recurrence && ev.recurrence !== 'none' ? '↻ ' : ''}
                    {ev.title}
                  </span>
                ))}
                {dayEvents.length > 2 && (
                  <span className="text-[9px] text-muted">+{dayEvents.length - 2}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Events List */}
      <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-xl bg-surface">
        {listToRender.length === 0 ? (
          <p className="p-4 text-xs text-muted">
            {boardTab === 'board' ? 'На доске пока нет событий.' : 'Архив событий пуст.'}
          </p>
        ) : (
          listToRender.map((ev) => (
            <div key={ev.id} className="p-4 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-mono-data text-accent">
                  День {ev.day}, {monthNames[ev.monthIndex % monthNames.length] ?? 'Месяц'}, {ev.year} год ·{' '}
                  {String(ev.hour ?? 12).padStart(2, '0')}:{String(ev.minute ?? 0).padStart(2, '0')}
                  {ev.recurrence && ev.recurrence !== 'none' ? ` · ↻ ${RECURRENCE_LABELS[ev.recurrence]}` : ''}
                </p>
                <p className="text-sm font-medium text-primary">{ev.title}</p>
                <p className="text-xs text-secondary">{ev.description}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted pt-0.5">
                  {ev.checkCondition && <span>Проверка: {ev.checkCondition}</span>}
                  {ev.heroParticipates && <span className="text-accent">Герой участвует сам</span>}
                </div>
                <CalendarOutcomeBadges
                  outcomes={ev.outcomes ?? []}
                  world={world}
                  campaignCharacters={campaign.characters}
                  campaignFactions={campaign.factions}
                  onManualApply={() => handleManualApply(ev)}
                />
                {ev.outcomeLog && ev.outcomeLog.length > 0 && boardTab === 'archive' && (
                  <div className="mt-1.5 p-2 rounded-lg bg-elevated border border-hairline space-y-0.5 text-[10px]">
                    <p className="font-medium text-secondary">Лог начислений:</p>
                    {ev.outcomeLog.slice(0, 6).map((line, idx) => (
                      <p key={`${ev.id}_log_${idx}`} className="font-mono-data text-muted">
                        {line}
                      </p>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {boardTab === 'board' ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign({
                          ...campaign,
                          calendarEvents: calendarEvents.map((item) =>
                            item.id === ev.id
                              ? { ...item, status: item.status === 'done' ? 'scheduled' : 'done' }
                              : item,
                          ),
                        })
                      }
                      className="px-2.5 py-1 text-[11px] rounded-md border border-hairline bg-elevated text-primary"
                    >
                      {ev.status === 'done' ? 'Вернуть' : 'Отметить'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign({
                          ...campaign,
                          calendarEvents: calendarEvents.map((item) =>
                            item.id === ev.id ? { ...item, status: 'archived' } : item,
                          ),
                        })
                      }
                      className="px-2.5 py-1 text-[11px] rounded-md text-muted hover:text-danger"
                    >
                      В архив
                    </button>
                  </>
                ) : (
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
                    className="px-2.5 py-1 text-[11px] rounded-md border border-hairline bg-elevated text-accent"
                  >
                    На доску
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal: Новое событие */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Новое событие"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-elevated border border-hairline p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-2xl font-semibold text-primary">Новое событие</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-muted hover:text-primary"
                aria-label="Закрыть"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="space-y-1 block">
                <span className="text-muted">Название события</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Собрание Гильдии, прибытие каравана…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-muted">Текст / описание</span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Что должно произойти и какие будут последствия…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <label className="space-y-1 block">
                  <span className="text-muted">День</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={day}
                    onChange={(e) => setDay(Number(e.target.value) || 1)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Месяц</span>
                  <select
                    value={monthIndex}
                    onChange={(e) => setMonthIndex(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                  >
                    {monthNames.map((m, idx) => (
                      <option key={m} value={idx}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Год</span>
                  <input
                    type="number"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value) || 1)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Час</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={hour}
                    onChange={(e) => setHour(Number(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Минута</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={minute}
                    onChange={(e) => setMinute(Number(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="space-y-1 block">
                  <span className="text-muted">Повторение</span>
                  <select
                    value={recurrence}
                    onChange={(e) =>
                      setRecurrence(e.target.value as NonNullable<WorldCalendarEvent['recurrence']>)
                    }
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                  >
                    {(Object.keys(RECURRENCE_LABELS) as NonNullable<WorldCalendarEvent['recurrence']>[]).map(
                      (key) => (
                        <option key={key} value={key}>
                          {RECURRENCE_LABELS[key]}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Условия проверки</span>
                  <input
                    type="text"
                    value={checkCondition}
                    onChange={(e) => setCheckCondition(e.target.value)}
                    placeholder="Например: Внимание vs 60…"
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                  />
                </label>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={heroParticipates}
                  onChange={(e) => setHeroParticipates(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span className="text-primary">Герой участвует сам</span>
              </label>

              <CalendarOutcomesEditor
                outcomes={outcomes}
                world={world}
                campaignCharacters={campaign.characters}
                campaignFactions={campaign.factions}
                onChange={setOutcomes}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-hairline">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs rounded-lg border border-hairline bg-surface text-secondary hover:text-primary"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!title.trim()}
                onClick={handleCreateEvent}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-45"
              >
                Сохранить событие
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

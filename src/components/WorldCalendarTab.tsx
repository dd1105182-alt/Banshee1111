import { useEffect, useState } from 'react';
import {
  Archive,
  CalendarClock,
  MoreVertical,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CalendarDate,
  CalendarEvent,
  CalendarEventSource,
  CalendarOutcome,
  RecurrenceType,
  WorldSchema,
} from '../types/index.ts';
import { CalendarOutcomeBadges, CalendarOutcomesEditor } from './CalendarOutcomesEditor.tsx';
import {
  CALENDAR_RECURRENCE_LABELS,
  CALENDAR_SOURCE_LABELS,
  RECURRENCE_TYPE_LABELS,
  formatCountdown,
  formatGameDate,
  getEventDueDate,
  getWeekdayLabel,
  getWorldStartDate,
  isPlayerInvolvedEvent,
  isRecurringEvent,
  normalizeRecurrence,
  sortCalendarEventsByDate,
} from '../services/calendarEvents.ts';

interface WorldCalendarTabProps {
  world: WorldSchema;
  monthsText: string;
  onChangeMonthsText: (next: string) => void;
  onChange: (next: WorldSchema) => void;
  onNotice?: (msg: string) => void;
}

const RECURRENCE_OPTIONS: RecurrenceType[] = ['once', 'weekly', 'monthly', 'yearly', 'custom'];
const SOURCE_OPTIONS: CalendarEventSource[] = ['world', 'manual', 'ai'];

interface EventDraft {
  id?: string;
  title: string;
  reminder: string;
  adaptRule: string;
  conditions: string;
  day: number;
  monthIndex: number;
  year: number;
  hour: number;
  minute: number;
  recurrence: RecurrenceType;
  customPeriodDays: number;
  playerInvolved: boolean;
  source: CalendarEventSource;
  canonWeight: number;
  arc: string;
  spoilerArc: string;
  participantsText: string;
  factionName: string;
  status: CalendarEvent['status'];
  outcomes: CalendarOutcome[];
}

function makeDraftFromStart(start: CalendarDate, world: WorldSchema): EventDraft {
  return {
    title: '',
    reminder: '',
    adaptRule: '',
    conditions: '',
    day: start.day,
    monthIndex: start.monthIndex,
    year: start.year,
    hour: Math.min(23, start.hour + 3),
    minute: 35,
    recurrence: 'once',
    customPeriodDays: 7,
    playerInvolved: false,
    source: 'world',
    canonWeight: 0.9,
    arc: '',
    spoilerArc: '',
    participantsText: '',
    factionName: world.startingFactions?.[0]?.name ?? '',
    status: 'scheduled',
    outcomes: [],
  };
}

function makeDraftFromEvent(ev: CalendarEvent): EventDraft {
  const due = getEventDueDate(ev);
  return {
    id: ev.id,
    title: ev.title,
    reminder: ev.reminder ?? ev.description ?? '',
    adaptRule: ev.adaptRule ?? '',
    conditions: ev.conditions ?? ev.checkCondition ?? '',
    day: due.day,
    monthIndex: due.monthIndex,
    year: due.year,
    hour: due.hour,
    minute: due.minute,
    recurrence: normalizeRecurrence(ev.recurrence),
    customPeriodDays: ev.customPeriodDays ?? (ev.recurrence === 'daily' ? 1 : 7),
    playerInvolved: isPlayerInvolvedEvent(ev),
    source: ev.source ?? 'world',
    canonWeight: ev.canonWeight ?? 0.9,
    arc: ev.arc ?? '',
    spoilerArc: ev.spoilerArc ?? '',
    participantsText: (ev.participants ?? []).join(', '),
    factionName: ev.factionName ?? '',
    status: ev.status,
    outcomes: (ev.outcomes ?? []).map((o) => ({ ...o })),
  };
}

function makeEventId(): string {
  return `cev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function WorldCalendarTab({
  world,
  monthsText,
  onChangeMonthsText,
  onChange,
  onNotice,
}: WorldCalendarTabProps) {
  const [boardTab, setBoardTab] = useState<'board' | 'archive'>('board');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuEventId, setMenuEventId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<EventDraft>(() =>
    makeDraftFromStart(getWorldStartDate(world), world),
  );

  useEffect(() => {
    if (!menuEventId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuEventId(null);
    };
    const onClick = () => setMenuEventId(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', onClick);
    };
  }, [menuEventId]);

  const months = monthsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const safeMonths = months.length > 0 ? months : world.months.length > 0 ? world.months : ['Месяц 1'];
  const startDate = getWorldStartDate(world);
  const allEvents = world.calendarEvents ?? [];
  const activeEvents = sortCalendarEventsByDate(
    allEvents.filter((ev) => ev.status === 'scheduled'),
    safeMonths.length,
  );
  const archiveEvents = sortCalendarEventsByDate(
    allEvents.filter((ev) => ev.status !== 'scheduled'),
    safeMonths.length,
  );
  const visibleList = boardTab === 'board' ? activeEvents : archiveEvents;

  const setEvents = (nextEvents: CalendarEvent[]) => {
    onChange({
      ...world,
      calendarEvents: nextEvents,
    });
  };

  const openCreateModal = () => {
    setDraft(makeDraftFromStart(startDate, world));
    setModalOpen(true);
    setMenuEventId(null);
  };

  const openEditModal = (ev: CalendarEvent) => {
    setDraft(makeDraftFromEvent(ev));
    setModalOpen(true);
    setMenuEventId(null);
  };

  const handleSaveDraft = () => {
    const cleanTitle = draft.title.trim();
    if (!cleanTitle) return;
    const participants = draft.participantsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanReminder = draft.reminder.trim();
    const cleanConditions = draft.conditions.trim();
    const cleanAdapt = draft.adaptRule.trim();
    const nextEvent: CalendarEvent = {
      id: draft.id ?? makeEventId(),
      title: cleanTitle,
      description: cleanReminder || 'Запланированное событие мира.',
      reminder: cleanReminder || undefined,
      adaptRule: cleanAdapt || undefined,
      conditions: cleanConditions || undefined,
      checkCondition: cleanConditions || undefined,
      day: Math.max(1, Math.min(30, Math.round(draft.day) || 1)),
      monthIndex: Math.max(0, Math.round(draft.monthIndex) || 0),
      year: Math.round(draft.year) || 1,
      hour: Math.max(0, Math.min(23, Math.round(draft.hour) || 0)),
      minute: Math.max(0, Math.min(59, Math.round(draft.minute) || 0)),
      recurrence: draft.recurrence,
      customPeriodDays:
        draft.recurrence === 'custom'
          ? Math.max(1, Math.round(draft.customPeriodDays) || 1)
          : undefined,
      playerInvolved: draft.playerInvolved,
      heroParticipates: draft.playerInvolved,
      source: draft.source,
      canonWeight: Math.max(0, Math.min(1, Number(draft.canonWeight) || 0.9)),
      arc: draft.arc.trim() || undefined,
      spoilerArc: draft.spoilerArc.trim() || undefined,
      participants: participants.length > 0 ? participants : undefined,
      factionName: draft.factionName.trim() || undefined,
      status: draft.status,
      outcomes: draft.outcomes.map((o) => ({ ...o })),
      outcomeLog: draft.id
        ? allEvents.find((e) => e.id === draft.id)?.outcomeLog
        : undefined,
    };

    const exists = draft.id ? allEvents.some((e) => e.id === draft.id) : false;
    setEvents(
      exists
        ? allEvents.map((e) => (e.id === draft.id ? nextEvent : e))
        : [nextEvent, ...allEvents],
    );
    setModalOpen(false);
    onNotice?.(
      exists
        ? `Событие «${cleanTitle}» обновлено.`
        : `Событие «${cleanTitle}» добавлено на доску календаря.`,
    );
  };

  const handleArchiveToggle = (ev: CalendarEvent) => {
    setMenuEventId(null);
    if (ev.status === 'scheduled') {
      setEvents(
        allEvents.map((item) =>
          item.id === ev.id
            ? {
                ...item,
                status: 'archived',
                archiveReason: item.archiveReason ?? 'Снято с доски вручную.',
              }
            : item,
        ),
      );
      onNotice?.(`Событие «${ev.title}» снято в архив.`);
    } else {
      setEvents(
        allEvents.map((item) =>
          item.id === ev.id
            ? { ...item, status: 'scheduled', archiveReason: undefined }
            : item,
        ),
      );
      onNotice?.(`Событие «${ev.title}» возвращено на доску.`);
    }
  };

  const handleDeleteEvent = (ev: CalendarEvent) => {
    setMenuEventId(null);
    setEvents(allEvents.filter((item) => item.id !== ev.id));
    onNotice?.(`Событие «${ev.title}» удалено.`);
  };

  const handleManualApplyOutcomes = (ev: CalendarEvent) => {
    const outcomes = ev.outcomes ?? [];
    const pending = outcomes.filter((o) => !o.applied);
    if (pending.length === 0) return;
    const dateLabel = formatGameDate(startDate, safeMonths);
    const logLines = pending.map(
      (o) => `[${dateLabel}] (вручную в редакторе мира) ${o.key || o.kind} (${o.operation})`,
    );
    setEvents(
      allEvents.map((item) =>
        item.id === ev.id
          ? {
              ...item,
              outcomes: outcomes.map((o) =>
                o.applied ? o : { ...o, applied: true, appliedAtDate: dateLabel },
              ),
              outcomeLog: [...logLines, ...(item.outcomeLog ?? [])],
            }
          : item,
      ),
    );
    onNotice?.(
      `Награды события «${ev.title}» отмечены как выданные (${pending.length}). В активной кампании кнопка «Применить вручную» начисляет их прямо в лист персонажа.`,
    );
  };

  const draftDate: CalendarDate = {
    year: draft.year,
    monthIndex: Math.max(0, draft.monthIndex),
    day: Math.max(1, draft.day),
    hour: Math.max(0, Math.min(23, draft.hour)),
    minute: Math.max(0, Math.min(59, draft.minute)),
  };
  const draftWeekday = getWeekdayLabel(draftDate, safeMonths.length);
  const draftCountdown = formatCountdown(startDate, draftDate, safeMonths.length);

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="p-4 rounded-xl bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarClock className="w-4 h-4 text-accent shrink-0" />
            <span className="text-sm font-semibold text-primary">
              {formatGameDate(startDate, safeMonths)}
            </span>
            {world.calendarName && (
              <span className="text-[11px] text-muted">· {world.calendarName}</span>
            )}
          </div>
          <p className="text-[11px] text-secondary">
            Впереди · <span className="text-primary font-medium">{activeEvents.length}</span> на доске
            {archiveEvents.length > 0 && (
              <span className="text-muted"> · {archiveEvents.length} в архиве</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-elevated border border-hairline">
            <button
              type="button"
              onClick={() => setBoardTab('board')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                boardTab === 'board'
                  ? 'bg-accent font-medium'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              На доске ({activeEvents.length})
            </button>
            <button
              type="button"
              onClick={() => setBoardTab('archive')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                boardTab === 'archive'
                  ? 'bg-accent font-medium'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              Архив ({archiveEvents.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
            title="Настройки даты и месяцев мира"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Дата
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent font-medium hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5" />
            + событие
          </button>
        </div>
      </div>

      {/* Collapsible world date & months config */}
      {settingsOpen && (
        <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
          <p className="font-semibold text-primary">Параметры календаря мира</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-muted">Название календаря / эры</span>
              <input
                type="text"
                value={world.calendarName}
                onChange={(e) => onChange({ ...world, calendarName: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-muted">Месяцы (через запятую)</span>
              <input
                type="text"
                value={monthsText}
                onChange={(e) => onChangeMonthsText(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <label className="space-y-1 block">
              <span className="text-muted">День</span>
              <input
                type="number"
                min={1}
                max={30}
                value={world.startingDay ?? 1}
                onChange={(e) =>
                  onChange({
                    ...world,
                    startingDay: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-muted">Год / эра</span>
              <input
                type="number"
                value={world.startingYear ?? 1}
                onChange={(e) => onChange({ ...world, startingYear: Number(e.target.value) || 1 })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-muted">Час</span>
              <input
                type="number"
                min={0}
                max={23}
                value={world.startingHour ?? 12}
                onChange={(e) =>
                  onChange({
                    ...world,
                    startingHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-muted">Минута</span>
              <input
                type="number"
                min={0}
                max={59}
                value={world.startingMinute ?? 0}
                onChange={(e) =>
                  onChange({
                    ...world,
                    startingMinute: Math.max(0, Math.min(59, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
            </label>
            <label className="space-y-1 block col-span-2 sm:col-span-1">
              <span className="text-muted">Погода</span>
              <input
                type="text"
                value={world.startingWeather ?? ''}
                onChange={(e) => onChange({ ...world, startingWeather: e.target.value })}
                placeholder="Ясно"
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              />
            </label>
          </div>
        </div>
      )}

      {/* Event Cards */}
      {visibleList.length === 0 ? (
        <div className="p-8 rounded-xl bg-surface border border-hairline text-center space-y-2">
          <p className="text-secondary font-medium">
            {boardTab === 'board'
              ? 'На доске пока нет запланированных событий.'
              : 'Архив событий пуст.'}
          </p>
          {boardTab === 'board' && (
            <p className="text-[11px] text-muted">
              Добавьте ключевые встречи, дедлайны фракций или праздники через «+ событие».
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleList.map((ev) => {
            const due = getEventDueDate(ev);
            const countdown = formatCountdown(startDate, due, safeMonths.length);
            const reminderText = ev.reminder?.trim() || ev.description?.trim() || '';
            const conditionsText = (ev.conditions ?? ev.checkCondition ?? '').trim();
            const sourceKey: CalendarEventSource = ev.source ?? 'world';
            const playerInvolved = isPlayerInvolvedEvent(ev);
            const recurring = isRecurringEvent(ev);
            const menuOpen = menuEventId === ev.id;

            return (
              <div
                key={ev.id}
                className="p-4 rounded-xl bg-surface border border-hairline space-y-2.5 relative"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                      <span className="font-mono-data text-accent font-medium">
                        {formatGameDate(due, safeMonths)}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono-data ${
                          countdown.isDue && ev.status === 'scheduled'
                            ? 'border-[var(--warn)] text-warn bg-elevated'
                            : 'border-hairline text-muted bg-elevated'
                        }`}
                      >
                        {countdown.label}
                      </span>
                      {recurring && (
                        <span className="px-1.5 py-0.5 rounded border border-hairline bg-elevated text-secondary text-[10px]">
                          ↻ {CALENDAR_RECURRENCE_LABELS[ev.recurrence ?? 'once']}
                          {ev.recurrence === 'custom' && ev.customPeriodDays
                            ? ` (${ev.customPeriodDays} дн.)`
                            : ''}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-primary leading-snug">{ev.title}</h3>
                  </div>

                  {/* Action Menu */}
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuEventId((prev) => (prev === ev.id ? null : ev.id));
                      }}
                      aria-label="Действия с событием"
                      className="p-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>

                    {menuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-9 z-20 w-40 rounded-lg bg-elevated border border-hairline shadow-lg py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(ev)}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-theme-hover text-primary"
                        >
                          {ev.status === 'scheduled' ? (
                            <>
                              <Archive className="w-3.5 h-3.5 text-muted" />
                              Снять
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5 text-accent" />
                              Вернуть
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(ev)}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-theme-hover text-primary"
                        >
                          <Pencil className="w-3.5 h-3.5 text-muted" />
                          Правка
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev)}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-theme-hover text-danger"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Удалить
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {reminderText && (
                  <p className="text-xs text-secondary leading-relaxed whitespace-pre-line">
                    {reminderText}
                  </p>
                )}

                {ev.adaptRule && (
                  <div className="px-3 py-2 rounded-lg bg-elevated border border-hairline text-[11px] text-primary">
                    <span className="text-accent font-medium">Adapt: </span>
                    {ev.adaptRule}
                  </div>
                )}

                {conditionsText && (
                  <p className="text-[11px] text-muted">
                    <span className="text-secondary font-medium">Условия:</span> {conditionsText}
                  </p>
                )}

                {ev.archiveReason && ev.status !== 'scheduled' && (
                  <p className="text-[11px] text-warn">
                    Причина снятия: {ev.archiveReason}
                  </p>
                )}

                <CalendarOutcomeBadges
                  outcomes={ev.outcomes ?? []}
                  world={world}
                  onManualApply={() => handleManualApplyOutcomes(ev)}
                />

                {ev.outcomeLog && ev.outcomeLog.length > 0 && boardTab === 'archive' && (
                  <div className="p-2.5 rounded-lg bg-elevated border border-hairline space-y-1 text-[10px]">
                    <p className="font-medium text-secondary">Лог начислений:</p>
                    {ev.outcomeLog.slice(0, 8).map((line, idx) => (
                      <p key={`${ev.id}_log_${idx}`} className="font-mono-data text-muted">
                        {line}
                      </p>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="px-2 py-0.5 rounded border border-hairline bg-canvas text-muted text-[10px]">
                    {CALENDAR_SOURCE_LABELS[sourceKey]}
                  </span>
                  {playerInvolved && (
                    <span className="px-2 py-0.5 rounded bg-accent-soft text-accent text-[10px] font-medium">
                      Герой участвует сам
                    </span>
                  )}
                  {ev.arc && (
                    <span className="px-2 py-0.5 rounded border border-hairline bg-canvas text-secondary text-[10px]">
                      {ev.arc}
                    </span>
                  )}
                  {ev.spoilerArc && (
                    <span className="px-2 py-0.5 rounded border border-hairline bg-canvas text-warn text-[10px]">
                      спойлер: {ev.spoilerArc}
                    </span>
                  )}
                  {ev.canonWeight !== undefined && (
                    <span className="px-2 py-0.5 rounded border border-hairline bg-canvas text-muted text-[10px] font-mono-data">
                      канон ~{Math.round(ev.canonWeight * 100)}%
                    </span>
                  )}
                  {ev.participants && ev.participants.length > 0 && (
                    <span className="text-[10px] text-muted truncate">
                      · {ev.participants.join(', ')}
                    </span>
                  )}
                  {ev.status === 'done' && (
                    <span className="px-2 py-0.5 rounded border border-hairline bg-canvas text-ok text-[10px]">
                      сработало
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Create / Edit Event */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={draft.id ? 'Правка события' : 'Новое событие'}
        >
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-elevated border border-hairline p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-hairline">
              <div>
                <h3 className="font-display text-2xl font-semibold text-primary">
                  {draft.id ? 'Правка события' : 'Новое событие'}
                </h3>
                <p className="text-[11px] text-muted font-mono-data mt-0.5">
                  {draftWeekday}, {formatGameDate(draftDate, safeMonths, { includeWeekday: false })} ·{' '}
                  {draftCountdown.label}
                </p>
              </div>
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
                <span className="text-muted">Название события (title)</span>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="Совет капитанов, экзамен ранга, прибытие каравана…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-muted">Напоминание для рассказчика (reminder)</span>
                <textarea
                  rows={3}
                  value={draft.reminder}
                  onChange={(e) => setDraft((d) => ({ ...d, reminder: e.target.value }))}
                  placeholder="Абзац, который прочтёт рассказчик: что наступило, кого касается, какие условия и ставки…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </label>

              {/* Due date */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <label className="space-y-1 block">
                  <span className="text-muted">День</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={draft.day}
                    onChange={(e) => setDraft((d) => ({ ...d, day: Number(e.target.value) || 1 }))}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Месяц</span>
                  <select
                    value={draft.monthIndex % safeMonths.length}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, monthIndex: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                  >
                    {safeMonths.map((m, idx) => (
                      <option key={`${m}_${idx}`} value={idx}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Год / эра</span>
                  <input
                    type="number"
                    value={draft.year}
                    onChange={(e) => setDraft((d) => ({ ...d, year: Number(e.target.value) || 1 }))}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Час</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={draft.hour}
                    onChange={(e) => setDraft((d) => ({ ...d, hour: Number(e.target.value) || 0 }))}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Минута</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={draft.minute}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, minute: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
              </div>

              {/* Recurrence & Source */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="space-y-1 block">
                  <span className="text-muted">Повторение</span>
                  <select
                    value={draft.recurrence}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, recurrence: e.target.value as RecurrenceType }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary"
                  >
                    {RECURRENCE_OPTIONS.map((key) => (
                      <option key={key} value={key}>
                        {RECURRENCE_TYPE_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>

                {draft.recurrence === 'custom' && (
                  <label className="space-y-1 block">
                    <span className="text-muted">Период (дней)</span>
                    <input
                      type="number"
                      min={1}
                      value={draft.customPeriodDays}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          customPeriodDays: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                    />
                  </label>
                )}

                <label className="space-y-1 block">
                  <span className="text-muted">Источник</span>
                  <select
                    value={draft.source}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, source: e.target.value as CalendarEventSource }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary"
                  >
                    {SOURCE_OPTIONS.map((src) => (
                      <option key={src} value={src}>
                        {CALENDAR_SOURCE_LABELS[src]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-muted">Условия (conditions)</span>
                <input
                  type="text"
                  value={draft.conditions}
                  onChange={(e) => setDraft((d) => ({ ...d, conditions: e.target.value }))}
                  placeholder="Например: герой жив; локация: Академия; ход >= 5…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-muted">Правило адаптации (adaptRule)</span>
                <input
                  type="text"
                  value={draft.adaptRule}
                  onChange={(e) => setDraft((d) => ({ ...d, adaptRule: e.target.value }))}
                  placeholder="Если союзник ранен → Adapt: встречу проведёт его заместитель"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-surface border border-hairline cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.playerInvolved}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, playerInvolved: e.target.checked }))
                  }
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <span className="space-y-0.5">
                  <span className="block text-primary font-medium">Герой участвует сам</span>
                  <span className="block text-[11px] text-muted">
                    Исход не решается фоновым броском календаря: событие начинается прямо в сцене, где всё решают действия и броски игрока.
                  </span>
                </span>
              </label>

              {/* Canon fields */}
              <div className="p-3 rounded-xl bg-surface border border-hairline space-y-2.5">
                <p className="font-semibold text-primary text-[11px]">Поля канона и таймлайна</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="space-y-1 block">
                    <span className="text-muted">Вес канона (0–1)</span>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={draft.canonWeight}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          canonWeight: Math.max(0, Math.min(1, Number(e.target.value))),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-muted">Арка</span>
                    <input
                      type="text"
                      value={draft.arc}
                      onChange={(e) => setDraft((d) => ({ ...d, arc: e.target.value }))}
                      placeholder="Арка 1"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-muted">Арка-спойлер (скрыть)</span>
                    <input
                      type="text"
                      value={draft.spoilerArc}
                      onChange={(e) => setDraft((d) => ({ ...d, spoilerArc: e.target.value }))}
                      placeholder="Поздняя арка"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="space-y-1 block">
                    <span className="text-muted">Участники (через запятую)</span>
                    <input
                      type="text"
                      value={draft.participantsText}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, participantsText: e.target.value }))
                      }
                      placeholder="Имена NPC или фракций"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-muted">Статус</span>
                    <select
                      value={draft.status}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          status: e.target.value as CalendarEvent['status'],
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                    >
                      <option value="scheduled">На доске (scheduled)</option>
                      <option value="done">Сработало (done)</option>
                      <option value="archived">В архиве (archived)</option>
                    </select>
                  </label>
                </div>
              </div>

              <CalendarOutcomesEditor
                outcomes={draft.outcomes}
                world={world}
                onChange={(nextOutcomes) => setDraft((d) => ({ ...d, outcomes: nextOutcomes }))}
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
                disabled={!draft.title.trim()}
                onClick={handleSaveDraft}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-45"
              >
                {draft.id ? 'Сохранить правки' : 'Добавить событие'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

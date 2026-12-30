import type {
  CalendarDate,
  CalendarEvent,
  CalendarEventRecurrence,
  CalendarEventSource,
  Campaign,
  OffscreenEvent,
  RecurrenceType,
  WorldCalendarEvent,
  WorldSchema,
} from '../types/index.ts';
import {
  applyCalendarEventOutcomes,
  formatOutcomesForPrompt,
  sanitizeCalendarOutcomes,
} from './calendarOutcomes.ts';

export const DAYS_PER_MONTH = 30;
export const MINUTES_PER_HOUR = 60;
export const HOURS_PER_DAY = 24;
export const MINUTES_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR;

export const WEEKDAY_NAMES = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
] as const;

export const WEEKDAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;

export const RECURRENCE_TYPE_LABELS: Record<RecurrenceType, string> = {
  once: 'Разовый',
  weekly: 'Каждую неделю',
  monthly: 'Каждый месяц',
  yearly: 'Каждый год',
  custom: 'Свой период',
};

export const CALENDAR_RECURRENCE_LABELS: Record<CalendarEventRecurrence, string> = {
  once: 'Разовый',
  none: 'Разовый',
  daily: 'Каждый день',
  weekly: 'Каждую неделю',
  monthly: 'Каждый месяц',
  yearly: 'Каждый год',
  custom: 'Свой период',
};

export const CALENDAR_SOURCE_LABELS: Record<CalendarEventSource, string> = {
  world: 'из мира',
  manual: 'ручное',
  ai: 'от ИИ',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeRecurrence(rec?: string): RecurrenceType {
  if (rec === 'weekly' || rec === 'monthly' || rec === 'yearly' || rec === 'custom') {
    return rec;
  }
  if (rec === 'daily') return 'custom';
  return 'once';
}

export function isRecurringEvent(ev: Pick<CalendarEvent, 'recurrence'>): boolean {
  return ev.recurrence !== undefined && ev.recurrence !== 'once' && ev.recurrence !== 'none';
}

export function getEffectiveEventReminder(ev: CalendarEvent): string {
  const reminder = ev.reminder?.trim();
  if (reminder) return reminder;
  return ev.description?.trim() ?? '';
}

export function getEffectiveEventConditions(ev: CalendarEvent): string {
  return (ev.conditions ?? ev.checkCondition ?? '').trim();
}

export function isPlayerInvolvedEvent(ev: CalendarEvent): boolean {
  return Boolean(ev.playerInvolved ?? ev.heroParticipates);
}

export function getWorldStartDate(world: WorldSchema): CalendarDate {
  return {
    year: world.startingYear ?? 1,
    monthIndex: 0,
    day: Math.max(1, world.startingDay ?? 1),
    hour: clamp(Math.round(world.startingHour ?? 12), 0, 23),
    minute: clamp(Math.round(world.startingMinute ?? 0), 0, 59),
  };
}

export function getCampaignCurrentDate(campaign: Campaign): CalendarDate {
  return {
    year: campaign.calendar.year,
    monthIndex: Math.max(0, campaign.calendar.monthIndex),
    day: Math.max(1, campaign.calendar.day),
    hour: clamp(Math.round(campaign.calendar.hour), 0, 23),
    minute: clamp(Math.round(campaign.calendar.minute ?? 0), 0, 59),
  };
}

export function getEventDueDate(ev: CalendarEvent): CalendarDate {
  return {
    year: ev.year,
    monthIndex: Math.max(0, ev.monthIndex),
    day: Math.max(1, ev.day),
    hour: clamp(Math.round(ev.hour ?? 12), 0, 23),
    minute: clamp(Math.round(ev.minute ?? 0), 0, 59),
  };
}

export function toTotalDays(date: Pick<CalendarDate, 'year' | 'monthIndex' | 'day'>, monthsPerYear: number): number {
  const safeMonths = Math.max(1, monthsPerYear);
  return date.year * safeMonths * DAYS_PER_MONTH + date.monthIndex * DAYS_PER_MONTH + (date.day - 1);
}

export function toTotalMinutes(date: CalendarDate, monthsPerYear: number): number {
  return toTotalDays(date, monthsPerYear) * MINUTES_PER_DAY + date.hour * MINUTES_PER_HOUR + date.minute;
}

export function fromTotalMinutes(totalMinutes: number, monthsPerYear: number): CalendarDate {
  const safeMonths = Math.max(1, monthsPerYear);
  const minutesPerYear = safeMonths * DAYS_PER_MONTH * MINUTES_PER_DAY;
  const normalized = Math.max(0, Math.round(totalMinutes));
  const year = Math.floor(normalized / minutesPerYear);
  const remYear = normalized % minutesPerYear;
  const monthIndex = Math.floor(remYear / (DAYS_PER_MONTH * MINUTES_PER_DAY));
  const remMonth = remYear % (DAYS_PER_MONTH * MINUTES_PER_DAY);
  const day = Math.floor(remMonth / MINUTES_PER_DAY) + 1;
  const remDay = remMonth % MINUTES_PER_DAY;
  const hour = Math.floor(remDay / MINUTES_PER_HOUR);
  const minute = remDay % MINUTES_PER_HOUR;
  return { year, monthIndex, day, hour, minute };
}

export function computeWeekdayIndex(
  date: Pick<CalendarDate, 'year' | 'monthIndex' | 'day'>,
  monthsPerYear: number,
): number {
  const days = toTotalDays(date, monthsPerYear);
  return ((days % 7) + 7) % 7;
}

export function getWeekdayLabel(
  date: Pick<CalendarDate, 'year' | 'monthIndex' | 'day'>,
  monthsPerYear: number,
): string {
  return WEEKDAY_NAMES[computeWeekdayIndex(date, monthsPerYear)] ?? WEEKDAY_NAMES[0];
}

export function formatTimeHm(hour?: number, minute?: number): string {
  const h = String(clamp(Math.round(hour ?? 12), 0, 23)).padStart(2, '0');
  const m = String(clamp(Math.round(minute ?? 0), 0, 59)).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatGameDate(
  date: CalendarDate,
  months: string[],
  options?: { includeWeekday?: boolean },
): string {
  const safeMonths = months.length > 0 ? months : ['Месяц 1'];
  const monthName = safeMonths[date.monthIndex % safeMonths.length] ?? safeMonths[0];
  const base = `${date.day} ${monthName}, ${date.year} г. · ${formatTimeHm(date.hour, date.minute)}`;
  if (options?.includeWeekday === false) return base;
  return `${getWeekdayLabel(date, safeMonths.length)}, ${base}`;
}

export function formatCountdown(
  now: CalendarDate,
  target: CalendarDate,
  monthsPerYear: number,
): { label: string; diffMinutes: number; isDue: boolean } {
  const diff = toTotalMinutes(target, monthsPerYear) - toTotalMinutes(now, monthsPerYear);
  if (diff === 0) {
    return { label: 'сейчас', diffMinutes: 0, isDue: true };
  }
  const abs = Math.abs(diff);
  const days = Math.floor(abs / MINUTES_PER_DAY);
  const hours = Math.floor((abs % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const minutes = abs % MINUTES_PER_HOUR;

  const parts: string[] = [];
  if (days > 0) {
    const unit =
      days % 10 === 1 && days % 100 !== 11
        ? 'день'
        : days % 10 >= 2 && days % 10 <= 4 && (days % 100 < 10 || days % 100 >= 20)
          ? 'дня'
          : 'дней';
    parts.push(`${days} ${unit}`);
  }
  if (hours > 0) parts.push(`${hours} ч`);
  if (days === 0 && minutes > 0) parts.push(`${minutes} мин`);
  if (parts.length === 0) parts.push('< 1 мин');

  if (diff < 0) {
    return {
      label: `просрочено на ${parts.join(' ')}`,
      diffMinutes: diff,
      isDue: true,
    };
  }
  return {
    label: `через ${parts.join(' ')}`,
    diffMinutes: diff,
    isDue: false,
  };
}

export function sanitizeCalendarEvents(
  raw: unknown,
  fallbackDate?: Partial<CalendarDate>,
  defaultSource: CalendarEventSource = 'world',
): WorldCalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const defaultYear = fallbackDate?.year ?? 1;
  const defaultMonth = fallbackDate?.monthIndex ?? 0;
  const defaultDay = fallbackDate?.day ?? 1;

  const result: WorldCalendarEvent[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const ev = raw[i];
    if (!isRecord(ev)) continue;
    const title = typeof ev.title === 'string' && ev.title.trim() ? ev.title.trim() : '';
    if (!title) continue;

    const st = ev.status;
    const status: WorldCalendarEvent['status'] =
      st === 'done' || st === 'archived' ? st : 'scheduled';

    const rec = ev.recurrence;
    const recurrence: CalendarEventRecurrence =
      rec === 'once' ||
      rec === 'none' ||
      rec === 'daily' ||
      rec === 'weekly' ||
      rec === 'monthly' ||
      rec === 'yearly' ||
      rec === 'custom'
        ? rec
        : 'once';

    const src = ev.source;
    const source: CalendarEventSource =
      src === 'world' || src === 'manual' || src === 'ai' ? src : defaultSource;

    const description = typeof ev.description === 'string' ? ev.description : '';
    const reminder =
      typeof ev.reminder === 'string' && ev.reminder.trim()
        ? ev.reminder.trim()
        : description.trim() || undefined;
    const conditions =
      typeof ev.conditions === 'string' && ev.conditions.trim()
        ? ev.conditions.trim()
        : typeof ev.checkCondition === 'string' && ev.checkCondition.trim()
          ? ev.checkCondition.trim()
          : undefined;
    const playerInvolved =
      typeof ev.playerInvolved === 'boolean'
        ? ev.playerInvolved
        : typeof ev.heroParticipates === 'boolean'
          ? ev.heroParticipates
          : false;

    const customPeriodDays =
      typeof ev.customPeriodDays === 'number' && Number.isFinite(ev.customPeriodDays)
        ? Math.max(1, Math.round(ev.customPeriodDays))
        : recurrence === 'daily'
          ? 1
          : undefined;

    const participants = Array.isArray(ev.participants)
      ? ev.participants
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((p) => p.trim())
      : undefined;

    result.push({
      id: typeof ev.id === 'string' && ev.id.trim() ? ev.id.trim() : `cev_${i}_${makeId('e')}`,
      day: Math.max(1, Math.round(typeof ev.day === 'number' && Number.isFinite(ev.day) ? ev.day : defaultDay)),
      monthIndex: Math.max(
        0,
        Math.round(typeof ev.monthIndex === 'number' && Number.isFinite(ev.monthIndex) ? ev.monthIndex : defaultMonth),
      ),
      year: Math.round(typeof ev.year === 'number' && Number.isFinite(ev.year) ? ev.year : defaultYear),
      hour:
        typeof ev.hour === 'number' && Number.isFinite(ev.hour)
          ? clamp(Math.round(ev.hour), 0, 23)
          : fallbackDate?.hour ?? 12,
      minute:
        typeof ev.minute === 'number' && Number.isFinite(ev.minute)
          ? clamp(Math.round(ev.minute), 0, 59)
          : fallbackDate?.minute ?? 0,
      title,
      description: description || reminder || '',
      reminder,
      adaptRule: typeof ev.adaptRule === 'string' && ev.adaptRule.trim() ? ev.adaptRule.trim() : undefined,
      conditions,
      checkCondition: conditions,
      factionName: typeof ev.factionName === 'string' && ev.factionName.trim() ? ev.factionName.trim() : undefined,
      status,
      recurrence,
      customPeriodDays,
      heroParticipates: playerInvolved,
      playerInvolved,
      source,
      canonWeight:
        typeof ev.canonWeight === 'number' && Number.isFinite(ev.canonWeight)
          ? clamp(ev.canonWeight, 0, 1)
          : 0.9,
      arc: typeof ev.arc === 'string' && ev.arc.trim() ? ev.arc.trim() : undefined,
      spoilerArc: typeof ev.spoilerArc === 'string' && ev.spoilerArc.trim() ? ev.spoilerArc.trim() : undefined,
      participants: participants && participants.length > 0 ? participants : undefined,
      archiveReason:
        typeof ev.archiveReason === 'string' && ev.archiveReason.trim()
          ? ev.archiveReason.trim()
          : undefined,
      triggeredTurn:
        typeof ev.triggeredTurn === 'number' && Number.isFinite(ev.triggeredTurn)
          ? Math.max(0, Math.round(ev.triggeredTurn))
          : undefined,
      outcomes: sanitizeCalendarOutcomes(ev.outcomes),
      outcomeLog: Array.isArray(ev.outcomeLog)
        ? ev.outcomeLog.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined,
    });
  }
  return result;
}

export function sortCalendarEventsByDate(
  events: CalendarEvent[],
  monthsPerYear: number,
): CalendarEvent[] {
  return [...events].sort(
    (a, b) =>
      toTotalMinutes(getEventDueDate(a), monthsPerYear) -
      toTotalMinutes(getEventDueDate(b), monthsPerYear),
  );
}

export function computeNextOccurrence(
  ev: CalendarEvent,
  monthsPerYear: number,
): CalendarEvent | null {
  const safeMonths = Math.max(1, monthsPerYear);
  const rec = ev.recurrence ?? 'once';
  if (rec === 'once' || rec === 'none') return null;

  const base = getEventDueDate(ev);
  let nextDate: CalendarDate = base;

  if (rec === 'daily') {
    nextDate = fromTotalMinutes(toTotalMinutes(base, safeMonths) + MINUTES_PER_DAY, safeMonths);
  } else if (rec === 'weekly') {
    nextDate = fromTotalMinutes(toTotalMinutes(base, safeMonths) + 7 * MINUTES_PER_DAY, safeMonths);
  } else if (rec === 'monthly') {
    const rawMonth = base.monthIndex + 1;
    nextDate = {
      ...base,
      year: base.year + Math.floor(rawMonth / safeMonths),
      monthIndex: rawMonth % safeMonths,
    };
  } else if (rec === 'yearly') {
    nextDate = { ...base, year: base.year + 1 };
  } else if (rec === 'custom') {
    const periodDays = Math.max(1, Math.round(ev.customPeriodDays ?? 1));
    nextDate = fromTotalMinutes(
      toTotalMinutes(base, safeMonths) + periodDays * MINUTES_PER_DAY,
      safeMonths,
    );
  }

  return {
    ...ev,
    id: makeId('cev'),
    day: nextDate.day,
    monthIndex: nextDate.monthIndex,
    year: nextDate.year,
    hour: nextDate.hour,
    minute: nextDate.minute,
    status: 'scheduled',
    archiveReason: undefined,
    triggeredTurn: undefined,
    outcomes: (ev.outcomes ?? []).map((o) => ({
      ...o,
      id: makeId('out'),
      applied: false,
      appliedAtDate: undefined,
      appliedTurn: undefined,
    })),
    outcomeLog: undefined,
  };
}

/**
 * Deterministic check for simple world-state conditions before delivering a due event.
 * Descriptive/free-text conditions pass through so the Narrator evaluates narrative nuance.
 */
export function evaluateCalendarConditions(
  ev: CalendarEvent,
  campaign: Campaign,
): { passed: boolean; reason?: string } {
  const raw = getEffectiveEventConditions(ev);
  if (!raw) return { passed: true };

  const lower = raw.toLowerCase();
  const hero = campaign.characters.find((c) => c.isPlayer);

  // Check explicit day/turn thresholds: e.g. "ход >= 10" or "день >= 5"
  const turnMatch = lower.match(/(?:ход|turn)\s*(?:>=|>|не\s+ранее)\s*(\d+)/i);
  if (turnMatch) {
    const required = Number(turnMatch[1]);
    if (Number.isFinite(required) && campaign.turnCount < required) {
      return { passed: false, reason: `Не выполнено: нужен ход ≥ ${required} (сейчас ${campaign.turnCount}).` };
    }
  }

  // Check if any named participant/character is explicitly required alive ("жив")
  for (const participant of ev.participants ?? []) {
    const char = campaign.characters.find(
      (c) => c.name.toLowerCase() === participant.toLowerCase(),
    );
    if (char && !char.alive && (lower.includes('жив') || lower.includes(participant.toLowerCase()))) {
      return { passed: false, reason: `Не выполнено: участник «${char.name}» уже погиб.` };
    }
  }

  // Check explicit "герой жив"
  if (lower.includes('герой жив') && hero && !hero.alive) {
    return { passed: false, reason: 'Не выполнено: герой не в живых.' };
  }

  // Check explicit location mention: "в локации X" / "локация: X"
  const locMatch = raw.match(/(?:в\s+локации|локация\s*:)\s*([^.;,]+)/i);
  if (locMatch) {
    const requiredLoc = locMatch[1].trim().toLowerCase();
    const curLoc = campaign.locations.find((l) => l.id === campaign.currentLocationId);
    if (curLoc && requiredLoc && !curLoc.name.toLowerCase().includes(requiredLoc)) {
      return { passed: false, reason: `Не выполнено: герой сейчас в «${curLoc.name}», а не в «${locMatch[1].trim()}».` };
    }
  }

  return { passed: true };
}

export interface CalendarAdvanceResult {
  updated: Campaign;
  triggeredSceneEvents: CalendarEvent[];
  archivedEvents: CalendarEvent[];
  spawnedEvents: CalendarEvent[];
  appliedOutcomeDeltas: string[];
  notices: string[];
}

/**
 * Evaluates scheduled calendar events that became due at the campaign's current calendar timestamp.
 * - Unmet conditions -> archived with archiveReason
 * - playerInvolved -> delivered into current scene (not auto-resolved offscreen)
 * - offscreen -> resolved & logged to offscreenEvents
 * - recurring -> spawns next occurrence
 */
export function advanceCalendarEventsOnTime(
  campaign: Campaign,
  world: WorldSchema | undefined,
  turnNumber: number,
): CalendarAdvanceResult {
  const events = campaign.calendarEvents ?? [];
  if (events.length === 0) {
    return {
      updated: campaign,
      triggeredSceneEvents: [],
      archivedEvents: [],
      spawnedEvents: [],
      appliedOutcomeDeltas: [],
      notices: [],
    };
  }

  const monthsPerYear = Math.max(1, world?.months.length ?? 12);
  const nowDate = getCampaignCurrentDate(campaign);
  const nowMin = toTotalMinutes(nowDate, monthsPerYear);

  const triggeredSceneEvents: CalendarEvent[] = [];
  const archivedEvents: CalendarEvent[] = [];
  const spawnedEvents: CalendarEvent[] = [];
  const backgroundEventIdsForOutcomes: string[] = [];
  const appliedOutcomeDeltas: string[] = [];
  const notices: string[] = [];
  const addedOffscreen: OffscreenEvent[] = [];

  const nextEvents: CalendarEvent[] = events.map((ev) => {
    if (ev.status !== 'scheduled') return ev;
    const dueMin = toTotalMinutes(getEventDueDate(ev), monthsPerYear);
    if (dueMin > nowMin) return ev;

    const check = evaluateCalendarConditions(ev, campaign);
    if (!check.passed) {
      const archived: CalendarEvent = {
        ...ev,
        status: 'archived',
        archiveReason: check.reason ?? 'Условия события не выполнены.',
        triggeredTurn: turnNumber,
      };
      archivedEvents.push(archived);
      notices.push(`Календарь: «${ev.title}» снято в архив (${archived.archiveReason})`);
      return archived;
    }

    const nextOccurrence = computeNextOccurrence(ev, monthsPerYear);
    if (nextOccurrence) {
      spawnedEvents.push(nextOccurrence);
    }

    if (isPlayerInvolvedEvent(ev)) {
      const delivered: CalendarEvent = {
        ...ev,
        status: 'done',
        triggeredTurn: turnNumber,
      };
      triggeredSceneEvents.push(delivered);
      notices.push(`Событие в сцене: «${ev.title}» — герой участвует сам!`);
      return delivered;
    }

    const resolved: CalendarEvent = {
      ...ev,
      status: 'done',
      triggeredTurn: turnNumber,
    };
    if ((ev.outcomes ?? []).some((o) => !o.applied)) {
      backgroundEventIdsForOutcomes.push(ev.id);
    }
    addedOffscreen.push({
      id: makeId('oe_cal'),
      turnNumber,
      factionName: ev.factionName ?? campaign.factions[0]?.name ?? 'Календарь мира',
      summary: `Наступило событие «${ev.title}»: ${getEffectiveEventReminder(ev).slice(0, 180)}`,
      impact: ev.adaptRule
        ? `Правило адаптации: ${ev.adaptRule}`
        : 'Произошло по расписанию календаря.',
    });
    notices.push(`Календарь: наступило событие «${ev.title}».`);
    return resolved;
  });

  if (
    triggeredSceneEvents.length === 0 &&
    archivedEvents.length === 0 &&
    spawnedEvents.length === 0 &&
    addedOffscreen.length === 0
  ) {
    return {
      updated: campaign,
      triggeredSceneEvents,
      archivedEvents,
      spawnedEvents,
      appliedOutcomeDeltas,
      notices,
    };
  }

  let updatedCampaign: Campaign = {
    ...campaign,
    calendarEvents: [...spawnedEvents, ...nextEvents],
    offscreenEvents:
      addedOffscreen.length > 0
        ? [...addedOffscreen, ...(campaign.offscreenEvents ?? [])]
        : campaign.offscreenEvents,
  };

  // Auto-apply outcomes strictly for background events (playerInvolved === false)
  for (const bgEventId of backgroundEventIdsForOutcomes) {
    const outRes = applyCalendarEventOutcomes(updatedCampaign, bgEventId, {
      world,
      turnNumber,
      forceAll: true,
    });
    updatedCampaign = outRes.updated;
    if (outRes.appliedDeltas.length > 0) {
      appliedOutcomeDeltas.push(...outRes.appliedDeltas);
      notices.push(`Награды календаря: ${outRes.appliedDeltas.join('; ')}`);
    }
  }

  return {
    updated: updatedCampaign,
    triggeredSceneEvents,
    archivedEvents,
    spawnedEvents,
    appliedOutcomeDeltas,
    notices,
  };
}

/**
 * Builds a spoiler-safe prompt block containing ONLY the current game date and
 * the nearest upcoming scheduled events with reminder & adaptRule.
 * Excludes archived events and hidden spoiler arcs.
 */
export function buildCalendarPromptContext(
  campaign: Campaign,
  world: WorldSchema | undefined,
  options?: { hideSecret?: boolean; maxUpcoming?: number },
): string {
  const months = world?.months?.length ? world.months : ['Месяц 1'];
  const hideSecret = options?.hideSecret ?? true;
  const maxUpcoming = options?.maxUpcoming ?? 4;
  const nowDate = getCampaignCurrentDate(campaign);

  const lines: string[] = [
    `ТЕКУЩАЯ ДАТА КАЛЕНДАРЯ: ${formatGameDate(nowDate, months)}${campaign.calendar.seasonNote ? ` (${campaign.calendar.seasonNote})` : ''}.`,
  ];

  const npcLabels: Record<string, string> = {};
  for (const c of campaign.characters) {
    npcLabels[c.id] = c.name;
    if (c.codexId) npcLabels[c.codexId] = c.name;
  }
  for (const c of world?.codexCharacters ?? []) {
    if (!npcLabels[c.id]) npcLabels[c.id] = c.name;
  }

  const activeUpcoming = sortCalendarEventsByDate(
    (campaign.calendarEvents ?? []).filter((ev) => {
      if (ev.status !== 'scheduled') return false;
      if (hideSecret && ev.spoilerArc && ev.spoilerArc.trim().length > 0) return false;
      return true;
    }),
    months.length,
  ).slice(0, maxUpcoming);

  const pendingPlayerOutcomes = (campaign.calendarEvents ?? []).filter(
    (ev) =>
      ev.status === 'done' &&
      isPlayerInvolvedEvent(ev) &&
      (ev.outcomes ?? []).some((o) => !o.applied) &&
      !(hideSecret && ev.spoilerArc && ev.spoilerArc.trim().length > 0),
  );

  if (activeUpcoming.length > 0) {
    lines.push('БЛИЖАЙШИЕ СОБЫТИЯ НА ДОСКЕ КАЛЕНДАРЯ:');
    for (const ev of activeUpcoming) {
      const due = getEventDueDate(ev);
      const cd = formatCountdown(nowDate, due, months.length);
      const reminder = getEffectiveEventReminder(ev);
      const cond = getEffectiveEventConditions(ev);
      const flags: string[] = [];
      if (isPlayerInvolvedEvent(ev)) {
        flags.push('ГЕРОЙ УЧАСТВУЕТ САМ — начни прямо в сцене, без фонового авто-резолва');
      }
      if (ev.canonWeight !== undefined) {
        flags.push(`вес канона ~${Math.round(ev.canonWeight * 100)}%`);
      }
      const parts = [
        `- ${ev.title} (${formatGameDate(due, months)}, ${cd.label})${flags.length ? ` [${flags.join('; ')}]` : ''}`,
      ];
      if (reminder) parts.push(`  Напоминание: ${reminder}`);
      if (cond) parts.push(`  Условия: ${cond}`);
      if (ev.adaptRule) parts.push(`  Адаптация: ${ev.adaptRule}`);
      if (isPlayerInvolvedEvent(ev)) {
        const outBlock = formatOutcomesForPrompt(ev, { onlyUnapplied: true, npcLabels });
        if (outBlock) {
          parts.push(`  Возможные награды/исходы (верни их ID в appliedCalendarOutcomes при выполнении):\n${outBlock}`);
        }
      }
      lines.push(parts.join('\n'));
    }
  }

  if (pendingPlayerOutcomes.length > 0) {
    lines.push('АКТИВНЫЕ СЦЕНАРНЫЕ СОБЫТИЯ С НЕВЫДАННЫМИ НАГРАДАМИ:');
    for (const ev of pendingPlayerOutcomes) {
      const outBlock = formatOutcomesForPrompt(ev, { onlyUnapplied: true, npcLabels });
      if (!outBlock) continue;
      lines.push(`- ${ev.title} [id события: ${ev.id}]\n${outBlock}`);
    }
  }

  return lines.join('\n');
}

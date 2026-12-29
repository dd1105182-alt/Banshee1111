import { useRef, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Clock,
  Download,
  GitFork,
  Lock,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Campaign, WorldSchema, WorldStartBookmark } from '../types/index.ts';
import {
  LORE_CATEGORY_LABELS,
  TIMELINE_STATUS_LABELS,
  advanceTimelineOnIntervention,
  applyStartBookmark,
  computeEffectiveCanonHoldProbability,
  getWorldLoreEntries,
  getWorldStartBookmarks,
  getWorldTimelineEvents,
} from '../services/canonTimeline.ts';
import { exportWorldAsJson, parseImportedWorldJson } from '../services/worlds.ts';

interface TimelineBookmarksPanelProps {
  campaign: Campaign;
  world?: WorldSchema;
  onUpdateCampaign: (next: Campaign) => void;
  onSaveWorld?: (world: WorldSchema) => void;
  onNotice?: (msg: string) => void;
}

export function TimelineBookmarksPanel({
  campaign,
  world,
  onUpdateCampaign,
  onSaveWorld,
  onNotice,
}: TimelineBookmarksPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [showSecrets, setShowSecrets] = useState(false);

  const bookmarks = getWorldStartBookmarks(world);
  const events = campaign.timelineEvents ?? getWorldTimelineEvents(world);
  const loreEntries = getWorldLoreEntries(world);
  const divergence = Math.min(100, Math.max(0, Math.round(campaign.divergence ?? 5)));
  const months = world?.months ?? ['Январь'];

  const handleApplyBookmark = (bm: WorldStartBookmark) => {
    const updated = applyStartBookmark(campaign, world, bm);
    onUpdateCampaign(updated);
    onNotice?.(
      bm.freeStart
        ? `Активирован свободный старт «${bm.label}».`
        : `Применена точка старта «${bm.label}»: прошлые события переведены в канон, будущие — в locked_future.`,
    );
  };

  const handleShiftDivergence = (delta: number) => {
    const updated = advanceTimelineOnIntervention(campaign, world, delta);
    onUpdateCampaign(updated);
    onNotice?.(`Расхождение с каноном обновлено: ${updated.divergence ?? 0}/100.`);
  };

  const handleImportWorld = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const res = parseImportedWorldJson(text);
    if (res.error || !res.world) {
      onNotice?.(res.error ?? 'Не удалось импортировать мир.');
      return;
    }
    onSaveWorld?.(res.world);
    onUpdateCampaign({
      ...campaign,
      timelineEvents: res.world.timelineEvents,
    });
    onNotice?.(`Импортирован мир «${res.world.title}» (кодекс, лор и таймлайн сохранены).`);
  };

  return (
    <div className="space-y-8 text-xs">
      {/* World JSON Export / Import */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-surface border border-hairline">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-primary">Канон-пак мира и таймлайн</h2>
          <p className="text-[11px] text-secondary">
            Экспорт/импорт JSON мира вместе с кодексом персонажей, лором, точками старта и событиями.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {world && (
            <button
              type="button"
              onClick={() => {
                exportWorldAsJson(world);
                onNotice?.(`Экспортирован JSON мира «${world.title}».`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Экспорт мира JSON
            </button>
          )}
          {onSaveWorld && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportWorld(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary font-medium"
              >
                <Upload className="w-3.5 h-3.5" />
                Импорт мира JSON
              </button>
            </>
          )}
        </div>
      </div>

      {/* Start Bookmarks */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-accent" />
          <h3 className="text-sm font-semibold text-primary">Точки старта (startBookmarks)</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {bookmarks.map((bm) => {
            const isActive = campaign.activeBookmarkId === bm.id;
            const monthLabel = months[bm.monthIndex % months.length] ?? 'Месяц';
            return (
              <div
                key={bm.id}
                className={`p-4 rounded-xl border space-y-2 ${
                  isActive
                    ? 'bg-accent-soft border-[var(--accent)]'
                    : 'bg-surface border-hairline'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-primary">{bm.label}</p>
                    <p className="text-[11px] font-mono-data text-muted">
                      {bm.day} {monthLabel}, {bm.year} г. · {String(bm.hour).padStart(2, '0')}:00
                    </p>
                  </div>
                  {bm.freeStart && (
                    <span className="px-2 py-0.5 rounded bg-elevated border border-hairline text-[10px] text-accent">
                      Свободный
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-secondary leading-relaxed">{bm.description}</p>
                <button
                  type="button"
                  onClick={() => handleApplyBookmark(bm)}
                  className="px-3 py-1.5 rounded-lg bg-accent font-medium text-[11px]"
                >
                  {isActive ? 'Перезапустить точку' : 'Начать с этой даты'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Canon Divergence Control */}
      <section className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <GitFork className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-semibold text-primary">
                Расхождение с каноном: <span className="font-mono-data text-accent">{divergence}/100</span>
              </h3>
            </div>
            <p className="text-[11px] text-secondary">
              При низком расхождении узлы держатся около ~90% канона. При вмешательстве события сдвигаются, мутируют или отменяются.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(campaign.freeTimelineMode)}
                onChange={(e) =>
                  onUpdateCampaign({ ...campaign, freeTimelineMode: e.target.checked })
                }
                className="accent-[var(--accent)]"
              />
              Свободный режим
            </label>
            <button
              type="button"
              onClick={() => handleShiftDivergence(15)}
              className="px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              +15 вмешательство
            </button>
            <button
              type="button"
              onClick={() => handleShiftDivergence(-15)}
              className="px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              -15 к канону
            </button>
          </div>
        </div>
        <div className="h-2 rounded-full bg-elevated overflow-hidden">
          <div
            className="h-full bg-accent transition-all"
            style={{ width: `${divergence}%` }}
          />
        </div>
      </section>

      {/* Timeline Events */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-accent" />
          <h3 className="text-sm font-semibold text-primary">
            Узлы таймлайна ({events.length})
          </h3>
        </div>
        <div className="space-y-2">
          {events.map((ev) => {
            const status = ev.status ?? 'locked_future';
            const prob = Math.round(computeEffectiveCanonHoldProbability(ev, divergence) * 100);
            const isLocked = status === 'locked_future';
            return (
              <div
                key={ev.id}
                className="p-3.5 rounded-xl bg-surface border border-hairline space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-primary inline-flex items-center gap-1.5">
                      {isLocked && <Lock className="w-3 h-3 text-muted" />}
                      {ev.title}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-elevated border border-hairline text-[10px] text-secondary">
                      {ev.arc}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="font-mono-data text-muted">
                      удержание ~{prob}%
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        status === 'active'
                          ? 'border-[var(--accent)] text-accent bg-accent-soft'
                          : status === 'resolved_canon'
                            ? 'border-hairline text-ok bg-elevated'
                            : status === 'cancelled' || status === 'mutated'
                              ? 'border-[var(--warn)] text-warn bg-elevated'
                              : 'border-hairline text-muted bg-elevated'
                      }`}
                    >
                      {TIMELINE_STATUS_LABELS[status]}
                    </span>
                  </div>
                </div>
                {(!isLocked || campaign.freeTimelineMode || showSecrets) ? (
                  <p className="text-[11px] text-secondary leading-relaxed">{ev.description}</p>
                ) : (
                  <p className="text-[11px] text-muted italic">
                    Будущий узел скрыт от спойлеров до наступления даты.
                  </p>
                )}
                {ev.participants.length > 0 && !isLocked && (
                  <p className="text-[10px] text-muted">
                    Участники: {ev.participants.join(', ')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Lore Entries with spoilerArc */}
      {loreEntries.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-semibold text-primary">
                Справочник механик и лора ({loreEntries.length})
              </h3>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={showSecrets}
                onChange={(e) => setShowSecrets(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <Sparkles className="w-3 h-3" />
              Показать спойлеры / скрытое
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {loreEntries
              .filter((e) => showSecrets || !e.isSecret)
              .map((entry) => (
                <div
                  key={entry.id}
                  className="p-3.5 rounded-xl bg-surface border border-hairline space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-primary">{entry.title}</span>
                    <div className="flex items-center gap-1.5 text-[10px]">
                      <span className="px-1.5 py-0.5 rounded bg-elevated border border-hairline text-secondary">
                        {LORE_CATEGORY_LABELS[entry.category]}
                      </span>
                      {entry.spoilerArc && (
                        <span className="px-1.5 py-0.5 rounded border border-[var(--warn)] text-warn">
                          {entry.spoilerArc}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-secondary leading-relaxed">{entry.content}</p>
                </div>
              ))}
          </div>
        </section>
      )}
    </div>
  );
}

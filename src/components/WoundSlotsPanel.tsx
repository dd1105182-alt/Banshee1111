import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Minus,
  Plus,
  Skull,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type { CharacterProfile, WoundEntry } from '../types/index.ts';
import {
  WOUND_SLOT_CONFIG,
  WOUND_TIERS,
  applyWoundWithCascade,
  computeWoundTierPenalty,
  deriveWoundStageFromSlots,
  getEffectiveWoundSlots,
  getWoundStatusSummary,
  removeWoundSlot,
  type ActiveWoundTier,
} from '../services/wounds.ts';

interface WoundSlotsPanelProps {
  character: CharacterProfile;
  currentTurn?: number;
  currentDateLabel?: string;
  onChange: (next: CharacterProfile) => void;
  onOpenBody?: () => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function WoundSlotsPanel({
  character,
  currentTurn,
  currentDateLabel,
  onChange,
  onOpenBody,
}: WoundSlotsPanelProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [woundLabel, setWoundLabel] = useState('');
  const [woundSource, setWoundSource] = useState('');
  const [woundSeverity, setWoundSeverity] = useState<ActiveWoundTier>('scratch');
  const [lastCascadeNote, setLastCascadeNote] = useState('');

  const slots = getEffectiveWoundSlots(character);
  const summary = getWoundStatusSummary(character);
  const woundsHistory = character.wounds ?? [];

  const handleAddWound = () => {
    const label = woundLabel.trim() || WOUND_SLOT_CONFIG[woundSeverity].label;
    const result = applyWoundWithCascade(slots, woundSeverity);
    const entry: WoundEntry = {
      id: makeId('wnd'),
      label,
      severity: result.appliedSeverity,
      source: woundSource.trim() || 'Вручную',
      turnNumber: currentTurn,
      dateLabel: currentDateLabel,
      cascadedFrom: result.cascadedFrom,
      healed: false,
    };
    const nextStage = deriveWoundStageFromSlots(result.nextSlots);
    onChange({
      ...character,
      woundSlots: result.nextSlots,
      wound: nextStage,
      nearDeath: result.nearDeath,
      wounds: [entry, ...woundsHistory],
    });
    setLastCascadeNote(result.note);
    setWoundLabel('');
    setWoundSource('');
    setAddOpen(false);
  };

  const handleClearOneSlot = (tier: ActiveWoundTier) => {
    if (slots[tier] <= 0) return;
    const nextSlots = removeWoundSlot(slots, tier);
    const nextStage = deriveWoundStageFromSlots(nextSlots);

    // Mark the most recent unhealed entry of this tier as healed
    let marked = false;
    const nextHistory = woundsHistory.map((w) => {
      if (!marked && !w.healed && w.severity === tier) {
        marked = true;
        return { ...w, healed: true };
      }
      return w;
    });

    onChange({
      ...character,
      woundSlots: nextSlots,
      wound: nextStage,
      nearDeath: nextSlots.severe > 0,
      wounds: nextHistory,
    });
    setLastCascadeNote('');
  };

  const handleToggleHealHistoryEntry = (entry: WoundEntry) => {
    const nextHealed = !entry.healed;
    const nextHistory = woundsHistory.map((w) =>
      w.id === entry.id ? { ...w, healed: nextHealed } : w,
    );
    const nextSlots = nextHealed
      ? removeWoundSlot(slots, entry.severity)
      : applyWoundWithCascade(slots, entry.severity).nextSlots;
    onChange({
      ...character,
      woundSlots: nextSlots,
      wound: deriveWoundStageFromSlots(nextSlots),
      nearDeath: nextSlots.severe > 0,
      wounds: nextHistory,
    });
  };

  const handleToggleDead = () => {
    const nextAlive = !character.alive;
    onChange({
      ...character,
      alive: nextAlive,
      inScene: nextAlive ? character.inScene : false,
    });
  };

  return (
    <div className="p-4 rounded-xl bg-elevated border border-hairline space-y-4">
      {/* Header: Status + Tooltip + "+ ранение" */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-primary">Ранения</h3>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                summary.tone === 'ok'
                  ? 'bg-ok-soft text-ok'
                  : summary.tone === 'danger'
                    ? 'bg-danger-soft text-danger'
                    : 'bg-warn-soft text-warn'
              }`}
            >
              {summary.label}
            </span>
            <span
              className="inline-flex items-center text-muted hover:text-primary cursor-help"
              title="Правило переполнения слотов: 3/3 царапины → +1 ранение; 2/2 ранения → +1 тяжёлое; при занятом тяжёлом слоте персонаж оказывается при смерти. Само по себе ничего не заживает — снимается вручную или событием исцеления."
              aria-label="Правило переполнения слотов"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </span>
          </div>
          <p className="text-[11px] text-muted">
            Само ничего не заживает: снятие слотов только вручную или явным лечением от рассказчика.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen((v) => !v)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent text-xs font-medium shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          ранение
        </button>
      </div>

      {lastCascadeNote && (
        <p className="px-3 py-2 rounded-lg bg-surface border border-hairline text-[11px] text-accent">
          {lastCascadeNote}
        </p>
      )}

      {/* Inline Add Wound Form */}
      {addOpen && (
        <div className="p-3 rounded-lg bg-surface border border-hairline space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={woundLabel}
              onChange={(e) => setWoundLabel(e.target.value)}
              placeholder="Описание травмы (порез, ушиб, ожог…)"
              className="sm:col-span-5 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
            <input
              type="text"
              value={woundSource}
              onChange={(e) => setWoundSource(e.target.value)}
              placeholder="Источник (клинок, падение…)"
              className="sm:col-span-4 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
            <select
              value={woundSeverity}
              onChange={(e) => setWoundSeverity(e.target.value as ActiveWoundTier)}
              className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            >
              <option value="scratch">Царапина</option>
              <option value="wound">Ранение</option>
              <option value="severe">Тяжёлое</option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-secondary hover:text-primary"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleAddWound}
              className="px-3.5 py-1.5 rounded-lg bg-accent font-medium"
            >
              Зафиксировать травму
            </button>
          </div>
        </div>
      )}

      {/* 3 Slot Rows: scratch (3), wound (2), severe (1) */}
      <div className="space-y-2.5">
        {WOUND_TIERS.map((tier) => {
          const cfg = WOUND_SLOT_CONFIG[tier];
          const filled = slots[tier];
          const activePenalty = computeWoundTierPenalty(slots, tier);
          const penaltyText = `${activePenalty === 0 ? '0' : activePenalty} из ${cfg.maxPenalty}`;

          return (
            <div
              key={tier}
              className="p-3 rounded-lg bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3"
              title={cfg.overflowHint}
            >
              <div className="flex items-center gap-3 min-w-[160px]">
                <span className="font-medium text-primary w-20">{cfg.label}</span>
                <div className="flex items-center gap-1.5" aria-label={`${cfg.label}: ${filled} из ${cfg.maxSlots}`}>
                  {Array.from({ length: cfg.maxSlots }).map((_, slotIdx) => {
                    const isFilled = slotIdx < filled;
                    const fillClass =
                      tier === 'severe'
                        ? 'bg-[var(--danger)] border-[var(--danger)]'
                        : tier === 'wound'
                          ? 'bg-[var(--warn)] border-[var(--warn)]'
                          : 'bg-[var(--accent)] border-[var(--accent)]';
                    return (
                      <button
                        key={`${tier}_slot_${slotIdx}`}
                        type="button"
                        onClick={() => {
                          if (isFilled) {
                            handleClearOneSlot(tier);
                          } else {
                            const result = applyWoundWithCascade(slots, tier);
                            const entry: WoundEntry = {
                              id: makeId('wnd'),
                              label: cfg.label,
                              severity: result.appliedSeverity,
                              source: 'Отмечено вручную',
                              turnNumber: currentTurn,
                              dateLabel: currentDateLabel,
                              cascadedFrom: result.cascadedFrom,
                              healed: false,
                            };
                            onChange({
                              ...character,
                              woundSlots: result.nextSlots,
                              wound: deriveWoundStageFromSlots(result.nextSlots),
                              nearDeath: result.nearDeath,
                              wounds: [entry, ...woundsHistory],
                            });
                            setLastCascadeNote(result.note);
                          }
                        }}
                        title={
                          isFilled
                            ? `Снять слот «${cfg.label}» вручную`
                            : `Отметить слот «${cfg.label}»`
                        }
                        aria-label={
                          isFilled
                            ? `Снять слот ${cfg.label} ${slotIdx + 1}`
                            : `Заполнить слот ${cfg.label} ${slotIdx + 1}`
                        }
                        className={`w-6 h-6 rounded-md border transition-colors ${
                          isFilled
                            ? fillClass
                            : 'bg-elevated border-hairline hover:border-[var(--accent)]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2.5 ml-auto">
                <span className="font-mono-data text-[11px] text-secondary">
                  {penaltyText}
                </span>
                <button
                  type="button"
                  disabled={filled === 0}
                  onClick={() => handleClearOneSlot(tier)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-hairline bg-elevated text-[11px] text-secondary hover:text-primary disabled:opacity-35"
                  title={`Вылечить 1 слот «${cfg.label}»`}
                >
                  <Minus className="w-3 h-3" />
                  Снять
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Actions: Body, Mark Dead, History */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
        <div className="flex flex-wrap items-center gap-2">
          {onOpenBody && (
            <button
              type="button"
              onClick={onOpenBody}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary"
            >
              <UserRound className="w-3.5 h-3.5 text-accent" />
              Своё тело
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleDead}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
              character.alive
                ? 'border-hairline bg-surface hover:bg-danger-soft text-secondary hover:text-danger'
                : 'border-[var(--ok)] bg-ok-soft text-ok'
            }`}
          >
            {character.alive ? (
              <>
                <Skull className="w-3.5 h-3.5" />
                Отметить погибшим
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Вернуть в строй
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary"
        >
          {historyOpen ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          История ранений · {woundsHistory.length}
        </button>
      </div>

      {/* Expandable Wound History */}
      {historyOpen && (
        <div className="space-y-1.5 pt-2 border-t border-hairline">
          {woundsHistory.length === 0 ? (
            <p className="text-[11px] text-muted">Записей в истории ранений пока нет.</p>
          ) : (
            woundsHistory.map((entry) => (
              <div
                key={entry.id}
                className={`p-2.5 rounded-lg bg-surface border border-hairline flex flex-wrap items-center justify-between gap-2 ${
                  entry.healed ? 'opacity-60' : ''
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <p className={entry.healed ? 'line-through text-muted' : 'text-primary font-medium'}>
                    {entry.label}{' '}
                    <span className="font-normal text-muted">
                      · {WOUND_SLOT_CONFIG[entry.severity].label}
                      {entry.cascadedFrom
                        ? ` (из ${WOUND_SLOT_CONFIG[entry.cascadedFrom].label.toLowerCase()})`
                        : ''}
                    </span>
                  </p>
                  <p className="text-[11px] text-muted">
                    {entry.dateLabel ? `${entry.dateLabel}` : ''}
                    {entry.turnNumber !== undefined
                      ? `${entry.dateLabel ? ' · ' : ''}Ход ${entry.turnNumber}`
                      : ''}
                    {entry.source
                      ? `${entry.dateLabel || entry.turnNumber !== undefined ? ' · ' : ''}Источник: ${entry.source}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleHealHistoryEntry(entry)}
                  className="px-2.5 py-1 rounded border border-hairline bg-elevated text-[11px] text-secondary hover:text-primary shrink-0"
                >
                  {entry.healed ? 'Вернуть' : 'Снять'}
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

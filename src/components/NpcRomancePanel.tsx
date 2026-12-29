import { Ban, Heart, Lock, Shield, Sparkles } from 'lucide-react';
import type { CharacterProfile, RomanceLevel, RomanceStage } from '../types/index.ts';
import {
  ROMANCE_MODE_LABELS,
  ROMANCE_STAGE_LABELS,
  ROMANCE_STAGE_ORDER,
  getAllowedContactZones,
  getEffectiveNpcRomanceState,
  isNpcRelationsLocked,
} from '../services/romance.ts';

interface NpcRomancePanelProps {
  character: CharacterProfile;
  heroId?: string;
  romanceMode: RomanceLevel;
  onChange: (next: CharacterProfile) => void;
}

export function NpcRomancePanel({
  character,
  heroId,
  romanceMode,
  onChange,
}: NpcRomancePanelProps) {
  if (character.isPlayer) return null;

  const state = getEffectiveNpcRomanceState(character, heroId);
  const relationsLocked = isNpcRelationsLocked(character, heroId);
  const allowedZones = getAllowedContactZones(character, romanceMode, true);

  const patchState = (patch: Partial<typeof state>) => {
    onChange({
      ...character,
      romanceState: {
        ...state,
        ...patch,
      },
    });
  };

  return (
    <div className="p-4 rounded-xl bg-elevated/60 border border-hairline space-y-3.5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Heart className="w-3.5 h-3.5 text-accent" />
            <p className="text-xs font-semibold text-primary">Романтика и инициатива NPC</p>
            <span className="px-2 py-0.5 rounded-full text-[10px] border border-hairline bg-surface text-secondary">
              Режим мира: {ROMANCE_MODE_LABELS[romanceMode]}
            </span>
          </div>
          <p className="text-[11px] text-muted">
            Стадия и влечение учитывают теги отношений, репутацию и глобальный переключатель.
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-hairline bg-surface text-[11px] text-secondary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(state.disabled)}
            onChange={(e) => patchState({ disabled: e.target.checked })}
            className="accent-[var(--danger)]"
          />
          <Ban className="w-3 h-3 text-danger" />
          Запретить романтику/инициативу
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-[11px] text-secondary block">Стадия сближения (вручную)</span>
          <select
            value={state.stage}
            onChange={(e) => patchState({ stage: e.target.value as RomanceStage })}
            disabled={Boolean(state.disabled)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary disabled:opacity-50"
          >
            {ROMANCE_STAGE_ORDER.map((stage) => (
              <option key={stage} value={stage}>
                {ROMANCE_STAGE_LABELS[stage]}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-secondary">Влечение</span>
            <span className="font-mono-data text-accent font-medium">{state.attraction}/100</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={state.attraction}
            disabled={Boolean(state.disabled)}
            onChange={(e) => patchState({ attraction: Number(e.target.value) })}
            aria-label={`Влечение ${character.name}`}
            className="w-full accent-[var(--accent)] disabled:opacity-50"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="p-2 rounded-lg bg-surface border border-hairline">
          <span className="text-muted block">Симпатия</span>
          <span className="font-mono-data text-primary font-medium">{state.affection}/100</span>
        </div>
        <div className="p-2 rounded-lg bg-surface border border-hairline">
          <span className="text-muted block">Доверие</span>
          <span className="font-mono-data text-primary font-medium">
            {state.trust >= 0 ? `+${state.trust}` : state.trust}
          </span>
        </div>
        <div className="p-2 rounded-lg bg-surface border border-hairline">
          <span className="text-muted block">Инициативность</span>
          <span className="font-mono-data text-primary font-medium">{state.initiativeLevel}/100</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[11px]">
        <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={state.autonomousCrush}
            disabled={Boolean(state.disabled)}
            onChange={(e) => patchState({ autonomousCrush: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <Sparkles className="w-3 h-3 text-accent" />
          Автономная влюблённость
        </label>

        <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(state.locked)}
            onChange={(e) => patchState({ locked: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <Lock className="w-3 h-3 text-muted" />
          Заблокировать автообновление
        </label>

        {relationsLocked && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px]">
            <Shield className="w-2.5 h-2.5" />
            ИИ-замок активен
          </span>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-[11px] text-muted block">
          Доступные зоны контакта в текущем режиме:
        </span>
        {allowedZones.length === 0 ? (
          <p className="text-[11px] text-muted">
            {state.disabled
              ? 'Романтическая инициатива отключена для этого NPC.'
              : romanceMode === 'off'
                ? 'Глобальный режим «Выключено» блокирует физическую эскалацию.'
                : 'На текущей стадии доступны только нейтральные жесты.'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {allowedZones.map((zone) => (
              <span
                key={zone}
                className="px-2 py-0.5 rounded bg-surface border border-hairline text-[11px] text-secondary"
              >
                {zone}
              </span>
            ))}
          </div>
        )}
      </div>

      {state.lastInitiativeAction && (
        <div className="p-2.5 rounded-lg bg-surface border border-hairline text-[11px] space-y-0.5">
          <p className="text-primary font-medium">
            Последняя инициатива{state.lastInitiativeTurn ? ` (ход ${state.lastInitiativeTurn})` : ''}:{' '}
            <span className="font-normal text-secondary">{state.lastInitiativeAction}</span>
          </p>
          {state.lastReason && <p className="text-muted">{state.lastReason}</p>}
        </div>
      )}
    </div>
  );
}

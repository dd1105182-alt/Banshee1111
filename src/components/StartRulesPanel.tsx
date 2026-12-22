import { useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle, Lock, ShieldAlert } from 'lucide-react';
import type { CampaignModules, GameDifficulty } from '../types/index.ts';
import {
  DIFFICULTY_OPTIONS,
  GACHA_SETUP_NOTE,
  IRON_MAN_DESCRIPTION,
  countActiveModules,
  getEffectiveDifficulty,
  getEffectiveMercyChance,
} from '../services/gameRules.ts';

interface HelpTipProps {
  text: string;
  label: string;
}

export function HelpTip({ text, label }: HelpTipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        aria-label={`Справка: ${label}`}
        aria-expanded={open}
        className="p-0.5 rounded-full text-muted hover:text-accent transition-colors"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-40 w-64 max-w-[80vw] p-2.5 rounded-lg bg-elevated border border-strong text-[11px] font-normal text-primary shadow-md leading-relaxed text-left pointer-events-none"
        >
          {text}
        </span>
      )}
    </span>
  );
}

interface DifficultyAndIronManPanelProps {
  mode: 'builder' | 'settings';
  difficulty: GameDifficulty;
  ironMan: boolean;
  ironManLockedOut?: boolean;
  onChangeDifficulty: (next: GameDifficulty) => void;
  onToggleIronMan: (next: boolean) => void;
}

export function DifficultyAndIronManPanel({
  mode,
  difficulty,
  ironMan,
  ironManLockedOut = false,
  onChangeDifficulty,
  onToggleIronMan,
}: DifficultyAndIronManPanelProps) {
  const effectiveDiff = ironMan ? 'nightmare' : difficulty;
  const activeOption =
    DIFFICULTY_OPTIONS.find((opt) => opt.id === effectiveDiff) ?? DIFFICULTY_OPTIONS[2];
  const canEnableIronMan = mode === 'builder' && !ironManLockedOut;

  return (
    <div className="space-y-4">
      {/* Difficulty */}
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5">
            <span className="text-sm font-semibold text-primary">Сложность игры</span>
            <HelpTip label="Сложность игры" text={activeOption.tooltip} />
          </div>
          {ironMan && (
            <span className="inline-flex items-center gap-1 text-[11px] text-danger font-medium">
              <Lock className="w-3 h-3" />
              Зафиксировано Iron Man
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {DIFFICULTY_OPTIONS.map((opt) => {
            const selected = effectiveDiff === opt.id;
            const disabled = ironMan && opt.id !== 'nightmare';
            return (
              <div key={opt.id} className="relative flex flex-col">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeDifficulty(opt.id)}
                  className={`w-full px-2.5 py-2 text-xs rounded-lg border transition-colors text-center ${
                    selected
                      ? opt.id === 'nightmare'
                        ? 'bg-danger-soft border-[var(--danger)] text-danger font-medium'
                        : 'bg-accent border-transparent font-medium'
                      : 'bg-elevated border-hairline text-secondary hover:text-primary'
                  } ${disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
                >
                  {opt.label}
                </button>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-secondary leading-relaxed flex items-start gap-1.5">
          <span className="flex-1">{activeOption.tooltip}</span>
        </p>
      </div>

      {/* Iron Man */}
      <div
        className={`p-4 rounded-xl border space-y-2.5 ${
          ironMan
            ? 'bg-danger-soft/50 border-[var(--danger)]'
            : 'bg-surface border-hairline'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5">
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${ironMan ? 'text-danger' : 'text-muted'}`}
              />
              <span className="text-sm font-semibold text-primary">Режим «Iron Man»</span>
              <HelpTip label="Режим Iron Man" text={IRON_MAN_DESCRIPTION} />
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              {ironMan
                ? 'Активен: сложность «Кошмарная», замыслы мира и карточки памяти закрыты, ведущий не подыгрывает.'
                : mode === 'settings'
                  ? ironManLockedOut
                    ? 'Снят навсегда для этой кампании. Включить заново можно только в новой игре.'
                    : 'Доступен только при создании новой игры.'
                  : 'Сложность жёстко ставится на «Кошмарную», замыслы мира и память закрываются, ведущий не подыгрывает.'}
            </p>
          </div>

          {mode === 'builder' ? (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-primary cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={ironMan}
                disabled={!canEnableIronMan && !ironMan}
                onChange={(e) => onToggleIronMan(e.target.checked)}
                className="accent-[var(--danger)]"
              />
              {ironMan ? 'Включён' : 'Выключен'}
            </label>
          ) : ironMan ? (
            <button
              type="button"
              onClick={() => onToggleIronMan(false)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--danger)] bg-surface text-danger hover:bg-danger-soft transition-colors whitespace-nowrap shrink-0"
            >
              Снять Iron Man навсегда
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted shrink-0">
              <Lock className="w-3 h-3" />
              Только при старте
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface ModulesStateValue {
  lifestyleEnabled: boolean;
  familyTreeEnabled: boolean;
  relayEnabled: boolean;
  mercyEnabled: boolean;
  mercyChance: number;
  mercyUsedCount?: number;
  gachaSystem: boolean;
  antiMetagame: boolean;
}

interface CollapsibleModulesPanelProps {
  mode: 'builder' | 'settings';
  value: ModulesStateValue;
  defaultOpen?: boolean;
  onChange: (patch: Partial<ModulesStateValue>) => void;
}

export function CollapsibleModulesPanel({
  mode,
  value,
  defaultOpen = false,
  onChange,
}: CollapsibleModulesPanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const fakeModules: CampaignModules = {
    difficulty: 'medium',
    lifestyleEnabled: value.lifestyleEnabled,
    familyTreeEnabled: value.familyTreeEnabled,
    relayEnabled: value.relayEnabled,
    mercyEnabled: value.mercyEnabled,
    mercyChance: value.mercyChance,
    mercyUsedCount: value.mercyUsedCount,
    compressionLevel: 'gentle',
    worldRuleToggles: {
      antiMetagame: value.antiMetagame,
      gachaSystem: value.gachaSystem,
      hardcoreWounds: false,
      slowTravel: true,
      scarceResources: false,
      dynamicFactions: true,
    },
    customPromptNote: '',
  };
  const activeCount = countActiveModules(fakeModules);
  const effectiveMercy = getEffectiveMercyChance(fakeModules);
  const worldModsLocked = mode === 'settings';

  return (
    <div className="rounded-xl bg-surface border border-hairline overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-theme-hover transition-colors text-left"
      >
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-semibold text-primary">Модули</span>
          <span className="text-xs font-mono-data text-accent">
            активно: {activeCount} / 6
          </span>
        </div>
        {open ? (
          <ChevronUp className="w-4 h-4 text-muted shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-hairline space-y-5">
          {/* ПРАВИЛА ИГРЫ */}
          <div className="space-y-3">
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
              Правила игры · можно менять и после старта, в том числе в Iron Man
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-elevated border border-hairline cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.lifestyleEnabled}
                  onChange={(e) => onChange({ lifestyleEnabled: e.target.checked })}
                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                />
                <span className="space-y-0.5 min-w-0">
                  <span className="text-xs font-semibold text-primary block">Быт</span>
                  <span className="text-[11px] text-secondary block leading-relaxed">
                    Герой ест, тратит и использует только то, что у него есть; раз в игровые сутки деньги и еда списываются сами.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-elevated border border-hairline cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.familyTreeEnabled}
                  onChange={(e) => onChange({ familyTreeEnabled: e.target.checked })}
                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                />
                <span className="space-y-0.5 min-w-0">
                  <span className="text-xs font-semibold text-primary block">Семейное древо</span>
                  <span className="text-[11px] text-secondary block leading-relaxed">
                    Игра ведёт родственные связи (родители, супруги, дети, братья/сёстры) с ручными правками и авто-связями. Вкладка «Семья» отображается только у NPC.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-elevated border border-hairline cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.relayEnabled}
                  onChange={(e) => onChange({ relayEnabled: e.target.checked })}
                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                />
                <span className="space-y-0.5 min-w-0">
                  <span className="text-xs font-semibold text-primary block">Эстафета</span>
                  <span className="text-[11px] text-secondary block leading-relaxed">
                    После смерти героя история продолжается за другим персонажем этого мира (наследник, убийца и т.д.).
                  </span>
                </span>
              </label>

              <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={value.mercyEnabled}
                    onChange={(e) => onChange({ mercyEnabled: e.target.checked })}
                    className="mt-0.5 accent-[var(--accent)] shrink-0"
                  />
                  <span className="space-y-0.5 min-w-0">
                    <span className="text-xs font-semibold text-primary block">Пощада</span>
                    <span className="text-[11px] text-secondary block leading-relaxed">
                      Павшего героя не добивают сразу — враги решают, пощадить ли; с каждой пощадой шанс ниже (сейчас {effectiveMercy}%
                      {(value.mercyUsedCount ?? 0) > 0 ? `, срабатываний: ${value.mercyUsedCount}` : ''}).
                    </span>
                  </span>
                </label>
                {value.mercyEnabled && (
                  <div className="space-y-1 pl-6">
                    <div className="flex justify-between text-[11px] text-muted font-mono-data">
                      <span>Базовый шанс</span>
                      <span>{value.mercyChance}%</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={90}
                      step={5}
                      value={value.mercyChance}
                      onChange={(e) => onChange({ mercyChance: Number(e.target.value) })}
                      className="w-full accent-[var(--accent)]"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ПРАВКИ МИРА */}
          <div className="space-y-3 pt-3 border-t border-hairline">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                Правки мира · подключаются с самого начала игры
              </p>
              {worldModsLocked && (
                <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                  <Lock className="w-3 h-3" />
                  Зафиксированы на старте
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label
                className={`flex items-start gap-2.5 p-3 rounded-lg bg-elevated border border-hairline ${
                  worldModsLocked ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={worldModsLocked}
                  checked={value.gachaSystem}
                  onChange={(e) => onChange({ gachaSystem: e.target.checked })}
                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                />
                <span className="space-y-1 min-w-0">
                  <span className="text-xs font-semibold text-primary block">Гача-система</span>
                  <span className="text-[11px] text-secondary block leading-relaxed">
                    Крутки с гарантом, ключи в Измерения, форум попаданцев с Земли и ехидные системные окна для героя.
                  </span>
                  <span className="text-[11px] text-warn block leading-snug">
                    {GACHA_SETUP_NOTE}
                  </span>
                </span>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 rounded-lg bg-elevated border border-hairline ${
                  worldModsLocked ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={worldModsLocked}
                  checked={value.antiMetagame}
                  onChange={(e) => onChange({ antiMetagame: e.target.checked })}
                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                />
                <span className="space-y-0.5 min-w-0">
                  <span className="text-xs font-semibold text-primary block">Анти-метагейминг</span>
                  <span className="text-[11px] text-secondary block leading-relaxed">
                    Убирает всезнание NPC, врагов и фракций — все действуют только из того, что реально узнали в сюжете, а Рассказчик не выдаёт имена незнакомцев.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export { getEffectiveDifficulty };

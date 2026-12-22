import type { Campaign } from '../types/index.ts';
import {
  ADULT_FREQUENCY_PRESETS,
  DEFAULT_ADULT_CONTENT,
  DEFAULT_LOVE_AT_FIRST_SIGHT,
  describeAdultFrequency,
} from '../services/worldSwitches.ts';

interface WorldSwitchesPanelProps {
  campaign: Campaign;
  onUpdateCampaign: (next: Campaign) => void;
}

export function WorldSwitchesPanel({ campaign, onUpdateCampaign }: WorldSwitchesPanelProps) {
  const adult = campaign.modules.adultContent ?? DEFAULT_ADULT_CONTENT;
  const love = campaign.modules.loveAtFirstSight ?? DEFAULT_LOVE_AT_FIRST_SIGHT;
  const revolves = campaign.modules.worldRevolvesAroundYou === true;

  const updateAdult = (patch: Partial<typeof adult>) => {
    onUpdateCampaign({
      ...campaign,
      modules: {
        ...campaign.modules,
        adultContent: { ...adult, ...patch },
      },
    });
  };

  const updateLove = (patch: Partial<typeof love>) => {
    onUpdateCampaign({
      ...campaign,
      modules: {
        ...campaign.modules,
        loveAtFirstSight: { ...love, ...patch },
      },
    });
  };

  return (
    <div className="space-y-4 pt-2 border-t border-hairline">
      <div>
        <h3 className="text-sm font-semibold text-primary">Переключатели атмосферы и фокуса мира</h3>
        <p className="text-xs text-muted mt-0.5">
          Изменения применяются со следующего хода и фиксируются в логе этапов конвейера.
        </p>
      </div>

      {/* 1. 18+ Content & Frequency */}
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={adult.enabled}
            onChange={(e) =>
              updateAdult({
                enabled: e.target.checked,
                frequency: e.target.checked && adult.frequency === 0 ? 50 : adult.frequency,
              })
            }
            className="mt-1 accent-[var(--accent)]"
          />
          <span>
            <span className="text-sm font-semibold text-primary block">18+ контент в мире</span>
            <span className="text-xs text-secondary block mt-0.5">
              При выключенном флаге Ведущий и Рассказчик строго блокируют генерацию 18+ сцен и событий.
            </span>
          </span>
        </label>

        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-secondary">
              Частота появления: <strong className="text-primary font-mono-data">{adult.enabled ? `${adult.frequency}%` : '0%'}</strong>{' '}
              <span className="text-muted">({adult.enabled ? describeAdultFrequency(adult.frequency) : 'выключено'})</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ADULT_FREQUENCY_PRESETS.map((preset) => {
                const isSelected =
                  (preset.value === 0 && !adult.enabled) ||
                  (adult.enabled && adult.frequency === preset.value);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateAdult({
                        enabled: preset.value > 0,
                        frequency: preset.value,
                      })
                    }
                    className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                      isSelected
                        ? 'bg-accent border-[var(--accent)] font-medium'
                        : 'bg-elevated border-hairline text-secondary hover:text-primary'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={!adult.enabled}
            value={adult.enabled ? adult.frequency : 0}
            onChange={(e) => {
              const val = Number(e.target.value);
              updateAdult({ enabled: val > 0, frequency: val });
            }}
            className="w-full accent-[var(--accent)] disabled:opacity-45"
          />
          <p className="text-[11px] text-muted">
            Влияет на частоту уместных сцен, описаний и реакций NPC со следующего хода.
          </p>
        </div>
      </div>

      {/* 2. Love at first sight */}
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={love.enabled}
            onChange={(e) => updateLove({ enabled: e.target.checked })}
            className="mt-1 accent-[var(--accent)]"
          />
          <span>
            <span className="text-sm font-semibold text-primary block">Любовь с первого взгляда</span>
            <span className="text-xs text-secondary block mt-0.5">
              При встрече нового NPC проверяется шанс возникновения искры и записывается связь через движок правок (доступен откат).
            </span>
          </span>
        </label>

        {love.enabled && (
          <div className="space-y-3 pt-1 text-xs">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-secondary">Шанс срабатывания</span>
                <span className="font-mono-data text-primary">{love.chance}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={love.chance}
                onChange={(e) => updateLove({ chance: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={love.oppositeGenderOnly}
                onChange={(e) => updateLove({ oppositeGenderOnly: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              Только противоположный пол
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] text-muted mb-1" htmlFor="love-cd">
                  Кулдаун (ходов)
                </label>
                <input
                  id="love-cd"
                  type="number"
                  min={0}
                  max={50}
                  value={love.cooldownTurns}
                  onChange={(e) => updateLove({ cooldownTurns: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1" htmlFor="love-max">
                  Лимит (0 = без лим.)
                </label>
                <input
                  id="love-max"
                  type="number"
                  min={0}
                  max={50}
                  value={love.maxTriggers}
                  onChange={(e) => updateLove({ maxTriggers: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                />
              </div>
              <div className="flex flex-col justify-end">
                <p className="text-[11px] text-muted font-mono-data pb-1.5">
                  Сработало: {love.triggeredCount}
                  {love.maxTriggers > 0 ? ` / ${love.maxTriggers}` : ''}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. World revolves around you */}
      <div className="p-4 rounded-xl bg-surface border border-hairline">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={revolves}
            onChange={(e) =>
              onUpdateCampaign({
                ...campaign,
                modules: { ...campaign.modules, worldRevolvesAroundYou: e.target.checked },
              })
            }
            className="mt-1 accent-[var(--accent)]"
          />
          <span>
            <span className="text-sm font-semibold text-primary block">Мир крутится вокруг тебя</span>
            <span className="text-xs text-secondary block mt-0.5">
              {revolves
                ? 'Включено: приоритет героя в отборе памяти, реакциях фракций, событиях календаря и фокусе Рассказчика.'
                : 'Выключено: автономный мир — фракции, календарь и «Жизнь за кадром» развиваются независимо от присутствия героя.'}
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}

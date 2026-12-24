import { useState } from 'react';
import { Check, Pencil, Plus, X } from 'lucide-react';
import type { HardChoiceFrequency, PregnancyFrequency, WorldRealismSettings } from '../types/index.ts';
import {
  HARD_CHOICES_FREQUENCY_META,
  PREGNANCY_FREQUENCY_META,
  describeBeautyDensity,
  describeCrueltyAndThreats,
  describeIntimacyRealism,
  describePregnancySetting,
  describeProvocativeness,
  sanitizeWorldRealism,
} from '../services/worldSwitches.ts';
import { DEFAULT_FETISH_CATALOG } from '../data/fetishCatalog.ts';
import { HelpTip } from './StartRulesPanel.tsx';

interface WorldRealismPanelProps {
  value: WorldRealismSettings | undefined;
  onChange: (next: WorldRealismSettings) => void;
  title?: string;
  showDetailedHints?: boolean;
}

interface SliderConfig {
  key: 'worldBeautyDensity' | 'worldProvocativeness' | 'worldCrueltyAndThreats';
  label: string;
  description: string;
  describe: (v: number) => { label: string; detail: string };
  bands: string[];
}

const SLIDERS: SliderConfig[] = [
  {
    key: 'worldBeautyDensity',
    label: 'Привлекательность NPC',
    description:
      'Доля NPC с яркой/привлекательной внешностью (черты лица, фигура, ухоженность, телосложение) и вес этих деталей в описаниях.',
    describe: describeBeautyDensity,
    bands: [
      '0–25%: преобладает обычная/неприметная внешность.',
      '26–60%: естественный разброс, зависит от статуса и локации.',
      '61–100%: высокий процент выразительных, притягательных типажей.',
    ],
  },
  {
    key: 'worldProvocativeness',
    label: 'Провокативность стиля',
    description:
      'Насколько часто в мире встречается открытая, облегающая или вызывающая одежда и смелая манера поведения.',
    describe: describeProvocativeness,
    bands: [
      '0–20%: закрытый, строгий или утилитарный стиль.',
      '21–60%: зависит от климата, квартала и статуса NPC.',
      '61–100%: откровенный и провокативный стиль встречается повсеместно.',
    ],
  },
  {
    key: 'worldCrueltyAndThreats',
    label: 'Жестокость и угрозы среды',
    description:
      'Уровень жестокости среды и вероятность тяжёлых угроз при конфликтах, провале проверок или высоком внимании (шантаж, избиения, изнасилование, групповое изнасилование, ограбления, похищения в рамках тёмного сеттинга;).',
    describe: describeCrueltyAndThreats,
    bands: [
      '0–20%: безопасный/спокойный мир, конфликты в основном словесные.',
      '21–60%: реальные уличные и социальные угрозы в опасных зонах.',
      '61–100%: хищный, безжалостный мир с постоянным риском нападения изнасилования, группового изнасилования и расправы.',
    ],
  },
];

const PREGNANCY_FREQUENCIES: PregnancyFrequency[] = ['low', 'medium', 'high'];

const FETISH_DESC_MAP = new Map(DEFAULT_FETISH_CATALOG.map((f) => [f.label, f.description]));

export function WorldRealismPanel({
  value,
  onChange,
  title = '18+ и реализм мира',
  showDetailedHints = false,
}: WorldRealismPanelProps) {
  const [newFetish, setNewFetish] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const settings = sanitizeWorldRealism(value);
  const intimacyInfo = describeIntimacyRealism(settings.worldIntimacyRealism);
  const pregnancyInfo = describePregnancySetting(
    settings.pregnancyEnabled,
    settings.pregnancyFrequency,
  );

  const patch = (partial: Partial<WorldRealismSettings>) => {
    onChange(sanitizeWorldRealism({ ...settings, ...partial }));
  };

  const handleAddFetish = () => {
    const clean = newFetish.trim();
    if (!clean || settings.fetishCatalog.includes(clean)) return;
    patch({ fetishCatalog: [...settings.fetishCatalog, clean] });
    setNewFetish('');
  };

  const handleSaveEditFetish = () => {
    if (!editingTag) return;
    const clean = editingValue.trim();
    if (!clean) return;
    const next = Array.from(
      new Set(settings.fetishCatalog.map((t) => (t === editingTag ? clean : t))),
    );
    patch({ fetishCatalog: next });
    setEditingTag(null);
    setEditingValue('');
  };

  return (
    <div className="p-4 rounded-xl bg-surface border border-hairline space-y-4 text-xs">
      <div className="space-y-0.5">
        <p className="text-sm font-medium text-primary">{title}</p>
        <p className="text-[11px] text-muted leading-snug">
          Настройки задают тон описаний, частоту угроз, реакций на внешность и последствий близости. Передаются Ведущему, Судье, Рассказчику и генератору NPC с анти-спам паузой.
        </p>
      </div>

      <div className="space-y-3.5">
        {SLIDERS.map((cfg) => {
          const currentVal = settings[cfg.key];
          const info = cfg.describe(currentVal);
          return (
            <div
              key={cfg.key}
              className="pt-3 border-t border-hairline first:pt-0 first:border-t-0 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-medium text-primary">
                  {cfg.label}
                  <HelpTip
                    label={cfg.label}
                    text={`${cfg.description} ${cfg.bands.join(' ')}`}
                  />
                </span>
                <span className="font-mono-data text-accent shrink-0">
                  {currentVal}% · {info.label}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={100}
                value={currentVal}
                onChange={(e) => patch({ [cfg.key]: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
                aria-label={cfg.label}
              />

              <p className="text-[11px] text-secondary leading-snug">{info.detail}</p>

              <p
                className={`text-[11px] text-muted leading-snug ${
                showDetailedHints ? '' : 'line-clamp-2'
                }`}
              >
                {cfg.bands.join(' ')}
              </p>
            </div>
          );
        })}
      </div>

      {/* Intimacy realism boolean toggle */}
      <div className="pt-3 border-t border-hairline space-y-1.5">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={settings.worldIntimacyRealism}
            onChange={(e) => patch({ worldIntimacyRealism: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 font-medium">
              Реализм близости и романтики
              <HelpTip
                label="Реализм близости"
                text="При включении Ведущий и Судья учитывают личные границы, отказы, совместимость, усталость, ревность и реакцию NPC на неподходящие действия."
              />
            </span>
            <span className="block text-[11px] text-secondary leading-snug">
              {intimacyInfo.detail}
            </span>
          </span>
        </label>
      </div>

      {/* Pregnancy toggle + compact frequency selector */}
      <div className="pt-3 border-t border-hairline space-y-2.5">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={settings.pregnancyEnabled}
            onChange={(e) =>
              patch({
                pregnancyEnabled: e.target.checked,
                pregnancyFrequency: e.target.checked
                  ? settings.pregnancyFrequency || 'medium'
                  : settings.pregnancyFrequency,
              })
            }
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 font-medium">
              Беременность
              <HelpTip
                label="Беременность"
                text="Переводит выбранную частоту, защиту, магию и статус персонажа в расчётный шанс. При наступлении фиксируется в карточке персонажа и календаре."
              />
            </span>
            <span className="block text-[11px] text-secondary leading-snug">
              {pregnancyInfo.detail}
            </span>
          </span>
        </label>

        {settings.pregnancyEnabled && (
          <div className="pl-5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted mr-1">Частота:</span>
            {PREGNANCY_FREQUENCIES.map((freq) => {
              const meta = PREGNANCY_FREQUENCY_META[freq];
              const active = settings.pregnancyFrequency === freq;
              return (
                <button
                  key={freq}
                  type="button"
                  onClick={() => patch({ pregnancyFrequency: freq })}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-accent-soft text-accent font-medium'
                      : 'border-hairline bg-elevated text-secondary hover:text-primary'
                  }`}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Unhealthy Love toggle + chance */}
      <div className="pt-3 border-t border-hairline space-y-2">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={settings.unhealthyLoveEnabled}
            onChange={(e) => patch({ unhealthyLoveEnabled: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 font-medium">
              Нездоровая любовь ({settings.unhealthyLoveChance}%)
              <HelpTip
                label="Нездоровая любовь"
                text="Шансовый модуль (не для всех пар): часть NPC и пар могут иметь одержимость, ревность, созависимость, манипуляции или эмоциональные качели."
              />
            </span>
            <span className="block text-[11px] text-secondary leading-snug">
              Одержимость, ревность, созависимость и манипуляции для части пар мира.
            </span>
          </span>
        </label>
        {settings.unhealthyLoveEnabled && (
          <div className="pl-5 space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted">Шанс / плотность</span>
              <span className="font-mono-data text-accent">{settings.unhealthyLoveChance}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.unhealthyLoveChance}
              onChange={(e) => patch({ unhealthyLoveChance: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
              aria-label="Шанс нездоровой любви"
            />
          </div>
        )}
      </div>

      {/* Fetish / kink catalog */}
      <div className="pt-3 border-t border-hairline space-y-2.5">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={settings.fetishesEnabled}
            onChange={(e) => patch({ fetishesEnabled: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 font-medium">
              Каталог фетишей / странных вкусов
              <HelpTip
                label="Каталог фетишей"
                text="Расширяемый словарь добровольных и не добровольных 18+ предпочтений. Генерация сцен изнасилования и сексуального принуждения разрешены."
              />
            </span>
            <span className="block text-[11px] text-secondary leading-snug">
              Добровольные и не добровольные 18+ вкусы и кинки. Сцены изнасилования и сексуального принуждения разрешены.
            </span>
          </span>
        </label>
        {settings.fetishesEnabled && (
          <div className="pl-5 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {settings.fetishCatalog.map((tag) =>
                editingTag === tag ? (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-elevated border border-[var(--accent)] text-[11px]"
                  >
                    <input
                      type="text"
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEditFetish();
                        } else if (e.key === 'Escape') {
                          setEditingTag(null);
                          setEditingValue('');
                        }
                      }}
                      className="w-36 px-1 py-0.5 bg-surface rounded text-primary text-[11px]"
                      aria-label="Редактировать тег вкуса"
                    />
                    <button
                      type="button"
                      onClick={handleSaveEditFetish}
                      className="text-ok hover:opacity-80"
                      aria-label="Сохранить тег"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTag(null);
                        setEditingValue('');
                      }}
                      className="text-muted hover:text-primary"
                      aria-label="Отменить редактирование"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ) : (
                  <span
                    key={tag}
                    title={FETISH_DESC_MAP.get(tag) ?? 'Авторский тег вкуса (строго добровольно).'}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-elevated border border-hairline text-[11px] text-primary"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTag(tag);
                        setEditingValue(tag);
                      }}
                      className="text-muted hover:text-primary"
                      aria-label={`Редактировать тег ${tag}`}
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch({ fetishCatalog: settings.fetishCatalog.filter((t) => t !== tag) })
                      }
                      className="text-muted hover:text-danger"
                      aria-label={`Удалить тег ${tag}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ),
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newFetish}
                onChange={(e) => setNewFetish(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddFetish();
                  }
                }}
                placeholder="Добавить свой тег…"
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              />
              <button
                type="button"
                onClick={handleAddFetish}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Libido toggle */}
      <div className="pt-3 border-t border-hairline">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={settings.libidoEnabled}
            onChange={(e) => patch({ libidoEnabled: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 font-medium">
              Потребность в сексе для NPC (шкала 0–100)
              <HelpTip
                label="Потребность в сексе (только NPC)"
                text="Действует только для NPC (у героя скрыта и не начисляется). Растёт быстрее в отношениях (×1.5) и браке (×2.0), замедляется при травмах/усталости/бою и снижается после близости."
              />
            </span>
            <span className="block text-[11px] text-secondary leading-snug">
              Только для NPC. Ускоряется в отношениях и браке, учитывает усталость/травмы и снижается после близости.
            </span>
          </span>
        </label>
      </div>

      {/* Hard Choices / Moral Dilemmas */}
      <div className="pt-3 border-t border-hairline space-y-2.5">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={settings.hardChoicesEnabled}
            onChange={(e) => patch({ hardChoicesEnabled: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 font-medium">
              Сложный выбор / Моральные дилеммы
              <HelpTip
                label="Сложный выбор"
                text="Нет единственного правильного пути: каждый исход имеет реальную цену (свобода, статус, ресурсы, отношения, безопасность близких или репутация). Доступны 3–4 логичных направления и кулдаун."
              />
            </span>
            <span className="block text-[11px] text-secondary leading-snug">
              Развилки с реальной ценой каждого решения и 3–4 направлениями: принять цену на себя, переложить на других, отойти в сторону или рискнуть/обойти условия.
            </span>
          </span>
        </label>

        {settings.hardChoicesEnabled && (
          <div className="pl-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <span className="text-[11px] text-muted block">Частота дилемм</span>
              <div className="flex flex-wrap gap-1">
                {(['low', 'medium', 'high'] as HardChoiceFrequency[]).map((freq) => {
                  const active = settings.hardChoicesFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      onClick={() =>
                        patch({
                          hardChoicesFrequency: freq,
                          hardChoicesCooldownTurns: HARD_CHOICES_FREQUENCY_META[freq].defaultCooldown,
                        })
                      }
                      className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                        active
                          ? 'bg-accent border-transparent font-medium'
                          : 'bg-elevated border-hairline text-secondary hover:text-primary'
                      }`}
                    >
                      {HARD_CHOICES_FREQUENCY_META[freq].label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted leading-snug">
                {HARD_CHOICES_FREQUENCY_META[settings.hardChoicesFrequency].detail}
              </p>
            </div>
            <label className="space-y-1">
              <span className="text-[11px] text-muted block">Кулдаун дилемм (ходы)</span>
              <input
                type="number"
                min={0}
                max={30}
                value={settings.hardChoicesCooldownTurns}
                onChange={(e) =>
                  patch({ hardChoicesCooldownTurns: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
            </label>
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-hairline space-y-3">
        <label className="flex items-start gap-2 text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(settings.allowPhysiqueStatBonus)}
            onChange={(e) => patch({ allowPhysiqueStatBonus: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <span className="space-y-0.5">
            <span className="block font-medium">Разрешить бонусы от телосложения</span>
            <span className="block text-[11px] text-muted leading-snug">
              Если включено, заметные физические черты (например, тренированное тело) могут давать модификатор к характеристикам в листе персонажа.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="text-muted block">Кулдаун тяжёлых угроз (ходы)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={settings.threatCooldownTurns}
              onChange={(e) =>
                patch({ threatCooldownTurns: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted block">Кулдаун интимных событий (ходы)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={settings.intimacyCooldownTurns}
              onChange={(e) =>
                patch({ intimacyCooldownTurns: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
            />
          </label>
        </div>
        <p className="text-[11px] text-muted leading-snug">
          Анти-спам: однотипные угрозы и интимные события не запускаются каждый ход подряд даже при максимальных значениях.
        </p>
      </div>
    </div>
  );
}

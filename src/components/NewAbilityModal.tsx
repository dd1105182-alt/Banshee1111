import { useMemo, useState } from 'react';
import { Search, Wand2, X } from 'lucide-react';
import type {
  AbilityCooldownType,
  ResourceState,
  WorldSchema,
  WorldTechniqueDef,
} from '../types/index.ts';
import { COOLDOWN_TYPE_LABELS } from '../services/combat.ts';
import {
  ABILITY_ICON_OPTIONS,
  AbilityIcon,
  autoPickAbilityIcon,
} from './shared/AbilityIcons.tsx';

interface NewAbilityModalProps {
  world: WorldSchema | undefined;
  resources: ResourceState[];
  existingCategories: string[];
  onClose: () => void;
  onCreate: (ability: WorldTechniqueDef) => void;
}

const DEFAULT_CATEGORIES = ['Бой', 'Скрытность', 'Переговоры', 'Знания', 'Выживание', 'Особое'];

export function NewAbilityModal({
  world,
  resources,
  existingCategories,
  onClose,
  onCreate,
}: NewAbilityModalProps) {
  const categoryOptions = useMemo(
    () => Array.from(new Set([...DEFAULT_CATEGORIES, ...existingCategories])),
    [existingCategories],
  );

  const [name, setName] = useState('');
  const [category, setCategory] = useState(categoryOptions[0] ?? 'Особое');
  const [iconId, setIconId] = useState('sparkles');
  const [iconSearch, setIconSearch] = useState('');
  const [judgeEffect, setJudgeEffect] = useState('');
  const [narratorNote, setNarratorNote] = useState('');
  const [shortLine, setShortLine] = useState('');
  const [judgeChooses, setJudgeChooses] = useState(true);
  const [checkStat, setCheckStat] = useState(world?.stats[0]?.name ?? '');
  const [checkSkill, setCheckSkill] = useState(world?.skills[0]?.name ?? '');
  const [costAmount, setCostAmount] = useState('1');
  const [costResource, setCostResource] = useState(resources[0]?.name ?? world?.resources[0]?.name ?? 'Силы');
  const [rollBonus, setRollBonus] = useState('');
  const [sceneBonus, setSceneBonus] = useState('');
  const [cooldownType, setCooldownType] = useState<AbilityCooldownType>('none');
  const [cooldownTurns, setCooldownTurns] = useState(2);
  const [instantEffect, setInstantEffect] = useState(false);
  const [instantEffectName, setInstantEffectName] = useState('');
  const [isAoe, setIsAoe] = useState(false);
  const [error, setError] = useState('');

  const filteredIcons = useMemo(() => {
    const q = iconSearch.trim().toLowerCase();
    if (!q) return ABILITY_ICON_OPTIONS;
    return ABILITY_ICON_OPTIONS.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.keywords.includes(q),
    );
  }, [iconSearch]);

  const handleAutoPickIcon = () => {
    const picked = autoPickAbilityIcon(name, category, `${judgeEffect} ${shortLine}`);
    setIconId(picked);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Укажите название способности.');
      return;
    }

    const numericCost = costAmount.trim();
    const formattedCost =
      numericCost === '' || numericCost === '0' ? '0' : `${numericCost} ${costResource}`.trim();

    const description =
      shortLine.trim() ||
      judgeEffect.trim() ||
      narratorNote.trim() ||
      'Авторская способность персонажа.';

    const ability: WorldTechniqueDef = {
      id: `tq_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      category: category.trim() || 'Особое',
      cost: formattedCost,
      description,
      icon: iconId,
      judgeEffect: judgeEffect.trim() || undefined,
      narratorNote: narratorNote.trim() || undefined,
      shortLine: shortLine.trim() || undefined,
      checkStat: judgeChooses ? 'Выберет судья' : checkStat || undefined,
      checkSkill: judgeChooses ? undefined : checkSkill || undefined,
      rollBonus: rollBonus.trim() || undefined,
      sceneBonus: sceneBonus.trim() || undefined,
      cooldownType,
      cooldownTurns: cooldownType === 'turns' ? Math.max(1, Math.round(cooldownTurns) || 2) : undefined,
      instantEffect,
      instantEffectName: instantEffect && instantEffectName.trim() ? instantEffectName.trim() : undefined,
      isAoe,
      isCustom: true,
    };

    onCreate(ability);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Новая способность"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-elevated border border-strong p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-primary">Новая способность</h2>
            <p className="text-xs text-secondary mt-0.5">
              Добавится в лист персонажа с параметрами для судьи и рассказчика.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-theme-hover"
            aria-label="Закрыть окно"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-name">
                Название
              </label>
              <input
                id="ab-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
                placeholder="Например, Разбор печати"
                className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-cat">
                Категория
              </label>
              <input
                id="ab-cat"
                type="text"
                list="ability-categories"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
              <datalist id="ability-categories">
                {categoryOptions.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Icon Picker with Search & Auto-pick */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-secondary inline-flex items-center gap-2">
                Иконка:
                <span className="inline-flex items-center gap-1.5 text-primary font-medium">
                  <AbilityIcon iconId={iconId} className="w-4 h-4 text-accent" />
                  {ABILITY_ICON_OPTIONS.find((i) => i.id === iconId)?.label ?? 'Дар'}
                </span>
              </span>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={iconSearch}
                    onChange={(e) => setIconSearch(e.target.value)}
                    placeholder="Поиск иконки…"
                    className="pl-7 pr-2.5 py-1 text-xs rounded-lg bg-surface border border-hairline text-primary w-36 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAutoPickIcon}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary whitespace-nowrap shrink-0"
                >
                  <Wand2 className="w-3.5 h-3.5 text-accent" />
                  Автоподбор
                </button>
              </div>
            </div>

            <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
              {filteredIcons.map((opt) => {
                const Icon = opt.Icon;
                const selected = opt.id === iconId;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    onClick={() => setIconId(opt.id)}
                    className={`h-9 rounded-lg border flex items-center justify-center transition-colors ${
                      selected
                        ? 'bg-accent-soft border-[var(--accent)] text-accent'
                        : 'bg-surface border-hairline text-secondary hover:text-primary hover:bg-theme-hover'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-short">
              Короткая строка (для списка и подсказок)
            </label>
            <input
              id="ab-short"
              type="text"
              value={shortLine}
              onChange={(e) => setShortLine(e.target.value)}
              placeholder="Одно предложение: суть приёма."
              className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-judge">
                Эффект для судьи
              </label>
              <textarea
                id="ab-judge"
                rows={3}
                value={judgeEffect}
                onChange={(e) => setJudgeEffect(e.target.value)}
                placeholder="Условие применения, порог успеха, последствия провала…"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-narrator">
                Нарратив для рассказчика
              </label>
              <textarea
                id="ab-narrator"
                rows={3}
                value={narratorNote}
                onChange={(e) => setNarratorNote(e.target.value)}
                placeholder="Как выглядит движение, интонация, детали сцены…"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          {/* Check Stat & Skill */}
          <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
            <label className="inline-flex items-center gap-2 text-xs text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={judgeChooses}
                onChange={(e) => setJudgeChooses(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Выберет судья (определять атрибут и навык по ситуации)
            </label>

            {!judgeChooses && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] text-muted mb-1" htmlFor="ab-stat">
                    Атрибут проверки
                  </label>
                  <select
                    id="ab-stat"
                    value={checkStat}
                    onChange={(e) => setCheckStat(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary"
                  >
                    {(world?.stats ?? []).map((s) => (
                      <option key={s.key} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-muted mb-1" htmlFor="ab-skill">
                    Навык проверки
                  </label>
                  <select
                    id="ab-skill"
                    value={checkSkill}
                    onChange={(e) => setCheckSkill(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary"
                  >
                    <option value="">Без навыка</option>
                    {(world?.skills ?? []).map((sk) => (
                      <option key={sk.key} value={sk.name}>
                        {sk.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Resource Cost & Bonuses */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <span className="block text-xs text-secondary">Стоимость в ресурсах</span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={costAmount}
                  onChange={(e) => setCostAmount(e.target.value)}
                  className="w-16 px-2.5 py-2 text-xs font-mono-data rounded-lg bg-surface border border-hairline text-primary"
                />
                <input
                  type="text"
                  list="cost-resources"
                  value={costResource}
                  onChange={(e) => setCostResource(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
                />
                <datalist id="cost-resources">
                  {(resources.length > 0 ? resources : world?.resources ?? []).map((r) => (
                    <option key={r.key} value={r.name} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-roll-bonus">
                Бонус «на бросок»
              </label>
              <input
                id="ab-roll-bonus"
                type="text"
                value={rollBonus}
                onChange={(e) => setRollBonus(e.target.value)}
                placeholder="Например, +2 или переброс"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
              />
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-scene-bonus">
                Бонус «на сцену»
              </label>
              <input
                id="ab-scene-bonus"
                type="text"
                value={sceneBonus}
                onChange={(e) => setSceneBonus(e.target.value)}
                placeholder="Например, +1 защита до отдыха"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
              />
            </div>
          </div>

          {/* Cooldown, Instant Effect & AOE */}
          <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-muted mb-1" htmlFor="ab-cooldown">
                  Перезарядка (кулдаун)
                </label>
                <select
                  id="ab-cooldown"
                  value={cooldownType}
                  onChange={(e) => setCooldownType(e.target.value as AbilityCooldownType)}
                  className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                >
                  {(Object.keys(COOLDOWN_TYPE_LABELS) as AbilityCooldownType[]).map((key) => (
                    <option key={key} value={key}>
                      {COOLDOWN_TYPE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
              {cooldownType === 'turns' && (
                <div>
                  <label className="block text-[11px] text-muted mb-1" htmlFor="ab-cd-turns">
                    Ходов до готовности
                  </label>
                  <input
                    id="ab-cd-turns"
                    type="number"
                    min={1}
                    max={20}
                    value={cooldownTurns}
                    onChange={(e) => setCooldownTurns(Math.max(1, Number(e.target.value) || 2))}
                    className="w-full px-3 py-1.5 font-mono-data rounded-lg bg-elevated border border-hairline text-primary"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={instantEffect}
                  onChange={(e) => setInstantEffect(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Мгновенно наложить эффект на этом ходу
              </label>
              <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAoe}
                  onChange={(e) => setIsAoe(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                AOE-атака (несколько целей)
              </label>
            </div>

            {instantEffect && (
              <input
                type="text"
                value={instantEffectName}
                onChange={(e) => setInstantEffectName(e.target.value)}
                placeholder="Название накладываемого эффекта (по умолчанию — по названию умения)"
                className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              />
            )}
          </div>

          {error && <p className="text-xs text-danger">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-accent"
            >
              Сохранить способность
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

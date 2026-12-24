import { useMemo, useState } from 'react';
import { Search, Wand2, X } from 'lucide-react';
import type {
  AbilityCooldownType,
  ApiSettings,
  GmBalanceReview,
  ResourceState,
  TechniqueType,
  WorldSchema,
  WorldTechniqueDef,
} from '../types/index.ts';
import { COOLDOWN_TYPE_LABELS } from '../services/combat.ts';
import {
  TECHNIQUE_TYPE_LABELS,
  reviewCustomEntityWithGm,
} from '../services/customItemReview.ts';
import type { CustomParamContext } from '../services/worldParamReview.ts';
import {
  ABILITY_ICON_OPTIONS,
  AbilityIcon,
  autoPickAbilityIcon,
} from './shared/AbilityIcons.tsx';
import { GmReviewControl } from './shared/CustomEntityHelpers.tsx';

interface NewAbilityModalProps {
  world: WorldSchema | undefined;
  resources: ResourceState[];
  existingCategories: string[];
  initialAbility?: WorldTechniqueDef;
  apiSettings?: ApiSettings;
  reviewContext?: CustomParamContext;
  onClose: () => void;
  onCreate: (ability: WorldTechniqueDef, saveToWorldCatalog?: boolean) => void;
  canSaveToWorldCatalog?: boolean;
}

const DEFAULT_CATEGORIES = ['Бой', 'Скрытность', 'Переговоры', 'Знания', 'Выживание', 'Особое'];

function splitCost(cost: string | undefined, fallbackRes: string): { amount: string; resource: string } {
  const trimmed = (cost ?? '').trim();
  if (!trimmed || trimmed === '0') return { amount: '0', resource: fallbackRes };
  const match = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (match) {
    return {
      amount: match[1] ?? '0',
      resource: (match[2] ?? '').trim() || fallbackRes,
    };
  }
  return { amount: '1', resource: trimmed };
}

export function NewAbilityModal({
  world,
  resources,
  existingCategories,
  initialAbility,
  apiSettings,
  reviewContext,
  onClose,
  onCreate,
  canSaveToWorldCatalog = false,
}: NewAbilityModalProps) {
  const isEditing = Boolean(initialAbility);
  const categoryOptions = useMemo(
    () => Array.from(new Set([...DEFAULT_CATEGORIES, ...existingCategories])),
    [existingCategories],
  );

  const fallbackRes = resources[0]?.name ?? world?.resources[0]?.name ?? 'Силы';
  const initialCost = splitCost(initialAbility?.cost, fallbackRes);

  const [name, setName] = useState(initialAbility?.name ?? '');
  const [category, setCategory] = useState(initialAbility?.category ?? categoryOptions[0] ?? 'Особое');
  const [techniqueType, setTechniqueType] = useState<TechniqueType>(
    initialAbility?.techniqueType ?? (initialAbility?.isAoe ? 'aoe' : 'attack'),
  );
  const [tagsText, setTagsText] = useState((initialAbility?.tags ?? []).join(', '));
  const [damageModifier, setDamageModifier] = useState(initialAbility?.damageModifier ?? '');
  const [iconId, setIconId] = useState(initialAbility?.icon ?? 'sparkles');
  const [iconSearch, setIconSearch] = useState('');
  const [judgeEffect, setJudgeEffect] = useState(initialAbility?.judgeEffect ?? '');
  const [narratorNote, setNarratorNote] = useState(initialAbility?.narratorNote ?? '');
  const [shortLine, setShortLine] = useState(
    initialAbility?.shortLine ?? initialAbility?.description ?? '',
  );
  const [judgeChooses, setJudgeChooses] = useState(
    !initialAbility?.checkStat || initialAbility.checkStat === 'Выберет судья',
  );
  const [checkStat, setCheckStat] = useState(
    initialAbility?.checkStat && initialAbility.checkStat !== 'Выберет судья'
      ? initialAbility.checkStat
      : world?.stats[0]?.name ?? '',
  );
  const [checkSkill, setCheckSkill] = useState(initialAbility?.checkSkill ?? world?.skills[0]?.name ?? '');
  const [costAmount, setCostAmount] = useState(initialCost.amount);
  const [costResource, setCostResource] = useState(initialCost.resource);
  const [rollBonus, setRollBonus] = useState(initialAbility?.rollBonus ?? '');
  const [sceneBonus, setSceneBonus] = useState(initialAbility?.sceneBonus ?? '');
  const [cooldownType, setCooldownType] = useState<AbilityCooldownType>(
    initialAbility?.cooldownType ?? 'none',
  );
  const [cooldownTurns, setCooldownTurns] = useState(initialAbility?.cooldownTurns ?? 2);
  const [instantEffect, setInstantEffect] = useState(Boolean(initialAbility?.instantEffect));
  const [instantEffectName, setInstantEffectName] = useState(initialAbility?.instantEffectName ?? '');
  const [isAoe, setIsAoe] = useState(Boolean(initialAbility?.isAoe || initialAbility?.techniqueType === 'aoe'));
  const [saveToCatalog, setSaveToCatalog] = useState(false);
  const [gmReview, setGmReview] = useState<GmBalanceReview | undefined>(initialAbility?.gmReview);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState('');

  const filteredIcons = useMemo(() => {
    const q = iconSearch.trim().toLowerCase();
    if (!q) return ABILITY_ICON_OPTIONS;
    return ABILITY_ICON_OPTIONS.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.keywords.includes(q),
    );
  }, [iconSearch]);

  const handleAutoPickIcon = () => {
    const picked = autoPickAbilityIcon(name, category, `${judgeEffect} ${shortLine} ${tagsText}`);
    setIconId(picked);
  };

  const resetReview = () => {
    if (gmReview) setGmReview(undefined);
  };

  const handleReviewWithGm = async () => {
    if (!name.trim()) {
      setError('Сначала укажите название приёма.');
      return;
    }
    setReviewing(true);
    try {
      const formattedCost =
        costAmount.trim() === '' || costAmount.trim() === '0'
          ? '0'
          : `${costAmount.trim()} ${costResource}`.trim();
      const review = await reviewCustomEntityWithGm(
        'technique',
        world,
        {
          name,
          description: shortLine || judgeEffect || narratorNote,
          cost: formattedCost,
          modifier: [rollBonus, damageModifier, sceneBonus].filter(Boolean).join('; ') || undefined,
          extra: `Тип: ${TECHNIQUE_TYPE_LABELS[techniqueType]}. Кулдаун: ${COOLDOWN_TYPE_LABELS[cooldownType]}${
            cooldownType === 'turns' ? ` (${cooldownTurns})` : ''
          }. Теги: ${tagsText || 'нет'}.`,
        },
        reviewContext,
        apiSettings,
      );
      setGmReview(review);
    } finally {
      setReviewing(false);
    }
  };

  const handleAcceptSuggestion = () => {
    if (!gmReview) return;
    if (gmReview.suggestedName) setName(gmReview.suggestedName);
    if (gmReview.suggestedDescription) setShortLine(gmReview.suggestedDescription);
    if (gmReview.suggestedCost !== undefined) {
      const parsed = splitCost(gmReview.suggestedCost, costResource);
      setCostAmount(parsed.amount);
      setCostResource(parsed.resource);
    }
    if (gmReview.suggestedModifier !== undefined) {
      setDamageModifier(gmReview.suggestedModifier);
    }
    setGmReview({
      status: 'approved',
      reason: 'Правка Ведущего принята.',
      appliedAdjustment: true,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Укажите название приёма.');
      return;
    }

    const numericCost = costAmount.trim();
    const formattedCost =
      numericCost === '' || numericCost === '0' ? '0' : `${numericCost} ${costResource}`.trim();

    const description =
      shortLine.trim() ||
      judgeEffect.trim() ||
      narratorNote.trim() ||
      'Авторский приём персонажа.';

    const parsedTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const ability: WorldTechniqueDef = {
      id: initialAbility?.id ?? `tq_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      category: category.trim() || 'Особое',
      techniqueType,
      tags: parsedTags.length > 0 ? parsedTags : undefined,
      damageModifier: damageModifier.trim() || undefined,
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
      cooldownRemaining: initialAbility?.cooldownRemaining,
      instantEffect,
      instantEffectName: instantEffect && instantEffectName.trim() ? instantEffectName.trim() : undefined,
      isAoe: isAoe || techniqueType === 'aoe',
      isCustom: initialAbility ? initialAbility.isCustom ?? true : true,
      gmReview,
    };

    onCreate(ability, canSaveToWorldCatalog && saveToCatalog);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Редактировать приём' : 'Новый приём'}
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-elevated border border-strong p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-primary">
              {isEditing ? 'Редактировать приём' : 'Новый приём / способность'}
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              Параметры приёма, теги, кулдаун, цена ресурса и заметки для судьи и рассказчика.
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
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
                  resetReview();
                }}
                placeholder="Например, Разбор печати"
                className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-type">
                Тип приёма
              </label>
              <select
                id="ab-type"
                value={techniqueType}
                onChange={(e) => {
                  const nextType = e.target.value as TechniqueType;
                  setTechniqueType(nextType);
                  if (nextType === 'aoe') setIsAoe(true);
                  resetReview();
                }}
                className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary"
              >
                {(Object.keys(TECHNIQUE_TYPE_LABELS) as TechniqueType[]).map((key) => (
                  <option key={key} value={key}>
                    {TECHNIQUE_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-tags">
                Теги (через запятую)
              </label>
              <input
                id="ab-tags"
                type="text"
                value={tagsText}
                onChange={(e) => {
                  setTagsText(e.target.value);
                  resetReview();
                }}
                placeholder="физический, огонь, скрытность"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
              />
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-dmg-mod">
                Модификатор проверки / урона
              </label>
              <input
                id="ab-dmg-mod"
                type="text"
                value={damageModifier}
                onChange={(e) => {
                  setDamageModifier(e.target.value);
                  resetReview();
                }}
                placeholder="+2 к атаке, +1 ст. огнём"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
              />
            </div>
          </div>

          {/* Icon Picker */}
          <div className="space-y-2">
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
                    className={`h-8 rounded-lg border flex items-center justify-center transition-colors ${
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
              Описание / эффект (кратко)
            </label>
            <input
              id="ab-short"
              type="text"
              value={shortLine}
              onChange={(e) => {
                setShortLine(e.target.value);
                resetReview();
              }}
              placeholder="Одно предложение: суть приёма и эффект."
              className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="ab-judge">
                Эффект для судьи
              </label>
              <textarea
                id="ab-judge"
                rows={2}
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
                rows={2}
                value={narratorNote}
                onChange={(e) => setNarratorNote(e.target.value)}
                placeholder="Как выглядит движение, интонация, детали сцены…"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          {/* Check Stat & Skill */}
          <div className="p-3.5 rounded-xl bg-surface border border-hairline space-y-2.5">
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs text-secondary">Стоимость ресурса</span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={costAmount}
                  onChange={(e) => {
                    setCostAmount(e.target.value);
                    resetReview();
                  }}
                  className="w-16 px-2 py-2 text-xs font-mono-data rounded-lg bg-surface border border-hairline text-primary"
                />
                <input
                  type="text"
                  list="cost-resources"
                  value={costResource}
                  onChange={(e) => {
                    setCostResource(e.target.value);
                    resetReview();
                  }}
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
                onChange={(e) => {
                  setRollBonus(e.target.value);
                  resetReview();
                }}
                placeholder="+2 или переброс"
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
                onChange={(e) => {
                  setSceneBonus(e.target.value);
                  resetReview();
                }}
                placeholder="+1 защита до отдыха"
                className="w-full px-3 py-2 text-xs rounded-lg bg-surface border border-hairline text-primary"
              />
            </div>
          </div>

          {/* Cooldown, Instant Effect & AOE */}
          <div className="p-3.5 rounded-xl bg-surface border border-hairline space-y-2.5 text-xs">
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
                Мгновенный эффект на этом ходу
              </label>
              <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAoe || techniqueType === 'aoe'}
                  onChange={(e) => setIsAoe(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                AOE (несколько целей)
              </label>
            </div>

            {instantEffect && (
              <input
                type="text"
                value={instantEffectName}
                onChange={(e) => setInstantEffectName(e.target.value)}
                placeholder="Название накладываемого эффекта"
                className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
              />
            )}
          </div>

          <GmReviewControl
            review={gmReview}
            reviewing={reviewing}
            disabled={!name.trim()}
            onReview={() => void handleReviewWithGm()}
            onAcceptSuggestion={handleAcceptSuggestion}
          />

          {canSaveToWorldCatalog && (
            <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={saveToCatalog}
                onChange={(e) => setSaveToCatalog(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Сохранить в общий каталог умений мира «{world?.title ?? 'текущего'}»
            </label>
          )}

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
              {isEditing ? 'Сохранить изменения' : 'Добавить приём'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

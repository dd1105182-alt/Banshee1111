import { useMemo, useState } from 'react';
import { Check, Loader2, Sparkles, ArrowRight, RotateCcw } from 'lucide-react';
import type {
  ApiSettings,
  CreationOptionDef,
  WorldSchema,
} from '../types/index.ts';
import type { BuilderDraft } from '../services/pipeline.ts';
import {
  clampNumber,
  generateBuilderChoicesWithAi,
  getEffectiveCreationSchema,
  getStatMasteryInfo,
  type BuilderChoiceCategory,
} from '../services/creationSchema.ts';

interface GuidedBuilderModeProps {
  world: WorldSchema;
  draft: BuilderDraft;
  apiSettings?: ApiSettings;
  onUpdateDraft: (updater: (prev: BuilderDraft) => BuilderDraft) => void;
  onSwitchToManual: () => void;
  onComplete: (draft: BuilderDraft) => void;
}

const GUIDED_STEPS: { key: BuilderChoiceCategory; title: string; subtitle: string; optional?: boolean }[] = [
  {
    key: 'origins',
    title: 'Предыстория (Origin)',
    subtitle: 'Кто ваш герой до начала истории и какой опыт он приносит с собой.',
  },
  {
    key: 'combatStyles',
    title: 'Стиль боя и решений',
    subtitle: 'Как герой привык выходить из конфликтов, опасностей и переговоров.',
  },
  {
    key: 'weaknesses',
    title: 'Слабость / цена',
    subtitle: 'Необязательный штрих: даёт характерный крючок для Ведущего и небольшой перекос статов.',
    optional: true,
  },
];

export function GuidedBuilderMode({
  world,
  draft,
  apiSettings,
  onUpdateDraft,
  onSwitchToManual,
  onComplete,
}: GuidedBuilderModeProps) {
  const baseSchema = useMemo(() => getEffectiveCreationSchema(world), [world]);

  const [stepIdx, setStepIdx] = useState(0);
  const [extraOptions, setExtraOptions] = useState<Record<BuilderChoiceCategory, CreationOptionDef[]>>({
    origins: [],
    combatStyles: [],
    weaknesses: [],
  });
  const [selectedIds, setSelectedIds] = useState<Record<BuilderChoiceCategory, string | undefined>>({
    origins: draft.originId,
    combatStyles: draft.combatStyleId,
    weaknesses: draft.weaknessId,
  });
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState(false);

  const activeStep = GUIDED_STEPS[stepIdx];
  const statDefsByKey = useMemo(
    () => new Map(baseSchema.stats.map((s) => [s.key, s])),
    [baseSchema.stats],
  );
  const skillDefsByKey = useMemo(
    () => new Map(baseSchema.skills.map((sk) => [sk.key, sk])),
    [baseSchema.skills],
  );

  const optionsByCategory = useMemo(
    (): Record<BuilderChoiceCategory, CreationOptionDef[]> => ({
      origins: [...baseSchema.origins, ...extraOptions.origins],
      combatStyles: [...baseSchema.combatStyles, ...extraOptions.combatStyles],
      weaknesses: [...baseSchema.weaknesses, ...extraOptions.weaknesses],
    }),
    [baseSchema, extraOptions],
  );

  const activeOptions = optionsByCategory[activeStep.key];

  const selectedChoices = useMemo(() => {
    const pick = (cat: BuilderChoiceCategory) =>
      optionsByCategory[cat].find((o) => o.id === selectedIds[cat]);
    return {
      origins: pick('origins'),
      combatStyles: pick('combatStyles'),
      weaknesses: pick('weaknesses'),
    };
  }, [optionsByCategory, selectedIds]);

  const previewDeltas = useMemo(() => {
    const statDeltas: Record<string, number> = {};
    const skillDeltas: Record<string, number> = {};
    const tags = new Set<string>();
    const items: NonNullable<CreationOptionDef['items']> = [];
    const drawbacks: string[] = [];

    for (const cat of ['origins', 'combatStyles', 'weaknesses'] as BuilderChoiceCategory[]) {
      const choice = selectedChoices[cat];
      if (!choice) continue;
      if (choice.deltaStats) {
        for (const [k, v] of Object.entries(choice.deltaStats)) {
          if (statDefsByKey.has(k)) {
            statDeltas[k] = (statDeltas[k] ?? 0) + v;
          }
        }
      }
      if (choice.deltaSkills) {
        for (const [k, v] of Object.entries(choice.deltaSkills)) {
          if (skillDefsByKey.has(k)) {
            skillDeltas[k] = (skillDeltas[k] ?? 0) + v;
          }
        }
      }
      (choice.tags ?? []).forEach((t) => tags.add(t));
      (choice.items ?? []).forEach((it) => items.push(it));
      if (choice.drawback) drawbacks.push(choice.drawback);
    }

    return {
      statDeltas,
      skillDeltas,
      tags: Array.from(tags),
      items,
      drawbacks,
    };
  }, [selectedChoices, statDefsByKey, skillDefsByKey]);

  const handleGenerateMore = async () => {
    setGenerating(true);
    setNotice(null);
    try {
      const res = await generateBuilderChoicesWithAi(
        world,
        activeStep.key,
        activeOptions,
        apiSettings,
      );
      setExtraOptions((prev) => ({
        ...prev,
        [activeStep.key]: [...prev[activeStep.key], ...res.options],
      }));
      setNotice(
        res.warning
          ? res.warning
          : res.usedLiveModel
            ? 'Модель предложила 3 новых варианта под этот мир.'
            : 'Добавлено 3 новых варианта.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleApplyToDraft = () => {
    onUpdateDraft((prev) => {
      const nextStats: Record<string, number> = { ...prev.stats };
      for (const s of baseSchema.stats) {
        const delta = previewDeltas.statDeltas[s.key] ?? 0;
        const baseVal = prev.stats[s.key] ?? s.defaultValue;
        nextStats[s.key] = clampNumber(baseVal + delta, s.min, s.max);
      }

      const nextSkills: Record<string, number> = { ...prev.skills };
      for (const sk of baseSchema.skills) {
        const delta = previewDeltas.skillDeltas[sk.key] ?? 0;
        const baseVal = prev.skills[sk.key] ?? 0;
        nextSkills[sk.key] = clampNumber(baseVal + delta, 0, 10);
      }

      const existingInv = prev.customInventory ?? [];
      const existingNames = new Set(existingInv.map((i) => i.name.toLowerCase()));
      const newItems = previewDeltas.items
        .filter((it) => !existingNames.has(it.name.toLowerCase()))
        .map((it, idx) => ({
          ...it,
          id: `${it.id}_${Date.now()}_${idx}`,
          quantity: it.quantity ?? 1,
          isCustom: true,
        }));

      const nextTags = Array.from(
        new Set([...(prev.appearanceTags ?? []), ...previewDeltas.tags]),
      );

      const bioParts = [prev.bio.trim()].filter(Boolean);
      if (selectedChoices.origins && !prev.bio.includes(selectedChoices.origins.name)) {
        bioParts.push(`Предыстория: ${selectedChoices.origins.name} — ${selectedChoices.origins.description}`);
      }
      if (selectedChoices.combatStyles && !prev.bio.includes(selectedChoices.combatStyles.name)) {
        bioParts.push(`Стиль: ${selectedChoices.combatStyles.name}.`);
      }
      if (selectedChoices.weaknesses?.drawback && !prev.bio.includes(selectedChoices.weaknesses.drawback)) {
        bioParts.push(`Цена/слабость: ${selectedChoices.weaknesses.drawback}`);
      }

      return {
        ...prev,
        originId: selectedChoices.origins?.id ?? prev.originId,
        combatStyleId: selectedChoices.combatStyles?.id ?? prev.combatStyleId,
        weaknessId: selectedChoices.weaknesses?.id ?? prev.weaknessId,
        title: prev.title.trim() || selectedChoices.origins?.name || prev.title,
        stats: nextStats,
        skills: nextSkills,
        appearanceTags: nextTags.length > 0 ? nextTags : prev.appearanceTags,
        customInventory: newItems.length > 0 ? [...existingInv, ...newItems] : existingInv,
        bio: bioParts.join('\n'),
      };
    });
    setAppliedBanner(true);
    setNotice('Выбранные бонусы, теги и предметы применены к общему черновику.');
  };

  const handleResetSelection = () => {
    setSelectedIds({ origins: undefined, combatStyles: undefined, weaknesses: undefined });
    setAppliedBanner(false);
    setNotice(null);
  };

  const hasAnySelection = Boolean(
    selectedChoices.origins || selectedChoices.combatStyles || selectedChoices.weaknesses,
  );

  return (
    <div className="space-y-6">
      {/* Guided steps header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {GUIDED_STEPS.map((st, idx) => {
            const done = Boolean(selectedIds[st.key]);
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => setStepIdx(idx)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors ${
                  idx === stepIdx
                    ? 'bg-accent font-medium'
                    : done
                      ? 'bg-elevated border border-accent/40 text-primary'
                      : 'bg-surface border border-hairline text-secondary hover:text-primary'
                }`}
              >
                {done && <Check className="w-3 h-3" />}
                {idx + 1}. {st.title}
                {st.optional && <span className="opacity-70 text-[10px]">(опц.)</span>}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleResetSelection}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-muted hover:text-primary"
        >
          <RotateCcw className="w-3 h-3" />
          Сбросить выборы
        </button>
      </div>

      {/* Main layout: options + preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold text-primary">
                {activeStep.title}
              </h2>
              <p className="mt-1 text-xs text-secondary">{activeStep.subtitle}</p>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateMore()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-accent/50 bg-accent/10 hover:bg-accent/20 text-accent transition-colors disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Придумать ещё 3 варианта
            </button>
          </div>

          {notice && (
            <p className="text-xs px-3 py-2 rounded-lg border border-hairline bg-elevated text-secondary">
              {notice}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeOptions.map((opt) => {
              const selected = selectedIds[activeStep.key] === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedIds((prev) => ({
                      ...prev,
                      [activeStep.key]: selected ? undefined : opt.id,
                    }));
                    setAppliedBanner(false);
                  }}
                  className={`text-left p-4 rounded-xl border transition-colors space-y-2 ${
                    selected
                      ? 'border-accent bg-accent/10'
                      : 'border-hairline bg-surface hover:bg-elevated'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-primary">{opt.name}</p>
                    {selected && (
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-accent shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-secondary leading-relaxed">{opt.description}</p>
                  {opt.drawback && (
                    <p className="text-[11px] text-warning">Цена: {opt.drawback}</p>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {opt.deltaStats &&
                      Object.entries(opt.deltaStats).map(([k, v]) => (
                        <span
                          key={k}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono-data ${
                            v > 0
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {statDefsByKey.get(k)?.name ?? k} {v > 0 ? `+${v}` : v}
                        </span>
                      ))}
                    {opt.deltaSkills &&
                      Object.entries(opt.deltaSkills).map(([k, v]) => (
                        <span
                          key={k}
                          className="px-2 py-0.5 rounded text-[10px] font-mono-data bg-elevated text-secondary"
                        >
                          {skillDefsByKey.get(k)?.name ?? k} {v > 0 ? `+${v}` : v}
                        </span>
                      ))}
                    {(opt.tags ?? []).map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded text-[10px] border border-hairline text-muted"
                      >
                        #{t}
                      </span>
                    ))}
                    {opt.isCustom && (
                      <span className="px-2 py-0.5 rounded text-[10px] bg-accent/15 text-accent">
                        ИИ
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-primary disabled:opacity-40"
            >
              Назад
            </button>
            {stepIdx < GUIDED_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.min(GUIDED_STEPS.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-accent"
              >
                Дальше
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleApplyToDraft}
                disabled={!hasAnySelection}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                Применить к черновику
              </button>
            )}
          </div>
        </div>

        {/* Delta preview card */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="p-4 rounded-xl bg-surface border border-hairline space-y-4 sticky top-6">
            <div>
              <h3 className="text-sm font-semibold text-primary">Предпросмотр изменений</h3>
              <p className="text-[11px] text-muted mt-0.5">
                Проверьте сдвиги статов, тегов и предметов перед применением к общему черновику.
              </p>
            </div>

            <div className="space-y-2 border-t border-hairline pt-3">
              <p className="text-[11px] font-medium text-secondary">Имя и образ</p>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => onUpdateDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Имя героя (напр. Элиас)"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated text-primary placeholder:text-muted"
              />
            </div>

            <div className="space-y-1.5 border-t border-hairline pt-3">
              <p className="text-[11px] font-medium text-secondary">Выбранные этапы</p>
              {GUIDED_STEPS.map((st) => {
                const c = selectedChoices[st.key];
                return (
                  <div key={st.key} className="text-xs flex items-center justify-between gap-2">
                    <span className="text-muted">{st.title}:</span>
                    <span className={c ? 'text-primary font-medium text-right' : 'text-muted italic'}>
                      {c ? c.name : 'не выбрано'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5 border-t border-hairline pt-3">
              <p className="text-[11px] font-medium text-secondary">Сдвиг характеристик</p>
              {Object.keys(previewDeltas.statDeltas).length === 0 ? (
                <p className="text-[11px] text-muted">Пока нет изменений статов.</p>
              ) : (
                <div className="space-y-1.5">
                  {Object.entries(previewDeltas.statDeltas).map(([k, delta]) => {
                    const def = statDefsByKey.get(k);
                    if (!def) return null;
                    const beforeVal = draft.stats[k] ?? def.defaultValue;
                    const afterVal = clampNumber(beforeVal + delta, def.min, def.max);
                    const tierInfo = getStatMasteryInfo(def.name, afterVal, baseSchema.statTiers);
                    return (
                      <div key={k} className="text-xs flex items-center justify-between gap-2">
                        <span className="text-secondary">{def.name}</span>
                        <span className="font-mono-data text-primary">
                          {beforeVal} → {afterVal}{' '}
                          <span className={delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            ({delta >= 0 ? `+${delta}` : delta})
                          </span>{' '}
                          <span className="text-[10px] text-muted">· {tierInfo.tier.label}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {previewDeltas.tags.length > 0 && (
              <div className="space-y-1.5 border-t border-hairline pt-3">
                <p className="text-[11px] font-medium text-secondary">Новые теги</p>
                <div className="flex flex-wrap gap-1.5">
                  {previewDeltas.tags.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded text-[10px] bg-elevated border border-hairline text-primary"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {previewDeltas.items.length > 0 && (
              <div className="space-y-1 border-t border-hairline pt-3">
                <p className="text-[11px] font-medium text-secondary">Будут добавлены предметы</p>
                <ul className="text-xs text-primary space-y-1 list-disc list-inside">
                  {previewDeltas.items.map((it) => (
                    <li key={it.id}>{it.name}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2 border-t border-hairline pt-3">
              <button
                type="button"
                onClick={handleApplyToDraft}
                disabled={!hasAnySelection}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                {appliedBanner ? 'Применено (можно обновить)' : 'Применить изменения'}
              </button>
              <button
                type="button"
                onClick={onSwitchToManual}
                className="w-full px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
              >
                Доработать вручную («Полностью сам»)
              </button>
              <button
                type="button"
                onClick={() => onComplete(draft)}
                className="w-full px-4 py-2 text-xs font-medium rounded-lg border border-accent/40 text-accent hover:bg-accent/10"
              >
                Начать игру с текущим черновиком
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

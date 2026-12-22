import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react';
import { EQUIPMENT_SLOTS, type EquipmentSlotKey, type WorldSchema } from '../types/index.ts';
import { WORLD_IMAGES } from '../data/worlds.ts';
import type { BuilderDraft } from '../services/pipeline.ts';
import { SafePortrait } from './shared/AvatarFallback.tsx';
import {
  CollapsibleModulesPanel,
  DifficultyAndIronManPanel,
} from './StartRulesPanel.tsx';

const STEPS = [
  'Имя и лицо',
  'Кто этот человек',
  'Параметры мира',
  'Характеристики',
  'Навыки',
  'Снаряжение и ресурсы',
  'Приёмы',
  'Задания',
  'Проверить и начать',
];

const PORTRAIT_PRESETS = [
  { id: 'p1', label: 'Странник', url: WORLD_IMAGES.protagonist },
  { id: 'p2', label: 'Смотритель', url: WORLD_IMAGES.warden },
];

interface CharacterBuilderViewProps {
  world: WorldSchema;
  onCancel: () => void;
  onComplete: (draft: BuilderDraft) => void;
}

export function CharacterBuilderView({
  world,
  onCancel,
  onComplete,
}: CharacterBuilderViewProps) {
  const [step, setStep] = useState(0);
  const [techCategory, setTechCategory] = useState('Все');
  const [techSearch, setTechSearch] = useState('');

  const [draft, setDraft] = useState<BuilderDraft>(() => {
    const worldParams: Record<string, string> = {};
    world.worldParams.forEach((group) => {
      if (group.options[0]) worldParams[group.key] = group.options[0].label;
    });

    const stats: Record<string, number> = {};
    world.stats.forEach((s) => {
      stats[s.key] = s.defaultValue;
    });

    const skills: Record<string, number> = {};
    world.skills.forEach((sk) => {
      skills[sk.key] = 0;
    });

    const equipment: Partial<Record<EquipmentSlotKey, string>> = {};
    EQUIPMENT_SLOTS.forEach((slot) => {
      const first = world.equipmentOptions[slot.key]?.[0];
      if (first) equipment[slot.key] = first.id;
    });

    const resources: Record<string, number> = {};
    world.resources.forEach((r) => {
      resources[r.key] = r.initial;
    });

    return {
      name: '',
      title: '',
      bio: '',
      personality: '',
      appearance: '',
      portraitUrl: WORLD_IMAGES.protagonist,
      worldParams,
      stats,
      skills,
      equipment,
      resources,
      selectedTechniqueIds: world.techniques.slice(0, 2).map((t) => t.id),
      selectedQuestIds: world.startingQuests[0] ? [world.startingQuests[0].id] : [],
      generateOpening: true,
      difficulty: world.defaultModules?.ironMan
        ? 'nightmare'
        : world.defaultModules?.difficulty ?? 'medium',
      ironMan: Boolean(world.defaultModules?.ironMan),
      lifestyleEnabled: world.defaultModules?.lifestyleEnabled ?? false,
      familyTreeEnabled: world.defaultModules?.familyTreeEnabled ?? false,
      relayEnabled: world.defaultModules?.relayEnabled ?? true,
      mercyEnabled: world.defaultModules?.mercyEnabled ?? true,
      mercyChance: world.defaultModules?.mercyChance ?? 35,
      gachaSystem: world.defaultModules?.worldRuleToggles?.gachaSystem ?? false,
      antiMetagame: world.defaultModules?.worldRuleToggles?.antiMetagame ?? true,
    };
  });

  const statsSpent = world.stats.reduce(
    (sum, s) => sum + ((draft.stats[s.key] ?? s.defaultValue) - s.defaultValue),
    0,
  );
  const statsRemaining = world.statPointsBudget - statsSpent;

  const skillsSpent = world.skills.reduce(
    (sum, sk) => sum + (draft.skills[sk.key] ?? 0),
    0,
  );
  const skillsRemaining = world.skillPointsBudget - skillsSpent;

  const categories = useMemo(() => {
    const unique = Array.from(new Set(world.techniques.map((t) => t.category)));
    return ['Все', ...unique];
  }, [world.techniques]);

  const filteredTechniques = useMemo(() => {
    return world.techniques.filter((t) => {
      const matchCat = techCategory === 'Все' || t.category === techCategory;
      const q = techSearch.trim().toLowerCase();
      const matchSearch =
        !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [world.techniques, techCategory, techSearch]);

  const adjustStat = (key: string, delta: number, min: number, max: number) => {
    const current = draft.stats[key] ?? min;
    const next = current + delta;
    if (next < min || next > max) return;
    if (delta > 0 && statsRemaining <= 0) return;
    setDraft((prev) => ({ ...prev, stats: { ...prev.stats, [key]: next } }));
  };

  const adjustSkill = (key: string, delta: number) => {
    const current = draft.skills[key] ?? 0;
    const next = current + delta;
    if (next < 0 || next > 5) return;
    if (delta > 0 && skillsRemaining <= 0) return;
    setDraft((prev) => ({ ...prev, skills: { ...prev.skills, [key]: next } }));
  };

  const toggleTechnique = (id: string) => {
    setDraft((prev) => {
      const exists = prev.selectedTechniqueIds.includes(id);
      return {
        ...prev,
        selectedTechniqueIds: exists
          ? prev.selectedTechniqueIds.filter((item) => item !== id)
          : [...prev.selectedTechniqueIds, id],
      };
    });
  };

  const toggleQuest = (id: string) => {
    setDraft((prev) => {
      const exists = prev.selectedQuestIds.includes(id);
      return {
        ...prev,
        selectedQuestIds: exists
          ? prev.selectedQuestIds.filter((item) => item !== id)
          : [...prev.selectedQuestIds, id],
      };
    });
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <p className="text-xs text-muted">
            Конструктор «Свой лист»
            <span className="mx-1.5" aria-hidden="true">·</span>
            {world.title}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-primary">
            Шаг {step + 1} из 9. {STEPS[step]}
          </h1>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-secondary hover:text-primary transition-colors self-start sm:self-center whitespace-nowrap shrink-0"
        >
          Вернуться в хаб
        </button>
      </div>

      {/* Step bar */}
      <div className="flex items-center gap-1 overflow-x-auto pb-2">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            onClick={() => setStep(idx)}
            className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              idx === step
                ? 'bg-accent font-medium'
                : idx < step
                  ? 'bg-elevated text-primary'
                  : 'text-muted hover:text-primary hover:bg-surface'
            }`}
          >
            {idx + 1}. {label}
          </button>
        ))}
      </div>

      {/* Step Content */}
      <div className="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 min-h-[380px]">
        {step === 0 && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
            <div className="md:col-span-7 space-y-5">
              <div>
                <label className="block text-xs text-secondary mb-1.5" htmlFor="hero-name">
                  Имя персонажа
                </label>
                <input
                  id="hero-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Например, Алексей Ворон"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-xs text-secondary mb-1.5" htmlFor="hero-title">
                  Титул или занятие
                </label>
                <input
                  id="hero-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="Например, Картограф, наёмный писарь, дозорный"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <span className="block text-xs text-secondary mb-2">Выбор портрета</span>
                <div className="flex flex-wrap gap-3">
                  {PORTRAIT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDraft({ ...draft, portraitUrl: preset.url })}
                      className={`p-2 rounded-xl border transition-colors flex flex-col items-center gap-1.5 ${
                        draft.portraitUrl === preset.url
                          ? 'border-[var(--accent)] bg-accent-soft'
                          : 'border-hairline bg-elevated hover:bg-theme-hover'
                      }`}
                    >
                      <SafePortrait src={preset.url} alt={preset.label} name={preset.label} className="w-16 h-16" />
                      <span className="text-xs text-primary">{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="md:col-span-5 flex flex-col items-center justify-center border-t md:border-t-0 md:border-l border-hairline pt-6 md:pt-0 md:pl-8">
              <SafePortrait
                src={draft.portraitUrl}
                alt={draft.name || 'Портрет героя'}
                name={draft.name || 'Герой'}
                className="w-44 h-44"
              />
              <p className="mt-4 font-display text-2xl font-semibold text-primary">
                {draft.name.trim() || 'Безымянный странник'}
              </p>
              <p className="text-xs text-muted">{draft.title.trim() || 'Путник'}</p>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5 max-w-2xl">
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="hero-bio">
                Краткая биография
              </label>
              <textarea
                id="hero-bio"
                rows={4}
                value={draft.bio}
                onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
                placeholder="Откуда ваш герой родом и что привело его к началу истории?"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="hero-personality">
                Характер и привычки
              </label>
              <textarea
                id="hero-personality"
                rows={3}
                value={draft.personality}
                onChange={(e) => setDraft({ ...draft, personality: e.target.value })}
                placeholder="Как держится в споре, чего избегает, на что обращает внимание?"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="hero-appearance">
                Внешность
              </label>
              <textarea
                id="hero-appearance"
                rows={3}
                value={draft.appearance}
                onChange={(e) => setDraft({ ...draft, appearance: e.target.value })}
                placeholder="Осанка, приметы, манера одеваться."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-8">
            {world.worldParams.map((group) => (
              <div key={group.key} className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-primary">{group.label}</h2>
                  <p className="text-xs text-secondary">{group.description}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {group.options.map((option) => {
                    const selected = draft.worldParams[group.key] === option.label;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            worldParams: { ...prev.worldParams, [group.key]: option.label },
                          }))
                        }
                        className={`text-left p-4 rounded-xl border transition-colors ${
                          selected
                            ? 'border-[var(--accent)] bg-accent-soft'
                            : 'border-hairline bg-elevated hover:bg-theme-hover'
                        }`}
                      >
                        <p className="text-sm font-medium text-primary">{option.label}</p>
                        <p className="mt-1 text-xs text-secondary leading-relaxed">{option.summary}</p>
                        {option.bonus && (
                          <p className="mt-2 text-xs text-accent">{option.bonus}</p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-hairline pb-4">
              <p className="text-sm text-secondary">Распределите свободные очки характеристик из схемы мира.</p>
              <p className="text-sm font-mono-data text-primary">
                Осталось очков: <span className="text-accent font-semibold">{statsRemaining}</span>
              </p>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {world.stats.map((stat) => {
                const value = draft.stats[stat.key] ?? stat.defaultValue;
                return (
                  <div key={stat.key} className="py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-primary">{stat.name}</p>
                      <p className="text-xs text-secondary">{stat.description}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustStat(stat.key, -1, stat.min, stat.max)}
                        className="w-8 h-8 rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover"
                      >
                        −
                      </button>
                      <span className="w-8 text-center font-mono-data text-base font-semibold text-primary">
                        {value}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustStat(stat.key, 1, stat.min, stat.max)}
                        className="w-8 h-8 rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-hairline pb-4">
              <p className="text-sm text-secondary">Отметьте профильные навыки героя (макс. 5 на навык).</p>
              <p className="text-sm font-mono-data text-primary">
                Осталось очков: <span className="text-accent font-semibold">{skillsRemaining}</span>
              </p>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {world.skills.map((skill) => {
                const value = draft.skills[skill.key] ?? 0;
                const parentStat = world.stats.find((s) => s.key === skill.statKey)?.name ?? skill.statKey;
                return (
                  <div key={skill.key} className="py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-primary">
                        {skill.name}
                        <span className="ml-2 text-xs text-muted font-normal">{parentStat}</span>
                      </p>
                      <p className="text-xs text-secondary">{skill.description}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustSkill(skill.key, -1)}
                        className="w-8 h-8 rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover"
                      >
                        −
                      </button>
                      <span className="w-8 text-center font-mono-data text-base font-semibold text-primary">
                        {value}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustSkill(skill.key, 1)}
                        className="w-8 h-8 rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-8">
            <div>
              <h2 className="text-base font-semibold text-primary mb-4">Слоты снаряжения (9 позиций)</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {EQUIPMENT_SLOTS.map((slot) => {
                  const options = world.equipmentOptions[slot.key] ?? [];
                  return (
                    <div key={slot.key} className="space-y-1.5">
                      <label className="block text-xs text-secondary" htmlFor={`slot-${slot.key}`}>
                        {slot.label}
                      </label>
                      <select
                        id={`slot-${slot.key}`}
                        value={draft.equipment[slot.key] ?? ''}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            equipment: { ...prev.equipment, [slot.key]: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                      >
                        {options.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-hairline pt-6">
              <h2 className="text-base font-semibold text-primary mb-4">Ресурсы с лимитами</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {world.resources.map((res) => {
                  const current = draft.resources[res.key] ?? res.initial;
                  return (
                    <div key={res.key} className="p-4 rounded-xl bg-elevated border border-hairline space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-primary">{res.name}</span>
                        <span className="font-mono-data text-muted">
                          {res.min}–{res.max} {res.unit}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={res.min}
                        max={res.max}
                        value={current}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            resources: {
                              ...prev.resources,
                              [res.key]: Math.min(Math.max(Number(e.target.value) || res.min, res.min), res.max),
                            },
                          }))
                        }
                        className="w-full px-3 py-1.5 text-sm font-mono-data rounded-lg bg-surface border border-hairline text-primary"
                      />
                      <p className="text-[11px] text-muted">{res.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setTechCategory(cat)}
                    className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      techCategory === cat
                        ? 'bg-accent font-medium'
                        : 'bg-elevated text-secondary hover:text-primary'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={techSearch}
                  onChange={(e) => setTechSearch(e.target.value)}
                  placeholder="Поиск приёмов…"
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredTechniques.map((tech) => {
                const selected = draft.selectedTechniqueIds.includes(tech.id);
                return (
                  <button
                    key={tech.id}
                    type="button"
                    onClick={() => toggleTechnique(tech.id)}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-accent-soft'
                        : 'border-hairline bg-elevated hover:bg-theme-hover'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-primary">{tech.name}</p>
                        <p className="text-xs text-muted">
                          {tech.category}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          Цена: {tech.cost}
                        </p>
                      </div>
                      {selected && <Check className="w-4 h-4 text-accent shrink-0" />}
                    </div>
                    <p className="mt-2 text-xs text-secondary leading-relaxed">{tech.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-4">
            <p className="text-sm text-secondary">Выберите стартовые зацепки и поручения для первой сцены.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {world.startingQuests.map((quest) => {
                const selected = draft.selectedQuestIds.includes(quest.id);
                return (
                  <button
                    key={quest.id}
                    type="button"
                    onClick={() => toggleQuest(quest.id)}
                    className={`text-left p-5 rounded-xl border transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-accent-soft'
                        : 'border-hairline bg-elevated hover:bg-theme-hover'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-primary">{quest.title}</h3>
                      <span className="text-xs text-muted">{quest.difficulty}</span>
                    </div>
                    <p className="mt-2 text-xs text-secondary leading-relaxed">{quest.hook}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 border-b border-hairline pb-5">
              <SafePortrait
                src={draft.portraitUrl}
                alt={draft.name || 'Герой'}
                name={draft.name || 'Герой'}
                className="w-20 h-20"
              />
              <div>
                <h2 className="font-display text-3xl font-semibold text-primary">
                  {draft.name.trim() || 'Безымянный странник'}
                </h2>
                <p className="text-sm text-secondary">
                  {draft.title.trim() || 'Путник'}
                  <span className="mx-2" aria-hidden="true">·</span>
                  {world.title}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div className="space-y-2">
                <p className="font-semibold text-primary text-sm">Характеристики</p>
                <div className="space-y-1 font-mono-data">
                  {world.stats.map((s) => (
                    <div key={s.key} className="flex justify-between text-secondary">
                      <span>{s.name}</span>
                      <span className="text-primary">{draft.stats[s.key] ?? s.defaultValue}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="font-semibold text-primary text-sm">Выбрано</p>
                <p className="text-secondary">
                  Приёмов: {draft.selectedTechniqueIds.length}
                  <span className="mx-2" aria-hidden="true">·</span>
                  Заданий: {draft.selectedQuestIds.length}
                  <span className="mx-2" aria-hidden="true">·</span>
                  Слотов экипировки: {Object.keys(draft.equipment).length} / 9
                </p>
                <p className="text-secondary leading-relaxed">{draft.bio || 'Биография не заполнена.'}</p>
              </div>
            </div>

            <div className="space-y-4 pt-4 border-t border-hairline">
              <DifficultyAndIronManPanel
                mode="builder"
                difficulty={draft.ironMan ? 'nightmare' : draft.difficulty ?? 'medium'}
                ironMan={Boolean(draft.ironMan)}
                onChangeDifficulty={(next) => setDraft((prev) => ({ ...prev, difficulty: next }))}
                onToggleIronMan={(next) =>
                  setDraft((prev) => ({
                    ...prev,
                    ironMan: next,
                    difficulty: next ? 'nightmare' : prev.difficulty ?? 'medium',
                  }))
                }
              />

              <CollapsibleModulesPanel
                mode="builder"
                value={{
                  lifestyleEnabled: Boolean(draft.lifestyleEnabled),
                  familyTreeEnabled: Boolean(draft.familyTreeEnabled),
                  relayEnabled: draft.relayEnabled ?? true,
                  mercyEnabled: draft.mercyEnabled ?? true,
                  mercyChance: draft.mercyChance ?? 35,
                  gachaSystem: Boolean(draft.gachaSystem),
                  antiMetagame: draft.antiMetagame ?? true,
                }}
                onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
              />
            </div>

            <label className="flex items-center gap-3 pt-4 border-t border-hairline cursor-pointer">
              <input
                type="checkbox"
                checked={draft.generateOpening}
                onChange={(e) => setDraft({ ...draft, generateOpening: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span className="text-sm text-primary">Сгенерировать начало кампании автоматически</span>
            </label>
          </div>
        )}
      </div>

      {/* Footer Nav */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => (step === 0 ? onCancel() : setStep((s) => s - 1))}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {step === 0 ? 'Отмена' : 'Назад'}
        </button>

        {step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => setStep((s) => s + 1)}
            className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg bg-accent transition-colors"
          >
            Далее
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onComplete(draft)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-accent transition-colors"
          >
            Начать кампанию
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

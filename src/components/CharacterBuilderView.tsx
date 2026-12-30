import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FileJson,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EQUIPMENT_SLOTS,
  type ApiSettings,
  type CustomWorldParamEntry,
  type EquipmentItem,
  type EquipmentSlotKey,
  type ResourceState,
  type WorldParamGroup,
  type WorldSchema,
  type WorldTechniqueDef,
} from '../types/index.ts';
import { WORLD_IMAGES } from '../data/worlds.ts';
import type { BuilderDraft } from '../services/pipeline.ts';
import { TECHNIQUE_TYPE_LABELS } from '../services/customItemReview.ts';
import {
  CUSTOM_PARAM_STATUS_META,
  applyGmSuggestedParam,
  reviewCustomWorldParamWithGm,
  type CustomParamContext,
} from '../services/worldParamReview.ts';
import {
  downloadCharacterTemplateJson,
  parseCharacterDraftFromJson,
} from '../services/characterJsonImport.ts';
import { SafePortrait } from './shared/AvatarFallback.tsx';
import { AvatarUploader } from './shared/AvatarUploader.tsx';
import { RaceSelector } from './shared/RaceSelector.tsx';
import { GmReviewBadge } from './shared/CustomEntityHelpers.tsx';
import { CustomGearEditor } from './CustomGearEditor.tsx';
import { CustomResourceEditor } from './CustomResourceEditor.tsx';
import { IntimateBodyBlock } from './IntimateBodyBlock.tsx';
import { NewAbilityModal } from './NewAbilityModal.tsx';
import {
  CollapsibleModulesPanel,
  DifficultyAndIronManPanel,
} from './StartRulesPanel.tsx';
import { GuidedBuilderMode } from './GuidedBuilderMode.tsx';
import {
  clampNumber,
  getEffectiveCreationSchema,
  getStatMasteryInfo,
} from '../services/creationSchema.ts';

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
  apiSettings?: ApiSettings;
  onSaveWorld?: (world: WorldSchema) => void;
  onCancel: () => void;
  onComplete: (draft: BuilderDraft) => void;
}

export function CharacterBuilderView({
  world,
  apiSettings,
  onSaveWorld,
  onCancel,
  onComplete,
}: CharacterBuilderViewProps) {
  const [builderMode, setBuilderMode] = useState<'guided' | 'manual'>('manual');
  const [step, setStep] = useState(0);
  const creationSchema = useMemo(() => getEffectiveCreationSchema(world), [world]);
  const [techCategory, setTechCategory] = useState('Все');
  const [techSearch, setTechSearch] = useState('');
  const [customSelected, setCustomSelected] = useState<Record<string, boolean>>({});
  const [reviewingKeys, setReviewingKeys] = useState<Record<string, boolean>>({});
  const [autoReviewOnNext, setAutoReviewOnNext] = useState(false);
  const [abilityModalOpen, setAbilityModalOpen] = useState(false);
  const [editingAbility, setEditingAbility] = useState<WorldTechniqueDef | undefined>(undefined);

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
    const customEquipment: Partial<Record<EquipmentSlotKey, EquipmentItem>> = {};
    EQUIPMENT_SLOTS.forEach((slot) => {
      const first = world.equipmentOptions[slot.key]?.[0];
      if (first) {
        equipment[slot.key] = first.id;
        customEquipment[slot.key] = { ...first };
      }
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
      customEquipment,
      customInventory: [],
      resources,
      customResources: world.resources.map((r) => ({
        key: r.key,
        name: r.name,
        value: r.initial,
        min: r.min,
        max: r.max,
        unit: r.unit,
        recoveryRule: 'manual',
      })),
      selectedTechniqueIds: world.techniques.slice(0, 2).map((t) => t.id),
      customTechniques: [],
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

  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const [jsonPasteOpen, setJsonPasteOpen] = useState(false);
  const [jsonPasteText, setJsonPasteText] = useState('');
  const [jsonNotice, setJsonNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
    warnings?: string[];
  } | null>(null);
  const [unlimitedStats, setUnlimitedStats] = useState(false);

  const applyJsonText = (text: string) => {
    const result = parseCharacterDraftFromJson(text, world, draft);
    if (!result.ok) {
      setJsonNotice({ type: 'error', text: result.error });
      return;
    }
    setDraft(result.draft);
    if (Object.keys(result.customSelectedKeys).length > 0) {
      setCustomSelected((prev) => ({ ...prev, ...result.customSelectedKeys }));
    }
    setJsonNotice({
      type: 'ok',
      text: result.summary,
      warnings: result.warnings.length > 0 ? result.warnings : undefined,
    });
    setJsonPasteOpen(false);
    setJsonPasteText('');
  };

  const handleJsonFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      applyJsonText(content);
    } catch {
      setJsonNotice({
        type: 'error',
        text: 'Не удалось прочитать выбранный файл. Проверьте, что это текстовый JSON-файл.',
      });
    }
  };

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

  const allTechniques = useMemo(
    () => [...world.techniques, ...(draft.customTechniques ?? [])],
    [world.techniques, draft.customTechniques],
  );

  const categories = useMemo(() => {
    const unique = Array.from(new Set(allTechniques.map((t) => t.category)));
    return ['Все', ...unique];
  }, [allTechniques]);

  const filteredTechniques = useMemo(() => {
    return allTechniques.filter((t) => {
      const matchCat = techCategory === 'Все' || t.category === techCategory;
      const q = techSearch.trim().toLowerCase();
      const matchSearch =
        !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [allTechniques, techCategory, techSearch]);

  const reviewContext: CustomParamContext = {
    difficulty: draft.ironMan ? 'nightmare' : draft.difficulty ?? 'medium',
    ironMan: Boolean(draft.ironMan),
    lifestyleEnabled: Boolean(draft.lifestyleEnabled),
    familyTreeEnabled: Boolean(draft.familyTreeEnabled),
    gachaSystem: Boolean(draft.gachaSystem),
    antiMetagame: draft.antiMetagame ?? true,
  };

  const handleSaveCustomTechnique = (
    ability: WorldTechniqueDef,
    saveToWorldCatalog = false,
  ) => {
    setDraft((prev) => {
      const existing = prev.customTechniques ?? [];
      const existsInCustom = existing.some((t) => t.id === ability.id);
      const nextCustom = existsInCustom
        ? existing.map((t) => (t.id === ability.id ? ability : t))
        : [...existing, ability];
      const nextSelected = prev.selectedTechniqueIds.includes(ability.id)
        ? prev.selectedTechniqueIds
        : [...prev.selectedTechniqueIds, ability.id];
      return {
        ...prev,
        customTechniques: nextCustom,
        selectedTechniqueIds: nextSelected,
      };
    });

    if (saveToWorldCatalog && onSaveWorld) {
      const nextWorldTechs = world.techniques.some((t) => t.id === ability.id)
        ? world.techniques.map((t) => (t.id === ability.id ? ability : t))
        : [...world.techniques, ability];
      onSaveWorld({ ...world, techniques: nextWorldTechs });
    }

    setAbilityModalOpen(false);
    setEditingAbility(undefined);
  };

  const handleDeleteCustomTechnique = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      customTechniques: (prev.customTechniques ?? []).filter((t) => t.id !== id),
      selectedTechniqueIds: prev.selectedTechniqueIds.filter((tid) => tid !== id),
    }));
  };

  const effectiveEquipmentMap: Partial<Record<EquipmentSlotKey, EquipmentItem>> = useMemo(() => {
    const merged: Partial<Record<EquipmentSlotKey, EquipmentItem>> = {};
    for (const slot of EQUIPMENT_SLOTS) {
      const item = draft.customEquipment?.[slot.key];
      if (item) {
        merged[slot.key] = item;
      }
    }
    return merged;
  }, [draft.customEquipment]);

  const builderResources: ResourceState[] = useMemo(
    () =>
      draft.customResources ??
      world.resources.map((r) => ({
        key: r.key,
        name: r.name,
        value: draft.resources[r.key] ?? r.initial,
        min: r.min,
        max: r.max,
        unit: r.unit,
        recoveryRule: 'manual' as const,
      })),
    [draft.customResources, draft.resources, world.resources],
  );

  const adjustStat = (key: string, delta: number, min: number, max: number) => {
    const effectiveMax = unlimitedStats ? Math.max(999, max, world.maxStatCap ?? 0) : max;
    const effectiveMin = unlimitedStats ? Math.min(min, 0) : min;
    const current = draft.stats[key] ?? min;
    const next = clampNumber(current + delta, effectiveMin, effectiveMax);
    if (next === current) return;
    setDraft((prev) => ({ ...prev, stats: { ...prev.stats, [key]: next } }));
  };

  const setStatValue = (key: string, value: number, min: number, max: number) => {
    const effectiveMax = unlimitedStats ? Math.max(999, max, world.maxStatCap ?? 0) : max;
    const effectiveMin = unlimitedStats ? Math.min(min, 0) : min;
    const next = clampNumber(
      Math.round(Number.isFinite(value) ? value : effectiveMin),
      effectiveMin,
      effectiveMax,
    );
    setDraft((prev) => ({ ...prev, stats: { ...prev.stats, [key]: next } }));
  };

  const adjustSkill = (key: string, delta: number) => {
    const current = draft.skills[key] ?? 0;
    const next = current + delta;
    const skillCap = unlimitedStats ? Math.max(999, world.maxStatCap ?? 0) : 5;
    if (next < 0 || next > skillCap) return;
    if (!unlimitedStats && delta > 0 && skillsRemaining <= 0) return;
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

  const getCustomEntry = (group: WorldParamGroup): CustomWorldParamEntry => {
    const existing = draft.customWorldParams?.[group.key];
    if (existing) return existing;
    return {
      groupKey: group.key,
      groupLabel: group.label,
      name: '',
      description: '',
      bonus: '',
      status: 'unverified',
    };
  };

  const updateCustomEntry = (
    group: WorldParamGroup,
    patch: Partial<CustomWorldParamEntry>,
  ) => {
    const editedContent =
      'name' in patch || 'description' in patch || 'bonus' in patch;

    setDraft((prev) => {
      const base: CustomWorldParamEntry = prev.customWorldParams?.[group.key] ?? {
        groupKey: group.key,
        groupLabel: group.label,
        name: '',
        description: '',
        bonus: '',
        status: 'unverified',
      };
      const next: CustomWorldParamEntry = {
        ...base,
        ...patch,
        groupKey: group.key,
        groupLabel: group.label,
        ...(editedContent
          ? {
              status: 'unverified' as const,
              reviewReason: undefined,
              suggestedName: undefined,
              suggestedDescription: undefined,
              suggestedBonus: undefined,
              appliedAdjustment: false,
            }
          : {}),
      };
      return {
        ...prev,
        worldParams: {
          ...prev.worldParams,
          [group.key]: next.name.trim() || 'Свой вариант',
        },
        customWorldParams: {
          ...(prev.customWorldParams ?? {}),
          [group.key]: next,
        },
      };
    });
  };

  const handleReviewCustomGroup = async (group: WorldParamGroup) => {
    const entry = getCustomEntry(group);
    if (!entry.name.trim()) return;

    setReviewingKeys((prev) => ({ ...prev, [group.key]: true }));
    try {
      const reviewed = await reviewCustomWorldParamWithGm(
        world,
        group,
        entry,
        {
          difficulty: draft.difficulty ?? 'medium',
          ironMan: Boolean(draft.ironMan),
          lifestyleEnabled: Boolean(draft.lifestyleEnabled),
          familyTreeEnabled: Boolean(draft.familyTreeEnabled),
          gachaSystem: Boolean(draft.gachaSystem),
          antiMetagame: draft.antiMetagame ?? true,
        },
        apiSettings,
      );
      setDraft((prev) => ({
        ...prev,
        worldParams: {
          ...prev.worldParams,
          [group.key]: reviewed.name.trim() || 'Свой вариант',
        },
        customWorldParams: {
          ...(prev.customWorldParams ?? {}),
          [group.key]: reviewed,
        },
      }));
    } catch {
      setDraft((prev) => ({
        ...prev,
        customWorldParams: {
          ...(prev.customWorldParams ?? {}),
          [group.key]: {
            ...entry,
            status: 'unverified',
            reviewReason:
              'Не удалось выполнить проверку — вариант помечен как «Не проверено ИИ».',
          },
        },
      }));
    } finally {
      setReviewingKeys((prev) => ({ ...prev, [group.key]: false }));
    }
  };

  const handleNextStep = async () => {
    if (step === 2 && autoReviewOnNext) {
      const pendingGroups = world.worldParams.filter((group) => {
        if (!customSelected[group.key]) return false;
        const entry = getCustomEntry(group);
        return entry.name.trim().length > 0 && entry.status === 'unverified';
      });
      for (const group of pendingGroups) {
        try {
          await handleReviewCustomGroup(group);
        } catch {
          // Non-blocking fallback
        }
      }
    }
    setStep((s) => s + 1);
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

      {/* Mode switcher: Guided vs Manual sharing the same draft */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setBuilderMode('guided')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
            builderMode === 'guided'
              ? 'border-accent bg-accent'
              : 'border-hairline bg-surface hover:bg-elevated text-secondary hover:text-primary'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          По шагам и выборам
        </button>
        <button
          type="button"
          onClick={() => setBuilderMode('manual')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
            builderMode === 'manual'
              ? 'border-accent bg-accent'
              : 'border-hairline bg-surface hover:bg-elevated text-secondary hover:text-primary'
          }`}
        >
          <Pencil className="w-3.5 h-3.5" />
          Полностью сам (вручную)
        </button>
      </div>

      {/* Step bar (Manual mode) */}
      {builderMode === 'manual' && (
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
      )}

      {/* JSON template download & import bar */}
      <div className="p-3.5 rounded-xl bg-surface border border-hairline space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-secondary">
            <FileJson className="w-4 h-4 text-accent shrink-0" />
            <span>Быстрое заполнение черновика через JSON</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={jsonFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleJsonFileChange(e)}
              className="hidden"
              aria-label="Файл JSON персонажа"
            />
            <button
              type="button"
              onClick={() => downloadCharacterTemplateJson(world)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              <Download className="w-3.5 h-3.5" />
              Скачать пример JSON
            </button>
            <button
              type="button"
              onClick={() => jsonFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent font-medium"
            >
              <Upload className="w-3.5 h-3.5" />
              Загрузить JSON
            </button>
            <button
              type="button"
              onClick={() => setJsonPasteOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
            >
              {jsonPasteOpen ? 'Скрыть поле JSON' : 'Вставить JSON'}
            </button>
          </div>
        </div>

        {jsonPasteOpen && (
          <div className="space-y-2 pt-2 border-t border-hairline">
            <textarea
              rows={6}
              value={jsonPasteText}
              onChange={(e) => setJsonPasteText(e.target.value)}
              placeholder='Вставьте JSON-объект листа персонажа, например: { "name": "Кайра", "stats": { ... }, "inventory": [ ... ] }'
              className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary font-mono-data text-[11px] focus:outline-none focus:border-[var(--accent)]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setJsonPasteOpen(false);
                  setJsonPasteText('');
                }}
                className="px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-secondary hover:text-primary"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => applyJsonText(jsonPasteText)}
                className="px-3 py-1.5 rounded-lg bg-accent font-medium"
              >
                Применить JSON
              </button>
            </div>
          </div>
        )}

        {jsonNotice && (
          <div
            className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 ${
              jsonNotice.type === 'error'
                ? 'border-[var(--danger)] bg-elevated text-danger'
                : 'border-[var(--ok)] bg-elevated text-ok'
            }`}
            role="status"
          >
            <div className="space-y-1 min-w-0">
              <p>{jsonNotice.text}</p>
              {jsonNotice.warnings && jsonNotice.warnings.length > 0 && (
                <p className="text-[11px] text-secondary">
                  Предупреждения: {jsonNotice.warnings.join(' ')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setJsonNotice(null)}
              className="p-0.5 text-muted hover:text-primary shrink-0"
              aria-label="Скрыть уведомление"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {builderMode === 'guided' ? (
        <div className="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 min-h-[380px]">
          <GuidedBuilderMode
            world={world}
            draft={draft}
            apiSettings={apiSettings}
            onUpdateDraft={(updater) => setDraft(updater)}
            onSwitchToManual={() => setBuilderMode('manual')}
            onComplete={onComplete}
          />
        </div>
      ) : (
      <>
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
              <RaceSelector
                id="hero-race"
                label="Раса"
                value={draft.race ?? ''}
                onChange={(next) => setDraft({ ...draft, race: next })}
                inputClassName="w-full px-3.5 py-2.5 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
              <div>
                <span className="block text-xs text-secondary mb-2">Выбор готового портрета</span>
                <div className="flex flex-wrap gap-3">
                  {PORTRAIT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, portraitUrl: preset.url, avatarUrl: '' })
                      }
                      className={`p-2 rounded-xl border transition-colors flex flex-col items-center gap-1.5 ${
                        !draft.avatarUrl && draft.portraitUrl === preset.url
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
              <AvatarUploader
                src={draft.avatarUrl || draft.portraitUrl}
                name={draft.name || 'Герой'}
                sizeClass="w-40 h-40"
                roundedClass="rounded-2xl"
                onChange={(dataUrl) =>
                  setDraft({
                    ...draft,
                    avatarUrl: dataUrl,
                    portraitUrl: dataUrl,
                  })
                }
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
            <IntimateBodyBlock
              value={{
                isVirgin: draft.isVirgin,
                partnersCount: draft.partnersCount,
                sexualHistoryNote: draft.sexualHistoryNote,
                sexualHistorySecret: draft.sexualHistorySecret,
                bodyMeasurements: draft.bodyMeasurements,
              }}
              onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
            />
          </div>
        )}

        {step === 2 && (
          <div className="space-y-8">
            {world.worldParams.map((group) => {
              const isCustom = Boolean(customSelected[group.key]);
              const entry = getCustomEntry(group);
              const isReviewing = Boolean(reviewingKeys[group.key]);
              const statusMeta = CUSTOM_PARAM_STATUS_META[entry.status];

              return (
                <div key={group.key} className="space-y-3">
                  <div>
                    <h2 className="text-base font-semibold text-primary">{group.label}</h2>
                    <p className="text-xs text-secondary">{group.description}</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {group.options.map((option) => {
                      const selected = !isCustom && draft.worldParams[group.key] === option.label;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            setCustomSelected((prev) => ({ ...prev, [group.key]: false }));
                            setDraft((prev) => {
                              const nextCustom = { ...(prev.customWorldParams ?? {}) };
                              delete nextCustom[group.key];
                              return {
                                ...prev,
                                worldParams: { ...prev.worldParams, [group.key]: option.label },
                                customWorldParams: Object.keys(nextCustom).length > 0 ? nextCustom : undefined,
                              };
                            });
                          }}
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

                    {/* Custom Option Card */}
                    <button
                      type="button"
                      onClick={() => {
                        setCustomSelected((prev) => ({ ...prev, [group.key]: true }));
                        updateCustomEntry(group, {});
                      }}
                      className={`text-left p-4 rounded-xl border border-dashed transition-colors ${
                        isCustom
                          ? 'border-[var(--accent)] bg-accent-soft'
                          : 'border-strong bg-elevated/70 hover:bg-theme-hover'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-primary inline-flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-accent" />
                          Свой вариант
                        </p>
                        {isCustom && (
                          <span className={`px-2 py-0.5 text-[10px] rounded border ${statusMeta.badgeClass}`}>
                            {statusMeta.label}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-secondary leading-relaxed">
                        {isCustom && entry.name.trim()
                          ? entry.name.trim()
                          : 'Придумайте собственное название, описание и необязательный бонус.'}
                      </p>
                      {isCustom && entry.bonus?.trim() && (
                        <p className="mt-2 text-xs text-accent">{entry.bonus}</p>
                      )}
                    </button>
                  </div>

                  {/* Expanded Custom Option Editor */}
                  {isCustom && (
                    <div className="p-4 rounded-xl bg-elevated border border-hairline space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-primary">
                          Настройка своего варианта: {group.label}
                        </span>
                        <span className={`px-2.5 py-0.5 text-[11px] font-medium rounded-md border ${statusMeta.badgeClass}`}>
                          {statusMeta.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <label className="space-y-1 block">
                          <span className="text-muted">Название</span>
                          <input
                            type="text"
                            value={entry.name}
                            onChange={(e) => updateCustomEntry(group, { name: e.target.value })}
                            placeholder="Например: Беглый картограф"
                            className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                          />
                        </label>
                        <label className="space-y-1 block">
                          <span className="text-muted">Модификатор / бонус (необязательно)</span>
                          <input
                            type="text"
                            value={entry.bonus ?? ''}
                            onChange={(e) => updateCustomEntry(group, { bonus: e.target.value })}
                            placeholder="Например: +1 Разум или тег «В розыске»"
                            className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                          />
                        </label>
                      </div>

                      <label className="space-y-1 block text-xs">
                        <span className="text-muted">Краткое описание</span>
                        <textarea
                          rows={2}
                          value={entry.description}
                          onChange={(e) => updateCustomEntry(group, { description: e.target.value })}
                          placeholder="Как это влияет на прошлое героя, связи или положение в мире?"
                          className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isReviewing || !entry.name.trim()}
                          onClick={() => void handleReviewCustomGroup(group)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-accent disabled:opacity-50 transition-colors"
                        >
                          {isReviewing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          )}
                          {isReviewing ? 'Проверяем…' : 'Проверить у Ведущего'}
                        </button>
                      </div>

                      {entry.reviewReason && (
                        <p className="text-xs text-secondary leading-relaxed border-t border-hairline pt-2.5">
                          <strong className="text-primary font-medium">Комментарий:</strong>{' '}
                          {entry.reviewReason}
                        </p>
                      )}

                      {entry.status === 'adjusted' &&
                        (entry.suggestedName ||
                          entry.suggestedDescription ||
                          entry.suggestedBonus !== undefined) && (
                          <div className="p-3 rounded-lg bg-warn-soft/50 border border-[var(--warn)]/40 space-y-2 text-xs">
                            <p className="font-semibold text-warn">
                              Предложение Ведущего для баланса
                            </p>
                            {entry.suggestedName && (
                              <p className="text-primary">
                                <span className="text-muted">Название:</span> {entry.suggestedName}
                              </p>
                            )}
                            {entry.suggestedDescription && (
                              <p className="text-secondary">
                                <span className="text-muted">Описание:</span> {entry.suggestedDescription}
                              </p>
                            )}
                            {entry.suggestedBonus !== undefined && (
                              <p className="text-accent">
                                <span className="text-muted">Бонус/штраф:</span>{' '}
                                {entry.suggestedBonus || 'без модификатора'}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const applied = applyGmSuggestedParam(entry);
                                setDraft((prev) => ({
                                  ...prev,
                                  worldParams: {
                                    ...prev.worldParams,
                                    [group.key]: applied.name,
                                  },
                                  customWorldParams: {
                                    ...(prev.customWorldParams ?? {}),
                                    [group.key]: applied,
                                  },
                                }));
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Принять правку Ведущего
                            </button>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              );
            })}

            {Object.values(customSelected).some(Boolean) && (
              <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer pt-2 border-t border-hairline">
                <input
                  type="checkbox"
                  checked={autoReviewOnNext}
                  onChange={(e) => setAutoReviewOnNext(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Автоматически проверять непроверенные «Свои варианты» при нажатии «Далее» (не блокирует переход при ошибке)
              </label>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
              <p className="text-sm text-secondary">
                Прямой ввод или кнопки +/− для каждой характеристики (с учётом границ и рангов мастерства мира).
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-primary cursor-pointer px-2.5 py-1 rounded-lg border border-hairline bg-elevated">
                  <input
                    type="checkbox"
                    checked={unlimitedStats}
                    onChange={(e) => setUnlimitedStats(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Без лимита при создании
                </label>
                <p className="text-xs font-mono-data text-primary">
                  {unlimitedStats ? (
                    <span className="text-accent font-semibold">Свободный ввод (до {Math.max(999, world.maxStatCap ?? 0)})</span>
                  ) : (
                    <>
                      Рекомендованный остаток очков:{' '}
                      <span className={statsRemaining >= 0 ? 'text-accent font-semibold' : 'text-warning font-semibold'}>
                        {statsRemaining}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {creationSchema.stats.map((stat) => {
                const value = draft.stats[stat.key] ?? stat.defaultValue;
                const mastery = getStatMasteryInfo(stat.name, value, creationSchema.statTiers);
                const effectiveMax = unlimitedStats ? Math.max(999, stat.max, world.maxStatCap ?? 0) : stat.max;
                const effectiveMin = unlimitedStats ? Math.min(stat.min, 0) : stat.min;
                return (
                  <div key={stat.key} className="py-4 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-primary">{stat.name}</p>
                          <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-medium">
                            {mastery.tier.label}
                          </span>
                          <span className="text-[10px] text-muted font-mono-data">
                            [{effectiveMin}..{effectiveMax}]
                          </span>
                        </div>
                        <p className="text-xs text-secondary mt-0.5">{stat.description}</p>
                        <p className="text-[11px] text-muted mt-0.5">{mastery.tier.description}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustStat(stat.key, -1, stat.min, stat.max)}
                          className="w-8 h-8 rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover"
                          aria-label={`Уменьшить ${stat.name}`}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={effectiveMin}
                          max={effectiveMax}
                          value={value}
                          onChange={(e) =>
                            setStatValue(stat.key, Number(e.target.value), stat.min, stat.max)
                          }
                          aria-label={`Значение ${stat.name}`}
                          className="w-20 h-8 text-center rounded-lg border border-hairline bg-elevated font-mono-data text-sm font-semibold text-primary focus:outline-none focus:border-[var(--accent)]"
                        />
                        <button
                          type="button"
                          onClick={() => adjustStat(stat.key, 1, stat.min, stat.max)}
                          className="w-8 h-8 rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover"
                          aria-label={`Увеличить ${stat.name}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    {mastery.nextTier && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-elevated overflow-hidden">
                          <div
                            className="h-full bg-accent transition-all"
                            style={{ width: `${mastery.progressPct}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-muted whitespace-nowrap">
                          До «{mastery.nextTier.label}»: {mastery.pointsToNext}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
              <p className="text-sm text-secondary">
                {unlimitedStats
                  ? 'Свободный режим: навыки можно задавать без ограничения бюджета.'
                  : 'Отметьте профильные навыки героя (макс. 5 на навык).'}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-primary cursor-pointer px-2.5 py-1 rounded-lg border border-hairline bg-elevated">
                  <input
                    type="checkbox"
                    checked={unlimitedStats}
                    onChange={(e) => setUnlimitedStats(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Без лимита при создании
                </label>
                <p className="text-sm font-mono-data text-primary">
                  {unlimitedStats ? (
                    <span className="text-accent font-semibold">Без лимита очков</span>
                  ) : (
                    <>
                      Осталось очков: <span className="text-accent font-semibold">{skillsRemaining}</span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {world.skills.map((skill) => {
                const value = draft.skills[skill.key] ?? 0;
                const parentStat = world.stats.find((s) => s.key === skill.statKey)?.name ?? skill.statKey;
                const skillCap = unlimitedStats ? Math.max(999, world.maxStatCap ?? 0) : 5;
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
                      {unlimitedStats ? (
                        <input
                          type="number"
                          min={0}
                          max={skillCap}
                          value={value}
                          onChange={(e) => {
                            const parsed = Number(e.target.value);
                            const nextVal = Math.min(
                              skillCap,
                              Math.max(0, Math.round(Number.isFinite(parsed) ? parsed : 0)),
                            );
                            setDraft((prev) => ({
                              ...prev,
                              skills: { ...prev.skills, [skill.key]: nextVal },
                            }));
                          }}
                          aria-label={`Навык ${skill.name}`}
                          className="w-16 h-8 text-center rounded-lg border border-hairline bg-elevated font-mono-data text-sm font-semibold text-primary focus:outline-none focus:border-[var(--accent)]"
                        />
                      ) : (
                        <span className="w-8 text-center font-mono-data text-base font-semibold text-primary">
                          {value}
                        </span>
                      )}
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
              <h2 className="text-base font-semibold text-primary mb-4">Базовые слоты снаряжения (9 позиций)</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {EQUIPMENT_SLOTS.map((slot) => {
                  const options = world.equipmentOptions[slot.key] ?? [];
                  const currentItem = effectiveEquipmentMap[slot.key];
                  const isCustomSelected =
                    Boolean(currentItem) && !options.some((opt) => opt.id === currentItem?.id);
                  return (
                    <div key={slot.key} className="space-y-1.5">
                      <label className="block text-xs text-secondary" htmlFor={`slot-${slot.key}`}>
                        {slot.label}
                      </label>
                      <select
                        id={`slot-${slot.key}`}
                        value={currentItem?.id ?? ''}
                        onChange={(e) => {
                          const selectedId = e.target.value;
                          setDraft((prev) => {
                            const nextEq = { ...prev.equipment };
                            const nextCustomEq = { ...(prev.customEquipment ?? {}) };
                            if (!selectedId) {
                              delete nextEq[slot.key];
                              delete nextCustomEq[slot.key];
                            } else {
                              const found = options.find((opt) => opt.id === selectedId);
                              if (found) {
                                nextEq[slot.key] = found.id;
                                nextCustomEq[slot.key] = { ...found };
                              }
                            }
                            return {
                              ...prev,
                              equipment: nextEq,
                              customEquipment: nextCustomEq,
                            };
                          });
                        }}
                        className="w-full px-3 py-2 text-xs rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="">— Пусто —</option>
                        {isCustomSelected && currentItem && (
                          <option value={currentItem.id}>{currentItem.name} (свой)</option>
                        )}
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
              <CustomGearEditor
                equipment={effectiveEquipmentMap}
                inventory={draft.customInventory ?? []}
                world={world}
                apiSettings={apiSettings}
                reviewContext={reviewContext}
                heading="Свои предметы и инвентарь"
                onChange={({ equipment, inventory }) =>
                  setDraft((prev) => {
                    const nextEq: Partial<Record<EquipmentSlotKey, string>> = {};
                    EQUIPMENT_SLOTS.forEach((slot) => {
                      const item = equipment[slot.key];
                      const options = world.equipmentOptions[slot.key] ?? [];
                      if (item && options.some((opt) => opt.id === item.id)) {
                        nextEq[slot.key] = item.id;
                      }
                    });
                    return {
                      ...prev,
                      equipment: nextEq,
                      customEquipment: equipment,
                      customInventory: inventory,
                    };
                  })
                }
              />
            </div>

            <div className="border-t border-hairline pt-6">
              <CustomResourceEditor
                resources={builderResources}
                world={world}
                apiSettings={apiSettings}
                reviewContext={reviewContext}
                heading="Ресурсы и счётчики"
                onChange={(nextResources) =>
                  setDraft((prev) => {
                    const nextMap: Record<string, number> = {};
                    nextResources.forEach((r) => {
                      nextMap[r.key] = r.value;
                    });
                    return {
                      ...prev,
                      resources: nextMap,
                      customResources: nextResources,
                    };
                  })
                }
              />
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
              <div className="flex flex-wrap items-center gap-2">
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
                <button
                  type="button"
                  onClick={() => {
                    setEditingAbility(undefined);
                    setAbilityModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Добавить приём
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredTechniques.map((tech) => {
                const selected = draft.selectedTechniqueIds.includes(tech.id);
                const isCustom = Boolean(
                  (draft.customTechniques ?? []).some((ct) => ct.id === tech.id),
                );
                return (
                  <div
                    key={tech.id}
                    className={`p-4 rounded-xl border transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-accent-soft'
                        : 'border-hairline bg-elevated hover:bg-theme-hover'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleTechnique(tech.id)}
                        className="text-left flex-1 min-w-0"
                      >
                        <p className="text-sm font-medium text-primary">{tech.name}</p>
                        <p className="text-xs text-muted">
                          {tech.category}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          Цена: {tech.cost}
                        </p>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        {isCustom && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAbility(tech);
                                setAbilityModalOpen(true);
                              }}
                              className="p-1 rounded text-muted hover:text-primary"
                              aria-label={`Редактировать приём ${tech.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomTechnique(tech.id)}
                              className="p-1 rounded text-muted hover:text-danger"
                              aria-label={`Удалить приём ${tech.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {selected && <Check className="w-4 h-4 text-accent shrink-0" />}
                      </div>
                    </div>
                    <p
                      onClick={() => toggleTechnique(tech.id)}
                      className="mt-2 text-xs text-secondary leading-relaxed cursor-pointer"
                    >
                      {tech.description}
                    </p>
                    {(tech.techniqueType || (tech.tags && tech.tags.length > 0) || tech.gmReview) && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                        {tech.techniqueType && (
                          <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-primary">
                            {TECHNIQUE_TYPE_LABELS[tech.techniqueType]}
                          </span>
                        )}
                        {tech.tags?.map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-muted"
                          >
                            #{tag}
                          </span>
                        ))}
                        <GmReviewBadge review={tech.gmReview} />
                      </div>
                    )}
                  </div>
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
                src={draft.avatarUrl || draft.portraitUrl}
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
                  {draft.race?.trim() && (
                    <>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span className="text-primary">{draft.race.trim()}</span>
                    </>
                  )}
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
                  Слотов экипировки: {Object.keys(effectiveEquipmentMap).length} / 9
                  {(draft.customInventory?.length ?? 0) > 0 && (
                    <>
                      <span className="mx-2" aria-hidden="true">·</span>
                      В сумке: {draft.customInventory?.length}
                    </>
                  )}
                  <span className="mx-2" aria-hidden="true">·</span>
                  Ресурсов: {builderResources.length}
                </p>
                <p className="text-secondary leading-relaxed">{draft.bio || 'Биография не заполнена.'}</p>
                {Object.keys(draft.worldParams).length > 0 && (
                  <div className="pt-2 space-y-1">
                    {world.worldParams.map((g) => {
                      const val = draft.worldParams[g.key];
                      const custom = draft.customWorldParams?.[g.key];
                      if (!val) return null;
                      return (
                        <p key={g.key} className="text-[11px] text-secondary">
                          <span className="text-muted">{g.label}:</span>{' '}
                          <span className="text-primary font-medium">{val}</span>
                          {custom?.bonus ? <span className="text-accent"> ({custom.bonus})</span> : null}
                          {custom && (
                            <span className="ml-1.5 text-muted">
                              · {CUSTOM_PARAM_STATUS_META[custom.status].label}
                            </span>
                          )}
                        </p>
                      );
                    })}
                  </div>
                )}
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
            disabled={Object.values(reviewingKeys).some(Boolean)}
            onClick={() => void handleNextStep()}
            className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg bg-accent disabled:opacity-60 transition-colors"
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
      </>
      )}

      {abilityModalOpen && (
        <NewAbilityModal
          world={world}
          resources={builderResources}
          existingCategories={categories.filter((c) => c !== 'Все')}
          initialAbility={editingAbility}
          apiSettings={apiSettings}
          reviewContext={reviewContext}
          canSaveToWorldCatalog={Boolean(onSaveWorld)}
          onClose={() => {
            setAbilityModalOpen(false);
            setEditingAbility(undefined);
          }}
          onCreate={handleSaveCustomTechnique}
        />
      )}
    </div>
  );
}

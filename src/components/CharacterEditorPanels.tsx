import { useState } from 'react';
import { Lock, Plus, Shield, ShieldOff, Trash2, X } from 'lucide-react';
import type {
  AgentInstruction,
  ApiSettings,
  CharacterImportance,
  CharacterProfile,
  CharacterRelation,
  DamageModifier,
  EquipmentSlotKey,
  InstructionLifecycle,
  InstructionTargetAgent,
  NpcGoal,
  NpcGoalStatus,
  PregnancyStatus,
  RomanceLevel,
  ScheduleSlot,
  StatusEffect,
  WorldRealismSettings,
  WorldSchema,
  WoundIgnoreLevel,
  WoundIgnoreScope,
} from '../types/index.ts';
import { EQUIPMENT_SLOTS } from '../types/index.ts';
import { getCharacterAvatar } from '../services/avatar.ts';
import { getSocialReactionProfile } from '../services/worldSwitches.ts';
import type { CustomParamContext } from '../services/worldParamReview.ts';
import { AvatarUploader } from './shared/AvatarUploader.tsx';
import { RaceSelector } from './shared/RaceSelector.tsx';
import { CustomResourceEditor } from './CustomResourceEditor.tsx';
import { IntimateBodyBlock } from './IntimateBodyBlock.tsx';
import { NpcRomancePanel } from './NpcRomancePanel.tsx';
import { WoundSlotsPanel } from './WoundSlotsPanel.tsx';
import {
  DAMAGE_TYPE_PRESETS,
  INSTRUCTION_AGENT_LABELS,
  INSTRUCTION_LIFECYCLE_LABELS,
  stripEquippedInstructions,
} from '../services/combat.ts';
import { RELATION_TAGS, getRelationTagDescription } from '../data/relationTags.ts';
import {
  DEFAULT_FETISH_LABELS,
  MARITAL_STATUS_LABELS,
  MARITAL_STATUS_OPTIONS,
  createDefaultBodySensitivity,
  describeLibidoLevel,
  getMaritalStatusLabel,
  sanitizeMaritalStatus,
} from '../data/fetishCatalog.ts';
import {
  DEFAULT_STAT_TIERS,
  describeTrustScore,
  getEffectiveCreationSchema,
  getStatMasteryInfo,
} from '../services/creationSchema.ts';

const FEELING_FACET_RE =
  /тепло|влечен|привязан|любит|влюб|искра|оберега|верен|зависим|созависим|манипуляц|качел|рабств|подчин|боит|ревн|не доверя|одержим/i;
const UNHEALTHY_DYNAMIC_RE = /одержим|ревн|созависим|манипуляц|качел|зависим/i;

const IMPORTANCE_OPTIONS: { id: CharacterImportance; label: string }[] = [
  { id: 'background', label: 'Фоновый' },
  { id: 'secondary', label: 'Второстепенный' },
  { id: 'key', label: 'Ключевой' },
];

const DAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const GOAL_STATUS_LABELS: Record<NpcGoalStatus, string> = {
  active: 'Активна',
  closed: 'Закрыта',
  failed: 'Провалена',
  archived: 'В архиве',
  quiet: 'Затихла',
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

/* ---------------- FULL MANUAL PROFILE EDITOR ---------------- */

interface CharacterFullEditorProps {
  character: CharacterProfile;
  allCharacters: CharacterProfile[];
  world?: WorldSchema;
  onChange: (next: CharacterProfile) => void;
  worldCruelty?: number;
  allowPhysiqueStatBonus?: boolean;
  realismSettings?: WorldRealismSettings;
  antiMetagame?: boolean;
  romanceMode?: RomanceLevel;
  section?: 'all' | 'who' | 'family' | 'life' | 'abilities';
}

export function CharacterFullEditor({
  character,
  allCharacters,
  world,
  onChange,
  worldCruelty = 25,
  allowPhysiqueStatBonus = false,
  realismSettings,
  antiMetagame = true,
  romanceMode = 'off',
  section = 'all',
}: CharacterFullEditorProps) {
  const showWho = section === 'all' || section === 'who';
  const showFamily = section === 'all' || section === 'family';
  const showLife = section === 'all' || section === 'life';
  const showAbilities = section === 'all' || section === 'abilities';
  const [newTag, setNewTag] = useState('');
  const [newZoneLabel, setNewZoneLabel] = useState('');
  const [relTargetId, setRelTargetId] = useState('');
  const [relFacets, setRelFacets] = useState<string[]>([]);
  const [relNote, setRelNote] = useState('');
  const [relIsSecret, setRelIsSecret] = useState(false);
  const [relTrust, setRelTrust] = useState(0);
  const [relLocked, setRelLocked] = useState(false);
  const [activeTagHint, setActiveTagHint] = useState<string | null>(null);
  const creationSchema = world ? getEffectiveCreationSchema(world) : null;

  const [slotDays, setSlotDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [slotFrom, setSlotFrom] = useState(8);
  const [slotTo, setSlotTo] = useState(18);
  const [slotActivity, setSlotActivity] = useState('');
  const [slotPlace, setSlotPlace] = useState('');

  const [goalTitle, setGoalTitle] = useState('');
  const [goalReward, setGoalReward] = useState(2);
  const [goalStatus, setGoalStatus] = useState<NpcGoalStatus>('active');
  const [goalNote, setGoalNote] = useState('');

  const others = allCharacters.filter((c) => c.id !== character.id);
  const tags = character.appearanceTags ?? [];
  const relations = character.relations ?? [];
  const schedule = character.schedule ?? [];
  const goals = character.goals ?? [];

  const update = (patch: Partial<CharacterProfile>) => onChange({ ...character, ...patch });

  const handleAddTag = () => {
    const clean = newTag.trim();
    if (!clean || tags.includes(clean)) return;
    update({ appearanceTags: [...tags, clean] });
    setNewTag('');
  };

  const toggleFacet = (facet: string) => {
    setRelFacets((prev) => {
      if (prev.includes(facet)) return prev.filter((f) => f !== facet);
      if (prev.length >= 3) return prev;
      return [...prev, facet];
    });
  };

  const handleAddRelation = () => {
    const targetId = relTargetId || others[0]?.id;
    if (!targetId || relFacets.length === 0) return;
    const entry: CharacterRelation = {
      id: makeId('rel'),
      targetId,
      facets: relFacets.slice(0, 3),
      note: relNote.trim() || undefined,
      isSecret: relIsSecret || undefined,
      trust: Math.min(100, Math.max(-100, Math.round(relTrust))),
      locked: relLocked || undefined,
    };
    update({ relations: [...relations, entry] });
    setRelFacets([]);
    setRelNote('');
    setRelIsSecret(false);
    setRelTrust(0);
    setRelLocked(false);
    setActiveTagHint(null);
  };

  const toggleSlotDay = (dayIdx: number) => {
    setSlotDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort(),
    );
  };

  const handleAddSlot = () => {
    if (!slotActivity.trim() || slotDays.length === 0) return;
    const next: ScheduleSlot = {
      id: makeId('sch'),
      days: [...slotDays],
      fromHour: Math.min(Math.max(slotFrom, 0), 23),
      toHour: Math.min(Math.max(slotTo, 0), 23),
      activity: slotActivity.trim(),
      place: slotPlace.trim(),
    };
    update({ schedule: [...schedule, next] });
    setSlotActivity('');
    setSlotPlace('');
  };

  const handleAddGoal = () => {
    if (!goalTitle.trim()) return;
    const next: NpcGoal = {
      id: makeId('goal'),
      title: goalTitle.trim(),
      reward: Math.min(Math.max(Math.round(goalReward), 0), 6),
      status: goalStatus,
      note: goalNote.trim() || undefined,
    };
    update({ goals: [...goals, next] });
    setGoalTitle('');
    setGoalNote('');
    setGoalReward(2);
    setGoalStatus('active');
  };

  return (
    <div className="space-y-6">
      {showWho && (
      <>
      {/* Avatar Upload */}
      <div className="p-3.5 rounded-xl bg-elevated border border-hairline">
        <AvatarUploader
          compact
          src={getCharacterAvatar(character)}
          name={character.name}
          sizeClass="w-16 h-16"
          roundedClass="rounded-xl"
          onChange={(dataUrl) => update({ avatarUrl: dataUrl, portraitUrl: dataUrl })}
        />
      </div>

      {/* Core Identity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        <label className="space-y-1 block">
          <span className="text-muted">Имя</span>
          <input
            type="text"
            value={character.name}
            onChange={(e) => update({ name: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Титул / роль</span>
          <input
            type="text"
            value={character.title}
            onChange={(e) => update({ title: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Важность</span>
          <select
            value={character.importance ?? (character.isPlayer ? 'key' : 'secondary')}
            onChange={(e) => update({ importance: e.target.value as CharacterImportance })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          >
            {IMPORTANCE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 block">
          <span className="text-muted">Пол</span>
          <input
            type="text"
            value={character.gender ?? ''}
            onChange={(e) => update({ gender: e.target.value })}
            placeholder="Не указан"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Дата рождения (календарь мира)</span>
          <input
            type="text"
            value={character.birthDate ?? ''}
            onChange={(e) => update({ birthDate: e.target.value })}
            placeholder="14 Пепла, 1082 год"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Год рождения (расчёт возраста)</span>
          <input
            type="number"
            value={character.birthYear ?? ''}
            onChange={(e) =>
              update({
                birthYear: e.target.value === '' ? undefined : Math.round(Number(e.target.value)),
              })
            }
            placeholder="1082"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Число особей</span>
          <input
            type="number"
            min={1}
            max={9999}
            value={character.count ?? 1}
            onChange={(e) => update({ count: Math.max(1, Number(e.target.value) || 1) })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
          />
        </label>

        <div className="sm:col-span-1 lg:col-span-1">
          <RaceSelector
            key={character.id}
            label="Раса"
            value={character.species ?? ''}
            onChange={(next) => update({ species: next })}
          />
        </div>
        <label className="space-y-1 block sm:col-span-1 lg:col-span-2">
          <span className="text-muted">Подвид / происхождение</span>
          <input
            type="text"
            value={character.subspecies ?? ''}
            onChange={(e) => update({ subspecies: e.target.value })}
            placeholder="Северный род, портовая линия…"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
      </div>

      {/* Narrative Text Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1 block md:col-span-2">
          <span className="text-muted">Биография</span>
          <textarea
            rows={2}
            value={character.bio}
            onChange={(e) => update({ bio: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Характер</span>
          <textarea
            rows={2}
            value={character.personality}
            onChange={(e) => update({ personality: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block">
          <span className="text-muted">Как говорит</span>
          <textarea
            rows={2}
            value={character.speechStyle ?? ''}
            onChange={(e) => update({ speechStyle: e.target.value })}
            placeholder="Ритм, манера речи, характерные слова…"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block md:col-span-2">
          <span className="text-muted">Скрытые цели</span>
          <textarea
            rows={2}
            value={character.hiddenGoals ?? ''}
            onChange={(e) => update({ hiddenGoals: e.target.value })}
            placeholder="То, что персонаж скрывает от остальных…"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="space-y-1 block md:col-span-2">
          <span className="text-muted">Внешность (описание)</span>
          <textarea
            rows={2}
            value={character.appearance}
            onChange={(e) => update({ appearance: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
      </div>

      {/* Appearance Tags */}
      <div className="space-y-2 pt-2 border-t border-hairline">
        <p className="text-xs font-semibold text-primary">Теги внешности</p>
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-elevated border border-hairline text-primary"
            >
              {tag}
              <button
                type="button"
                onClick={() => update({ appearanceTags: tags.filter((t) => t !== tag) })}
                className="text-muted hover:text-danger"
                aria-label={`Удалить тег ${tag}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {tags.length === 0 && <span className="text-xs text-muted">Теги пока не добавлены.</span>}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTag();
              }
            }}
            placeholder="Шрам над бровью, седой висок, плащ…"
            className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary"
          />
          <button
            type="button"
            onClick={handleAddTag}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Добавить
          </button>
        </div>
      </div>

      {/* Appearance Realism, Style, Intimacy & Pregnancy */}
      {(() => {
        const attr = character.attractiveness ?? 50;
        const open = character.opennessStyle ?? 30;
        const reaction = getSocialReactionProfile(attr, open, worldCruelty);
        const pregnancy: PregnancyStatus = character.pregnancy ?? { isPregnant: false };
        const patchPregnancy = (patch: Partial<PregnancyStatus>) =>
          update({ pregnancy: { ...pregnancy, ...patch } });
        return (
          <div className="space-y-4 p-4 rounded-xl bg-elevated border border-hairline text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-primary">
                Внешность, стиль и близость (18+ и реализм)
              </p>
              <span className="font-mono-data text-[11px] text-accent">
                {reaction.bandLabel}: {reaction.socialBonusRange}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Привлекательность</span>
                  <span className="font-mono-data text-primary">{attr}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={attr}
                  onChange={(e) => update({ attractiveness: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                  aria-label="Привлекательность персонажа"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Открытость / стиль</span>
                  <span className="font-mono-data text-primary">{open}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={open}
                  onChange={(e) => update({ opennessStyle: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                  aria-label="Открытость стиля персонажа"
                />
              </div>
            </div>

            <p className="text-[11px] text-secondary leading-snug">
              Эффект реакций NPC (с учётом жестокости мира {worldCruelty}%): {reaction.riskNote}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-muted">Телосложение / физические черты</span>
                <input
                  type="text"
                  value={character.physique ?? ''}
                  onChange={(e) => update({ physique: e.target.value })}
                  placeholder="Тренированное, жилистое, хрупкое, высокое…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-muted">
                  Модификатор от телосложения{' '}
                  <span className="text-[10px]">
                    ({allowPhysiqueStatBonus ? 'активен по правилам мира' : 'выключен в мире'})
                  </span>
                </span>
                <input
                  type="text"
                  value={character.physiqueBonus ?? ''}
                  onChange={(e) => update({ physiqueBonus: e.target.value })}
                  placeholder="Например: +1 Сила или +5% к запугиванию"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-muted">Личные предпочтения в близости</span>
                <textarea
                  rows={2}
                  value={character.intimacyPreferences ?? ''}
                  onChange={(e) => update({ intimacyPreferences: e.target.value })}
                  placeholder="Что нравится, темп, эмоциональная близость…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-muted">Личные границы / табу</span>
                <textarea
                  rows={2}
                  value={character.intimacyBoundaries ?? ''}
                  onChange={(e) => update({ intimacyBoundaries: e.target.value })}
                  placeholder="Что не нравится, вызывает отказ или дискомфорт…"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-hairline space-y-2.5">
              <label className="inline-flex items-center gap-2 text-primary font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={pregnancy.isPregnant}
                  onChange={(e) => patchPregnancy({ isPregnant: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Статус беременности
              </label>
              {pregnancy.isPregnant && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <label className="space-y-1 block">
                    <span className="text-muted">Партнёр</span>
                    <input
                      type="text"
                      value={pregnancy.partnerName ?? ''}
                      onChange={(e) => patchPregnancy({ partnerName: e.target.value })}
                      placeholder="Имя"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-muted">День начала</span>
                    <input
                      type="number"
                      min={1}
                      value={pregnancy.conceptionDay ?? ''}
                      onChange={(e) =>
                        patchPregnancy({
                          conceptionDay: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-muted">Ожидаемый день</span>
                    <input
                      type="number"
                      min={1}
                      value={pregnancy.dueDay ?? ''}
                      onChange={(e) =>
                        patchPregnancy({
                          dueDay: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 block sm:col-span-2 lg:col-span-1">
                    <span className="text-muted">Заметка</span>
                    <input
                      type="text"
                      value={pregnancy.note ?? ''}
                      onChange={(e) => patchPregnancy({ note: e.target.value })}
                      placeholder="Срок, состояние…"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Marital Status, Libido & Fetishes */}
            <div className="pt-2 border-t border-hairline space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-muted">Семейное положение</span>
                  <select
                    value={character.maritalStatus ?? 'single'}
                    onChange={(e) =>
                      update({ maritalStatus: sanitizeMaritalStatus(e.target.value) ?? 'single' })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary"
                    aria-label="Семейное положение"
                  >
                    {MARITAL_STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {MARITAL_STATUS_LABELS[opt]}
                      </option>
                    ))}
                  </select>
                </label>

                {realismSettings?.libidoEnabled && !character.isPlayer && (() => {
                  const libidoVal = Math.min(100, Math.max(0, Math.round(character.libidoLevel ?? 30)));
                  const libidoInfo = describeLibidoLevel(libidoVal);
                  const isMarried =
                    character.maritalStatus === 'married' ||
                    (character.family ?? []).some((f) => f.relationType === 'spouse');
                  const isInRel =
                    !isMarried &&
                    (character.maritalStatus === 'in_relationship' ||
                      character.maritalStatus === 'engaged');
                  const speedHint = isMarried
                    ? 'Ускоренный рост: брак (×2.0)'
                    : isInRel
                      ? 'Ускоренный рост: в отношениях (×1.5)'
                      : 'Базовый темп роста (×1.0)';
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted">Потребность в сексе (NPC)</span>
                        <span className="font-mono-data text-primary">
                          {libidoVal}% · {libidoInfo.label}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={libidoVal}
                        onChange={(e) => update({ libidoLevel: Number(e.target.value) })}
                        className="w-full accent-[var(--accent)]"
                        aria-label="Потребность в сексе (NPC)"
                      />
                      <p className="text-[11px] text-secondary leading-snug">
                        {libidoInfo.effectHint} · {speedHint}. Замедляется при травмах, усталости и в бою.
                      </p>
                    </div>
                  );
                })()}
              </div>

              {realismSettings?.fetishesEnabled && (() => {
                const catalog = Array.from(
                  new Set([
                    ...(realismSettings.fetishCatalog.length > 0
                      ? realismSettings.fetishCatalog
                      : DEFAULT_FETISH_LABELS),
                    ...(character.fetishes ?? []),
                  ]),
                );
                const selectedFetishes = character.fetishes ?? [];
                const toggleFetish = (label: string) => {
                  const next = selectedFetishes.includes(label)
                    ? selectedFetishes.filter((f) => f !== label)
                    : [...selectedFetishes, label];
                  update({ fetishes: next });
                };
                return (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-muted">Фетиши / вкусы (18+, без принуждения)</span>
                      <span className="text-[11px] font-mono-data text-secondary">
                        выбрано: {selectedFetishes.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {catalog.map((label) => {
                        const active = selectedFetishes.includes(label);
                        return (
                          <button
                            key={label}
                            type="button"
                            onClick={() => toggleFetish(label)}
                            className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                              active
                                ? 'bg-accent border-transparent font-medium'
                                : 'bg-surface border-hairline text-secondary hover:text-primary'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Feelings summary (respecting isSecret & antiMetagame) */}
            {(() => {
              const outgoingFeelings = relations
                .filter((r) => r.facets.some((f) => FEELING_FACET_RE.test(f)))
                .map((r) => ({
                  id: `out_${r.id}`,
                  direction: 'out' as const,
                  otherName: allCharacters.find((c) => c.id === r.targetId)?.name ?? 'Неизвестный',
                  facets: r.facets,
                  note: r.note,
                  isSecret: Boolean(r.isSecret),
                }));
              const incomingFeelings = others.flatMap((other) =>
                (other.relations ?? [])
                  .filter(
                    (r) =>
                      r.targetId === character.id &&
                      r.facets.some((f) => FEELING_FACET_RE.test(f)) &&
                      !(r.isSecret && antiMetagame && character.isPlayer),
                  )
                  .map((r) => ({
                    id: `in_${other.id}_${r.id}`,
                    direction: 'in' as const,
                    otherName: other.name,
                    facets: r.facets,
                    note: r.note,
                    isSecret: Boolean(r.isSecret),
                  })),
              );
              const allFeelings = [...outgoingFeelings, ...incomingFeelings];
              return (
                <div className="pt-2 border-t border-hairline space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-primary">Чувства</p>
                    <span className="text-[11px] text-secondary">
                      Статус: <strong className="text-primary">{getMaritalStatusLabel(character.maritalStatus)}</strong>
                    </span>
                  </div>
                  {allFeelings.length === 0 ? (
                    <p className="text-[11px] text-muted">
                      Явные чувства, влюблённость или привязанность пока не зафиксированы. Добавьте связь ниже.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {allFeelings.map((item) => {
                        const isUnhealthy =
                          item.facets.some((f) => UNHEALTHY_DYNAMIC_RE.test(f)) ||
                          (item.note ? UNHEALTHY_DYNAMIC_RE.test(item.note) : false);
                        return (
                          <div
                            key={item.id}
                            className="p-2.5 rounded-lg bg-surface border border-hairline flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-primary font-medium">
                                  {item.direction === 'out'
                                    ? `${character.name} → ${item.otherName}`
                                    : `${item.otherName} → ${character.name}`}
                                </p>
                                {isUnhealthy && (
                                  <span className="px-1.5 py-0.5 rounded border border-[var(--warn)] text-[10px] text-warn">
                                    нездоровая динамика
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-accent">{item.facets.join(', ')}</p>
                              {item.note && (
                                <p className="text-[11px] text-secondary">{item.note}</p>
                              )}
                            </div>
                            {item.isSecret && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-hairline text-[10px] text-muted shrink-0">
                                <Lock className="w-2.5 h-2.5" />
                                Тайно
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Sexual Life & Body Measurements (Hero & NPC) */}
            <div data-body-section="true" className="scroll-mt-6">
              <IntimateBodyBlock
                value={character}
                gender={character.gender}
                locks={character.manualOverrides}
                onToggleLock={(key) => {
                  const nextLocks = {
                    ...(character.manualOverrides ?? {}),
                    [key]: !character.manualOverrides?.[key],
                  };
                  update({ manualOverrides: nextLocks });
                }}
                onChange={(patch) => update(patch)}
              />
            </div>

            {/* Body Sensitivity Zones */}
            {(() => {
              const zones = character.bodySensitivity ?? [];
              const handleAddZone = () => {
                const label = newZoneLabel.trim();
                if (!label) return;
                if (zones.some((z) => z.label.toLowerCase() === label.toLowerCase())) return;
                const next = [
                  ...zones,
                  {
                    id: makeId('bs'),
                    label,
                    value: 50,
                    isCustom: true,
                  },
                ];
                update({ bodySensitivity: next });
                setNewZoneLabel('');
              };
              return (
                <div className="pt-2 border-t border-hairline space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-primary">
                      Чувствительность частей тела ({zones.length})
                    </p>
                    {zones.length === 0 && (
                      <button
                        type="button"
                        onClick={() => update({ bodySensitivity: createDefaultBodySensitivity() })}
                        className="px-2.5 py-1 rounded-md bg-surface border border-hairline hover:bg-theme-hover text-[11px] text-primary"
                      >
                        Заполнить базовые зоны
                      </button>
                    )}
                  </div>
                  {zones.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {zones.map((zone) => (
                        <div
                          key={zone.id}
                          className="p-2.5 rounded-lg bg-surface border border-hairline space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-primary truncate">
                              {zone.label}
                              {zone.isCustom ? ' · своя' : ''}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-mono-data text-accent">{zone.value}%</span>
                              <button
                                type="button"
                                onClick={() =>
                                  update({
                                    bodySensitivity: zones.filter((z) => z.id !== zone.id),
                                  })
                                }
                                className="text-muted hover:text-danger"
                                aria-label={`Удалить зону ${zone.label}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={zone.value}
                            onChange={(e) =>
                              update({
                                bodySensitivity: zones.map((z) =>
                                  z.id === zone.id ? { ...z, value: Number(e.target.value) } : z,
                                ),
                              })
                            }
                            className="w-full accent-[var(--accent)]"
                            aria-label={`Чувствительность: ${zone.label}`}
                          />
                          {zone.note && (
                            <p className="text-[10px] text-secondary">{zone.note}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newZoneLabel}
                      onChange={(e) => setNewZoneLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddZone();
                        }
                      }}
                      placeholder="Своя зона (уши, запястья, шрам…)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                    />
                    <button
                      type="button"
                      onClick={handleAddZone}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Добавить зону
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}

      </>
      )}

      {showFamily && (
      <>
      {/* Autonomous Romance & Initiative (NPC only) */}
      {!character.isPlayer && (
        <NpcRomancePanel
          character={character}
          heroId={allCharacters.find((c) => c.isPlayer)?.id}
          romanceMode={romanceMode}
          onChange={onChange}
        />
      )}

      {/* Relations */}
      <div className="space-y-3 pt-3 border-t border-hairline">
        <p className="text-xs font-semibold text-primary">Как он относится к другим</p>
        {relations.length > 0 && (
          <div className="space-y-2">
            {relations.map((rel) => {
              const target = allCharacters.find((c) => c.id === rel.targetId);
              const trustVal = Math.min(100, Math.max(-100, Math.round(rel.trust ?? 0)));
              const trustLabel = describeTrustScore(trustVal);
              return (
                <div
                  key={rel.id}
                  className="p-3 rounded-lg bg-elevated border border-hairline space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-medium text-primary">
                          {target?.name ?? 'Неизвестный персонаж'}
                        </p>
                        {rel.isSecret && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-hairline text-[10px] text-muted">
                            <Lock className="w-2.5 h-2.5" />
                            Тайно
                          </span>
                        )}
                        {rel.locked && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px]">
                            <Shield className="w-2.5 h-2.5" />
                            ИИ-блок
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-accent">
                        {rel.facets.map((f) => (
                          <span key={f} title={getRelationTagDescription(f)}>
                            {f}
                          </span>
                        ))}
                      </div>
                      {rel.note && <p className="text-secondary">{rel.note}</p>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          update({
                            relations: relations.map((r) =>
                              r.id === rel.id ? { ...r, locked: !r.locked } : r,
                            ),
                          })
                        }
                        className={`p-1 rounded ${
                          rel.locked ? 'text-accent' : 'text-muted hover:text-primary'
                        }`}
                        title={
                          rel.locked
                            ? 'Разрешить ИИ обновлять это отношение'
                            : 'Заблокировать автообновление отношения ИИ'
                        }
                        aria-label="Переключить блокировку автообновления отношения"
                      >
                        {rel.locked ? <Shield className="w-3.5 h-3.5" /> : <ShieldOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          update({
                            relations: relations.map((r) =>
                              r.id === rel.id ? { ...r, isSecret: !r.isSecret } : r,
                            ),
                          })
                        }
                        className={`p-1 rounded ${
                          rel.isSecret ? 'text-accent' : 'text-muted hover:text-primary'
                        }`}
                        title={rel.isSecret ? 'Сделать явной связью' : 'Сделать тайной связью'}
                        aria-label="Переключить тайность связи"
                      >
                        <Lock className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => update({ relations: relations.filter((r) => r.id !== rel.id) })}
                        className="text-muted hover:text-danger shrink-0 p-1"
                        aria-label="Удалить связь"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="pt-1.5 border-t border-hairline/70 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted">Доверие / репутация ({trustLabel})</span>
                      <span
                        className={`font-mono-data font-medium ${
                          trustVal < 0 ? 'text-rose-400' : trustVal > 0 ? 'text-emerald-400' : 'text-secondary'
                        }`}
                      >
                        {trustVal > 0 ? `+${trustVal}` : trustVal}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      step={1}
                      value={trustVal}
                      onChange={(e) =>
                        update({
                          relations: relations.map((r) =>
                            r.id === rel.id ? { ...r, trust: Number(e.target.value) } : r,
                          ),
                        })
                      }
                      aria-label={`Шкала доверия к ${target?.name ?? 'NPC'}`}
                      className="w-full accent-[var(--accent)]"
                    />
                    <p className="text-[10px] text-muted">
                      Потерять доверие легко (×1.5), заработать — медленно (×0.5).
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {others.length > 0 && (
          <div className="p-3.5 rounded-lg bg-elevated/60 border border-hairline space-y-2.5 text-xs">
            <p className="text-xs font-medium text-primary">Новая связь</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={relTargetId || others[0]?.id || ''}
                onChange={(e) => setRelTargetId(e.target.value)}
                className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
              >
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={relNote}
                onChange={(e) => setRelNote(e.target.value)}
                placeholder="Причина или заметка к связи…"
                className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] text-muted">
                Выберите до 3 граней отношений ({relFacets.length}/3):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {RELATION_TAGS.map((tag) => {
                  const activeFacet = relFacets.includes(tag.label);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      title={tag.description}
                      onMouseEnter={() => setActiveTagHint(tag.label)}
                      onFocus={() => setActiveTagHint(tag.label)}
                      onClick={() => {
                        toggleFacet(tag.label);
                        setActiveTagHint(tag.label);
                      }}
                      className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                        activeFacet
                          ? 'bg-accent border-transparent font-medium'
                          : 'bg-surface border-hairline text-secondary hover:text-primary'
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
              {activeTagHint && (
                <p className="text-[11px] text-secondary leading-snug p-2 rounded-md bg-surface border border-hairline">
                  <span className="font-medium text-primary">{activeTagHint}:</span>{' '}
                  {getRelationTagDescription(activeTagHint)}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-secondary">
                  Начальное доверие: {describeTrustScore(relTrust)}
                </span>
                <span className="font-mono-data text-primary">
                  {relTrust > 0 ? `+${relTrust}` : relTrust}
                </span>
              </div>
              <input
                type="range"
                min={-100}
                max={100}
                value={relTrust}
                onChange={(e) => setRelTrust(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={relIsSecret}
                    onChange={(e) => setRelIsSecret(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Тайно
                </label>
                <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={relLocked}
                    onChange={(e) => setRelLocked(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Заблокировать автообновление ИИ
                </label>
              </div>
              <button
                type="button"
                onClick={handleAddRelation}
                disabled={relFacets.length === 0}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-accent text-xs font-medium disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить связь
              </button>
            </div>
          </div>
        )}
      </div>

      </>
      )}

      {showLife && (
      <>
      {/* Daily Schedule */}
      <div className="space-y-3 pt-3 border-t border-hairline">
        <p className="text-xs font-semibold text-primary">Распорядок дня</p>
        {schedule.length > 0 && (
          <div className="space-y-2">
            {schedule.map((slot) => (
              <div
                key={slot.id}
                className="p-3 rounded-lg bg-elevated border border-hairline flex items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="font-mono-data text-accent">
                    {slot.days.map((d) => DAY_LABELS[d] ?? '').join(', ')} ·{' '}
                    {String(slot.fromHour).padStart(2, '0')}:00–{String(slot.toHour).padStart(2, '0')}:00
                  </p>
                  <p className="text-primary font-medium">{slot.activity}</p>
                  {slot.place && <p className="text-secondary">Место: {slot.place}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => update({ schedule: schedule.filter((s) => s.id !== slot.id) })}
                  className="text-muted hover:text-danger shrink-0"
                  aria-label="Удалить слот расписания"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="p-3.5 rounded-lg bg-elevated/60 border border-hairline space-y-2.5 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {DAY_LABELS.map((lbl, idx) => (
              <button
                key={lbl}
                type="button"
                onClick={() => toggleSlotDay(idx)}
                className={`px-2 py-1 text-[11px] rounded-md border ${
                  slotDays.includes(idx)
                    ? 'bg-accent border-transparent font-medium'
                    : 'bg-surface border-hairline text-secondary'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <input
              type="number"
              min={0}
              max={23}
              value={slotFrom}
              onChange={(e) => setSlotFrom(Number(e.target.value) || 0)}
              placeholder="С часа"
              className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary font-mono-data"
            />
            <input
              type="number"
              min={0}
              max={23}
              value={slotTo}
              onChange={(e) => setSlotTo(Number(e.target.value) || 0)}
              placeholder="До часа"
              className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary font-mono-data"
            />
            <input
              type="text"
              value={slotActivity}
              onChange={(e) => setSlotActivity(e.target.value)}
              placeholder="Занятие"
              className="col-span-2 px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={slotPlace}
              onChange={(e) => setSlotPlace(e.target.value)}
              placeholder="Место (лавка, казарма, площадь…)"
              className="flex-1 px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
            />
            <button
              type="button"
              onClick={handleAddSlot}
              disabled={!slotActivity.trim() || slotDays.length === 0}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-accent font-medium disabled:opacity-45 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Слот
            </button>
          </div>
        </div>
      </div>

      {/* Personal Goals ("Что над ним висит") */}
      <div className="space-y-3 pt-3 border-t border-hairline">
        <p className="text-xs font-semibold text-primary">Что над ним висит (личные цели)</p>
        {goals.length > 0 && (
          <div className="space-y-2">
            {goals.map((g) => (
              <div
                key={g.id}
                className="p-3 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-primary font-medium truncate">
                    {g.title}{' '}
                    <span className="font-mono-data text-accent ml-1">награда {g.reward}/6</span>
                  </p>
                  {g.note && <p className="text-secondary text-[11px]">{g.note}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={g.status}
                    onChange={(e) =>
                      update({
                        goals: goals.map((item) =>
                          item.id === g.id ? { ...item, status: e.target.value as NpcGoalStatus } : item,
                        ),
                      })
                    }
                    className="px-2 py-1 text-[11px] rounded-md bg-surface border border-hairline text-primary"
                  >
                    {(Object.keys(GOAL_STATUS_LABELS) as NpcGoalStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {GOAL_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => update({ goals: goals.filter((item) => item.id !== g.id) })}
                    className="text-muted hover:text-danger"
                    aria-label="Удалить цель"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="p-3.5 rounded-lg bg-elevated/60 border border-hairline grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs items-center">
          <input
            type="text"
            value={goalTitle}
            onChange={(e) => setGoalTitle(e.target.value)}
            placeholder="Цель или личный вопрос…"
            className="sm:col-span-5 px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
          />
          <select
            value={goalReward}
            onChange={(e) => setGoalReward(Number(e.target.value))}
            className="sm:col-span-2 px-2 py-1.5 rounded-md bg-surface border border-hairline text-primary font-mono-data"
          >
            {[0, 1, 2, 3, 4, 5, 6].map((r) => (
              <option key={r} value={r}>
                Награда {r}
              </option>
            ))}
          </select>
          <select
            value={goalStatus}
            onChange={(e) => setGoalStatus(e.target.value as NpcGoalStatus)}
            className="sm:col-span-3 px-2 py-1.5 rounded-md bg-surface border border-hairline text-primary"
          >
            {(Object.keys(GOAL_STATUS_LABELS) as NpcGoalStatus[]).map((st) => (
              <option key={st} value={st}>
                {GOAL_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddGoal}
            disabled={!goalTitle.trim()}
            className="sm:col-span-2 px-3 py-1.5 rounded-md bg-accent font-medium disabled:opacity-45"
          >
            Добавить
          </button>
        </div>
      </div>

      </>
      )}

      {showAbilities && (
      <>
      {/* Stats with mastery tiers & progress bars */}
      {Object.keys(character.stats).length > 0 && (
        <div className="space-y-2.5 pt-3 border-t border-hairline">
          <p className="text-xs font-semibold text-primary">Характеристики и ранги мастерства</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(character.stats).map(([key, val]) => {
              const def = creationSchema?.stats.find((s) => s.key === key);
              const statName = def?.name ?? key;
              const tiers = creationSchema?.statTiers ?? DEFAULT_STAT_TIERS;
              const mastery = getStatMasteryInfo(statName, val, tiers);
              return (
                <div
                  key={key}
                  className="p-3 rounded-lg bg-elevated border border-hairline space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-primary block truncate">
                        {statName}
                      </span>
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-medium">
                        {mastery.tier.label}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={def?.min}
                      max={def?.max}
                      value={val}
                      onChange={(e) => {
                        const raw = Number(e.target.value) || 0;
                        const clamped = def
                          ? Math.min(def.max, Math.max(def.min, Math.round(raw)))
                          : Math.round(raw);
                        update({
                          stats: { ...character.stats, [key]: clamped },
                        });
                      }}
                      className="w-14 px-1.5 py-1 rounded bg-surface border border-hairline text-center font-mono-data text-sm font-semibold text-primary focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <p className="text-[10px] text-muted leading-snug">{mastery.tier.description}</p>
                  {mastery.nextTier && (
                    <div className="flex items-center gap-2 pt-0.5">
                      <div className="flex-1 h-1 rounded-full bg-surface overflow-hidden">
                        <div
                          className="h-full bg-accent transition-all"
                          style={{ width: `${mastery.progressPct}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-muted whitespace-nowrap">
                        +{mastery.pointsToNext} до «{mastery.nextTier.label}»
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}

/* ---------------- "ФОРМА" TAB: WOUNDS, EFFECTS & RESOURCES ---------------- */

interface CharacterFormTabProps {
  character: CharacterProfile;
  world?: WorldSchema;
  apiSettings?: ApiSettings;
  reviewContext?: CustomParamContext;
  currentTurn?: number;
  currentDateLabel?: string;
  onOpenBody?: () => void;
  onChange: (next: CharacterProfile) => void;
}

function formatActiveEffectsLabel(count: number): string {
  if (count === 0) return '0 активных';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} активный`;
  return `${count} активных`;
}

export function CharacterFormTab({
  character,
  world,
  apiSettings,
  reviewContext,
  currentTurn,
  currentDateLabel,
  onOpenBody,
  onChange,
}: CharacterFormTabProps) {
  const [effFormOpen, setEffFormOpen] = useState(false);
  const [effName, setEffName] = useState('');
  const [effDescription, setEffDescription] = useState('');
  const [effKind, setEffKind] = useState<'buff' | 'debuff'>('debuff');
  const [effSkillMod, setEffSkillMod] = useState('');
  const [effDuration, setEffDuration] = useState('1 сцена');
  const [effIgnoreLevel, setEffIgnoreLevel] = useState<WoundIgnoreLevel>('none');
  const [effIgnoreScope, setEffIgnoreScope] = useState<WoundIgnoreScope>('roll');
  const [effInstAgent, setEffInstAgent] = useState<InstructionTargetAgent>('judge');
  const [effInstLifecycle, setEffInstLifecycle] = useState<InstructionLifecycle>('effect');
  const [effInstText, setEffInstText] = useState('');
  const [effInstUses, setEffInstUses] = useState('');

  const handleAddEffect = () => {
    if (!effName.trim()) return;
    const usesNum = Number(effInstUses);
    const instructions: AgentInstruction[] | undefined = effInstText.trim()
      ? [
          {
            id: makeId('inst'),
            targetAgent: effInstAgent,
            instruction: effInstText.trim(),
            lifecycle: effInstLifecycle,
            remainingUses:
              effInstUses.trim() && Number.isFinite(usesNum) && usesNum > 0
                ? Math.round(usesNum)
                : undefined,
            sourceName: effName.trim(),
          },
        ]
      : undefined;
    const cleanSkillMod = effSkillMod.trim();
    const cleanDesc = effDescription.trim();
    const nextEff: StatusEffect = {
      id: makeId('eff'),
      name: effName.trim(),
      kind: effKind,
      duration: effDuration.trim() || '1 сцена',
      description: cleanDesc || (cleanSkillMod ? `Влияние на проверку D100: ${cleanSkillMod}` : ''),
      skillMod: cleanSkillMod || undefined,
      ignoreWoundPenalty: effIgnoreLevel !== 'none' ? effIgnoreLevel : undefined,
      ignoreWoundScope: effIgnoreLevel !== 'none' ? effIgnoreScope : undefined,
      instructions,
    };
    onChange({ ...character, effects: [...character.effects, nextEff] });
    setEffName('');
    setEffDescription('');
    setEffSkillMod('');
    setEffIgnoreLevel('none');
    setEffInstText('');
    setEffInstUses('');
    setEffFormOpen(false);
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Slot-based Wounds System */}
      <WoundSlotsPanel
        character={character}
        currentTurn={currentTurn}
        currentDateLabel={currentDateLabel}
        onChange={onChange}
        onOpenBody={onOpenBody}
      />

      {/* Effects */}
      <div className="space-y-3 pt-4 border-t border-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-primary">Эффекты</h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-elevated border border-hairline text-secondary">
              {formatActiveEffectsLabel(character.effects.length)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setEffFormOpen((open) => !open)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated hover:bg-theme-hover border border-hairline text-primary font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            {effFormOpen ? 'Скрыть форму' : '+ эффект'}
          </button>
        </div>

        <div className="space-y-2">
          {character.effects.length === 0 ? (
            <p className="text-muted">Активных эффектов нет.</p>
          ) : (
            character.effects.map((eff) => {
              const hasD100Mod = Boolean(eff.skillMod?.trim());
              const hasWoundIgnore = Boolean(eff.ignoreWoundPenalty && eff.ignoreWoundPenalty !== 'none');
              return (
                <div
                  key={eff.id}
                  className="p-3 rounded-lg bg-elevated border border-hairline space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={
                            eff.kind === 'buff' ? 'text-ok font-semibold' : 'text-danger font-semibold'
                          }
                        >
                          {eff.name}
                        </span>
                        <span className="text-[11px] text-muted">· {eff.duration}</span>
                      </div>
                      {eff.description && (
                        <p className="text-[11px] text-secondary leading-relaxed">{eff.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {hasD100Mod ? (
                          <span className="font-mono-data px-1.5 py-0.5 rounded bg-surface border border-hairline text-accent">
                            D100: {eff.skillMod}
                          </span>
                        ) : (
                          <span className="text-muted">D100: без числового модификатора</span>
                        )}
                        {hasWoundIgnore && (
                          <span className="px-1.5 py-0.5 rounded bg-surface border border-hairline text-ok">
                            игнор ран: {eff.ignoreWoundPenalty === 'full' ? 'полный' : 'частичный'} (
                            {eff.ignoreWoundScope === 'scene' ? 'на сцену' : 'на бросок'})
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...character,
                          effects: character.effects.filter((e) => e.id !== eff.id),
                        })
                      }
                      className="text-muted hover:text-danger shrink-0 p-1"
                      aria-label="Удалить эффект"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {eff.instructions && eff.instructions.length > 0 && (
                    <div className="space-y-1 pl-2 border-l border-hairline text-[11px] text-secondary">
                      {eff.instructions.map((inst) => (
                        <p key={inst.id}>
                          <span className="text-accent font-medium">
                            [{INSTRUCTION_AGENT_LABELS[inst.targetAgent]}]
                          </span>{' '}
                          {inst.instruction}{' '}
                          <span className="text-muted">
                            ({INSTRUCTION_LIFECYCLE_LABELS[inst.lifecycle]}
                            {inst.remainingUses !== undefined ? `, осталось: ${inst.remainingUses}` : ''})
                          </span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {effFormOpen && (
          <div className="space-y-2 p-3 rounded-lg bg-elevated border border-hairline">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={effName}
                onChange={(e) => setEffName(e.target.value)}
                placeholder="Название эффекта…"
                className="sm:col-span-4 px-3 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              />
              <select
                value={effKind}
                onChange={(e) => setEffKind(e.target.value as 'buff' | 'debuff')}
                className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                <option value="buff">Бонус</option>
                <option value="debuff">Штраф</option>
              </select>
              <input
                type="text"
                value={effSkillMod}
                onChange={(e) => setEffSkillMod(e.target.value)}
                placeholder="D100 ±%"
                className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
              />
              <input
                type="text"
                value={effDuration}
                onChange={(e) => setEffDuration(e.target.value)}
                placeholder="Длительность"
                className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              />
              <button
                type="button"
                onClick={handleAddEffect}
                disabled={!effName.trim()}
                className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-accent font-medium disabled:opacity-45"
              >
                Добавить
              </button>
            </div>
            <input
              type="text"
              value={effDescription}
              onChange={(e) => setEffDescription(e.target.value)}
              placeholder="Краткое описание эффекта…"
              className="w-full px-3 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <select
                value={effIgnoreLevel}
                onChange={(e) => setEffIgnoreLevel(e.target.value as WoundIgnoreLevel)}
                className="px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                <option value="none">Штраф от ран: учитывать</option>
                <option value="partial">Игнорировать штраф ран: частично</option>
                <option value="full">Игнорировать штраф ран: полностью</option>
              </select>
              <select
                value={effIgnoreScope}
                onChange={(e) => setEffIgnoreScope(e.target.value as WoundIgnoreScope)}
                disabled={effIgnoreLevel === 'none'}
                className="px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary disabled:opacity-50"
              >
                <option value="roll">Область: на бросок</option>
                <option value="scene">Область: на сцену</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
              <select
                value={effInstAgent}
                onChange={(e) => setEffInstAgent(e.target.value as InstructionTargetAgent)}
                className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                {(Object.keys(INSTRUCTION_AGENT_LABELS) as InstructionTargetAgent[]).map((a) => (
                  <option key={a} value={a}>
                    {INSTRUCTION_AGENT_LABELS[a]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={effInstText}
                onChange={(e) => setEffInstText(e.target.value)}
                placeholder="Временная инструкция агенту (необязательно)…"
                className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              />
              <select
                value={effInstLifecycle}
                onChange={(e) => setEffInstLifecycle(e.target.value as InstructionLifecycle)}
                className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                <option value="effect">Пока активен эффект</option>
                <option value="until_hit">До получения урона</option>
                <option value="combat_end">До конца боя</option>
              </select>
              <input
                type="number"
                min={1}
                max={99}
                value={effInstUses}
                onChange={(e) => setEffInstUses(e.target.value)}
                placeholder="Исп."
                title="Число использований (пусто = без лимита)"
                className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
              />
            </div>
          </div>
        )}
      </div>

      {/* Resources */}
      <div className="pt-3 border-t border-hairline">
        <CustomResourceEditor
          resources={character.resources}
          world={world}
          apiSettings={apiSettings}
          reviewContext={reviewContext}
          heading="Ресурсы"
          onChange={(nextResources) => onChange({ ...character, resources: nextResources })}
        />
      </div>
    </div>
  );
}

/* ---------------- EQUIPMENT DAMAGE MODIFIERS & TEMP INSTRUCTIONS ---------------- */

interface EquipmentModifiersPanelProps {
  character: CharacterProfile;
  onChange: (next: CharacterProfile) => void;
}

export function EquipmentModifiersPanel({ character, onChange }: EquipmentModifiersPanelProps) {
  const [selectedSlot, setSelectedSlot] = useState<EquipmentSlotKey>('torso');
  const [dmgType, setDmgType] = useState('режущий');
  const [dmgMode, setDmgMode] = useState<'shift' | 'multiplier'>('shift');
  const [dmgValue, setDmgValue] = useState('-1');

  const [instAgent, setInstAgent] = useState<InstructionTargetAgent>('wounds');
  const [instLifecycle, setInstLifecycle] = useState<InstructionLifecycle>('equipped');
  const [instText, setInstText] = useState('');
  const [instUses, setInstUses] = useState('');

  const item = character.equipment[selectedSlot];

  const handleAddDmgMod = () => {
    if (!item || !dmgType.trim()) return;
    const num = Number(dmgValue);
    if (!Number.isFinite(num)) return;
    const nextMod: DamageModifier = {
      id: makeId('dm'),
      damageType: dmgType.trim(),
      mode: dmgMode,
      value: num,
    };
    onChange({
      ...character,
      equipment: {
        ...character.equipment,
        [selectedSlot]: {
          ...item,
          damageModifiers: [...(item.damageModifiers ?? []), nextMod],
        },
      },
    });
  };

  const handleRemoveDmgMod = (id: string) => {
    if (!item) return;
    onChange({
      ...character,
      equipment: {
        ...character.equipment,
        [selectedSlot]: {
          ...item,
          damageModifiers: (item.damageModifiers ?? []).filter((m) => m.id !== id),
        },
      },
    });
  };

  const handleAddItemInstruction = () => {
    if (!item || !instText.trim()) return;
    const usesNum = Number(instUses);
    const nextInst: AgentInstruction = {
      id: makeId('inst'),
      targetAgent: instAgent,
      instruction: instText.trim(),
      lifecycle: instLifecycle,
      remainingUses:
        instUses.trim() && Number.isFinite(usesNum) && usesNum > 0 ? Math.round(usesNum) : undefined,
      sourceName: item.name,
    };
    onChange({
      ...character,
      equipment: {
        ...character.equipment,
        [selectedSlot]: {
          ...item,
          instructions: [...(item.instructions ?? []), nextInst],
        },
      },
    });
    setInstText('');
    setInstUses('');
  };

  const handleUnequip = () => {
    if (!item) return;
    const cleaned = stripEquippedInstructions(item);
    const nextEq = { ...character.equipment };
    delete nextEq[selectedSlot];
    onChange({
      ...character,
      equipment: nextEq,
      inventory: cleaned ? [...character.inventory, cleaned] : character.inventory,
    });
  };

  return (
    <div className="p-4 rounded-xl bg-elevated border border-hairline space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-primary">Уязвимости, сопротивления и инструкции экипировки</p>
        <div className="flex items-center gap-2">
          <select
            value={selectedSlot}
            onChange={(e) => setSelectedSlot(e.target.value as EquipmentSlotKey)}
            className="px-2.5 py-1 rounded-md bg-surface border border-hairline text-primary"
          >
            {EQUIPMENT_SLOTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}: {character.equipment[s.key]?.name ?? 'пусто'}
              </option>
            ))}
          </select>
          {item && (
            <button
              type="button"
              onClick={handleUnequip}
              className="px-2.5 py-1 rounded-md border border-hairline text-muted hover:text-danger"
              title="Снять предмет (автоматически удалит инструкции с циклом «Пока надето»)"
            >
              Снять
            </button>
          )}
        </div>
      </div>

      {!item ? (
        <p className="text-muted">В этом слоте нет предмета. Выберите занятый слот.</p>
      ) : (
        <div className="space-y-3">
          {/* Damage modifiers */}
          <div className="space-y-1.5">
            <p className="text-[11px] text-muted">Модификаторы типов урона («{item.name}»)</p>
            {(item.damageModifiers ?? []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(item.damageModifiers ?? []).map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface border border-hairline font-mono-data"
                  >
                    <span className="font-sans text-primary">{m.damageType}</span>
                    <span className={m.value < 0 || (m.mode === 'multiplier' && m.value < 1) ? 'text-ok' : 'text-danger'}>
                      {m.mode === 'shift' ? `${m.value >= 0 ? `+${m.value}` : m.value} ст.` : `×${m.value}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDmgMod(m.id)}
                      className="text-muted hover:text-danger"
                      aria-label="Удалить модификатор"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                list="dmg-type-presets"
                value={dmgType}
                onChange={(e) => setDmgType(e.target.value)}
                placeholder="Тип урона"
                className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              />
              <datalist id="dmg-type-presets">
                {DAMAGE_TYPE_PRESETS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              <select
                value={dmgMode}
                onChange={(e) => setDmgMode(e.target.value as 'shift' | 'multiplier')}
                className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                <option value="shift">Сдвиг ступени</option>
                <option value="multiplier">Множитель</option>
              </select>
              <input
                type="number"
                step="0.25"
                value={dmgValue}
                onChange={(e) => setDmgValue(e.target.value)}
                className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
              />
              <button
                type="button"
                onClick={handleAddDmgMod}
                className="sm:col-span-3 px-3 py-1.5 rounded-lg bg-accent font-medium"
              >
                Добавить
              </button>
            </div>
          </div>

          {/* Item temporary instructions */}
          <div className="space-y-1.5 pt-2 border-t border-hairline">
            <p className="text-[11px] text-muted">Временные инструкции агентам</p>
            {(item.instructions ?? []).length > 0 && (
              <div className="space-y-1">
                {(item.instructions ?? []).map((inst) => (
                  <div
                    key={inst.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-md bg-surface border border-hairline text-[11px]"
                  >
                    <span>
                      <strong className="text-accent">{INSTRUCTION_AGENT_LABELS[inst.targetAgent]}:</strong>{' '}
                      {inst.instruction}{' '}
                      <span className="text-muted">
                        ({INSTRUCTION_LIFECYCLE_LABELS[inst.lifecycle]}
                        {inst.remainingUses !== undefined ? `, ост. ${inst.remainingUses}` : ''})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...character,
                          equipment: {
                            ...character.equipment,
                            [selectedSlot]: {
                              ...item,
                              instructions: (item.instructions ?? []).filter((x) => x.id !== inst.id),
                            },
                          },
                        })
                      }
                      className="text-muted hover:text-danger"
                      aria-label="Удалить инструкцию"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={instAgent}
                onChange={(e) => setInstAgent(e.target.value as InstructionTargetAgent)}
                className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                {(Object.keys(INSTRUCTION_AGENT_LABELS) as InstructionTargetAgent[]).map((a) => (
                  <option key={a} value={a}>
                    {INSTRUCTION_AGENT_LABELS[a]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={instText}
                onChange={(e) => setInstText(e.target.value)}
                placeholder="Инструкция для этапа конвейера…"
                className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              />
              <select
                value={instLifecycle}
                onChange={(e) => setInstLifecycle(e.target.value as InstructionLifecycle)}
                className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
              >
                {(Object.keys(INSTRUCTION_LIFECYCLE_LABELS) as InstructionLifecycle[]).map((lc) => (
                  <option key={lc} value={lc}>
                    {INSTRUCTION_LIFECYCLE_LABELS[lc]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={99}
                value={instUses}
                onChange={(e) => setInstUses(e.target.value)}
                placeholder="Исп."
                className="sm:col-span-1 px-1.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
              />
              <button
                type="button"
                onClick={handleAddItemInstruction}
                disabled={!instText.trim()}
                className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-accent font-medium disabled:opacity-45"
              >
                +
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


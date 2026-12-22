import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type {
  AgentInstruction,
  CharacterImportance,
  CharacterProfile,
  CharacterRelation,
  DamageModifier,
  EquipmentSlotKey,
  InstructionLifecycle,
  InstructionTargetAgent,
  NpcGoal,
  NpcGoalStatus,
  ResourceState,
  ScheduleSlot,
  StatusEffect,
  WoundEntry,
  WoundIgnoreLevel,
  WoundIgnoreScope,
  WoundStage,
} from '../types/index.ts';
import { EQUIPMENT_SLOTS } from '../types/index.ts';
import {
  DAMAGE_TYPE_PRESETS,
  INSTRUCTION_AGENT_LABELS,
  INSTRUCTION_LIFECYCLE_LABELS,
  stripEquippedInstructions,
} from '../services/combat.ts';
import { WOUND_LABELS } from './shared/NarrativeText.tsx';

const IMPORTANCE_OPTIONS: { id: CharacterImportance; label: string }[] = [
  { id: 'background', label: 'Фоновый' },
  { id: 'secondary', label: 'Второстепенный' },
  { id: 'key', label: 'Ключевой' },
];

const RELATION_FACETS = [
  'Знаком',
  'Уважает',
  'Боится',
  'Соперник',
  'Холоден',
  'В долгу',
  'Любит',
  'Доверяет',
  'Подозревает',
  'Ненавидит',
  'Зависит',
  'Союзник',
];

const DAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const GOAL_STATUS_LABELS: Record<NpcGoalStatus, string> = {
  active: 'Активна',
  closed: 'Закрыта',
  failed: 'Провалена',
  archived: 'В архиве',
  quiet: 'Затихла',
};

const WOUND_ORDER: WoundStage[] = ['healthy', 'scratch', 'wound', 'severe'];

function computeEscalatedWound(wounds: WoundEntry[], fallback: WoundStage): WoundStage {
  if (wounds.length === 0) return 'healthy';
  let scratches = 0;
  let normalWounds = 0;
  let severe = 0;
  for (const w of wounds) {
    if (w.severity === 'scratch') scratches += 1;
    else if (w.severity === 'wound') normalWounds += 1;
    else severe += 1;
  }
  // Auto-escalation: 2 scratches -> wound, 2 wounds -> severe
  const effectiveWounds = normalWounds + Math.floor(scratches / 2);
  if (severe > 0 || effectiveWounds >= 2) return 'severe';
  if (effectiveWounds >= 1) return 'wound';
  if (scratches > 0) return 'scratch';
  return fallback;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

/* ---------------- FULL MANUAL PROFILE EDITOR ---------------- */

interface CharacterFullEditorProps {
  character: CharacterProfile;
  allCharacters: CharacterProfile[];
  onChange: (next: CharacterProfile) => void;
}

export function CharacterFullEditor({
  character,
  allCharacters,
  onChange,
}: CharacterFullEditorProps) {
  const [newTag, setNewTag] = useState('');
  const [relTargetId, setRelTargetId] = useState('');
  const [relFacets, setRelFacets] = useState<string[]>([]);
  const [relNote, setRelNote] = useState('');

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
    };
    update({ relations: [...relations, entry] });
    setRelFacets([]);
    setRelNote('');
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

        <label className="space-y-1 block sm:col-span-1 lg:col-span-1">
          <span className="text-muted">Раса</span>
          <input
            type="text"
            value={character.species ?? ''}
            onChange={(e) => update({ species: e.target.value })}
            placeholder="Человек, эльф, автоматоны…"
            className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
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

      {/* Relations */}
      <div className="space-y-3 pt-3 border-t border-hairline">
        <p className="text-xs font-semibold text-primary">Как он относится к другим</p>
        {relations.length > 0 && (
          <div className="space-y-2">
            {relations.map((rel) => {
              const target = allCharacters.find((c) => c.id === rel.targetId);
              return (
                <div
                  key={rel.id}
                  className="p-3 rounded-lg bg-elevated border border-hairline flex items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="font-medium text-primary">
                      {target?.name ?? 'Неизвестный персонаж'}
                    </p>
                    <p className="text-accent">{rel.facets.join(' · ')}</p>
                    {rel.note && <p className="text-secondary">{rel.note}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => update({ relations: relations.filter((r) => r.id !== rel.id) })}
                    className="text-muted hover:text-danger shrink-0"
                    aria-label="Удалить связь"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {others.length > 0 && (
          <div className="p-3.5 rounded-lg bg-elevated/60 border border-hairline space-y-2.5 text-xs">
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
                placeholder="Заметка к связи…"
                className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
              />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] text-muted">Выберите до 3 граней отношений ({relFacets.length}/3):</p>
              <div className="flex flex-wrap gap-1.5">
                {RELATION_FACETS.map((facet) => {
                  const activeFacet = relFacets.includes(facet);
                  return (
                    <button
                      key={facet}
                      type="button"
                      onClick={() => toggleFacet(facet)}
                      className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                        activeFacet
                          ? 'bg-accent border-transparent font-medium'
                          : 'bg-surface border-hairline text-secondary hover:text-primary'
                      }`}
                    >
                      {facet}
                    </button>
                  );
                })}
              </div>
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
        )}
      </div>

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

      {/* Stats */}
      {Object.keys(character.stats).length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-hairline">
          {Object.entries(character.stats).map(([key, val]) => (
            <label key={key} className="p-2.5 rounded-lg bg-elevated border border-hairline text-center block">
              <span className="text-[11px] text-muted block">{key}</span>
              <input
                type="number"
                value={val}
                onChange={(e) =>
                  update({
                    stats: { ...character.stats, [key]: Number(e.target.value) || 0 },
                  })
                }
                className="mt-1 w-full bg-transparent text-center font-mono-data text-base font-semibold text-primary focus:outline-none"
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- "ФОРМА" TAB: WOUNDS, EFFECTS & RESOURCES ---------------- */

interface CharacterFormTabProps {
  character: CharacterProfile;
  onChange: (next: CharacterProfile) => void;
}

export function CharacterFormTab({ character, onChange }: CharacterFormTabProps) {
  const [woundLabel, setWoundLabel] = useState('');
  const [woundSeverity, setWoundSeverity] = useState<Exclude<WoundStage, 'healthy'>>('scratch');

  const [effName, setEffName] = useState('');
  const [effKind, setEffKind] = useState<'buff' | 'debuff'>('debuff');
  const [effSkillMod, setEffSkillMod] = useState('');
  const [effDuration, setEffDuration] = useState('1 сцена');
  const [effIgnoreLevel, setEffIgnoreLevel] = useState<WoundIgnoreLevel>('none');
  const [effIgnoreScope, setEffIgnoreScope] = useState<WoundIgnoreScope>('roll');
  const [effInstAgent, setEffInstAgent] = useState<InstructionTargetAgent>('judge');
  const [effInstLifecycle, setEffInstLifecycle] = useState<InstructionLifecycle>('effect');
  const [effInstText, setEffInstText] = useState('');
  const [effInstUses, setEffInstUses] = useState('');

  const [resName, setResName] = useState('');
  const [resMax, setResMax] = useState(100);
  const [resUnit, setResUnit] = useState('');

  const wounds = character.wounds ?? [];

  const handleAddWound = () => {
    const label = woundLabel.trim() || WOUND_LABELS[woundSeverity];
    const nextWounds: WoundEntry[] = [
      ...wounds,
      { id: makeId('wnd'), label, severity: woundSeverity },
    ];
    const escalated = computeEscalatedWound(nextWounds, character.wound);
    onChange({ ...character, wounds: nextWounds, wound: escalated });
    setWoundLabel('');
  };

  const handleRemoveWound = (id: string) => {
    const nextWounds = wounds.filter((w) => w.id !== id);
    const escalated = computeEscalatedWound(nextWounds, 'healthy');
    onChange({ ...character, wounds: nextWounds, wound: escalated });
  };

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
    const nextEff: StatusEffect = {
      id: makeId('eff'),
      name: effName.trim(),
      kind: effKind,
      duration: effDuration.trim() || '1 сцена',
      description: effSkillMod.trim() ? `Модификатор: ${effSkillMod.trim()}` : '',
      skillMod: effSkillMod.trim() || undefined,
      ignoreWoundPenalty: effIgnoreLevel !== 'none' ? effIgnoreLevel : undefined,
      ignoreWoundScope: effIgnoreLevel !== 'none' ? effIgnoreScope : undefined,
      instructions,
    };
    onChange({ ...character, effects: [...character.effects, nextEff] });
    setEffName('');
    setEffSkillMod('');
    setEffIgnoreLevel('none');
    setEffInstText('');
    setEffInstUses('');
  };

  const handleAddResource = () => {
    if (!resName.trim()) return;
    const key = `res_${Date.now().toString(36)}`;
    const maxVal = Math.max(1, Math.round(resMax) || 100);
    const nextRes: ResourceState = {
      key,
      name: resName.trim(),
      value: maxVal,
      min: 0,
      max: maxVal,
      unit: resUnit.trim(),
    };
    onChange({ ...character, resources: [...character.resources, nextRes] });
    setResName('');
    setResUnit('');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Wounds with Auto-Escalation */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-primary">Ранения</h3>
            <p className="text-[11px] text-muted">
              Автоэскалация: 2 царапины → ранение, 2 ранения → тяжёлое. Итоговое состояние:{' '}
              <span className="text-accent font-medium">{WOUND_LABELS[character.wound]}</span>
            </p>
          </div>
          <select
            value={character.wound}
            onChange={(e) => onChange({ ...character, wound: e.target.value as WoundStage })}
            className="px-2.5 py-1 rounded-md bg-elevated border border-hairline text-primary"
          >
            {WOUND_ORDER.map((w) => (
              <option key={w} value={w}>
                {WOUND_LABELS[w]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          {wounds.length === 0 ? (
            <p className="text-muted">Зафиксированных ранений нет.</p>
          ) : (
            wounds.map((w) => (
              <div
                key={w.id}
                className="p-2.5 rounded-lg bg-elevated border border-hairline flex items-center justify-between gap-2"
              >
                <span>
                  <strong className="text-primary">{w.label}</strong>{' '}
                  <span className="text-muted">· {WOUND_LABELS[w.severity]}</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveWound(w.id)}
                  className="text-muted hover:text-danger"
                  aria-label="Удалить ранение"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={woundLabel}
            onChange={(e) => setWoundLabel(e.target.value)}
            placeholder="Порез предплечья, ушиб…"
            className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <select
            value={woundSeverity}
            onChange={(e) => setWoundSeverity(e.target.value as Exclude<WoundStage, 'healthy'>)}
            className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          >
            <option value="scratch">Царапина</option>
            <option value="wound">Ранение</option>
            <option value="severe">Тяжёлое</option>
          </select>
          <button
            type="button"
            onClick={handleAddWound}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent font-medium shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Добавить
          </button>
        </div>
      </div>

      {/* Effects */}
      <div className="space-y-3 pt-3 border-t border-hairline">
        <h3 className="text-sm font-semibold text-primary">Эффекты</h3>
        <div className="space-y-1.5">
          {character.effects.length === 0 ? (
            <p className="text-muted">Активных эффектов нет.</p>
          ) : (
            character.effects.map((eff) => (
              <div
                key={eff.id}
                className="p-2.5 rounded-lg bg-elevated border border-hairline space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className={eff.kind === 'buff' ? 'text-ok font-medium' : 'text-danger font-medium'}>
                      {eff.name}
                    </span>
                    {eff.skillMod && <span className="font-mono-data text-accent">{eff.skillMod}</span>}
                    {eff.ignoreWoundPenalty && eff.ignoreWoundPenalty !== 'none' && (
                      <span className="text-[11px] text-ok">
                        игнор ран: {eff.ignoreWoundPenalty === 'full' ? 'полный' : 'частичный'} (
                        {eff.ignoreWoundScope === 'scene' ? 'на сцену' : 'на бросок'})
                      </span>
                    )}
                    <span className="text-muted">· {eff.duration}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...character,
                        effects: character.effects.filter((e) => e.id !== eff.id),
                      })
                    }
                    className="text-muted hover:text-danger shrink-0"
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
            ))
          )}
        </div>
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
              placeholder="Навык ±%"
              className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
            />
            <input
              type="text"
              value={effDuration}
              onChange={(e) => setEffDuration(e.target.value)}
              placeholder="Срок"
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
      </div>

      {/* Resources */}
      <div className="space-y-3 pt-3 border-t border-hairline">
        <h3 className="text-sm font-semibold text-primary">Ресурсы</h3>
        <div className="space-y-2">
          {character.resources.map((res) => (
            <div
              key={res.key}
              className="p-2.5 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-medium text-primary">{res.name}</span>
              <div className="flex items-center gap-2 font-mono-data">
                <input
                  type="number"
                  value={res.value}
                  onChange={(e) =>
                    onChange({
                      ...character,
                      resources: character.resources.map((r) =>
                        r.key === res.key
                          ? { ...r, value: Math.min(Math.max(Number(e.target.value) || 0, r.min), r.max) }
                          : r,
                      ),
                    })
                  }
                  className="w-16 px-2 py-1 rounded-md bg-surface border border-hairline text-primary text-center"
                />
                <span className="text-muted">/</span>
                <input
                  type="number"
                  value={res.max}
                  onChange={(e) =>
                    onChange({
                      ...character,
                      resources: character.resources.map((r) =>
                        r.key === res.key
                          ? { ...r, max: Math.max(1, Number(e.target.value) || 1) }
                          : r,
                      ),
                    })
                  }
                  className="w-16 px-2 py-1 rounded-md bg-surface border border-hairline text-primary text-center"
                />
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...character,
                      resources: character.resources.filter((r) => r.key !== res.key),
                    })
                  }
                  className="text-muted hover:text-danger"
                  aria-label="Удалить ресурс"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={resName}
            onChange={(e) => setResName(e.target.value)}
            placeholder="Новый ресурс (выносливость, серебро…)"
            className="sm:col-span-6 px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <input
            type="number"
            min={1}
            value={resMax}
            onChange={(e) => setResMax(Number(e.target.value) || 100)}
            placeholder="Макс."
            className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
          />
          <input
            type="text"
            value={resUnit}
            onChange={(e) => setResUnit(e.target.value)}
            placeholder="Ед."
            className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <button
            type="button"
            onClick={handleAddResource}
            disabled={!resName.trim()}
            className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-accent font-medium disabled:opacity-45"
          >
            Добавить
          </button>
        </div>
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


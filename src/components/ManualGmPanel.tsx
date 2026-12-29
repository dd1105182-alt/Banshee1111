import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  Campaign,
  CharacterProfile,
  GameDifficulty,
  HardChoiceFrequency,
  ManualOverrideConflict,
  MoralDilemmaConsequence,
  MoralDilemmaDirectionType,
  MoralDilemmaRecord,
  RumorRecord,
  RumorReliability,
} from '../types/index.ts';
import {
  DEFAULT_FETISH_LABELS,
  MARITAL_STATUS_LABELS,
  MARITAL_STATUS_OPTIONS,
  createDefaultBodySensitivity,
  describeLibidoLevel,
  sanitizeMaritalStatus,
} from '../data/fetishCatalog.ts';
import { RELATION_TAGS } from '../data/relationTags.ts';
import {
  HARD_CHOICES_FREQUENCY_META,
  getWorldRealism,
  sanitizeWorldRealism,
} from '../services/worldSwitches.ts';
import { RUMOR_RELIABILITY_META } from '../services/rumors.ts';
import {
  resolveManualOverrideConflictAcceptAi,
  resolveManualOverrideConflictKeepMine,
} from '../services/mutationEngine.ts';
import { IntimateBodyBlock } from './IntimateBodyBlock.tsx';

interface ManualGmPanelProps {
  campaign: Campaign;
  onUpdateCampaign: (next: Campaign) => void;
  onNotice?: (message: string) => void;
}

type ManualTab = 'npc' | 'world' | 'rumors' | 'dilemmas';

const DIFFICULTY_OPTIONS: { id: GameDifficulty; label: string }[] = [
  { id: 'no_rules', label: 'Без правил' },
  { id: 'easy', label: 'Лёгкая' },
  { id: 'medium', label: 'Средняя' },
  { id: 'hard', label: 'Сложная' },
  { id: 'nightmare', label: 'Кошмар' },
];

const DIRECTION_OPTIONS: { id: MoralDilemmaDirectionType; label: string }[] = [
  { id: 'self_sacrifice', label: 'Принять цену на себя' },
  { id: 'shift_cost', label: 'Переложить цену' },
  { id: 'refuse', label: 'Отказаться / отойти' },
  { id: 'risk_bypass', label: 'Риск / обход / пакт' },
];

const CONSEQUENCE_CATEGORY_LABELS: Record<MoralDilemmaConsequence['category'], string> = {
  freedom: 'Свобода',
  status: 'Статус',
  resource: 'Ресурсы',
  relation: 'Отношения',
  safety: 'Безопасность',
  reputation: 'Репутация',
  other: 'Другое',
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function LockButton({
  locked,
  label,
  onToggle,
}: {
  locked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={
        locked
          ? `Замок включён (${label}) — ИИ не перезапишет без подтверждения`
          : `Заблокировать от перезаписи ИИ (${label})`
      }
      aria-label={locked ? `Снять замок: ${label}` : `Заблокировать: ${label}`}
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded border transition-colors shrink-0 ${
        locked
          ? 'border-[var(--accent)] bg-accent/15 text-accent font-medium'
          : 'border-hairline bg-surface text-muted hover:text-primary'
      }`}
    >
      {locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
      {locked ? 'manualOverride' : 'Открыто'}
    </button>
  );
}

export function ManualGmPanel({ campaign, onUpdateCampaign, onNotice }: ManualGmPanelProps) {
  const [tab, setTab] = useState<ManualTab>('npc');
  const allChars = campaign.characters;
  const [selectedNpcId, setSelectedNpcId] = useState<string>(
    allChars.find((c) => !c.isPlayer)?.id ?? allChars[0]?.id ?? '',
  );
  const selectedNpc = allChars.find((c) => c.id === selectedNpcId) ?? allChars[0];

  const [newRelTargetId, setNewRelTargetId] = useState('');
  const [newRelFacet, setNewRelFacet] = useState(RELATION_TAGS[0]?.label ?? 'Симпатия');
  const [newRelSecret, setNewRelSecret] = useState(false);
  const [newFetishText, setNewFetishText] = useState('');
  const [newZoneLabel, setNewZoneLabel] = useState('');

  const [rumorTitle, setRumorTitle] = useState('');
  const [rumorZone, setRumorZone] = useState('');
  const [rumorReliability, setRumorReliability] = useState<RumorReliability>('medium');
  const [rumorHidden, setRumorHidden] = useState(false);

  const [dilTitle, setDilTitle] = useState('');
  const [dilSummary, setDilSummary] = useState('');
  const [dilDirection, setDilDirection] = useState<MoralDilemmaDirectionType>('self_sacrifice');
  const [dilConsLabel, setDilConsLabel] = useState('');
  const [dilConsCategory, setDilConsCategory] = useState<MoralDilemmaConsequence['category']>('reputation');
  const [consDraftByDil, setConsDraftByDil] = useState<Record<string, string>>({});

  const conflicts: ManualOverrideConflict[] = campaign.manualOverrideConflicts ?? [];
  const campLocks = campaign.manualOverrides ?? {};
  const realism = getWorldRealism(campaign.modules);
  const rumors = campaign.rumors ?? [];
  const dilemmas = campaign.dilemmas ?? [];

  const toggleCampLock = (key: string) => {
    const nextLocks = { ...campLocks, [key]: !campLocks[key] };
    onUpdateCampaign({ ...campaign, manualOverrides: nextLocks });
  };

  const patchNpc = (npc: CharacterProfile, patch: Partial<CharacterProfile>, lockKey?: string) => {
    const nextLocks = lockKey
      ? { ...(npc.manualOverrides ?? {}), [lockKey]: true }
      : npc.manualOverrides;
    const nextNpc: CharacterProfile = { ...npc, ...patch, manualOverrides: nextLocks };
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) => (c.id === npc.id ? nextNpc : c)),
    });
  };

  const toggleNpcLock = (npc: CharacterProfile, lockKey: string) => {
    const nextLocks = {
      ...(npc.manualOverrides ?? {}),
      [lockKey]: !npc.manualOverrides?.[lockKey],
    };
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) =>
        c.id === npc.id ? { ...c, manualOverrides: nextLocks } : c,
      ),
    });
  };

  const patchModules = (
    patch: Partial<Campaign['modules']>,
    lockKey?: string,
  ) => {
    const nextLocks = lockKey ? { ...campLocks, [lockKey]: true } : campLocks;
    onUpdateCampaign({
      ...campaign,
      manualOverrides: nextLocks,
      modules: { ...campaign.modules, ...patch },
    });
  };

  const patchRuleToggle = (
    key: 'dynamicReputation' | 'antiMetagame' | 'dynamicFactions' | 'gachaSystem',
    value: boolean,
  ) => {
    const lockKey = `modules.worldRuleToggles.${key}`;
    onUpdateCampaign({
      ...campaign,
      manualOverrides: { ...campLocks, [lockKey]: true },
      modules: {
        ...campaign.modules,
        worldRuleToggles: { ...campaign.modules.worldRuleToggles, [key]: value },
      },
    });
  };

  const patchRealism = (patch: Partial<typeof realism>) => {
    onUpdateCampaign({
      ...campaign,
      manualOverrides: { ...campLocks, 'modules.realismSettings': true },
      modules: {
        ...campaign.modules,
        realismSettings: sanitizeWorldRealism({ ...realism, ...patch }),
      },
    });
  };

  const handleAddRumor = () => {
    const title = rumorTitle.trim();
    if (!title) return;
    const rec: RumorRecord = {
      id: makeId('rum'),
      title,
      content: title,
      zoneOrFaction: rumorZone.trim() || 'Общая молва',
      locationId: campaign.currentLocationId,
      knownLocationIds: [campaign.currentLocationId],
      witnesses: [],
      reliability: rumorReliability,
      isHidden: rumorHidden,
      sourceTurn: campaign.turnCount,
      updatedAt: new Date().toISOString(),
    };
    onUpdateCampaign({
      ...campaign,
      rumors: [rec, ...rumors],
      manualOverrides: { ...campLocks, [`rumors.${rec.id}`]: true },
    });
    setRumorTitle('');
    setRumorZone('');
    setRumorHidden(false);
    onNotice?.(`Слух «${title}» добавлен вручную и защищён замком.`);
  };

  const handleAddDilemma = () => {
    const title = dilTitle.trim();
    if (!title) return;
    const dirLabel = DIRECTION_OPTIONS.find((d) => d.id === dilDirection)?.label;
    const consequences: MoralDilemmaConsequence[] = dilConsLabel.trim()
      ? [
          {
            id: makeId('dcons'),
            label: dilConsLabel.trim(),
            category: dilConsCategory,
            detail: '',
            active: true,
          },
        ]
      : [];
    const rec: MoralDilemmaRecord = {
      id: makeId('dil'),
      title,
      promptSummary: dilSummary.trim(),
      chosenDirection: dilDirection,
      chosenDirectionLabel: dirLabel,
      status: 'open',
      turnNumber: campaign.turnCount,
      consequences,
      updatedAt: new Date().toISOString(),
    };
    onUpdateCampaign({
      ...campaign,
      dilemmas: [rec, ...dilemmas],
      manualOverrides: { ...campLocks, [`dilemmas.${rec.id}`]: true },
    });
    setDilTitle('');
    setDilSummary('');
    setDilConsLabel('');
    onNotice?.(`Дилемма «${title}» создана вручную и защищена замком.`);
  };

  return (
    <div className="p-5 rounded-xl bg-surface border border-hairline space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-primary">
            Ручной пульт ГМ (локально, без запросов к ИИ)
          </p>
          <p className="text-xs text-secondary mt-0.5">
            Правые изменения сохраняются напрямую и помечаются флагом manualOverride, чтобы ИИ не перезаписывал их молча.
          </p>
        </div>
        <span className="font-mono-data text-[11px] text-accent">
          Замков: {Object.values(campLocks).filter(Boolean).length +
            campaign.characters.reduce(
              (acc, ch) => acc + Object.values(ch.manualOverrides ?? {}).filter(Boolean).length,
              0,
            )}
        </span>
      </div>

      {/* Override Conflicts Banner */}
      {conflicts.length > 0 && (
        <div className="p-3.5 rounded-lg bg-elevated border border-[var(--warn)] space-y-2.5 text-xs">
          <p className="inline-flex items-center gap-1.5 font-medium text-warn">
            <AlertTriangle className="w-4 h-4" />
            Конфликт с ручной правкой ГМ ({conflicts.length})
          </p>
          {conflicts.map((c) => (
            <div
              key={c.id}
              className="p-2.5 rounded-md bg-surface border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-primary font-medium">
                  {c.entityLabel} · {c.fieldLabel}
                </p>
                <p className="text-[11px] text-secondary">
                  Моё: <span className="text-primary">{c.currentValueSummary}</span> · ИИ:{' '}
                  <span className="text-accent">{c.proposedValueSummary}</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateCampaign(resolveManualOverrideConflictKeepMine(campaign, c.id));
                    onNotice?.(`Оставлена ручная правка: ${c.fieldLabel}.`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                >
                  <Check className="w-3 h-3" />
                  Оставить моё
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateCampaign(resolveManualOverrideConflictAcceptAi(campaign, c.id));
                    onNotice?.(`Принято значение ИИ: ${c.fieldLabel}.`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent font-medium"
                >
                  Принять ИИ
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-elevated border border-hairline text-xs">
        {(
          [
            ['npc', `Персонажи (${allChars.length})`],
            ['world', 'Мир и модули'],
            ['rumors', `Слухи (${rumors.length})`],
            ['dilemmas', `Дилеммы (${dilemmas.length})`],
          ] as [ManualTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-md transition-colors ${
              tab === id ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* NPC Tab */}
      {tab === 'npc' && (
        <div className="space-y-4 text-xs">
          {!selectedNpc ? (
            <p className="text-muted">В кампании пока нет персонажей.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted">Персонаж:</span>
                <select
                  value={selectedNpc.id}
                  onChange={(e) => setSelectedNpcId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                >
                  {allChars.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                      {n.isPlayer ? ' (Герой)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Libido (NPC-only) */}
              <div key={selectedNpc.id} className="space-y-4">
              {!selectedNpc.isPlayer && (() => {
                const val = Math.min(100, Math.max(0, Math.round(selectedNpc.libidoLevel ?? 30)));
                const info = describeLibidoLevel(val);
                const locked = Boolean(selectedNpc.manualOverrides?.libidoLevel);
                return (
                  <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-primary">
                        Потребность в сексе (NPC): <span className="font-mono-data text-accent">{val}%</span> · {info.label}
                      </span>
                      <LockButton
                        locked={locked}
                        label="libidoLevel"
                        onToggle={() => toggleNpcLock(selectedNpc, 'libidoLevel')}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => patchNpc(selectedNpc, { libidoLevel: Math.max(0, val - 10) }, 'libidoLevel')}
                        className="p-1.5 rounded border border-hairline bg-surface hover:bg-theme-hover text-primary"
                        aria-label="Уменьшить потребность"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={val}
                        onChange={(e) => patchNpc(selectedNpc, { libidoLevel: Number(e.target.value) }, 'libidoLevel')}
                        className="flex-1 accent-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => patchNpc(selectedNpc, { libidoLevel: Math.min(100, val + 10) }, 'libidoLevel')}
                        className="p-1.5 rounded border border-hairline bg-surface hover:bg-theme-hover text-primary"
                        aria-label="Увеличить потребность"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => patchNpc(selectedNpc, { libidoLevel: 30 }, 'libidoLevel')}
                        className="px-2 py-1 rounded border border-hairline bg-surface hover:bg-theme-hover text-secondary"
                        title="Сбросить к 30%"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Marital Status */}
              <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-primary">Семейное положение</span>
                  <LockButton
                    locked={Boolean(selectedNpc.manualOverrides?.maritalStatus)}
                    label="maritalStatus"
                    onToggle={() => toggleNpcLock(selectedNpc, 'maritalStatus')}
                  />
                </div>
                <select
                  value={selectedNpc.maritalStatus ?? 'single'}
                  onChange={(e) =>
                    patchNpc(
                      selectedNpc,
                      { maritalStatus: sanitizeMaritalStatus(e.target.value) ?? 'single' },
                      'maritalStatus',
                    )
                  }
                  className="w-full sm:w-auto px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-primary"
                >
                  {MARITAL_STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {MARITAL_STATUS_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </div>

              {/* Relations & isSecret */}
              <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-primary">
                    Связи и флаг тайны ({selectedNpc.relations?.length ?? 0})
                  </span>
                  <LockButton
                    locked={Boolean(selectedNpc.manualOverrides?.relations)}
                    label="relations"
                    onToggle={() => toggleNpcLock(selectedNpc, 'relations')}
                  />
                </div>
                {(selectedNpc.relations ?? []).map((rel) => {
                  const tName = campaign.characters.find((c) => c.id === rel.targetId)?.name ?? rel.targetId;
                  return (
                    <div
                      key={rel.id}
                      className="p-2 rounded bg-surface border border-hairline flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="text-primary">
                        → {tName}: <span className="text-accent">{rel.facets.join(', ')}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            patchNpc(
                              selectedNpc,
                              {
                                relations: (selectedNpc.relations ?? []).map((r) =>
                                  r.id === rel.id ? { ...r, isSecret: !r.isSecret } : r,
                                ),
                              },
                              'relations',
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] ${
                            rel.isSecret
                              ? 'border-[var(--accent)] text-accent'
                              : 'border-hairline text-muted'
                          }`}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          {rel.isSecret ? 'Тайно' : 'Открыто'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            patchNpc(
                              selectedNpc,
                              { relations: (selectedNpc.relations ?? []).filter((r) => r.id !== rel.id) },
                              'relations',
                            )
                          }
                          className="text-muted hover:text-danger p-0.5"
                          aria-label="Удалить связь"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-2">
                  <select
                    value={newRelTargetId || campaign.characters.find((c) => c.id !== selectedNpc.id)?.id || ''}
                    onChange={(e) => setNewRelTargetId(e.target.value)}
                    className="px-2 py-1.5 rounded bg-surface border border-hairline text-primary"
                  >
                    {campaign.characters
                      .filter((c) => c.id !== selectedNpc.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  <select
                    value={newRelFacet}
                    onChange={(e) => setNewRelFacet(e.target.value)}
                    className="px-2 py-1.5 rounded bg-surface border border-hairline text-primary"
                  >
                    {RELATION_TAGS.map((t) => (
                      <option key={t.id} value={t.label}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRelSecret}
                      onChange={(e) => setNewRelSecret(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    isSecret
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId =
                        newRelTargetId || campaign.characters.find((c) => c.id !== selectedNpc.id)?.id;
                      if (!targetId) return;
                      patchNpc(
                        selectedNpc,
                        {
                          relations: [
                            ...(selectedNpc.relations ?? []),
                            {
                              id: makeId('rel'),
                              targetId,
                              facets: [newRelFacet],
                              isSecret: newRelSecret || undefined,
                            },
                          ],
                        },
                        'relations',
                      );
                      setNewRelSecret(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-accent font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Добавить
                  </button>
                </div>
              </div>

              {/* Fetishes */}
              <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-primary">
                    Фетиши / теги ({selectedNpc.fetishes?.length ?? 0})
                  </span>
                  <LockButton
                    locked={Boolean(selectedNpc.manualOverrides?.fetishes)}
                    label="fetishes"
                    onToggle={() => toggleNpcLock(selectedNpc, 'fetishes')}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(
                    new Set([
                      ...(realism.fetishCatalog.length > 0 ? realism.fetishCatalog : DEFAULT_FETISH_LABELS),
                      ...(selectedNpc.fetishes ?? []),
                    ]),
                  ).map((tag) => {
                    const active = (selectedNpc.fetishes ?? []).includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          const cur = selectedNpc.fetishes ?? [];
                          patchNpc(
                            selectedNpc,
                            { fetishes: active ? cur.filter((f) => f !== tag) : [...cur, tag] },
                            'fetishes',
                          );
                        }}
                        className={`px-2 py-1 text-[11px] rounded border ${
                          active
                            ? 'bg-accent border-transparent font-medium'
                            : 'bg-surface border-hairline text-secondary hover:text-primary'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newFetishText}
                    onChange={(e) => setNewFetishText(e.target.value)}
                    placeholder="Добавить свой тег…"
                    className="flex-1 px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newFetishText.trim();
                      if (!clean) return;
                      const cur = selectedNpc.fetishes ?? [];
                      if (!cur.includes(clean)) {
                        patchNpc(selectedNpc, { fetishes: [...cur, clean] }, 'fetishes');
                      }
                      setNewFetishText('');
                    }}
                    className="px-2.5 py-1.5 rounded border border-hairline bg-surface hover:bg-theme-hover text-primary"
                  >
                    + Тег
                  </button>
                </div>
              </div>

              {/* Body sensitivity */}
              <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-primary">
                    Чувствительность частей тела ({selectedNpc.bodySensitivity?.length ?? 0})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        patchNpc(
                          selectedNpc,
                          { bodySensitivity: createDefaultBodySensitivity() },
                          'bodySensitivity',
                        )
                      }
                      className="px-2 py-0.5 rounded border border-hairline bg-surface text-secondary hover:text-primary text-[10px]"
                    >
                      Сбросить базовые
                    </button>
                    <LockButton
                      locked={Boolean(selectedNpc.manualOverrides?.bodySensitivity)}
                      label="bodySensitivity"
                      onToggle={() => toggleNpcLock(selectedNpc, 'bodySensitivity')}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(selectedNpc.bodySensitivity ?? []).map((zone) => (
                    <div
                      key={zone.id}
                      className="p-2 rounded bg-surface border border-hairline flex items-center gap-2"
                    >
                      <span className="text-primary truncate flex-1">{zone.label}</span>
                      <button
                        type="button"
                        onClick={() =>
                          patchNpc(
                            selectedNpc,
                            {
                              bodySensitivity: (selectedNpc.bodySensitivity ?? []).map((z) =>
                                z.id === zone.id ? { ...z, value: Math.max(0, z.value - 10) } : z,
                              ),
                            },
                            'bodySensitivity',
                          )
                        }
                        className="p-1 rounded border border-hairline text-muted hover:text-primary"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono-data text-accent w-9 text-center">{zone.value}%</span>
                      <button
                        type="button"
                        onClick={() =>
                          patchNpc(
                            selectedNpc,
                            {
                              bodySensitivity: (selectedNpc.bodySensitivity ?? []).map((z) =>
                                z.id === zone.id ? { ...z, value: Math.min(100, z.value + 10) } : z,
                              ),
                            },
                            'bodySensitivity',
                          )
                        }
                        className="p-1 rounded border border-hairline text-muted hover:text-primary"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchNpc(
                            selectedNpc,
                            {
                              bodySensitivity: (selectedNpc.bodySensitivity ?? []).filter(
                                (z) => z.id !== zone.id,
                              ),
                            },
                            'bodySensitivity',
                          )
                        }
                        className="text-muted hover:text-danger"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newZoneLabel}
                    onChange={(e) => setNewZoneLabel(e.target.value)}
                    placeholder="Новая зона тела…"
                    className="flex-1 px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newZoneLabel.trim();
                      if (!clean) return;
                      patchNpc(
                        selectedNpc,
                        {
                          bodySensitivity: [
                            ...(selectedNpc.bodySensitivity ?? []),
                            { id: makeId('bs'), label: clean, value: 50, isCustom: true },
                          ],
                        },
                        'bodySensitivity',
                      );
                      setNewZoneLabel('');
                    }}
                    className="px-2.5 py-1.5 rounded border border-hairline bg-surface hover:bg-theme-hover text-primary"
                  >
                    + Зона
                  </button>
                </div>
              </div>

              {/* Sexual Life & Body Measurements (Hero & NPC) */}
              <IntimateBodyBlock
                value={selectedNpc}
                gender={selectedNpc.gender}
                locks={selectedNpc.manualOverrides}
                onToggleLock={(key) => toggleNpcLock(selectedNpc, key)}
                onChange={(patch) => {
                  const nextLocks = { ...(selectedNpc.manualOverrides ?? {}) };
                  if ('isVirgin' in patch) nextLocks.isVirgin = true;
                  if ('partnersCount' in patch) nextLocks.partnersCount = true;
                  if ('sexualHistoryNote' in patch) nextLocks.sexualHistoryNote = true;
                  if ('sexualHistorySecret' in patch) nextLocks.sexualHistorySecret = true;
                  if ('bodyMeasurements' in patch) nextLocks.bodyMeasurements = true;
                  onUpdateCampaign({
                    ...campaign,
                    characters: campaign.characters.map((c) =>
                      c.id === selectedNpc.id
                        ? { ...c, ...patch, manualOverrides: nextLocks }
                        : c,
                    ),
                  });
                }}
              />
              </div>
            </>
          )}
        </div>
      )}

      {/* World & Modules Tab */}
      {tab === 'world' && (
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-primary">Сложность кампании</span>
              <LockButton
                locked={Boolean(campLocks['modules.difficulty'])}
                label="difficulty"
                onToggle={() => toggleCampLock('modules.difficulty')}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DIFFICULTY_OPTIONS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => patchModules({ difficulty: d.id }, 'modules.difficulty')}
                  className={`px-2.5 py-1 rounded border ${
                    (campaign.modules.difficulty ?? 'medium') === d.id
                      ? 'bg-accent border-transparent font-medium'
                      : 'bg-surface border-hairline text-secondary hover:text-primary'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
            <p className="font-medium text-primary">Активные модули</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  ['Быт', Boolean(campaign.modules.lifestyleEnabled), 'modules.lifestyleEnabled', () => patchModules({ lifestyleEnabled: !campaign.modules.lifestyleEnabled }, 'modules.lifestyleEnabled')],
                  ['Эстафета', Boolean(campaign.modules.relayEnabled), 'modules.relayEnabled', () => patchModules({ relayEnabled: !campaign.modules.relayEnabled }, 'modules.relayEnabled')],
                  ['Пощада', Boolean(campaign.modules.mercyEnabled), 'modules.mercyEnabled', () => patchModules({ mercyEnabled: !campaign.modules.mercyEnabled }, 'modules.mercyEnabled')],
                  ['Динамическая репутация', campaign.modules.worldRuleToggles.dynamicReputation !== false, 'modules.worldRuleToggles.dynamicReputation', () => patchRuleToggle('dynamicReputation', campaign.modules.worldRuleToggles.dynamicReputation === false)],
                  ['Анти-метагейминг', Boolean(campaign.modules.worldRuleToggles.antiMetagame), 'modules.worldRuleToggles.antiMetagame', () => patchRuleToggle('antiMetagame', !campaign.modules.worldRuleToggles.antiMetagame)],
                  ['Динамические фракции', Boolean(campaign.modules.worldRuleToggles.dynamicFactions), 'modules.worldRuleToggles.dynamicFactions', () => patchRuleToggle('dynamicFactions', !campaign.modules.worldRuleToggles.dynamicFactions)],
                  ['Гача-система', Boolean(campaign.modules.worldRuleToggles.gachaSystem), 'modules.worldRuleToggles.gachaSystem', () => patchRuleToggle('gachaSystem', !campaign.modules.worldRuleToggles.gachaSystem)],
                ] as [string, boolean, string, () => void][]
              ).map(([label, enabled, lockKey, toggle]) => (
                <div
                  key={lockKey}
                  className="p-2 rounded bg-surface border border-hairline flex items-center justify-between gap-2"
                >
                  <label className="inline-flex items-center gap-2 text-primary cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={toggle}
                      className="accent-[var(--accent)]"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                  <LockButton
                    locked={Boolean(campLocks[lockKey])}
                    label={label}
                    onToggle={() => toggleCampLock(lockKey)}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-primary">Реализм 18+ и «Сложный выбор»</span>
              <LockButton
                locked={Boolean(campLocks['modules.realismSettings'])}
                label="realismSettings"
                onToggle={() => toggleCampLock('modules.realismSettings')}
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="inline-flex items-center gap-1.5 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={realism.libidoEnabled}
                  onChange={(e) => patchRealism({ libidoEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Потребность (NPC)
              </label>
              <label className="inline-flex items-center gap-1.5 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={realism.fetishesEnabled}
                  onChange={(e) => patchRealism({ fetishesEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Фетиши
              </label>
              <label className="inline-flex items-center gap-1.5 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={realism.unhealthyLoveEnabled}
                  onChange={(e) => patchRealism({ unhealthyLoveEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Нездоровая любовь
              </label>
              <label className="inline-flex items-center gap-1.5 text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={realism.hardChoicesEnabled}
                  onChange={(e) => patchRealism({ hardChoicesEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Сложный выбор
              </label>
            </div>
            {realism.hardChoicesEnabled && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-muted">Частота:</span>
                {(['low', 'medium', 'high'] as HardChoiceFrequency[]).map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() =>
                      patchRealism({
                        hardChoicesFrequency: freq,
                        hardChoicesCooldownTurns: HARD_CHOICES_FREQUENCY_META[freq].defaultCooldown,
                      })
                    }
                    className={`px-2 py-0.5 rounded border ${
                      realism.hardChoicesFrequency === freq
                        ? 'bg-accent border-transparent font-medium'
                        : 'bg-surface border-hairline text-secondary'
                    }`}
                  >
                    {HARD_CHOICES_FREQUENCY_META[freq].label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => patchRealism({ lastHardChoiceTurn: -999 })}
                  className="px-2 py-0.5 rounded border border-hairline bg-surface text-secondary hover:text-primary"
                >
                  Сбросить кулдаун
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Rumors Tab */}
      {tab === 'rumors' && (
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={rumorTitle}
                onChange={(e) => setRumorTitle(e.target.value)}
                placeholder="Заголовок слуха…"
                className="px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              />
              <input
                type="text"
                value={rumorZone}
                onChange={(e) => setRumorZone(e.target.value)}
                placeholder="Фракция / зона…"
                className="px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              />
              <select
                value={rumorReliability}
                onChange={(e) => setRumorReliability(e.target.value as RumorReliability)}
                className="px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              >
                {(['low', 'medium', 'high', 'confirmed'] as RumorReliability[]).map((k) => (
                  <option key={k} value={k}>
                    {RUMOR_RELIABILITY_META[k].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={rumorHidden}
                  onChange={(e) => setRumorHidden(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Скрытый слух (isHidden)
              </label>
              <button
                type="button"
                onClick={handleAddRumor}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-accent font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить слух
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {rumors.length === 0 ? (
              <p className="text-muted">Слухов пока нет.</p>
            ) : (
              rumors.map((rm) => {
                const lockKey = `rumors.${rm.id}`;
                return (
                  <div
                    key={rm.id}
                    className="p-2.5 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-primary font-medium truncate">{rm.title}</p>
                      <p className="text-[11px] text-secondary">
                        {rm.zoneOrFaction} · {RUMOR_RELIABILITY_META[rm.reliability].label}
                        {rm.isHidden ? ' · скрыт' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={rm.reliability}
                        onChange={(e) =>
                          onUpdateCampaign({
                            ...campaign,
                            rumors: rumors.map((r) =>
                              r.id === rm.id
                                ? { ...r, reliability: e.target.value as RumorReliability }
                                : r,
                            ),
                            manualOverrides: { ...campLocks, [lockKey]: true },
                          })
                        }
                        className="px-2 py-0.5 rounded bg-surface border border-hairline text-primary text-[11px]"
                      >
                        {(['low', 'medium', 'high', 'confirmed'] as RumorReliability[]).map((k) => (
                          <option key={k} value={k}>
                            {RUMOR_RELIABILITY_META[k].label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCampaign({
                            ...campaign,
                            rumors: rumors.map((r) =>
                              r.id === rm.id ? { ...r, isHidden: !r.isHidden } : r,
                            ),
                            manualOverrides: { ...campLocks, [lockKey]: true },
                          })
                        }
                        className="px-2 py-0.5 rounded border border-hairline bg-surface text-[10px] text-secondary"
                      >
                        {rm.isHidden ? 'Показать' : 'Скрыть'}
                      </button>
                      <LockButton
                        locked={Boolean(campLocks[lockKey])}
                        label={rm.title}
                        onToggle={() => toggleCampLock(lockKey)}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCampaign({
                            ...campaign,
                            rumors: rumors.filter((r) => r.id !== rm.id),
                          })
                        }
                        className="text-muted hover:text-danger p-0.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Moral Dilemmas Tab */}
      {tab === 'dilemmas' && (
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={dilTitle}
                onChange={(e) => setDilTitle(e.target.value)}
                placeholder="Название моральной дилеммы…"
                className="px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              />
              <select
                value={dilDirection}
                onChange={(e) => setDilDirection(e.target.value as MoralDilemmaDirectionType)}
                className="px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              >
                {DIRECTION_OPTIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={dilSummary}
                onChange={(e) => setDilSummary(e.target.value)}
                placeholder="Краткая суть и ставки…"
                className="sm:col-span-2 px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              />
              <input
                type="text"
                value={dilConsLabel}
                onChange={(e) => setDilConsLabel(e.target.value)}
                placeholder="Последствие / цена (напр., розыск стражей)…"
                className="px-2.5 py-1.5 rounded bg-surface border border-hairline text-primary"
              />
              <div className="flex gap-2">
                <select
                  value={dilConsCategory}
                  onChange={(e) =>
                    setDilConsCategory(e.target.value as MoralDilemmaConsequence['category'])
                  }
                  className="flex-1 px-2 py-1.5 rounded bg-surface border border-hairline text-primary"
                >
                  {Object.entries(CONSEQUENCE_CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddDilemma}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-accent font-medium shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Добавить
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {dilemmas.length === 0 ? (
              <p className="text-muted">Зафиксированных дилемм пока нет.</p>
            ) : (
              dilemmas.map((dl) => {
                const lockKey = `dilemmas.${dl.id}`;
                const consDraft = consDraftByDil[dl.id] ?? '';
                return (
                  <div
                    key={dl.id}
                    className="p-3 rounded-lg bg-elevated border border-hairline space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-primary">
                          {dl.title} <span className="font-mono-data text-[10px] text-muted">ход {dl.turnNumber}</span>
                        </p>
                        {dl.promptSummary && (
                          <p className="text-[11px] text-secondary">{dl.promptSummary}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={dl.status}
                          onChange={(e) =>
                            onUpdateCampaign({
                              ...campaign,
                              dilemmas: dilemmas.map((d) =>
                                d.id === dl.id
                                  ? { ...d, status: e.target.value as MoralDilemmaRecord['status'] }
                                  : d,
                              ),
                              manualOverrides: { ...campLocks, [lockKey]: true },
                            })
                          }
                          className="px-2 py-0.5 rounded bg-surface border border-hairline text-primary text-[11px]"
                        >
                          <option value="open">Открыта</option>
                          <option value="resolved">Решена</option>
                          <option value="rolled_back">Откачена</option>
                        </select>
                        <LockButton
                          locked={Boolean(campLocks[lockKey])}
                          label={dl.title}
                          onToggle={() => toggleCampLock(lockKey)}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCampaign({
                              ...campaign,
                              dilemmas: dilemmas.filter((d) => d.id !== dl.id),
                            })
                          }
                          className="text-muted hover:text-danger p-0.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pl-2 border-l border-hairline">
                      {dl.consequences.map((c) => (
                        <div
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <span className={c.rolledBack || !c.active ? 'text-muted line-through' : 'text-primary'}>
                            [{CONSEQUENCE_CATEGORY_LABELS[c.category]}] {c.label}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateCampaign({
                                  ...campaign,
                                  dilemmas: dilemmas.map((d) =>
                                    d.id === dl.id
                                      ? {
                                          ...d,
                                          consequences: d.consequences.map((cc) =>
                                            cc.id === c.id
                                              ? {
                                                  ...cc,
                                                  active: !cc.active,
                                                  rolledBack: cc.active ? true : false,
                                                }
                                              : cc,
                                          ),
                                        }
                                      : d,
                                  ),
                                  manualOverrides: { ...campLocks, [lockKey]: true },
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-hairline bg-surface text-secondary hover:text-primary"
                            >
                              {c.rolledBack || !c.active ? (
                                <>
                                  <Check className="w-2.5 h-2.5" />
                                  Вернуть
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Откатить
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateCampaign({
                                  ...campaign,
                                  dilemmas: dilemmas.map((d) =>
                                    d.id === dl.id
                                      ? {
                                          ...d,
                                          consequences: d.consequences.filter((cc) => cc.id !== c.id),
                                        }
                                      : d,
                                  ),
                                  manualOverrides: { ...campLocks, [lockKey]: true },
                                })
                              }
                              className="text-muted hover:text-danger p-0.5"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                      <div className="flex gap-1.5 pt-1">
                        <input
                          type="text"
                          value={consDraft}
                          onChange={(e) =>
                            setConsDraftByDil((prev) => ({ ...prev, [dl.id]: e.target.value }))
                          }
                          placeholder="Добавить флаг последствия…"
                          className="flex-1 px-2 py-1 rounded bg-surface border border-hairline text-primary text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = consDraft.trim();
                            if (!clean) return;
                            onUpdateCampaign({
                              ...campaign,
                              dilemmas: dilemmas.map((d) =>
                                d.id === dl.id
                                  ? {
                                      ...d,
                                      consequences: [
                                        ...d.consequences,
                                        {
                                          id: makeId('dcons'),
                                          label: clean,
                                          category: 'other',
                                          detail: '',
                                          active: true,
                                        },
                                      ],
                                    }
                                  : d,
                              ),
                              manualOverrides: { ...campLocks, [lockKey]: true },
                            });
                            setConsDraftByDil((prev) => ({ ...prev, [dl.id]: '' }));
                          }}
                          className="px-2 py-1 rounded border border-hairline bg-surface hover:bg-theme-hover text-primary text-[11px]"
                        >
                          + Флаг
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  EyeOff,
  Loader2,
  Plus,
  Scale,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ApiSettings,
  Campaign,
  PactCostKind,
  PactPartyType,
  PactPenaltySeverity,
  PactRecord,
  PactRewardKind,
  PactStatus,
  PactTermCost,
  PactTermReward,
  WoundStage,
} from '../types/index.ts';
import { applyGmOperations } from '../services/mutationEngine.ts';
import {
  PACT_COST_KIND_LABELS,
  PACT_PARTY_LABELS,
  PACT_REWARD_KIND_LABELS,
  PACT_SEVERITY_LABELS,
  PACT_STATUS_LABELS,
  activatePactAtomically,
  evaluatePactWithGm,
  recordPactRejectionOrCounter,
  triggerPactViolation,
} from '../services/pacts.ts';

interface PactsPanelProps {
  campaign: Campaign;
  apiSettings?: ApiSettings;
  onUpdateCampaign: (next: Campaign) => void;
  onNotice?: (msg: string) => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function statusClass(status: PactStatus): string {
  switch (status) {
    case 'active':
      return 'text-ok';
    case 'fulfilled':
      return 'text-accent';
    case 'violated':
    case 'rejected':
      return 'text-danger';
    case 'counteroffer':
    case 'evaluating':
      return 'text-warn';
    default:
      return 'text-muted';
  }
}

export function PactsPanel({
  campaign,
  apiSettings,
  onUpdateCampaign,
  onNotice,
}: PactsPanelProps) {
  const hero = campaign.characters.find((c) => c.isPlayer) ?? campaign.characters[0];
  const npcs = campaign.characters.filter((c) => !c.isPlayer && c.alive);
  const pacts = campaign.pacts ?? [];
  const violations = campaign.pactViolations ?? [];

  const heroItems = [
    ...Object.values(hero?.equipment ?? {})
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((item) => item.name),
    ...(hero?.inventory ?? []).map((item) => item.name),
  ];
  const heroAbilities = (hero?.techniques ?? []).map((t) => t.name);
  const heroResources = hero?.resources ?? [];

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [violatingId, setViolatingId] = useState<string | null>(null);
  const [violationReason, setViolationReason] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'closed'>('all');

  const [title, setTitle] = useState('');
  const [partyType, setPartyType] = useState<PactPartyType>('entity');
  const [partyName, setPartyName] = useState('');
  const [partyCharacterId, setPartyCharacterId] = useState<string>('');
  const [conditions, setConditions] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [penaltySeverity, setPenaltySeverity] = useState<PactPenaltySeverity>('critical_maim');
  const [penaltyHidden, setPenaltyHidden] = useState(false);
  const [penaltyDescription, setPenaltyDescription] = useState('');
  const [costs, setCosts] = useState<PactTermCost[]>([
    { id: makeId('cost'), kind: 'resource', label: '1 фокус', targetName: 'focus', amount: 1 },
  ]);
  const [rewards, setRewards] = useState<PactTermReward[]>([
    { id: makeId('rew'), kind: 'ability', label: '', description: '' },
  ]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setPartyType('entity');
    setPartyName('');
    setPartyCharacterId('');
    setConditions('');
    setKeywordsText('');
    setPenaltySeverity('critical_maim');
    setPenaltyHidden(false);
    setPenaltyDescription('');
    setCosts([{ id: makeId('cost'), kind: 'resource', label: '1 фокус', targetName: 'focus', amount: 1 }]);
    setRewards([{ id: makeId('rew'), kind: 'ability', label: '', description: '' }]);
  };

  const openEditForm = (pact: PactRecord) => {
    setEditingId(pact.id);
    setTitle(pact.title);
    setPartyType(pact.partyType);
    setPartyName(pact.partyName);
    setPartyCharacterId(pact.partyCharacterId ?? '');
    setConditions(pact.conditions);
    setKeywordsText((pact.violationKeywords ?? []).join(', '));
    setPenaltySeverity(pact.penaltySeverity);
    setPenaltyHidden(pact.penaltyHidden);
    setPenaltyDescription(pact.penaltyDescription);
    setCosts(pact.costs.length > 0 ? pact.costs.map((c) => ({ ...c })) : []);
    setRewards(pact.rewards.length > 0 ? pact.rewards.map((r) => ({ ...r })) : []);
    setShowForm(true);
  };

  const buildDraftFromForm = (): PactRecord | null => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      onNotice?.('Укажите название контракта.');
      return null;
    }
    const cleanCosts = costs
      .filter((c) => c.label.trim().length > 0 || (c.targetName ?? '').trim().length > 0)
      .map((c) => ({ ...c, label: c.label.trim() || (c.targetName ?? '').trim() }));
    const cleanRewards = rewards
      .filter((r) => r.label.trim().length > 0)
      .map((r) => ({ ...r, label: r.label.trim() }));
    if (cleanCosts.length === 0 || cleanRewards.length === 0) {
      onNotice?.('Добавьте хотя бы одну плату и одну награду.');
      return null;
    }
    const resolvedPartyName =
      partyType === 'self'
        ? hero?.name ?? 'Сам герой'
        : partyName.trim() || PACT_PARTY_LABELS[partyType];
    const now = new Date().toISOString();
    const existing = editingId ? pacts.find((p) => p.id === editingId) : undefined;
    const violationKeywords = keywordsText
      .split(',')
      .map((k) => k.trim())
      .filter((k) => k.length >= 3);

    return {
      id: existing?.id ?? makeId('pact'),
      title: cleanTitle,
      partyType,
      partyName: resolvedPartyName,
      partyCharacterId: partyType === 'npc' && partyCharacterId ? partyCharacterId : undefined,
      costs: cleanCosts,
      rewards: cleanRewards,
      conditions: conditions.trim(),
      penaltyHidden,
      penaltySeverity,
      penaltyDescription: penaltyDescription.trim(),
      status: 'draft',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      violationKeywords: violationKeywords.length > 0 ? violationKeywords : undefined,
    };
  };

  const handleSaveDraft = () => {
    const draft = buildDraftFromForm();
    if (!draft) return;
    const updated = applyGmOperations(
      campaign,
      [
        {
          id: makeId('op_pd'),
          type: 'pact.upsert',
          target: draft.id,
          summary: `Черновик пакта «${draft.title}»`,
          critical: false,
          payload: { ...draft, reason: 'Сохранение черновика игроком' },
        },
      ],
      'gm-chat',
    ).updated;
    onUpdateCampaign(updated);
    onNotice?.(`Черновик пакта «${draft.title}» сохранён.`);
    resetForm();
    setShowForm(false);
  };

  const handleSubmitForEvaluation = async (pact: PactRecord) => {
    setEvaluatingId(pact.id);
    try {
      const { verdict, counterOffer } = await evaluatePactWithGm(campaign, pact, apiSettings);
      if (verdict.decision === 'accepted') {
        const { updated, appliedOpsCount } = activatePactAtomically(campaign, pact, verdict);
        onUpdateCampaign(updated);
        onNotice?.(
          `Пакт «${pact.title}» принят и скреплён (${appliedOpsCount} опер. в журнале правок).`,
        );
      } else {
        const updated = recordPactRejectionOrCounter(campaign, pact, verdict, counterOffer);
        onUpdateCampaign(updated);
        onNotice?.(
          verdict.decision === 'counteroffer'
            ? `Контрпредложение по пакту «${pact.title}» — плата не списана.`
            : `Пакт «${pact.title}» отклонён — плата не списана, лист героя не изменён.`,
        );
      }
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleSaveAndEvaluate = async () => {
    const draft = buildDraftFromForm();
    if (!draft) return;
    resetForm();
    setShowForm(false);
    await handleSubmitForEvaluation(draft);
  };

  const handleMarkFulfilled = (pact: PactRecord) => {
    const updated = applyGmOperations(
      campaign,
      [
        {
          id: makeId('op_pf'),
          type: 'pact.upsert',
          target: pact.id,
          summary: `Пакт «${pact.title}» отмечен исполненным`,
          critical: false,
          payload: { ...pact, status: 'fulfilled', reason: 'Условия пакта исполнены' },
        },
      ],
      'gm-chat',
    ).updated;
    onUpdateCampaign(updated);
    onNotice?.(`Пакт «${pact.title}» исполнен.`);
  };

  const handleConfirmViolation = (pact: PactRecord) => {
    const reason = violationReason.trim() || `Нарушены условия: ${pact.conditions || 'обет пакта'}`;
    const res = triggerPactViolation(campaign, pact.id, reason);
    onUpdateCampaign(res.updated);
    setViolatingId(null);
    setViolationReason('');
    onNotice?.(res.punishmentNarrative);
  };

  const handleDeleteDraft = (pact: PactRecord) => {
    const updated = applyGmOperations(
      campaign,
      [
        {
          id: makeId('op_pdel'),
          type: 'pact.upsert',
          target: pact.id,
          summary: `Удалён пакт «${pact.title}»`,
          critical: false,
          payload: { action: 'remove', title: pact.title },
        },
      ],
      'gm-chat',
    ).updated;
    onUpdateCampaign(updated);
    onNotice?.(`Пакт «${pact.title}» удалён.`);
  };

  const filteredPacts = pacts.filter((p) => {
    if (statusFilter === 'active') return p.status === 'active';
    if (statusFilter === 'draft') {
      return p.status === 'draft' || p.status === 'evaluating' || p.status === 'counteroffer';
    }
    if (statusFilter === 'closed') {
      return p.status === 'fulfilled' || p.status === 'violated' || p.status === 'rejected';
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-primary">Контракты и пакты</h2>
          <p className="text-xs text-secondary mt-0.5">
            Сделки с оценкой баланса Мастером. При отказе плата не списывается; принятие и кара выполняются атомарно через журнал правок.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (showForm && editingId) resetForm();
            setShowForm((prev) => !prev);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showForm ? 'Закрыть форму' : 'Новый пакт'}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'all', label: `Все (${pacts.length})` },
            { id: 'active', label: `Активные (${pacts.filter((p) => p.status === 'active').length})` },
            {
              id: 'draft',
              label: `Черновики и торг (${pacts.filter((p) => p.status === 'draft' || p.status === 'evaluating' || p.status === 'counteroffer').length})`,
            },
            {
              id: 'closed',
              label: `Завершённые (${pacts.filter((p) => p.status === 'fulfilled' || p.status === 'violated' || p.status === 'rejected').length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
              statusFilter === tab.id
                ? 'border-[var(--accent)] bg-accent-soft text-accent font-medium'
                : 'border-hairline bg-surface text-secondary hover:text-primary'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <div className="p-5 rounded-xl bg-surface border border-hairline space-y-5">
          <p className="text-sm font-semibold text-primary">
            {editingId ? 'Редактирование контракта' : 'Новый контракт / пакт'}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs md:col-span-2">
              <span className="text-muted">Название пакта</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Клятва Пепельной Руки"
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-sm text-primary"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted">Сторона договора</span>
              <select
                value={partyType}
                onChange={(e) => setPartyType(e.target.value as PactPartyType)}
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-sm text-primary"
              >
                {(Object.keys(PACT_PARTY_LABELS) as PactPartyType[]).map((k) => (
                  <option key={k} value={k}>
                    {PACT_PARTY_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {partyType === 'npc' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="space-y-1 text-xs">
                <span className="text-muted">Выбор NPC</span>
                <select
                  value={partyCharacterId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPartyCharacterId(id);
                    const found = npcs.find((n) => n.id === id);
                    if (found) setPartyName(found.name);
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-sm text-primary"
                >
                  <option value="">— Выберите персонажа —</option>
                  {npcs.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.title})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-muted">Имя стороны</span>
                <input
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="Имя NPC"
                  className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-sm text-primary"
                />
              </label>
            </div>
          ) : partyType !== 'self' ? (
            <label className="block space-y-1 text-xs">
              <span className="text-muted">
                {partyType === 'familiar' ? 'Имя фамильяра' : 'Имя сущности / закона мира'}
              </span>
              <input
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder={partyType === 'familiar' ? 'Например: Ворон Клык' : 'Например: Владыка Пепла'}
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-sm text-primary"
              />
            </label>
          ) : null}

          {/* Costs */}
          <div className="space-y-2 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-primary">Плата (что теряет герой)</span>
              <button
                type="button"
                onClick={() =>
                  setCosts((prev) => [
                    ...prev,
                    { id: makeId('cost'), kind: 'restriction', label: '' },
                  ])
                }
                className="text-xs text-accent hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Добавить плату
              </button>
            </div>
            {costs.map((cost) => (
              <div
                key={cost.id}
                className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2.5 rounded-lg bg-elevated border border-hairline items-center"
              >
                <select
                  value={cost.kind}
                  onChange={(e) => {
                    const kind = e.target.value as PactCostKind;
                    setCosts((prev) =>
                      prev.map((c) => (c.id === cost.id ? { ...c, kind } : c)),
                    );
                  }}
                  className="md:col-span-3 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                >
                  {(Object.keys(PACT_COST_KIND_LABELS) as PactCostKind[]).map((k) => (
                    <option key={k} value={k}>
                      {PACT_COST_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  value={cost.label}
                  onChange={(e) =>
                    setCosts((prev) =>
                      prev.map((c) => (c.id === cost.id ? { ...c, label: e.target.value } : c)),
                    )
                  }
                  placeholder={
                    cost.kind === 'wound_limb'
                      ? 'Например: потеря левого мизинца'
                      : cost.kind === 'restriction'
                        ? 'Например: нельзя лгать в темноте'
                        : 'Описание платы'
                  }
                  className="md:col-span-4 px-2.5 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                />
                {cost.kind === 'item' && (
                  <select
                    value={cost.targetName ?? ''}
                    onChange={(e) =>
                      setCosts((prev) =>
                        prev.map((c) =>
                          c.id === cost.id
                            ? { ...c, targetName: e.target.value, label: c.label || e.target.value }
                            : c,
                        ),
                      )
                    }
                    className="md:col-span-4 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  >
                    <option value="">— Предмет героя —</option>
                    {heroItems.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
                {cost.kind === 'ability' && (
                  <select
                    value={cost.targetName ?? ''}
                    onChange={(e) =>
                      setCosts((prev) =>
                        prev.map((c) =>
                          c.id === cost.id
                            ? { ...c, targetName: e.target.value, label: c.label || e.target.value }
                            : c,
                        ),
                      )
                    }
                    className="md:col-span-4 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  >
                    <option value="">— Умение героя —</option>
                    {heroAbilities.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
                {cost.kind === 'wound_limb' && (
                  <select
                    value={cost.woundSeverity ?? 'wound'}
                    onChange={(e) =>
                      setCosts((prev) =>
                        prev.map((c) =>
                          c.id === cost.id
                            ? { ...c, woundSeverity: e.target.value as Exclude<WoundStage, 'healthy'> }
                            : c,
                        ),
                      )
                    }
                    className="md:col-span-4 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  >
                    <option value="scratch">Лёгкая рана / шрам</option>
                    <option value="wound">Ранение / травма</option>
                    <option value="severe">Тяжёлое увечье / потеря части тела</option>
                  </select>
                )}
                {cost.kind === 'resource' && (
                  <div className="md:col-span-4 flex gap-1.5">
                    <select
                      value={cost.targetName ?? ''}
                      onChange={(e) =>
                        setCosts((prev) =>
                          prev.map((c) =>
                            c.id === cost.id ? { ...c, targetName: e.target.value } : c,
                          ),
                        )
                      }
                      className="flex-1 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                    >
                      <option value="">Ресурс</option>
                      {heroResources.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.name} ({r.value})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={cost.amount ?? 1}
                      onChange={(e) =>
                        setCosts((prev) =>
                          prev.map((c) =>
                            c.id === cost.id
                              ? { ...c, amount: Math.max(1, Number(e.target.value) || 1) }
                              : c,
                          ),
                        )
                      }
                      className="w-16 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary font-mono-data"
                    />
                  </div>
                )}
                {cost.kind === 'restriction' && <div className="hidden md:block md:col-span-4" />}
                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setCosts((prev) => prev.filter((c) => c.id !== cost.id))}
                    className="p-1 text-muted hover:text-danger"
                    title="Убрать плату"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Rewards */}
          <div className="space-y-2 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-primary">Награда (что получает герой)</span>
              <button
                type="button"
                onClick={() =>
                  setRewards((prev) => [
                    ...prev,
                    { id: makeId('rew'), kind: 'ability', label: '', description: '' },
                  ])
                }
                className="text-xs text-accent hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Добавить награду
              </button>
            </div>
            {rewards.map((rew) => (
              <div
                key={rew.id}
                className="p-2.5 rounded-lg bg-elevated border border-hairline space-y-2"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                  <select
                    value={rew.kind}
                    onChange={(e) => {
                      const kind = e.target.value as PactRewardKind;
                      setRewards((prev) =>
                        prev.map((r) => (r.id === rew.id ? { ...r, kind } : r)),
                      );
                    }}
                    className="md:col-span-3 px-2 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  >
                    {(Object.keys(PACT_REWARD_KIND_LABELS) as PactRewardKind[]).map((k) => (
                      <option key={k} value={k}>
                        {PACT_REWARD_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <input
                    value={rew.label}
                    onChange={(e) =>
                      setRewards((prev) =>
                        prev.map((r) => (r.id === rew.id ? { ...r, label: e.target.value } : r)),
                      )
                    }
                    placeholder="Название способности / предмета / эффекта"
                    className="md:col-span-4 px-2.5 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  />
                  <input
                    value={rew.modifier ?? ''}
                    onChange={(e) =>
                      setRewards((prev) =>
                        prev.map((r) => (r.id === rew.id ? { ...r, modifier: e.target.value } : r)),
                      )
                    }
                    placeholder="Модификатор (например +1)"
                    className="md:col-span-4 px-2.5 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  />
                  <div className="md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setRewards((prev) => prev.filter((r) => r.id !== rew.id))}
                      className="p-1 text-muted hover:text-danger"
                      title="Убрать награду"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    value={rew.description ?? ''}
                    onChange={(e) =>
                      setRewards((prev) =>
                        prev.map((r) => (r.id === rew.id ? { ...r, description: e.target.value } : r)),
                      )
                    }
                    placeholder="Краткий эффект / описание"
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                  />
                  {(rew.kind === 'ability' || rew.kind === 'sub_ability' || rew.kind === 'upgrade') && (
                    <>
                      <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
                        <input
                          type="checkbox"
                          checked={Boolean(rew.isAoe)}
                          onChange={(e) =>
                            setRewards((prev) =>
                              prev.map((r) =>
                                r.id === rew.id ? { ...r, isAoe: e.target.checked } : r,
                              ),
                            )
                          }
                        />
                        AOE
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
                        <input
                          type="checkbox"
                          checked={Boolean(rew.instantEffect)}
                          onChange={(e) =>
                            setRewards((prev) =>
                              prev.map((r) =>
                                r.id === rew.id ? { ...r, instantEffect: e.target.checked } : r,
                              ),
                            )
                          }
                        />
                        Мгновенный эффект
                      </label>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Conditions & Penalty */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-hairline">
            <label className="space-y-1 text-xs">
              <span className="text-muted">Условия и запреты</span>
              <textarea
                rows={2}
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
                placeholder="Что нельзя делать или что обязательно выполнять"
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-xs text-primary"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted">Слова-триггеры нарушения (через запятую, необязательно)</span>
              <input
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="например: солгал, убил безоружного"
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-xs text-primary"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            <label className="space-y-1 text-xs">
              <span className="text-muted">Степень кары за нарушение</span>
              <select
                value={penaltySeverity}
                onChange={(e) => setPenaltySeverity(e.target.value as PactPenaltySeverity)}
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-xs text-primary"
              >
                {(Object.keys(PACT_SEVERITY_LABELS) as PactPenaltySeverity[]).map((k) => (
                  <option key={k} value={k}>
                    {PACT_SEVERITY_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs md:col-span-2">
              <span className="text-muted">Описание кары</span>
              <input
                value={penaltyDescription}
                onChange={(e) => setPenaltyDescription(e.target.value)}
                placeholder="Что именно произойдёт при нарушении"
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-xs text-primary"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={penaltyHidden}
              onChange={(e) => setPenaltyHidden(e.target.checked)}
            />
            <EyeOff className="w-3.5 h-3.5 text-muted" />
            Кара неизвестна до нарушения (скроется от игрока и Рассказчика до срабатывания)
          </label>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-hairline">
            <button
              type="button"
              onClick={handleSaveAndEvaluate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-accent"
            >
              <Scale className="w-3.5 h-3.5" />
              Отправить Мастеру на оценку
            </button>
            <button
              type="button"
              onClick={handleSaveDraft}
              className="px-4 py-2 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
            >
              Сохранить черновик
            </button>
          </div>
        </div>
      )}

      {/* Pact List */}
      {filteredPacts.length === 0 ? (
        <div className="p-6 rounded-xl bg-surface border border-hairline text-xs text-muted">
          В этой категории контрактов пока нет. Нажмите «Новый пакт», чтобы составить сделку и отправить её Мастеру на оценку.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPacts.map((pact) => {
            const isEvaluating = evaluatingId === pact.id;
            const hideDetails = pact.penaltyHidden && pact.status !== 'violated';
            return (
              <div
                key={pact.id}
                className="p-5 rounded-xl bg-surface border border-hairline space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-mono-data">
                      <span className={statusClass(pact.status)}>{PACT_STATUS_LABELS[pact.status]}</span>
                      {' · '}
                      <span className="text-muted">
                        {PACT_PARTY_LABELS[pact.partyType]}: {pact.partyName}
                      </span>
                      {pact.activatedAtTurn !== undefined && (
                        <span className="text-muted"> · ход {pact.activatedAtTurn}</span>
                      )}
                    </p>
                    <h3 className="font-display text-xl font-semibold text-primary mt-0.5">
                      {pact.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(pact.status === 'draft' || pact.status === 'counteroffer' || pact.status === 'rejected') && (
                      <>
                        <button
                          type="button"
                          disabled={isEvaluating}
                          onClick={() => handleSubmitForEvaluation(pact)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md bg-accent font-medium disabled:opacity-60"
                        >
                          {isEvaluating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Scale className="w-3.5 h-3.5" />
                          )}
                          Оценить
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(pact)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Доработать
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDraft(pact)}
                          className="p-1.5 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-muted hover:text-danger"
                          title="Удалить"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {pact.status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMarkFulfilled(pact)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-ok"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Исполнен
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setViolatingId(violatingId === pact.id ? null : pact.id);
                            setViolationReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-danger"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          Зафиксировать нарушение
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-1">
                    <p className="text-muted font-medium">Плата</p>
                    {pact.costs.map((c) => (
                      <p key={c.id} className="text-primary">
                        • {PACT_COST_KIND_LABELS[c.kind]}: {c.label}
                      </p>
                    ))}
                  </div>
                  <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-1">
                    <p className="text-muted font-medium">Награда</p>
                    {pact.rewards.map((r) => (
                      <p key={r.id} className="text-primary">
                        • {PACT_REWARD_KIND_LABELS[r.kind]}: {r.label}
                        {r.modifier ? ` (${r.modifier})` : ''}
                        {r.isAoe ? ' [AOE]' : ''}
                      </p>
                    ))}
                  </div>
                </div>

                <div className="text-xs text-secondary space-y-1">
                  {pact.conditions && (
                    <p>
                      <span className="text-muted">Условия / запреты:</span> {pact.conditions}
                    </p>
                  )}
                  <p className="flex items-center gap-1.5">
                    <span className="text-muted">Кара:</span>
                    {hideDetails ? (
                      <span className="inline-flex items-center gap-1 text-warn">
                        <EyeOff className="w-3 h-3" /> Неизвестно до нарушения
                      </span>
                    ) : (
                      <span className="text-danger">
                        {PACT_SEVERITY_LABELS[pact.penaltySeverity]}
                        {pact.penaltyDescription ? ` — ${pact.penaltyDescription}` : ''}
                      </span>
                    )}
                  </p>
                </div>

                {pact.verdict && (
                  <div className="p-3 rounded-lg bg-elevated border border-hairline space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-primary">
                        Вердикт Мастера ({pact.verdict.usedLiveModel ? 'модель' : 'балансировка'})
                      </span>
                      <span className="font-mono-data text-muted">
                        индекс: {pact.verdict.score >= 0 ? `+${pact.verdict.score}` : pact.verdict.score}
                      </span>
                    </div>
                    <p className="text-secondary">{pact.verdict.reasoning}</p>
                    {pact.counterOffer && (
                      <div className="pt-1.5 mt-1 border-t border-hairline text-warn space-y-0.5">
                        <p>Контрпредложение: {pact.counterOffer.note}</p>
                        {pact.counterOffer.suggestedExtraCost && (
                          <p className="text-[11px] text-secondary">
                            + Доплата: {pact.counterOffer.suggestedExtraCost}
                          </p>
                        )}
                        {pact.counterOffer.suggestedReducedReward && (
                          <p className="text-[11px] text-secondary">
                            − Ослабление награды: {pact.counterOffer.suggestedReducedReward}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {violatingId === pact.id && (
                  <div className="p-3 rounded-lg bg-elevated border border-[var(--danger)] space-y-2 text-xs">
                    <p className="font-medium text-danger inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Запуск сцены кары через движок правок
                    </p>
                    <input
                      value={violationReason}
                      onChange={(e) => setViolationReason(e.target.value)}
                      placeholder="Опишите, чем именно нарушен пакт"
                      className="w-full px-3 py-1.5 rounded bg-surface border border-hairline text-xs text-primary"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleConfirmViolation(pact)}
                        className="px-3 py-1.5 rounded bg-danger-soft text-danger border border-[var(--danger)] text-xs font-medium"
                      >
                        Применить кару
                      </button>
                      <button
                        type="button"
                        onClick={() => setViolatingId(null)}
                        className="px-3 py-1.5 rounded border border-hairline bg-surface text-secondary text-xs"
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Violations History */}
      {violations.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-hairline">
          <h3 className="text-sm font-semibold text-primary">
            История нарушений и кар ({violations.length})
          </h3>
          <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-hairline bg-surface">
            {violations.map((v) => (
              <div key={v.id} className="p-3.5 text-xs space-y-0.5">
                <p className="font-mono-data text-danger">
                  Ход {v.turnNumber} · {PACT_SEVERITY_LABELS[v.severity]}
                  {v.wasHidden ? ' · раскрыта скрытая кара' : ''}
                </p>
                <p className="text-primary font-medium">{v.pactTitle}</p>
                <p className="text-secondary">{v.reason}</p>
                <p className="text-[11px] text-muted">{v.appliedSummary}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import { Minus, Pencil, Plus, Shield, Trash2, X } from 'lucide-react';
import {
  EQUIPMENT_SLOTS,
  type ApiSettings,
  type DamageModifier,
  type EquipmentItem,
  type EquipmentSlotKey,
  type GmBalanceReview,
  type ItemCategory,
  type WorldSchema,
} from '../types/index.ts';
import { DAMAGE_TYPE_PRESETS, stripEquippedInstructions } from '../services/combat.ts';
import {
  ITEM_CATEGORY_DEFAULT_SLOT,
  ITEM_CATEGORY_LABELS,
  reviewCustomEntityWithGm,
} from '../services/customItemReview.ts';
import type { CustomParamContext } from '../services/worldParamReview.ts';
import { GmReviewBadge, GmReviewControl } from './shared/CustomEntityHelpers.tsx';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

interface CustomGearEditorProps {
  equipment: Partial<Record<EquipmentSlotKey, EquipmentItem>>;
  inventory: EquipmentItem[];
  world?: WorldSchema;
  apiSettings?: ApiSettings;
  reviewContext?: CustomParamContext;
  showSlotGrid?: boolean;
  heading?: string;
  onChange: (next: {
    equipment: Partial<Record<EquipmentSlotKey, EquipmentItem>>;
    inventory: EquipmentItem[];
  }) => void;
}

interface EditingItemState {
  originalId?: string;
  originalLocation?: 'equipped' | 'inventory';
  originalSlot?: EquipmentSlotKey;
  name: string;
  description: string;
  itemCategory: ItemCategory;
  slot: EquipmentSlotKey;
  quantity: number;
  weight: string;
  modifier: string;
  equipped: boolean;
  damageModifiers: DamageModifier[];
  gmReview?: GmBalanceReview;
  isCustom: boolean;
}

function emptyEditingItem(): EditingItemState {
  return {
    name: '',
    description: '',
    itemCategory: 'weapon',
    slot: 'held',
    quantity: 1,
    weight: '',
    modifier: '',
    equipped: true,
    damageModifiers: [],
    isCustom: true,
  };
}

function itemToEditingState(
  item: EquipmentItem,
  location: 'equipped' | 'inventory',
  slotKey?: EquipmentSlotKey,
): EditingItemState {
  return {
    originalId: item.id,
    originalLocation: location,
    originalSlot: slotKey ?? item.slot,
    name: item.name,
    description: item.description,
    itemCategory: item.itemCategory ?? 'other',
    slot: slotKey ?? item.slot,
    quantity: Math.max(1, item.quantity ?? 1),
    weight: item.weight !== undefined ? String(item.weight) : '',
    modifier: item.modifier ?? '',
    equipped: location === 'equipped',
    damageModifiers: item.damageModifiers ? item.damageModifiers.map((m) => ({ ...m })) : [],
    gmReview: item.gmReview,
    isCustom: item.isCustom ?? true,
  };
}

export function CustomGearEditor({
  equipment,
  inventory,
  world,
  apiSettings,
  reviewContext,
  showSlotGrid = true,
  heading = 'Снаряжение и инвентарь',
  onChange,
}: CustomGearEditorProps) {
  const [editor, setEditor] = useState<EditingItemState | null>(null);
  const [dmgType, setDmgType] = useState('режущий');
  const [dmgMode, setDmgMode] = useState<'shift' | 'multiplier'>('shift');
  const [dmgValue, setDmgValue] = useState('-1');
  const [reviewing, setReviewing] = useState(false);

  const equippedEntries = EQUIPMENT_SLOTS.map((meta) => ({
    meta,
    item: equipment[meta.key],
  }));

  const handleSaveItem = () => {
    if (!editor || !editor.name.trim()) return;
    const weightNum = Number(editor.weight.replace(',', '.'));
    const saved: EquipmentItem = {
      id: editor.originalId ?? makeId('item'),
      name: editor.name.trim(),
      description: editor.description.trim() || 'Пользовательский предмет.',
      slot: editor.slot,
      itemCategory: editor.itemCategory,
      quantity: Math.max(1, Math.round(editor.quantity) || 1),
      weight:
        editor.weight.trim() && Number.isFinite(weightNum) && weightNum >= 0
          ? weightNum
          : undefined,
      modifier: editor.modifier.trim() || undefined,
      damageModifiers:
        editor.damageModifiers.length > 0 ? editor.damageModifiers : undefined,
      isCustom: editor.isCustom,
      gmReview: editor.gmReview,
    };

    // Preserve existing instructions if editing an existing item
    const prevSource =
      editor.originalLocation === 'equipped' && editor.originalSlot
        ? equipment[editor.originalSlot]
        : editor.originalId
          ? inventory.find((i) => i.id === editor.originalId)
          : undefined;
    if (prevSource?.instructions && prevSource.instructions.length > 0) {
      saved.instructions = prevSource.instructions;
    }

    const nextEq = { ...equipment };
    let nextInv = [...inventory];

    // Remove old copy first
    if (editor.originalLocation === 'equipped' && editor.originalSlot) {
      delete nextEq[editor.originalSlot];
    } else if (editor.originalId) {
      nextInv = nextInv.filter((i) => i.id !== editor.originalId);
    }

    if (editor.equipped) {
      const displaced = nextEq[saved.slot];
      if (displaced && displaced.id !== saved.id) {
        const cleaned = stripEquippedInstructions(displaced);
        if (cleaned) nextInv.push(cleaned);
      }
      nextEq[saved.slot] = saved;
    } else {
      const cleaned = stripEquippedInstructions(saved);
      if (cleaned) nextInv.push(cleaned);
    }

    onChange({ equipment: nextEq, inventory: nextInv });
    setEditor(null);
  };

  const handleDeleteEquipped = (slotKey: EquipmentSlotKey) => {
    const nextEq = { ...equipment };
    delete nextEq[slotKey];
    onChange({ equipment: nextEq, inventory });
  };

  const handleDeleteInventory = (itemId: string) => {
    onChange({
      equipment,
      inventory: inventory.filter((i) => i.id !== itemId),
    });
  };

  const handleUnequip = (slotKey: EquipmentSlotKey) => {
    const item = equipment[slotKey];
    if (!item) return;
    const cleaned = stripEquippedInstructions(item);
    const nextEq = { ...equipment };
    delete nextEq[slotKey];
    onChange({
      equipment: nextEq,
      inventory: cleaned ? [...inventory, cleaned] : inventory,
    });
  };

  const handleEquip = (item: EquipmentItem) => {
    const nextEq = { ...equipment };
    const nextInv = inventory.filter((i) => i.id !== item.id);
    const displaced = nextEq[item.slot];
    if (displaced && displaced.id !== item.id) {
      const cleaned = stripEquippedInstructions(displaced);
      if (cleaned) nextInv.push(cleaned);
    }
    nextEq[item.slot] = item;
    onChange({ equipment: nextEq, inventory: nextInv });
  };

  const handleQuantityChange = (
    location: 'equipped' | 'inventory',
    target: EquipmentItem,
    delta: number,
    slotKey?: EquipmentSlotKey,
  ) => {
    const nextQty = Math.max(1, (target.quantity ?? 1) + delta);
    if (location === 'equipped' && slotKey) {
      onChange({
        equipment: {
          ...equipment,
          [slotKey]: { ...target, quantity: nextQty },
        },
        inventory,
      });
    } else {
      onChange({
        equipment,
        inventory: inventory.map((i) =>
          i.id === target.id ? { ...i, quantity: nextQty } : i,
        ),
      });
    }
  };

  const handleAddDmgMod = () => {
    if (!editor || !dmgType.trim()) return;
    const num = Number(dmgValue);
    if (!Number.isFinite(num)) return;
    setEditor({
      ...editor,
      damageModifiers: [
        ...editor.damageModifiers,
        { id: makeId('dm'), damageType: dmgType.trim(), mode: dmgMode, value: num },
      ],
      gmReview: undefined,
    });
  };

  const handleReviewItem = async () => {
    if (!editor || !editor.name.trim()) return;
    setReviewing(true);
    try {
      const dmgSummary = editor.damageModifiers
        .map((m) =>
          m.mode === 'shift'
            ? `${m.damageType} ${m.value >= 0 ? `+${m.value}` : m.value} ст.`
            : `${m.damageType} ×${m.value}`,
        )
        .join(', ');
      const review = await reviewCustomEntityWithGm(
        'item',
        world,
        {
          name: editor.name,
          description: editor.description,
          modifier: [editor.modifier, dmgSummary].filter(Boolean).join('; ') || undefined,
          extra: `Тип: ${ITEM_CATEGORY_LABELS[editor.itemCategory]}. Слот: ${
            EQUIPMENT_SLOTS.find((s) => s.key === editor.slot)?.label ?? editor.slot
          }. Кол-во: ${editor.quantity}. Вес: ${editor.weight || 'не указан'}. Экипировано: ${
            editor.equipped ? 'да' : 'нет'
          }.`,
        },
        reviewContext,
        apiSettings,
      );
      setEditor((prev) => (prev ? { ...prev, gmReview: review } : null));
    } finally {
      setReviewing(false);
    }
  };

  const handleAcceptSuggestion = () => {
    if (!editor?.gmReview) return;
    setEditor({
      ...editor,
      name: editor.gmReview.suggestedName || editor.name,
      description: editor.gmReview.suggestedDescription || editor.description,
      modifier:
        editor.gmReview.suggestedModifier !== undefined
          ? editor.gmReview.suggestedModifier
          : editor.modifier,
      gmReview: {
        status: 'approved',
        reason: 'Правка Ведущего принята.',
        appliedAdjustment: true,
      },
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">{heading}</h3>
        <button
          type="button"
          onClick={() => setEditor(emptyEditingItem())}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Добавить предмет
        </button>
      </div>

      {/* Equipped 9 slots */}
      {showSlotGrid && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {equippedEntries.map(({ meta, item }) => (
            <div
              key={meta.key}
              className="p-3 rounded-lg bg-elevated border border-hairline flex flex-col justify-between gap-2"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <p className="text-[11px] text-muted">{meta.label}</p>
                  {item?.isCustom && (
                    <span className="text-[10px] text-accent">Свой</span>
                  )}
                </div>
                {item ? (
                  <>
                    <p className="text-xs font-medium text-primary truncate">{item.name}</p>
                    {item.modifier && (
                      <p className="text-[11px] text-accent truncate">{item.modifier}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                      {item.itemCategory && <span>{ITEM_CATEGORY_LABELS[item.itemCategory]}</span>}
                      {(item.quantity ?? 1) > 1 && (
                        <span className="font-mono-data">×{item.quantity}</span>
                      )}
                      {item.weight !== undefined && (
                        <span className="font-mono-data">{item.weight} кг</span>
                      )}
                      <GmReviewBadge review={item.gmReview} />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted">Пусто</p>
                )}
              </div>

              {item && (
                <div className="flex flex-wrap items-center justify-between gap-1 pt-1.5 border-t border-hairline">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleQuantityChange('equipped', item, -1, meta.key)}
                      className="p-1 rounded bg-surface border border-hairline text-secondary hover:text-primary"
                      aria-label="Уменьшить количество"
                    >
                      <Minus className="w-2.5 h-2.5" />
                    </button>
                    <span className="px-1 font-mono-data text-[11px] text-primary">
                      {item.quantity ?? 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleQuantityChange('equipped', item, 1, meta.key)}
                      className="p-1 rounded bg-surface border border-hairline text-secondary hover:text-primary"
                      aria-label="Увеличить количество"
                    >
                      <Plus className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleUnequip(meta.key)}
                      className="px-1.5 py-0.5 text-[10px] rounded border border-hairline bg-surface text-secondary hover:text-primary"
                      title="Снять в инвентарь"
                    >
                      Снять
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditor(itemToEditingState(item, 'equipped', meta.key))}
                      className="p-1 rounded text-muted hover:text-primary"
                      aria-label={`Редактировать ${item.name}`}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEquipped(meta.key)}
                      className="p-1 rounded text-muted hover:text-danger"
                      aria-label={`Удалить ${item.name}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Inventory / Bag */}
      <div className="space-y-2">
        <p className="text-[11px] font-medium text-muted">
          Инвентарь / сумка ({inventory.length})
        </p>
        {inventory.length === 0 ? (
          <p className="text-muted py-2">
            В инвентаре пока пусто. Нажмите «+ Добавить предмет», чтобы добавить снаряжение или расходник.
          </p>
        ) : (
          <div className="space-y-1.5">
            {inventory.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-lg bg-elevated border border-hairline flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-primary">{item.name}</span>
                    {item.itemCategory && (
                      <span className="text-[10px] text-muted">
                        · {ITEM_CATEGORY_LABELS[item.itemCategory]}
                      </span>
                    )}
                    {item.modifier && (
                      <span className="text-[11px] text-accent">{item.modifier}</span>
                    )}
                    <GmReviewBadge review={item.gmReview} />
                  </div>
                  {(item.description || item.weight !== undefined) && (
                    <p className="text-[11px] text-secondary truncate">
                      {item.description}
                      {item.weight !== undefined ? ` · ${item.weight} кг` : ''}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleQuantityChange('inventory', item, -1)}
                      className="p-1 rounded bg-surface border border-hairline text-secondary hover:text-primary"
                      aria-label="Уменьшить количество"
                    >
                      <Minus className="w-2.5 h-2.5" />
                    </button>
                    <span className="w-6 text-center font-mono-data text-xs text-primary">
                      {item.quantity ?? 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleQuantityChange('inventory', item, 1)}
                      className="p-1 rounded bg-surface border border-hairline text-secondary hover:text-primary"
                      aria-label="Увеличить количество"
                    >
                      <Plus className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEquip(item)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-hairline bg-surface hover:bg-theme-hover text-primary"
                  >
                    <Shield className="w-3 h-3 text-accent" />
                    Надеть
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditor(itemToEditingState(item, 'inventory'))}
                    className="p-1 rounded text-muted hover:text-primary"
                    aria-label={`Редактировать ${item.name}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteInventory(item.id)}
                    className="p-1 rounded text-muted hover:text-danger"
                    aria-label={`Удалить ${item.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Item Form */}
      {editor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={editor.originalId ? 'Редактировать предмет' : 'Новый предмет'}
        >
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-elevated border border-strong p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <h3 className="font-display text-xl font-semibold text-primary">
                  {editor.originalId ? 'Редактировать предмет' : 'Новый предмет / снаряжение'}
                </h3>
                <p className="text-[11px] text-secondary">
                  Задайте параметры, эффекты, сопротивления и статус экипировки.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="p-1 rounded-md text-muted hover:text-primary"
                aria-label="Закрыть"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-muted">Название</span>
                <input
                  type="text"
                  value={editor.name}
                  onChange={(e) =>
                    setEditor({ ...editor, name: e.target.value, gmReview: undefined })
                  }
                  placeholder="Клинок из пепельной стали"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-muted">Тип предмета</span>
                <select
                  value={editor.itemCategory}
                  onChange={(e) => {
                    const cat = e.target.value as ItemCategory;
                    setEditor({
                      ...editor,
                      itemCategory: cat,
                      slot: ITEM_CATEGORY_DEFAULT_SLOT[cat],
                      gmReview: undefined,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                >
                  {(Object.keys(ITEM_CATEGORY_LABELS) as ItemCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {ITEM_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-muted">Слот экипировки</span>
                <select
                  value={editor.slot}
                  onChange={(e) =>
                    setEditor({ ...editor, slot: e.target.value as EquipmentSlotKey })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
                >
                  {EQUIPMENT_SLOTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 block">
                  <span className="text-muted">Количество</span>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={editor.quantity}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-muted">Вес (кг)</span>
                  <input
                    type="text"
                    value={editor.weight}
                    onChange={(e) => setEditor({ ...editor, weight: e.target.value })}
                    placeholder="1.5"
                    className="w-full px-2.5 py-2 rounded-lg bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
              </div>
            </div>

            <label className="space-y-1 block">
              <span className="text-muted">Описание</span>
              <textarea
                rows={2}
                value={editor.description}
                onChange={(e) =>
                  setEditor({ ...editor, description: e.target.value, gmReview: undefined })
                }
                placeholder="Как выглядит предмет, история, особенности…"
                className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-muted">Бонусы / эффекты</span>
              <input
                type="text"
                value={editor.modifier}
                onChange={(e) =>
                  setEditor({ ...editor, modifier: e.target.value, gmReview: undefined })
                }
                placeholder="+1 к бою, свечение в темноте…"
                className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
              />
            </label>

            {/* Damage modifiers (vulnerabilities/resistances) */}
            <div className="p-3 rounded-xl bg-surface border border-hairline space-y-2">
              <p className="text-[11px] font-medium text-primary">
                Уязвимости / сопротивления (опционально)
              </p>
              {editor.damageModifiers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {editor.damageModifiers.map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-elevated border border-hairline font-mono-data text-[11px]"
                    >
                      <span className="font-sans text-primary">{m.damageType}</span>
                      <span
                        className={
                          m.value < 0 || (m.mode === 'multiplier' && m.value < 1)
                            ? 'text-ok'
                            : 'text-danger'
                        }
                      >
                        {m.mode === 'shift'
                          ? `${m.value >= 0 ? `+${m.value}` : m.value} ст.`
                          : `×${m.value}`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEditor({
                            ...editor,
                            damageModifiers: editor.damageModifiers.filter((x) => x.id !== m.id),
                          })
                        }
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
                  list="gear-dmg-presets"
                  value={dmgType}
                  onChange={(e) => setDmgType(e.target.value)}
                  placeholder="Тип урона"
                  className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                />
                <datalist id="gear-dmg-presets">
                  {DAMAGE_TYPE_PRESETS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <select
                  value={dmgMode}
                  onChange={(e) => setDmgMode(e.target.value as 'shift' | 'multiplier')}
                  className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
                >
                  <option value="shift">Сдвиг ст.</option>
                  <option value="multiplier">Множитель</option>
                </select>
                <input
                  type="number"
                  step="0.25"
                  value={dmgValue}
                  onChange={(e) => setDmgValue(e.target.value)}
                  className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
                />
                <button
                  type="button"
                  onClick={handleAddDmgMod}
                  className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                >
                  + Тип
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={editor.equipped}
                onChange={(e) => setEditor({ ...editor, equipped: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              Экипировано (поместить в выбранный слот)
            </label>

            <GmReviewControl
              review={editor.gmReview}
              reviewing={reviewing}
              disabled={!editor.name.trim()}
              onReview={() => void handleReviewItem()}
              onAcceptSuggestion={handleAcceptSuggestion}
            />

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="px-4 py-2 rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!editor.name.trim()}
                onClick={handleSaveItem}
                className="px-4 py-2 rounded-lg bg-accent font-medium disabled:opacity-50"
              >
                {editor.originalId ? 'Сохранить' : 'Добавить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

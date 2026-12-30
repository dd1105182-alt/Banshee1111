import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  Package,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  EquipmentSlotKey,
  InventoryItem,
  ItemCategory,
  WorldStatDef,
} from '../types/index.ts';
import {
  EQUIPMENT_SLOT_KEYS,
  EQUIPMENT_SLOT_LABELS,
  ITEM_CATEGORY_LABELS,
  ITEM_RARITY_OPTIONS,
  createEmptyInventoryItem,
  exportInventoryAsJson,
  getRarityLabel,
  importInventoryFromJson,
} from '../services/inventoryItems.ts';

interface NpcInventoryEditorProps {
  items: InventoryItem[];
  stats?: WorldStatDef[];
  exportSlug?: string;
  onChange: (next: InventoryItem[]) => void;
  onNotice?: (msg: string) => void;
}

const CATEGORY_KEYS: ItemCategory[] = ['weapon', 'armor', 'accessory', 'consumable', 'other'];

export function NpcInventoryEditor({
  items,
  stats = [],
  exportSlug = 'npc',
  onChange,
  onNotice,
}: NpcInventoryEditorProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [newBonusKeyByItem, setNewBonusKeyByItem] = useState<Record<string, string>>({});
  const [newBonusValByItem, setNewBonusValByItem] = useState<Record<string, string>>({});
  const [tagsDraftByItem, setTagsDraftByItem] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const patchItem = (id: string, patch: Partial<InventoryItem>) => {
    onChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleAdd = () => {
    const created = createEmptyInventoryItem({
      name: `Предмет ${items.length + 1}`,
    });
    onChange([...items, created]);
    setExpandedIds((prev) => ({ ...prev, [created.id]: true }));
  };

  const handleRemove = (id: string) => {
    onChange(items.filter((it) => it.id !== id));
    setExpandedIds((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleAddBonus = (item: InventoryItem) => {
    const rawKey = (newBonusKeyByItem[item.id] ?? '').trim();
    const rawVal = Number(newBonusValByItem[item.id] ?? '');
    if (!rawKey || !Number.isFinite(rawVal) || rawVal === 0) return;
    const nextBonuses: Record<string, number> = {
      ...(item.statBonuses ?? {}),
      [rawKey]: Math.round(rawVal * 100) / 100,
    };
    patchItem(item.id, { statBonuses: nextBonuses });
    setNewBonusKeyByItem((prev) => ({ ...prev, [item.id]: '' }));
    setNewBonusValByItem((prev) => ({ ...prev, [item.id]: '' }));
  };

  const handleRemoveBonus = (item: InventoryItem, bonusKey: string) => {
    const next = { ...(item.statBonuses ?? {}) };
    delete next[bonusKey];
    patchItem(item.id, { statBonuses: Object.keys(next).length > 0 ? next : undefined });
  };

  const handleExport = () => {
    const slug = (exportSlug || 'npc')
      .toLowerCase()
      .replace(/[^a-zа-яё0-9_-]+/gi, '_')
      .replace(/^_+|_+$/g, '') || 'npc';
    const content = exportInventoryAsJson(items, slug);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}_inventory.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotice?.(`Экспортирован инвентарь (${items.length} предм.).`);
  };

  const handleImportFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const { items: imported, error } = importInventoryFromJson(text);
      if (error) {
        onNotice?.(error);
        return;
      }
      const existingIds = new Set(items.map((it) => it.id));
      const merged = [
        ...items,
        ...imported.map((it) =>
          existingIds.has(it.id)
            ? { ...it, id: `${it.id}_${Date.now().toString(36)}` }
            : it,
        ),
      ];
      onChange(merged);
      onNotice?.(`Импортировано предметов: ${imported.length}.`);
    };
    reader.readAsText(file, 'utf-8');
  };

  return (
    <div className="p-3 rounded-xl bg-elevated border border-hairline space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Package className="w-3.5 h-3.5 text-accent" />
          <span className="font-semibold text-primary">
            Инвентарь NPC ({items.length})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface border border-hairline text-[11px] text-secondary hover:text-primary"
          >
            <Upload className="w-3 h-3" />
            Импорт JSON
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface border border-hairline text-[11px] text-secondary hover:text-primary disabled:opacity-40"
          >
            <Download className="w-3 h-3" />
            Экспорт JSON
          </button>
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface border border-hairline text-[11px] text-primary hover:bg-theme-hover"
          >
            <Plus className="w-3 h-3" />
            Предмет
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="text-[11px] text-muted">
          Инвентарь пуст. Добавьте предметы вручную или импортируйте JSON-список.
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const isOpen = Boolean(expandedIds[item.id]);
            const bonusEntries = Object.entries(item.statBonuses ?? {});
            const tagsValue = tagsDraftByItem[item.id] ?? (item.tags ?? []).join(', ');
            const bonusKeyInput = newBonusKeyByItem[item.id] ?? '';
            const bonusValInput = newBonusValByItem[item.id] ?? '';

            return (
              <div
                key={item.id}
                className="rounded-lg bg-surface border border-hairline overflow-hidden"
              >
                <div className="px-2.5 py-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    className="text-muted hover:text-primary shrink-0"
                    aria-label={isOpen ? 'Свернуть предмет' : 'Раскрыть предмет'}
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    className="flex-1 min-w-0 text-left flex flex-wrap items-center gap-1.5"
                  >
                    <span className="font-medium text-primary truncate">{item.name}</span>
                    {item.quantity > 1 && (
                      <span className="text-[10px] text-secondary">×{item.quantity}</span>
                    )}
                    <span className="text-[10px] text-muted">
                      · {EQUIPMENT_SLOT_LABELS[item.slot]}
                    </span>
                    {item.rarity && item.rarity !== 'common' && (
                      <span className="text-[10px] text-accent">
                        · {getRarityLabel(item.rarity)}
                      </span>
                    )}
                    {bonusEntries.length > 0 && (
                      <span className="text-[10px] text-secondary">
                        · {bonusEntries.map(([k, v]) => `${k} ${v > 0 ? `+${v}` : v}`).join(', ')}
                      </span>
                    )}
                    {item.isSecret && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-accent">
                        <EyeOff className="w-3 h-3" />
                        Секрет
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(item.id)}
                    className="p-1 text-muted hover:text-danger shrink-0"
                    aria-label="Удалить предмет"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isOpen && (
                  <div className="px-2.5 pb-2.5 pt-1 border-t border-hairline space-y-2.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[11px] text-muted">Название</span>
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => patchItem(item.id, { name: e.target.value })}
                          placeholder="Катана теней"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Количество</span>
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) =>
                            patchItem(item.id, {
                              quantity: Math.max(1, Math.round(Number(e.target.value) || 1)),
                            })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Редкость</span>
                        <select
                          value={item.rarity ?? 'common'}
                          onChange={(e) => patchItem(item.id, { rarity: e.target.value })}
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        >
                          {ITEM_RARITY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Слот экипировки</span>
                        <select
                          value={item.slot}
                          onChange={(e) =>
                            patchItem(item.id, { slot: e.target.value as EquipmentSlotKey })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        >
                          {EQUIPMENT_SLOT_KEYS.map((slotKey) => (
                            <option key={slotKey} value={slotKey}>
                              {EQUIPMENT_SLOT_LABELS[slotKey]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Категория</span>
                        <select
                          value={item.itemCategory ?? 'other'}
                          onChange={(e) =>
                            patchItem(item.id, { itemCategory: e.target.value as ItemCategory })
                          }
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        >
                          {CATEGORY_KEYS.map((cat) => (
                            <option key={cat} value={cat}>
                              {ITEM_CATEGORY_LABELS[cat]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted">Эффект / модификатор</span>
                        <input
                          type="text"
                          value={item.modifier ?? ''}
                          onChange={(e) =>
                            patchItem(item.id, {
                              modifier: e.target.value.trim() ? e.target.value : undefined,
                            })
                          }
                          placeholder="+2 к урону, пробивает броню"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="text-[11px] text-muted">Описание</span>
                      <textarea
                        rows={2}
                        value={item.description}
                        onChange={(e) => patchItem(item.id, { description: e.target.value })}
                        placeholder="Внешний вид, происхождение, особые свойства..."
                        className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary resize-y"
                      />
                    </label>

                    <div className="space-y-1.5">
                      <span className="text-[11px] text-muted block">Бонусы к характеристикам / проверкам</span>
                      {bonusEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {bonusEntries.map(([bKey, bVal]) => {
                            const statLabel = stats.find((s) => s.key === bKey)?.name ?? bKey;
                            return (
                              <span
                                key={bKey}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-elevated border border-hairline text-[11px] text-primary"
                              >
                                {statLabel}: {bVal > 0 ? `+${bVal}` : bVal}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBonus(item, bKey)}
                                  className="text-muted hover:text-danger"
                                  aria-label={`Удалить бонус ${statLabel}`}
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          list={`inv-stats-${item.id}`}
                          value={bonusKeyInput}
                          onChange={(e) =>
                            setNewBonusKeyByItem((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          placeholder="Ключ стата или проверки"
                          className="flex-1 min-w-[140px] px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                        {stats.length > 0 && (
                          <datalist id={`inv-stats-${item.id}`}>
                            {stats.map((s) => (
                              <option key={s.key} value={s.key}>
                                {s.name}
                              </option>
                            ))}
                          </datalist>
                        )}
                        <input
                          type="number"
                          value={bonusValInput}
                          onChange={(e) =>
                            setNewBonusValByItem((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          placeholder="+2"
                          className="w-20 px-2 py-1 rounded bg-elevated border border-hairline text-primary text-right"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddBonus(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-elevated border border-hairline text-[11px] text-primary hover:bg-theme-hover"
                        >
                          <Plus className="w-3 h-3" />
                          Бонус
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex-1 min-w-[180px] space-y-1">
                        <span className="text-[11px] text-muted">Теги (через запятую)</span>
                        <input
                          type="text"
                          value={tagsValue}
                          onChange={(e) =>
                            setTagsDraftByItem((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          onBlur={() => {
                            const parsed = (tagsDraftByItem[item.id] ?? '')
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean);
                            patchItem(item.id, {
                              tags: parsed.length > 0 ? Array.from(new Set(parsed)) : undefined,
                            });
                            setTagsDraftByItem((prev) => {
                              const next = { ...prev };
                              delete next[item.id];
                              return next;
                            });
                          }}
                          placeholder="артефакт, клинок, семейная реликвия"
                          className="w-full px-2 py-1 rounded bg-elevated border border-hairline text-primary"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-secondary cursor-pointer pt-4">
                        <input
                          type="checkbox"
                          checked={Boolean(item.isSecret)}
                          onChange={(e) => patchItem(item.id, { isSecret: e.target.checked })}
                        />
                        Секретный предмет (скрыт от игрока)
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

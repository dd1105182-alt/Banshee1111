import type {
  EquipmentItem,
  EquipmentSlotKey,
  InventoryItem,
  ItemCategory,
} from '../types/index.ts';

export const EQUIPMENT_SLOT_LABELS: Record<EquipmentSlotKey, string> = {
  held: 'В руках / Инвентарь',
  head: 'Голова',
  trinkets: 'Аксессуары / Амулеты',
  outer: 'Верхняя одежда',
  torso: 'Торс / Броня',
  hands: 'Руки / Перчатки',
  under: 'Нижний слой',
  legs: 'Ноги / Поножи',
  feet: 'Обувь',
};

export const EQUIPMENT_SLOT_KEYS: EquipmentSlotKey[] = [
  'held',
  'head',
  'trinkets',
  'outer',
  'torso',
  'hands',
  'under',
  'legs',
  'feet',
];

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  weapon: 'Оружие',
  armor: 'Броня',
  accessory: 'Аксессуар',
  consumable: 'Расходник',
  other: 'Прочее',
};

export const ITEM_RARITY_OPTIONS: { value: string; label: string }[] = [
  { value: 'common', label: 'Обычный' },
  { value: 'uncommon', label: 'Необычный' },
  { value: 'rare', label: 'Редкий' },
  { value: 'epic', label: 'Эпический' },
  { value: 'legendary', label: 'Легендарный' },
  { value: 'mythic', label: 'Мифический' },
  { value: 'cursed', label: 'Проклятый' },
];

const RARITY_LABEL_MAP = new Map(ITEM_RARITY_OPTIONS.map((o) => [o.value, o.label]));

const VALID_SLOTS = new Set<EquipmentSlotKey>(EQUIPMENT_SLOT_KEYS);
const VALID_CATEGORIES = new Set<ItemCategory>([
  'weapon',
  'armor',
  'accessory',
  'consumable',
  'other',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeItemId(prefix = 'inv'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getRarityLabel(rarity?: string): string {
  if (!rarity) return '';
  return RARITY_LABEL_MAP.get(rarity) ?? rarity;
}

export function createEmptyInventoryItem(overrides?: Partial<InventoryItem>): InventoryItem {
  return {
    id: overrides?.id?.trim() || makeItemId('item'),
    name: overrides?.name ?? 'Новый предмет',
    slot: overrides?.slot ?? 'held',
    itemCategory: overrides?.itemCategory ?? 'other',
    quantity:
      typeof overrides?.quantity === 'number' && Number.isFinite(overrides.quantity)
        ? Math.max(1, Math.round(overrides.quantity))
        : 1,
    rarity: overrides?.rarity ?? 'common',
    description: overrides?.description ?? '',
    modifier: overrides?.modifier,
    statBonuses: overrides?.statBonuses ? { ...overrides.statBonuses } : undefined,
    tags: overrides?.tags ? [...overrides.tags] : undefined,
    isSecret: overrides?.isSecret === true,
  };
}

export function sanitizeInventoryItem(raw: unknown, fallbackIndex = 0): InventoryItem | null {
  if (typeof raw === 'string') {
    const name = raw.trim();
    if (!name) return null;
    return {
      id: `item_legacy_${fallbackIndex}_${makeItemId('s')}`,
      name,
      slot: 'held',
      itemCategory: 'other',
      quantity: 1,
      rarity: 'common',
      description: 'Перенесено из простого списка предметов.',
      isSecret: false,
    };
  }
  if (!isRecord(raw)) return null;
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!rawName) return null;

  const slotRaw = typeof raw.slot === 'string' ? (raw.slot as EquipmentSlotKey) : 'held';
  const slot: EquipmentSlotKey = VALID_SLOTS.has(slotRaw) ? slotRaw : 'held';

  const catRaw = typeof raw.itemCategory === 'string' ? (raw.itemCategory as ItemCategory) : undefined;
  const itemCategory: ItemCategory | undefined =
    catRaw && VALID_CATEGORIES.has(catRaw) ? catRaw : undefined;

  const quantity =
    typeof raw.quantity === 'number' && Number.isFinite(raw.quantity)
      ? Math.max(1, Math.round(raw.quantity))
      : 1;

  const rarity =
    typeof raw.rarity === 'string' && raw.rarity.trim() ? raw.rarity.trim() : undefined;

  const description = typeof raw.description === 'string' ? raw.description : '';
  const modifier =
    typeof raw.modifier === 'string' && raw.modifier.trim() ? raw.modifier.trim() : undefined;

  let statBonuses: Record<string, number> | undefined;
  if (isRecord(raw.statBonuses)) {
    const cleaned: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.statBonuses)) {
      const key = k.trim();
      if (!key) continue;
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        cleaned[key] = Math.round(v * 100) / 100;
      }
    }
    if (Object.keys(cleaned).length > 0) {
      statBonuses = cleaned;
    }
  }

  let tags: string[] | undefined;
  if (Array.isArray(raw.tags)) {
    const cleaned = raw.tags
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => t.trim());
    if (cleaned.length > 0) tags = Array.from(new Set(cleaned));
  }

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `item_${fallbackIndex}_${makeItemId('u')}`,
    name: rawName,
    slot,
    itemCategory,
    quantity,
    rarity,
    description,
    modifier,
    statBonuses,
    tags,
    isSecret: raw.isSecret === true,
  };
}

export function sanitizeInventoryList(raw: unknown): InventoryItem[] {
  if (!Array.isArray(raw)) return [];
  const result: InventoryItem[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = sanitizeInventoryItem(raw[i], i);
    if (item) result.push(item);
  }
  return result;
}

export function inventoryItemToEquipmentItem(item: InventoryItem): EquipmentItem {
  const bonusParts: string[] = [];
  if (item.statBonuses) {
    for (const [k, v] of Object.entries(item.statBonuses)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        bonusParts.push(`${k} ${v > 0 ? `+${v}` : v}`);
      }
    }
  }
  const metaNotes: string[] = [];
  if (item.rarity && item.rarity !== 'common') {
    metaNotes.push(`Редкость: ${getRarityLabel(item.rarity)}`);
  }
  if (item.tags && item.tags.length > 0) {
    metaNotes.push(`Теги: ${item.tags.join(', ')}`);
  }
  if (item.isSecret) {
    metaNotes.push('Скрытый предмет');
  }
  const description = [item.description.trim(), metaNotes.join(' · ')].filter(Boolean).join('\n');
  const modifier = [item.modifier?.trim() ?? '', bonusParts.join(', ')].filter(Boolean).join('; ');
  return {
    id: item.id,
    name: item.name,
    slot: item.slot,
    itemCategory: item.itemCategory,
    quantity: item.quantity,
    description: description || 'Предмет из инвентаря NPC.',
    modifier: modifier || undefined,
    isCustom: true,
  };
}

export function exportInventoryAsJson(items: InventoryItem[], slug = 'npc_inventory'): string {
  const payload = {
    schema: 'banshee.inventory.v1',
    slug,
    inventory: items,
  };
  return JSON.stringify(payload, null, 2);
}

export function importInventoryFromJson(rawJson: string): {
  items: InventoryItem[];
  error?: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { items: [], error: 'Не удалось прочитать JSON инвентаря.' };
  }

  let candidate: unknown;
  if (Array.isArray(parsed)) {
    candidate = parsed;
  } else if (isRecord(parsed)) {
    if (Array.isArray(parsed.inventory)) {
      candidate = parsed.inventory;
    } else if (Array.isArray(parsed.items)) {
      candidate = parsed.items;
    } else if (typeof parsed.name === 'string' && parsed.name.trim()) {
      candidate = [parsed];
    } else {
      return {
        items: [],
        error: 'Ожидается предмет, массив предметов или объект с полем inventory/items.',
      };
    }
  } else {
    return { items: [], error: 'Неверный формат JSON инвентаря.' };
  }

  const items = sanitizeInventoryList(candidate);
  if (items.length === 0) {
    return { items: [], error: 'В файле не найдено ни одного валидного предмета.' };
  }
  return { items };
}

export function formatInventoryForPrompt(
  items: InventoryItem[] | undefined,
  options?: { hideSecret?: boolean },
): string {
  if (!items || items.length === 0) return '';
  const visible = options?.hideSecret ? items.filter((it) => !it.isSecret) : items;
  if (visible.length === 0) return '';
  return visible
    .map((it) => {
      const qty = it.quantity > 1 ? ` ×${it.quantity}` : '';
      const rarity = it.rarity && it.rarity !== 'common' ? ` [${getRarityLabel(it.rarity)}]` : '';
      const modParts: string[] = [];
      if (it.modifier) modParts.push(it.modifier);
      if (it.statBonuses) {
        for (const [k, v] of Object.entries(it.statBonuses)) {
          if (v !== 0) modParts.push(`${k} ${v > 0 ? `+${v}` : v}`);
        }
      }
      const modText = modParts.length > 0 ? ` (${modParts.join(', ')})` : '';
      const secretMark = it.isSecret ? ' [СЕКРЕТ]' : '';
      return `${it.name}${qty}${rarity}${modText}${secretMark}`;
    })
    .join('; ');
}

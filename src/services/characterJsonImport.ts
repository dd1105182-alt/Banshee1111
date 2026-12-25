import {
  EQUIPMENT_SLOTS,
  type BodyMeasurements,
  type CustomWorldParamEntry,
  type EquipmentItem,
  type EquipmentSlotKey,
  type ItemCategory,
  type ResourceState,
  type WorldSchema,
  type WorldTechniqueDef,
} from '../types/index.ts';
import type { BuilderDraft } from './pipeline.ts';
import {
  sanitizeBodyMeasurements,
  sanitizeIsVirgin,
  sanitizePartnersCount,
} from '../data/fetishCatalog.ts';

const VALID_SLOTS = new Set<EquipmentSlotKey>(EQUIPMENT_SLOTS.map((s) => s.key));

const VALID_CATEGORIES = new Set<ItemCategory>([
  'weapon',
  'armor',
  'accessory',
  'consumable',
  'other',
]);

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asNonEmptyString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function makeImportId(prefix: string, idx: number): string {
  return `${prefix}_json_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
}

function normalizeSlot(raw: unknown): EquipmentSlotKey {
  if (typeof raw === 'string' && VALID_SLOTS.has(raw as EquipmentSlotKey)) {
    return raw as EquipmentSlotKey;
  }
  return 'held';
}

function normalizeCategory(raw: unknown): ItemCategory {
  if (typeof raw === 'string' && VALID_CATEGORIES.has(raw as ItemCategory)) {
    return raw as ItemCategory;
  }
  return 'other';
}

function normalizeItem(
  raw: unknown,
  idx: number,
  forcedSlot?: EquipmentSlotKey,
): EquipmentItem | null {
  if (typeof raw === 'string') {
    const name = raw.trim();
    if (!name) return null;
    return {
      id: makeImportId('item', idx),
      name,
      description: 'Импортированный предмет.',
      slot: forcedSlot ?? 'held',
      itemCategory: 'other',
      quantity: 1,
      isCustom: true,
    };
  }
  if (!isRecord(raw)) return null;
  const name = asNonEmptyString(raw.name);
  if (!name) return null;
  const rawQty = typeof raw.quantity === 'number' && Number.isFinite(raw.quantity) ? raw.quantity : 1;
  const rawWeight =
    typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight >= 0
      ? raw.weight
      : undefined;
  const item: EquipmentItem = {
    id: asNonEmptyString(raw.id) ?? makeImportId('item', idx),
    name,
    description: asNonEmptyString(raw.description) ?? 'Импортированный предмет.',
    slot: forcedSlot ?? normalizeSlot(raw.slot),
    itemCategory: normalizeCategory(raw.itemCategory ?? raw.category),
    quantity: Math.max(1, Math.round(rawQty)),
    weight: rawWeight,
    modifier: asNonEmptyString(raw.modifier),
    isCustom: typeof raw.isCustom === 'boolean' ? raw.isCustom : true,
  };
  return item;
}

function normalizeTechnique(raw: unknown, idx: number): WorldTechniqueDef | null {
  if (typeof raw === 'string') {
    const name = raw.trim();
    if (!name) return null;
    return {
      id: makeImportId('tech', idx),
      name,
      category: 'Импорт',
      cost: 'По ситуации',
      description: 'Добавлено из JSON-файла персонажа.',
      isCustom: true,
    };
  }
  if (!isRecord(raw)) return null;
  const name = asNonEmptyString(raw.name);
  if (!name) return null;
  return {
    id: asNonEmptyString(raw.id) ?? makeImportId('tech', idx),
    name,
    category: asNonEmptyString(raw.category) ?? 'Импорт',
    cost: asNonEmptyString(raw.cost) ?? 'По ситуации',
    description: asNonEmptyString(raw.description) ?? 'Добавлено из JSON-файла персонажа.',
    rollBonus: asNonEmptyString(raw.rollBonus),
    sceneBonus: asNonEmptyString(raw.sceneBonus),
    checkStat: asNonEmptyString(raw.checkStat),
    checkSkill: asNonEmptyString(raw.checkSkill),
    isCustom: typeof raw.isCustom === 'boolean' ? raw.isCustom : true,
  };
}

export function buildCharacterTemplateJson(world: WorldSchema): string {
  const worldParams: Record<string, string> = {};
  for (const g of world.worldParams) {
    if (g.options[0]) worldParams[g.key] = g.options[0].label;
  }

  const stats: Record<string, number> = {};
  for (const s of world.stats) {
    stats[s.key] = s.defaultValue;
  }

  const skills: Record<string, number> = {};
  world.skills.forEach((sk, idx) => {
    skills[sk.key] = idx < 2 ? 2 : idx < 4 ? 1 : 0;
  });

  const resources: Record<string, number> = {};
  for (const r of world.resources) {
    resources[r.key] = r.initial;
  }

  const firstHeld = world.equipmentOptions.held?.[0];
  const firstTorso = world.equipmentOptions.torso?.[0];

  const equipment: Partial<Record<EquipmentSlotKey, EquipmentItem>> = {};
  if (firstHeld) equipment.held = { ...firstHeld };
  if (firstTorso) equipment.torso = { ...firstTorso };

  const template = {
    schema: 'banshee-character-draft',
    version: 1,
    name: 'Кайра Вейн',
    title: 'Ночная разведчица',
    race: 'Человек',
    class: 'Следопыт',
    level: 1,
    bio: 'Выросла у северных врат, знает короткие тропы и цену молчания.',
    personality: 'Сдержанная, внимательная, не любит пустых обещаний.',
    appearance: 'Тёмный плащ, острый взгляд, шрам у правой брови.',
    notes: 'Уберите или замените любые поля. Все предметы из equipment и inventory можно удалять прямо в редакторе.',
    worldParams,
    stats,
    skills,
    techniques: [
      {
        name: 'Тихий шаг',
        category: 'Тактика',
        cost: '1 выносливости',
        description: 'Помогает пройти мимо стражи или занять выгодную позицию.',
        rollBonus: '+1 к скрытности',
      },
    ],
    equipment,
    inventory: [
      {
        id: 'tpl_potion_1',
        name: 'Склянка травяного настоя',
        description: 'Снимает лёгкую усталость и царапины.',
        itemCategory: 'consumable',
        slot: 'trinkets',
        quantity: 2,
        weight: 0.2,
      },
      {
        id: 'tpl_rope_1',
        name: 'Шёлковый шнур (10 м)',
        description: 'Прочный, почти не занимает места в сумке.',
        itemCategory: 'other',
        slot: 'held',
        quantity: 1,
        weight: 0.6,
      },
    ],
    resources,
    isVirgin: false,
    partnersCount: 1,
    sexualHistoryNote: 'Опыт по желанию — можно оставить пустым или скрыть.',
    sexualHistorySecret: false,
    bodyMeasurements: {
      chest: '90 см',
      glutesHips: '94 см',
      intimate: '',
      intimateNote: '',
      isSecret: false,
      zones: [
        { id: 'neck', label: 'Шея', value: 'Тонкая, чувствительная', isSecret: false },
        { id: 'waist', label: 'Талия', value: '62 см' },
      ],
    },
  };

  return JSON.stringify(template, null, 2);
}

export function downloadCharacterTemplateJson(world: WorldSchema): void {
  const json = buildCharacterTemplateJson(world);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'character-template.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface CharacterDraftImportResult {
  ok: true;
  draft: BuilderDraft;
  customSelectedKeys: Record<string, boolean>;
  warnings: string[];
  summary: string;
}

export interface CharacterDraftImportError {
  ok: false;
  error: string;
}

export function parseCharacterDraftFromJson(
  rawText: string,
  world: WorldSchema,
  currentDraft: BuilderDraft,
): CharacterDraftImportResult | CharacterDraftImportError {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Файл или поле JSON пусты. Вставьте корректный JSON листа персонажа.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'синтаксическая ошибка';
    return { ok: false, error: `Не удалось разобрать JSON: ${detail}. Проверьте запятые и кавычки.` };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Ожидался JSON-объект вида { "name": "...", ... }.' };
  }

  const name = asNonEmptyString(parsed.name);
  if (!name) {
    return {
      ok: false,
      error: 'В JSON отсутствует обязательное поле "name" (имя персонажа). Текущий черновик не изменён.',
    };
  }

  const warnings: string[] = [];

  const race = asNonEmptyString(parsed.race ?? parsed.species);
  const charClass = asNonEmptyString(parsed.class ?? parsed.charClass);
  const level =
    typeof parsed.level === 'number' && Number.isFinite(parsed.level) && parsed.level >= 1
      ? Math.round(parsed.level)
      : undefined;

  const explicitTitle = asNonEmptyString(parsed.title);
  const builtTitleParts = [charClass, level ? `ур. ${level}` : undefined].filter(
    (p): p is string => Boolean(p),
  );
  const title = explicitTitle ?? (builtTitleParts.join(' · ') || currentDraft.title);

  const notes = asNonEmptyString(parsed.notes);
  const baseBio = asNonEmptyString(parsed.bio) ?? currentDraft.bio;
  const metaExtra: string[] = [];
  if (charClass && !title.includes(charClass)) metaExtra.push(`Класс: ${charClass}`);
  if (level !== undefined && !title.includes(`ур. ${level}`)) metaExtra.push(`Уровень: ${level}`);
  if (notes) metaExtra.push(`Заметки: ${notes}`);
  const bio = [baseBio, ...metaExtra].filter(Boolean).join('\n');

  const personality = asNonEmptyString(parsed.personality) ?? currentDraft.personality;
  const appearance = asNonEmptyString(parsed.appearance) ?? currentDraft.appearance;

  // World params
  const worldParams: Record<string, string> = { ...currentDraft.worldParams };
  const customWorldParams: Record<string, CustomWorldParamEntry> = {
    ...(currentDraft.customWorldParams ?? {}),
  };
  const customSelectedKeys: Record<string, boolean> = {};

  if (parsed.worldParams !== undefined) {
    if (!isRecord(parsed.worldParams)) {
      warnings.push('Поле "worldParams" должно быть объектом — пропущено.');
    } else {
      for (const [k, v] of Object.entries(parsed.worldParams)) {
        const val = asNonEmptyString(v);
        if (!val) continue;
        worldParams[k] = val;
        const group = world.worldParams.find((g) => g.key === k);
        if (group && !group.options.some((opt) => opt.label === val)) {
          customSelectedKeys[k] = true;
          customWorldParams[k] = {
            groupKey: k,
            groupLabel: group.label,
            name: val,
            description: 'Импортировано из JSON-файла персонажа.',
            status: 'unverified',
          };
        } else if (group) {
          customSelectedKeys[k] = false;
          delete customWorldParams[k];
        }
      }
    }
  }

  // Stats
  const stats: Record<string, number> = { ...currentDraft.stats };
  if (parsed.stats !== undefined) {
    if (!isRecord(parsed.stats)) {
      warnings.push('Поле "stats" должно быть объектом с числами — пропущено.');
    } else {
      for (const [k, v] of Object.entries(parsed.stats)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          stats[k] = Math.round(v);
        }
      }
    }
  }

  // Skills
  const skills: Record<string, number> = { ...currentDraft.skills };
  if (parsed.skills !== undefined) {
    if (!isRecord(parsed.skills)) {
      warnings.push('Поле "skills" должно быть объектом с числами — пропущено.');
    } else {
      for (const [k, v] of Object.entries(parsed.skills)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          skills[k] = Math.max(0, Math.min(10, Math.round(v)));
        }
      }
    }
  }

  // Techniques / abilities
  let customTechniques: WorldTechniqueDef[] = currentDraft.customTechniques ?? [];
  let selectedTechniqueIds: string[] = currentDraft.selectedTechniqueIds;
  const rawTechs = parsed.techniques ?? parsed.abilities;
  if (rawTechs !== undefined) {
    if (!Array.isArray(rawTechs)) {
      warnings.push('Поле "techniques"/"abilities" должно быть массивом — пропущено.');
    } else {
      const nextCustomTechs: WorldTechniqueDef[] = [];
      const nextSelectedIds: string[] = [];
      rawTechs.forEach((entry, idx) => {
        if (typeof entry === 'string') {
          const match = world.techniques.find(
            (t) => t.id === entry.trim() || t.name.toLowerCase() === entry.trim().toLowerCase(),
          );
          if (match) {
            nextSelectedIds.push(match.id);
            return;
          }
        }
        const tech = normalizeTechnique(entry, idx);
        if (tech) {
          nextCustomTechs.push(tech);
          nextSelectedIds.push(tech.id);
        } else {
          warnings.push(`Пропущен некорректный элемент приёма #${idx + 1}.`);
        }
      });
      customTechniques = nextCustomTechs;
      selectedTechniqueIds = Array.from(new Set(nextSelectedIds));
    }
  }

  // Equipment (when provided, replaces current draft slots cleanly so omitted items stay removed!)
  let equipment: Partial<Record<EquipmentSlotKey, string>> = { ...currentDraft.equipment };
  let customEquipment: Partial<Record<EquipmentSlotKey, EquipmentItem>> = {
    ...(currentDraft.customEquipment ?? {}),
  };
  if (parsed.equipment !== undefined) {
    equipment = {};
    customEquipment = {};
    if (isRecord(parsed.equipment)) {
      let idx = 0;
      for (const [slotKey, rawItem] of Object.entries(parsed.equipment)) {
        if (!VALID_SLOTS.has(slotKey as EquipmentSlotKey)) continue;
        const slot = slotKey as EquipmentSlotKey;
        if (rawItem === null) continue;
        if (typeof rawItem === 'string') {
          const preset = world.equipmentOptions[slot]?.find(
            (opt) => opt.id === rawItem.trim() || opt.name.toLowerCase() === rawItem.trim().toLowerCase(),
          );
          if (preset) {
            equipment[slot] = preset.id;
            customEquipment[slot] = { ...preset };
            continue;
          }
        }
        const item = normalizeItem(rawItem, idx++, slot);
        if (item) {
          customEquipment[slot] = item;
          const presetMatch = world.equipmentOptions[slot]?.find((opt) => opt.id === item.id);
          if (presetMatch) equipment[slot] = presetMatch.id;
        }
      }
    } else if (Array.isArray(parsed.equipment)) {
      parsed.equipment.forEach((rawItem, idx) => {
        const item = normalizeItem(rawItem, idx);
        if (item) {
          customEquipment[item.slot] = item;
          const presetMatch = world.equipmentOptions[item.slot]?.find((opt) => opt.id === item.id);
          if (presetMatch) equipment[item.slot] = presetMatch.id;
        }
      });
    } else {
      warnings.push('Поле "equipment" должно быть объектом или массивом — пропущено.');
    }
  }

  // Inventory
  let customInventory: EquipmentItem[] = currentDraft.customInventory ?? [];
  if (parsed.inventory !== undefined) {
    if (!Array.isArray(parsed.inventory)) {
      warnings.push('Поле "inventory" должно быть массивом — пропущено.');
    } else {
      const nextInv: EquipmentItem[] = [];
      parsed.inventory.forEach((rawItem, idx) => {
        const item = normalizeItem(rawItem, idx);
        if (item) nextInv.push(item);
        else warnings.push(`Пропущен некорректный предмет инвентаря #${idx + 1}.`);
      });
      customInventory = nextInv;
    }
  }

  // Resources
  const resources: Record<string, number> = { ...currentDraft.resources };
  let customResources: ResourceState[] | undefined = currentDraft.customResources;
  if (parsed.resources !== undefined) {
    if (isRecord(parsed.resources)) {
      for (const [k, v] of Object.entries(parsed.resources)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          resources[k] = v;
        }
      }
      customResources = world.resources.map((r) => ({
        key: r.key,
        name: r.name,
        value: resources[r.key] ?? r.initial,
        min: r.min,
        max: r.max,
        unit: r.unit,
        recoveryRule: 'manual',
      }));
    } else if (Array.isArray(parsed.resources)) {
      const nextRes: ResourceState[] = [];
      parsed.resources.forEach((entry, idx) => {
        if (!isRecord(entry)) return;
        const rName = asNonEmptyString(entry.name);
        const rKey = asNonEmptyString(entry.key) ?? `res_${idx}`;
        if (!rName) return;
        const val = typeof entry.value === 'number' && Number.isFinite(entry.value) ? entry.value : 0;
        const min = typeof entry.min === 'number' && Number.isFinite(entry.min) ? entry.min : 0;
        const max = typeof entry.max === 'number' && Number.isFinite(entry.max) ? entry.max : Math.max(val, 10);
        resources[rKey] = val;
        nextRes.push({
          key: rKey,
          name: rName,
          value: val,
          min,
          max,
          unit: asNonEmptyString(entry.unit) ?? '',
          recoveryRule: 'manual',
          isCustom: true,
        });
      });
      if (nextRes.length > 0) customResources = nextRes;
    } else {
      warnings.push('Поле "resources" должно быть объектом или массивом — пропущено.');
    }
  }

  // Optional sexual life & body measurements
  const isVirgin =
    parsed.isVirgin !== undefined ? sanitizeIsVirgin(parsed.isVirgin) : currentDraft.isVirgin;
  const partnersCount =
    parsed.partnersCount !== undefined
      ? sanitizePartnersCount(parsed.partnersCount)
      : currentDraft.partnersCount;
  const sexualHistoryNote =
    parsed.sexualHistoryNote !== undefined
      ? asNonEmptyString(parsed.sexualHistoryNote)
      : currentDraft.sexualHistoryNote;
  const sexualHistorySecret =
    typeof parsed.sexualHistorySecret === 'boolean'
      ? parsed.sexualHistorySecret
      : currentDraft.sexualHistorySecret;
  const bodyMeasurements: BodyMeasurements | undefined =
    parsed.bodyMeasurements !== undefined
      ? sanitizeBodyMeasurements(parsed.bodyMeasurements)
      : currentDraft.bodyMeasurements;

  const draft: BuilderDraft = {
    ...currentDraft,
    name,
    title,
    race:
      parsed.race !== undefined || parsed.species !== undefined
        ? race
        : currentDraft.race,
    bio,
    personality,
    appearance,
    worldParams,
    customWorldParams:
      Object.keys(customWorldParams).length > 0 ? customWorldParams : undefined,
    stats,
    skills,
    equipment,
    customEquipment,
    customInventory,
    resources,
    customResources,
    selectedTechniqueIds,
    customTechniques,
    isVirgin,
    partnersCount,
    sexualHistoryNote,
    sexualHistorySecret,
    bodyMeasurements,
  };

  const summary = `Загружен «${name}»: слотов ${Object.keys(customEquipment).length}, предметов в сумке ${customInventory.length}, приёмов ${selectedTechniqueIds.length}.`;
  return { ok: true, draft, customSelectedKeys, warnings, summary };
}

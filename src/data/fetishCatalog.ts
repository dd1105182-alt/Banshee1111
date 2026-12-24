import type { BodySensitivityZone, MaritalStatus } from '../types/index.ts';

export const MARITAL_STATUS_LABELS: Record<MaritalStatus, string> = {
  single: 'Не женат / Не замужем',
  in_relationship: 'В отношениях',
  engaged: 'Помолвлен(а)',
  married: 'В браке',
  widowed: 'Вдовец / Вдова',
  divorced: 'В разводе',
  complicated: 'Всё сложно',
};

export const MARITAL_STATUS_OPTIONS: MaritalStatus[] = [
  'single',
  'in_relationship',
  'engaged',
  'married',
  'widowed',
  'divorced',
  'complicated',
];

export interface FetishTagDef {
  id: string;
  label: string;
  description: string;
  category: string;
}

/**
 * Extensible dictionary of adult 18+ fetishes/kinks (strictly non-coercive).
 * Hard rule: rape and sexual coercion are strictly forbidden regardless of selected tags.
 */
export const DEFAULT_FETISH_CATALOG: FetishTagDef[] = [
  {
    id: 'pain_sm',
    label: 'Боль / садизм / мазохизм',
    description: 'Добровольная игра с болью, щипками, следами и острыми ощущениями (строго по согласию).',
    category: 'BDSM',
  },
  {
    id: 'humiliation',
    label: 'Унижение / деградация',
    description: 'Словесные и ролевые игры с властью и контрастом статуса (только по договорённости).',
    category: 'Власть',
  },
  {
    id: 'exhibitionism',
    label: 'Эксгибиционизм',
    description: 'Влечение к риску быть замеченными, откровенным образам и игре на виду.',
    category: 'Риск',
  },
  {
    id: 'adrenaline',
    label: 'Адреналин / опасность',
    description: 'Возбуждение от напряжения, погони, тайных встреч и близости на грани разоблачения.',
    category: 'Риск',
  },
  {
    id: 'bondage',
    label: 'Связывание / фиксация',
    description: 'Консенсуальное ограничение движений лентами, ремнями или магией доверия.',
    category: 'BDSM',
  },
  {
    id: 'roleplay_service',
    label: 'Служение / приказы',
    description: 'Ролевая динамика господства и покорности в рамках заранее оговорённых границ.',
    category: 'Власть',
  },
  {
    id: 'voyeurism',
    label: 'Вуайеризм / подглядывание',
    description: 'Интерес к наблюдению, зеркалам и атмосфере запретного созерцания.',
    category: 'Риск',
  },
  {
    id: 'praise',
    label: 'Похвала / обожание',
    description: 'Острый отклик на ласковое признание, восхищение и эмоциональное принятие.',
    category: 'Эмоции',
  },
  {
    id: 'sensory',
    label: 'Сенсорные контрасты',
    description: 'Ткани, лёд, тепло воска, темнота, шёпот и усиление осязания.',
    category: 'Необычное',
  },
  {
    id: 'unusual_kink',
    label: 'Необычные / странные вкусы',
    description: 'Редкие сеттинговые и авторские предпочтения (магия, запахи, голоса, артефакты) в рамках 18+.',
    category: 'Необычное',
  },
];

export const DEFAULT_FETISH_LABELS: string[] = DEFAULT_FETISH_CATALOG.map((f) => f.label);

export const DEFAULT_BODY_SENSITIVITY_ZONES: BodySensitivityZone[] = [
  { id: 'head_neck', label: 'Голова / шея', value: 45 },
  { id: 'lips', label: 'Губы', value: 55 },
  { id: 'chest_torso', label: 'Грудь / торс', value: 50 },
  { id: 'back', label: 'Спина', value: 35 },
  { id: 'waist_hips', label: 'Талия / бёдра', value: 45 },
  { id: 'hands', label: 'Руки', value: 25 },
  { id: 'groin', label: 'Пах', value: 75 },
];

export function createDefaultBodySensitivity(): BodySensitivityZone[] {
  return DEFAULT_BODY_SENSITIVITY_ZONES.map((z) => ({ ...z }));
}

export function sanitizeBodySensitivity(raw: unknown): BodySensitivityZone[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const result: BodySensitivityZone[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const label = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : '';
    if (!label) continue;
    const value =
      typeof rec.value === 'number' && Number.isFinite(rec.value)
        ? Math.min(100, Math.max(0, Math.round(rec.value)))
        : 40;
    result.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `bs_${i}_${label.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '_')}`,
      label,
      value,
      note: typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim() : undefined,
      isCustom: typeof rec.isCustom === 'boolean' ? rec.isCustom : undefined,
    });
  }
  return result.length > 0 ? result : undefined;
}

export function getMaritalStatusLabel(status: MaritalStatus | undefined): string {
  return MARITAL_STATUS_LABELS[status ?? 'single'];
}

export function sanitizeMaritalStatus(value: unknown): MaritalStatus | undefined {
  if (
    value === 'single' ||
    value === 'in_relationship' ||
    value === 'engaged' ||
    value === 'married' ||
    value === 'widowed' ||
    value === 'divorced' ||
    value === 'complicated'
  ) {
    return value;
  }
  return undefined;
}

export function describeLibidoLevel(value = 30): {
  label: string;
  effectHint: string;
} {
  const v = Math.min(100, Math.max(0, Math.round(value)));
  if (v <= 20) {
    return { label: 'Спокойно', effectHint: 'Не мешает концентрации и диалогам.' };
  }
  if (v <= 50) {
    return { label: 'Умеренно', effectHint: 'Лёгкий фоновый интерес к флирту и симпатии.' };
  }
  if (v <= 79) {
    return {
      label: 'Повышено',
      effectHint: 'Заметно влияет на тон диалогов, +5% к флирту, −5% к сдержанности.',
    };
  }
  return {
    label: 'Острая потребность',
    effectHint: 'Сильное отвлечение: −10% к проверкам воли/фокуса, ищет разрядки.',
  };
}

export type RelationTagTone = 'negative' | 'neutral' | 'positive' | 'romantic';

export interface RelationTagDef {
  id: string;
  label: string;
  description: string;
  tone: RelationTagTone;
}

/**
 * Extensible dictionary of relationship facets/tags.
 * To add a new tag, append an entry here — the editor tooltips, hints,
 * and GM context descriptions pick it up automatically.
 */
export const RELATION_TAGS: RelationTagDef[] = [
  {
    id: 'acquainted',
    label: 'Знаком',
    description: 'Знают друг друга в лицо или по общему делу, без глубокой привязанности.',
    tone: 'neutral',
  },
  {
    id: 'hostile',
    label: 'Враждебен',
    description: 'Открытый антагонизм; склонен к конфликту, помехам и отказу в помощи.',
    tone: 'negative',
  },
  {
    id: 'despises',
    label: 'Презирает',
    description: 'Считает другого недостойным или слабым, отвечает холодной насмешкой и пренебрежением.',
    tone: 'negative',
  },
  {
    id: 'fears',
    label: 'Боится',
    description: 'Опасается силы, влияния или непредсказуемости; избегает спора и может подчиняться.',
    tone: 'negative',
  },
  {
    id: 'distrusts',
    label: 'Не доверяет',
    description: 'Ждёт подвоха, проверяет слова и не раскрывает важные сведения.',
    tone: 'negative',
  },
  {
    id: 'rival',
    label: 'Соперник',
    description: 'Конкурирует за статус, ресурс, цель или внимание; уважение может сочетаться с трением.',
    tone: 'neutral',
  },
  {
    id: 'cold',
    label: 'Холоден',
    description: 'Держит жёсткую дистанцию, избегает эмоций и лишних разговоров.',
    tone: 'neutral',
  },
  {
    id: 'guilty',
    label: 'Виноват',
    description: 'Испытывает чувство вины за прошлый поступок и может стремиться загладить её или избегать встречи.',
    tone: 'neutral',
  },
  {
    id: 'indebted',
    label: 'В долгу',
    description: 'Чувствует обязательство за спасение, услугу или защиту; склонен вернуть долг.',
    tone: 'neutral',
  },
  {
    id: 'respects',
    label: 'Уважает',
    description: 'Признаёт силу, ум, мастерство или честь; прислушивается к доводам.',
    tone: 'positive',
  },
  {
    id: 'warm',
    label: 'Тепло',
    description: 'Расположен(а) доброжелательно, легко идёт на разговор и поддерживает по-человечески.',
    tone: 'positive',
  },
  {
    id: 'protects',
    label: 'Оберегает',
    description: 'Готов(а) вмешиваться при угрозе, прикрывать и предупреждать об опасности.',
    tone: 'positive',
  },
  {
    id: 'loyal',
    label: 'Верен',
    description: 'Держит слово и сторону, не предаёт даже под давлением обстоятельств.',
    tone: 'positive',
  },
  {
    id: 'attraction',
    label: 'Влечение',
    description: 'Физический или романтический интерес, напряжение и желание сближения.',
    tone: 'romantic',
  },
  {
    id: 'dependent',
    label: 'Зависим',
    description: 'Сильно опирается на другого эмоционально, материально или политически.',
    tone: 'negative',
  },
  {
    id: 'attached',
    label: 'Привязан',
    description: 'Устойчивая эмоциональная связь; тяжело переносит разлуку, холодность или утрату.',
    tone: 'romantic',
  },
  {
    id: 'loves',
    label: 'Любит',
    description: 'Глубокое чувство, готовность идти на жертвы, ревность и высокая чувствительность к границам.',
    tone: 'romantic',
  },
  // Compatibility aliases kept for existing campaigns
  {
    id: 'trusts',
    label: 'Доверяет',
    description: 'Верит намерениям и словам, готов(а) делиться уязвимостями и важными делами.',
    tone: 'positive',
  },
  {
    id: 'suspects',
    label: 'Подозревает',
    description: 'Ищет скрытый мотив или связь с недавними событиями.',
    tone: 'negative',
  },
  {
    id: 'hates',
    label: 'Ненавидит',
    description: 'Глубокая личная неприязнь и желание причинить вред или увидеть поражение.',
    tone: 'negative',
  },
  {
    id: 'ally',
    label: 'Союзник',
    description: 'Объединён(а) общими целями или делом и координирует действия.',
    tone: 'positive',
  },
  {
    id: 'slavery_submission',
    label: 'Рабство / Подчинение',
    description:
      'Безусловное исполнение приказов в рамках условий связи, долга, клятвы или магии, с учётом скрытности (isSecret) и проверок Ведущего.',
    tone: 'negative',
  },
];

const TAG_MAP = new Map<string, RelationTagDef>(
  RELATION_TAGS.map((tag) => [tag.label.toLowerCase(), tag]),
);

export function getRelationTagDef(label: string): RelationTagDef | undefined {
  return TAG_MAP.get(label.trim().toLowerCase());
}

export const RELATION_TAG_OPTIONS: RelationTagDef[] = RELATION_TAGS;

export function getRelationTagDescription(label: string): string {
  return (
    getRelationTagDef(label)?.description ??
    'Пользовательская грань отношений — учитывается Ведущим в контексте заметки.'
  );
}

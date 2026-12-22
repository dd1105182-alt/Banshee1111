import {
  Anchor,
  BookOpen,
  Compass,
  Crosshair,
  Eye,
  Feather,
  Flame,
  Footprints,
  Heart,
  KeyRound,
  Moon,
  Scroll,
  Shield,
  Sparkles,
  Swords,
  Volume2,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export interface AbilityIconOption {
  id: string;
  label: string;
  keywords: string;
  Icon: LucideIcon;
}

export const ABILITY_ICON_OPTIONS: AbilityIconOption[] = [
  { id: 'swords', label: 'Клинки', keywords: 'бой удар меч кинжал атака клинок оружие', Icon: Swords },
  { id: 'shield', label: 'Защита', keywords: 'блок щит броня стойкость оборона защита', Icon: Shield },
  { id: 'eye', label: 'Взгляд', keywords: 'взгляд осмотр наблюдение дознание тайна улика', Icon: Eye },
  { id: 'footprints', label: 'Шаг', keywords: 'скрытность тень тихо красться след шаг', Icon: Footprints },
  { id: 'flame', label: 'Пламя', keywords: 'огонь пламя жар факел свет костёр', Icon: Flame },
  { id: 'zap', label: 'Импульс', keywords: 'молния рывок скорость реакция искра ток', Icon: Zap },
  { id: 'wind', label: 'Ветер', keywords: 'воздух ветер дыхание манёвр лёгкость', Icon: Wind },
  { id: 'book', label: 'Архив', keywords: 'знания книга печать шифр архив письмо', Icon: BookOpen },
  { id: 'scroll', label: 'Свиток', keywords: 'ритуал заклятие запись грамота документ', Icon: Scroll },
  { id: 'key', label: 'Отмычка', keywords: 'замок взлом ключ дверь тайник', Icon: KeyRound },
  { id: 'compass', label: 'Путь', keywords: 'карта ориентир путь дорога навигация', Icon: Compass },
  { id: 'crosshair', label: 'Прицел', keywords: 'стрельба точность прицел лук бросок меткость', Icon: Crosshair },
  { id: 'heart', label: 'Воля', keywords: 'лечение кровь помощь сочувствие жизнь воля', Icon: Heart },
  { id: 'moon', label: 'Тень', keywords: 'ночь луна туман сон иллюзия тишина', Icon: Moon },
  { id: 'feather', label: 'Слово', keywords: 'уговор дипломатия блеф переговоры речь', Icon: Feather },
  { id: 'volume', label: 'Голос', keywords: 'приказ крик слух звук песня эхо', Icon: Volume2 },
  { id: 'anchor', label: 'Опора', keywords: 'море порт якорь выдержка тяжесть', Icon: Anchor },
  { id: 'sparkles', label: 'Дар', keywords: 'магия дар чудо аура интуиция', Icon: Sparkles },
];

export function autoPickAbilityIcon(name: string, category: string, effect: string): string {
  const haystack = `${name} ${category} ${effect}`.toLowerCase();
  for (const option of ABILITY_ICON_OPTIONS) {
    const words = option.keywords.split(/\s+/);
    if (words.some((w) => w.length >= 3 && haystack.includes(w))) {
      return option.id;
    }
  }
  return 'sparkles';
}

export function AbilityIcon({
  iconId,
  className = 'w-4 h-4',
}: {
  iconId?: string;
  className?: string;
}) {
  const found = ABILITY_ICON_OPTIONS.find((item) => item.id === iconId) ?? ABILITY_ICON_OPTIONS[ABILITY_ICON_OPTIONS.length - 1];
  const Icon = found.Icon;
  return <Icon className={className} />;
}

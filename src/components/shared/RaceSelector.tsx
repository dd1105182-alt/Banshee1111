import { useEffect, useRef, useState } from 'react';

export const RACE_PRESETS = [
  'Человек',
  'Эльф',
  'Дварф',
  'Полурослик',
  'Тифлинг',
  'Драконорождённый',
] as const;

const CUSTOM_OPTION = '__custom__';

interface RaceSelectorProps {
  value: string;
  onChange: (next: string) => void;
  id?: string;
  label?: string;
  inputClassName?: string;
}

function isPresetRace(val: string): boolean {
  const trimmed = val.trim();
  return (RACE_PRESETS as readonly string[]).includes(trimmed);
}

export function RaceSelector({
  value,
  onChange,
  id,
  label = 'Раса',
  inputClassName = 'w-full px-3 py-2 text-xs rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]',
}: RaceSelectorProps) {
  const trimmed = value.trim();
  const [customMode, setCustomMode] = useState<boolean>(
    () => trimmed.length > 0 && !isPresetRace(trimmed),
  );
  const isCustomInputFocusedRef = useRef(false);

  // Sync customMode only on external changes (e.g. JSON import or switching character),
  // never collapsing the input while the user is actively typing a custom race name.
  useEffect(() => {
    if (isCustomInputFocusedRef.current) return;
    if (trimmed.length === 0) return;
    setCustomMode(!isPresetRace(trimmed));
  }, [trimmed]);

  const selectValue = customMode
    ? CUSTOM_OPTION
    : isPresetRace(trimmed)
      ? trimmed
      : '';

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-xs text-muted" htmlFor={id}>
          {label}
        </label>
      )}
      <select
        id={id}
        value={selectValue}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === CUSTOM_OPTION) {
            setCustomMode(true);
            if (isPresetRace(trimmed)) onChange('');
            return;
          }
          isCustomInputFocusedRef.current = false;
          setCustomMode(false);
          onChange(picked);
        }}
        aria-label={label || 'Раса'}
        className={inputClassName}
      >
        <option value="">Не указана</option>
        {RACE_PRESETS.map((preset) => (
          <option key={preset} value={preset}>
            {preset}
          </option>
        ))}
        <option value={CUSTOM_OPTION}>Своя раса…</option>
      </select>
      {customMode && (
        <input
          type="text"
          value={value}
          onFocus={() => {
            isCustomInputFocusedRef.current = true;
          }}
          onBlur={() => {
            isCustomInputFocusedRef.current = false;
          }}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Введите свою расу (например, Автоматон, Полуэльф…)"
          aria-label="Своя раса"
          className={inputClassName}
        />
      )}
    </div>
  );
}

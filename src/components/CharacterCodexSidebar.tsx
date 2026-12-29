import { useState } from 'react';
import { Eye, EyeOff, Search, UserPlus } from 'lucide-react';
import type {
  CharacterProfile,
  CodexCharacterEntry,
  CodexCharacterRole,
  WorldSchema,
} from '../types/index.ts';
import { getCharacterAvatar } from '../services/avatar.ts';
import {
  CODEX_ROLE_LABELS,
  CODEX_STAGE_LABELS,
  getWorldCodexCharacters,
  isCodexEntryVisibleAtDate,
} from '../services/canonTimeline.ts';
import { SafePortrait } from './shared/AvatarFallback.tsx';

interface CharacterCodexSidebarProps {
  characters: CharacterProfile[];
  world?: WorldSchema;
  discoveredCodexIds: string[];
  activeCharacterId?: string;
  currentDateOrder?: number;
  onSelectCharacter: (id: string) => void;
  onIntroduceCodexEntry: (entry: CodexCharacterEntry) => void;
}

export function CharacterCodexSidebar({
  characters,
  world,
  discoveredCodexIds,
  activeCharacterId,
  currentDateOrder,
  onSelectCharacter,
  onIntroduceCodexEntry,
}: CharacterCodexSidebarProps) {
  const [viewMode, setViewMode] = useState<'met' | 'codex'>('met');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | CodexCharacterRole>('all');
  const [revealSpoilers, setRevealSpoilers] = useState(false);

  const discoveredSet = new Set(discoveredCodexIds);
  const query = search.trim().toLowerCase();

  const filteredChars = characters.filter((c) => {
    if (roleFilter !== 'all' && roleFilter !== 'notable' && (c.importance ?? 'secondary') !== roleFilter) {
      return false;
    }
    if (roleFilter === 'notable' && (c.importance ?? 'secondary') !== 'secondary') {
      return false;
    }
    if (query) {
      return (
        c.name.toLowerCase().includes(query) ||
        c.title.toLowerCase().includes(query) ||
        (c.species ?? '').toLowerCase().includes(query)
      );
    }
    return true;
  });

  const codexList = getWorldCodexCharacters(world).filter((entry) => {
    if (roleFilter !== 'all' && entry.role !== roleFilter) return false;
    if (query) {
      return (
        entry.name.toLowerCase().includes(query) ||
        entry.title.toLowerCase().includes(query) ||
        (entry.aliases ?? []).some((a) => a.toLowerCase().includes(query)) ||
        (entry.spoilerArc ?? '').toLowerCase().includes(query)
      );
    }
    return true;
  });

  return (
    <div className="lg:col-span-4 space-y-3 self-start">
      {/* Scope switch: Met / Scene (default) vs Whole World / Canon */}
      <div className="p-2.5 rounded-xl bg-surface border border-hairline space-y-2.5">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-elevated border border-hairline text-[11px]">
          <button
            type="button"
            onClick={() => setViewMode('met')}
            className={`px-2 py-1.5 rounded-md transition-colors ${
              viewMode === 'met' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
            }`}
          >
            В сцене / Встреч. ({characters.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('codex')}
            className={`px-2 py-1.5 rounded-md transition-colors ${
              viewMode === 'codex' ? 'bg-accent font-medium' : 'text-secondary hover:text-primary'
            }`}
          >
            Весь мир / Канон ({getWorldCodexCharacters(world).length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск персонажа…"
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | CodexCharacterRole)}
            aria-label="Фильтр по роли"
            className="px-2 py-1.5 text-xs rounded-lg bg-elevated border border-hairline text-primary"
          >
            <option value="all">Все роли</option>
            <option value="key">Ключевые</option>
            <option value="secondary">Второстеп.</option>
            <option value="background">Фоновые</option>
            <option value="notable">Незаурядные</option>
          </select>
        </div>

        {viewMode === 'codex' && (
          <button
            type="button"
            onClick={() => setRevealSpoilers((s) => !s)}
            className="inline-flex items-center gap-1.5 text-[11px] text-muted hover:text-primary"
          >
            {revealSpoilers ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            {revealSpoilers ? 'Скрыть поздние арки (спойлеры)' : 'Показать карточки поздних арок'}
          </button>
        )}
      </div>

      {viewMode === 'met' ? (
        <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-xl bg-surface overflow-hidden">
          {filteredChars.length === 0 ? (
            <p className="p-4 text-xs text-muted">Подходящих персонажей не найдено.</p>
          ) : (
            filteredChars.map((char) => (
              <button
                key={char.id}
                type="button"
                onClick={() => onSelectCharacter(char.id)}
                className={`w-full text-left p-4 flex items-center gap-3.5 transition-colors ${
                  activeCharacterId === char.id ? 'bg-elevated' : 'hover:bg-theme-hover'
                }`}
              >
                <SafePortrait src={getCharacterAvatar(char)} alt={char.name} name={char.name} className="w-12 h-12" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-primary truncate">{char.name}</p>
                  <p className="text-xs text-muted truncate">
                    {char.isPlayer ? 'Игрок' : 'NPC'}
                    {char.species?.trim() ? ` · ${char.species.trim()}` : ''}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    {char.inScene ? 'в сцене' : 'за кадром'}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {codexList.length === 0 ? (
            <div className="p-4 rounded-xl bg-surface border border-hairline text-xs text-muted">
              В кодексе мира пока нет записей.
            </div>
          ) : (
            codexList.map((entry) => {
              const alreadyMet =
                Boolean(entry.discovered) ||
                discoveredSet.has(entry.id) ||
                characters.some(
                  (c) =>
                    c.codexId === entry.id ||
                    c.name.toLowerCase() === entry.name.toLowerCase(),
                );
              const isLateSpoiler =
                !alreadyMet &&
                !isCodexEntryVisibleAtDate(entry, currentDateOrder ?? 30, revealSpoilers);

              return (
                <div
                  key={entry.id}
                  className="p-3.5 rounded-xl bg-surface border border-hairline space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-primary truncate">
                        {isLateSpoiler ? `Скрытый персонаж (${CODEX_STAGE_LABELS[entry.stage]})` : entry.name}
                      </p>
                      <p className="text-[11px] text-muted truncate">
                        {CODEX_ROLE_LABELS[entry.role]} · {CODEX_STAGE_LABELS[entry.stage]}
                        {entry.spoilerArc ? ` · ${entry.spoilerArc}` : ''}
                      </p>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] border shrink-0 ${
                        alreadyMet
                          ? 'border-hairline text-ok bg-elevated'
                          : 'border-hairline text-muted bg-elevated'
                      }`}
                    >
                      {alreadyMet ? 'Встречен' : 'Не открыт'}
                    </span>
                  </div>

                  {!isLateSpoiler && (
                    <>
                      {entry.title && <p className="text-[11px] text-secondary">{entry.title}</p>}
                      <p className="text-[11px] text-muted">
                        Статус на старте: {entry.statusAtStart}
                      </p>
                      <button
                        type="button"
                        onClick={() => onIntroduceCodexEntry(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-elevated hover:bg-theme-hover border border-hairline text-primary text-[11px]"
                      >
                        <UserPlus className="w-3 h-3" />
                        {alreadyMet ? 'Открыть / в сцену' : 'Ввести в сцену'}
                      </button>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

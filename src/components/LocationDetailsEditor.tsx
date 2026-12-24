import { useState } from 'react';
import { MapPin, Plus, Trash2 } from 'lucide-react';
import type { Campaign, WorldLocation } from '../types/index.ts';
import { getCharacterAvatar } from '../services/avatar.ts';
import { SafePortrait } from './shared/AvatarFallback.tsx';

interface LocationDetailsEditorProps {
  campaign: Campaign;
  onUpdateCampaign: (next: Campaign) => void;
  onSelectCharacter: (charId: string) => void;
}

export function LocationDetailsEditor({
  campaign,
  onUpdateCampaign,
  onSelectCharacter,
}: LocationDetailsEditorProps) {
  const [roomDraft, setRoomDraft] = useState<Record<string, { name: string; desc: string }>>({});
  const [storageDraft, setStorageDraft] = useState<
    Record<string, { name: string; desc: string; contents: string; upkeepResource: string; upkeepCost: string }>
  >({});

  const updateLocation = (locId: string, updater: (loc: WorldLocation) => WorldLocation) => {
    onUpdateCampaign({
      ...campaign,
      locations: campaign.locations.map((l) => (l.id === locId ? updater(l) : l)),
    });
  };

  const handleAssignLocation = (charId: string, locationId: string) => {
    onUpdateCampaign({
      ...campaign,
      characters: campaign.characters.map((c) => (c.id === charId ? { ...c, locationId } : c)),
    });
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {campaign.locations.map((loc) => {
        const residents = campaign.characters.filter(
          (c) => (c.locationId ?? campaign.currentLocationId) === loc.id,
        );
        const isCurrent = loc.id === campaign.currentLocationId;
        const rooms = loc.rooms ?? [];
        const storages = loc.storages ?? [];
        const rd = roomDraft[loc.id] ?? { name: '', desc: '' };
        const sd = storageDraft[loc.id] ?? {
          name: '',
          desc: '',
          contents: '',
          upkeepResource: '',
          upkeepCost: '',
        };

        return (
          <article
            key={loc.id}
            className={`p-5 rounded-xl border space-y-4 ${
              isCurrent ? 'bg-elevated border-[var(--accent)]' : 'bg-surface border-hairline'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-muted">
                  {loc.region}
                  {isCurrent && (
                    <>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="text-accent">текущая сцена</span>
                    </>
                  )}
                </p>
                <h2 className="mt-1 font-display text-2xl font-semibold text-primary">
                  {loc.name}
                </h2>
              </div>
              <MapPin className="w-4 h-4 text-accent shrink-0 mt-1" />
            </div>

            <p className="text-xs text-secondary leading-relaxed">{loc.description}</p>

            {/* Owner */}
            <label className="flex items-center justify-between gap-3 text-xs pt-2 border-t border-hairline">
              <span className="text-muted shrink-0">Владелец:</span>
              <select
                value={loc.ownerId ?? ''}
                onChange={(e) =>
                  updateLocation(loc.id, (prev) => ({
                    ...prev,
                    ownerId: e.target.value || undefined,
                  }))
                }
                className="px-2.5 py-1 rounded-md bg-canvas border border-hairline text-primary max-w-[65%]"
              >
                <option value="">Без владельца</option>
                {campaign.characters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </label>

            {/* Residents */}
            <div className="pt-3 border-t border-hairline space-y-2">
              <p className="text-xs font-medium text-primary">
                Жители и персонажи здесь ({residents.length})
              </p>
              {residents.length === 0 ? (
                <p className="text-xs text-muted">В этой локации никого не отмечено.</p>
              ) : (
                <div className="space-y-2">
                  {residents.map((char) => (
                    <div key={char.id} className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onSelectCharacter(char.id)}
                        className="flex items-center gap-2 text-primary hover:text-accent transition-colors text-left truncate"
                      >
                        <SafePortrait
                          src={getCharacterAvatar(char)}
                          alt={char.name}
                          name={char.name}
                          className="w-7 h-7"
                        />
                        <span className="truncate font-medium">{char.name}</span>
                      </button>
                      <select
                        aria-label={`Переместить ${char.name}`}
                        value={char.locationId ?? campaign.currentLocationId}
                        onChange={(e) => handleAssignLocation(char.id, e.target.value)}
                        className="px-2 py-1 text-[11px] rounded-md bg-canvas border border-hairline text-secondary"
                      >
                        {campaign.locations.map((target) => (
                          <option key={target.id} value={target.id}>
                            {target.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rooms */}
            <div className="pt-3 border-t border-hairline space-y-2 text-xs">
              <p className="font-medium text-primary">Комнаты ({rooms.length})</p>
              {rooms.map((rm) => (
                <div
                  key={rm.id}
                  className="p-2.5 rounded-lg bg-canvas border border-hairline flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-primary">{rm.name}</p>
                    {rm.description && <p className="text-[11px] text-secondary">{rm.description}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateLocation(loc.id, (prev) => ({
                        ...prev,
                        rooms: rooms.filter((item) => item.id !== rm.id),
                      }))
                    }
                    className="text-muted hover:text-danger shrink-0"
                    aria-label="Удалить комнату"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                <input
                  type="text"
                  value={rd.name}
                  onChange={(e) =>
                    setRoomDraft((prev) => ({ ...prev, [loc.id]: { ...rd, name: e.target.value } }))
                  }
                  placeholder="Название комнаты"
                  className="sm:col-span-5 px-2.5 py-1.5 rounded-md bg-canvas border border-hairline text-primary"
                />
                <input
                  type="text"
                  value={rd.desc}
                  onChange={(e) =>
                    setRoomDraft((prev) => ({ ...prev, [loc.id]: { ...rd, desc: e.target.value } }))
                  }
                  placeholder="Описание"
                  className="sm:col-span-5 px-2.5 py-1.5 rounded-md bg-canvas border border-hairline text-primary"
                />
                <button
                  type="button"
                  disabled={!rd.name.trim()}
                  onClick={() => {
                    updateLocation(loc.id, (prev) => ({
                      ...prev,
                      rooms: [
                        ...(prev.rooms ?? []),
                        {
                          id: `rm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                          name: rd.name.trim(),
                          description: rd.desc.trim(),
                        },
                      ],
                    }));
                    setRoomDraft((prev) => ({ ...prev, [loc.id]: { name: '', desc: '' } }));
                  }}
                  className="sm:col-span-2 inline-flex items-center justify-center px-2 py-1.5 rounded-md border border-hairline bg-canvas hover:bg-theme-hover text-primary disabled:opacity-45"
                  aria-label="Добавить комнату"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Storages */}
            <div className="pt-3 border-t border-hairline space-y-2 text-xs">
              <p className="font-medium text-primary">Хранилища ({storages.length})</p>
              {storages.map((st) => (
                <div
                  key={st.id}
                  className="p-2.5 rounded-lg bg-canvas border border-hairline flex items-start justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium text-primary">
                      {st.name}
                      {st.upkeepResource ? (
                        <span className="font-mono-data text-accent ml-1.5">
                          · оплата: {st.upkeepCost ?? 0} {st.upkeepResource}
                        </span>
                      ) : null}
                    </p>
                    {st.description && <p className="text-[11px] text-secondary">{st.description}</p>}
                    {st.contents && <p className="text-[11px] text-muted">Содержимое: {st.contents}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateLocation(loc.id, (prev) => ({
                        ...prev,
                        storages: storages.filter((item) => item.id !== st.id),
                      }))
                    }
                    className="text-muted hover:text-danger shrink-0"
                    aria-label="Удалить хранилище"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="space-y-1.5 p-2.5 rounded-lg bg-canvas/60 border border-hairline">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={sd.name}
                    onChange={(e) =>
                      setStorageDraft((prev) => ({ ...prev, [loc.id]: { ...sd, name: e.target.value } }))
                    }
                    placeholder="Название (сундук, погреб…)"
                    className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
                  />
                  <input
                    type="text"
                    value={sd.desc}
                    onChange={(e) =>
                      setStorageDraft((prev) => ({ ...prev, [loc.id]: { ...sd, desc: e.target.value } }))
                    }
                    placeholder="Описание"
                    className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
                  />
                </div>
                <input
                  type="text"
                  value={sd.contents}
                  onChange={(e) =>
                    setStorageDraft((prev) => ({ ...prev, [loc.id]: { ...sd, contents: e.target.value } }))
                  }
                  placeholder="Содержимое (припасы, письма, монеты…)"
                  className="w-full px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
                />
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    value={sd.upkeepResource}
                    onChange={(e) =>
                      setStorageDraft((prev) => ({
                        ...prev,
                        [loc.id]: { ...sd, upkeepResource: e.target.value },
                      }))
                    }
                    placeholder="Ресурс оплаты (опц.)"
                    className="sm:col-span-6 px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary"
                  />
                  <input
                    type="number"
                    min={0}
                    value={sd.upkeepCost}
                    onChange={(e) =>
                      setStorageDraft((prev) => ({
                        ...prev,
                        [loc.id]: { ...sd, upkeepCost: e.target.value },
                      }))
                    }
                    placeholder="Цена"
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-primary font-mono-data"
                  />
                  <button
                    type="button"
                    disabled={!sd.name.trim()}
                    onClick={() => {
                      updateLocation(loc.id, (prev) => ({
                        ...prev,
                        storages: [
                          ...(prev.storages ?? []),
                          {
                            id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                            name: sd.name.trim(),
                            description: sd.desc.trim(),
                            contents: sd.contents.trim(),
                            upkeepResource: sd.upkeepResource.trim() || undefined,
                            upkeepCost: sd.upkeepCost ? Math.max(0, Number(sd.upkeepCost) || 0) : undefined,
                          },
                        ],
                      }));
                      setStorageDraft((prev) => ({
                        ...prev,
                        [loc.id]: {
                          name: '',
                          desc: '',
                          contents: '',
                          upkeepResource: '',
                          upkeepCost: '',
                        },
                      }));
                    }}
                    className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-accent font-medium disabled:opacity-45"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Добавить
                  </button>
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

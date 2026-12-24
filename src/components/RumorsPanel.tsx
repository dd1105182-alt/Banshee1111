import { useState } from 'react';
import { Eye, EyeOff, Lock, MapPin, Plus, Share2, Trash2 } from 'lucide-react';
import type { Campaign, RumorRecord, RumorReliability } from '../types/index.ts';
import {
  RUMOR_RELIABILITY_META,
  spreadRumorToConnectedLocations,
} from '../services/rumors.ts';

interface RumorsPanelProps {
  campaign: Campaign;
  onUpdateCampaign: (next: Campaign) => void;
  onNotice?: (msg: string) => void;
}

const RELIABILITY_OPTIONS: RumorReliability[] = ['low', 'medium', 'high', 'confirmed'];

export function RumorsPanel({ campaign, onUpdateCampaign, onNotice }: RumorsPanelProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [zoneOrFaction, setZoneOrFaction] = useState(
    campaign.factions[0]?.name ??
      campaign.locations.find((l) => l.id === campaign.currentLocationId)?.name ??
      'Общая молва',
  );
  const [locationId, setLocationId] = useState(campaign.currentLocationId);
  const [witnessInput, setWitnessInput] = useState('');
  const [reliability, setReliability] = useState<RumorReliability>('medium');
  const [isHidden, setIsHidden] = useState(false);

  const enabled = campaign.modules.worldRuleToggles.dynamicReputation !== false;
  const antiMeta = campaign.modules.worldRuleToggles.antiMetagame;
  const rumors = campaign.rumors ?? [];
  const locNameById = new Map(campaign.locations.map((l) => [l.id, l.name]));

  const handleAddRumor = () => {
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) return;
    const witnesses = witnessInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const entry: RumorRecord = {
      id: `rum_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      content: cleanContent,
      zoneOrFaction: zoneOrFaction.trim() || 'Общая молва',
      locationId: locationId || campaign.currentLocationId,
      knownLocationIds: [locationId || campaign.currentLocationId],
      witnesses,
      reliability,
      isHidden,
      sourceTurn: campaign.turnCount,
      updatedAt: new Date().toISOString(),
    };
    onUpdateCampaign({ ...campaign, rumors: [entry, ...rumors] });
    setTitle('');
    setContent('');
    setWitnessInput('');
    setIsHidden(false);
    onNotice?.(`Слух «${cleanTitle}» добавлен.`);
  };

  const handleSpread = (rumor: RumorRecord) => {
    const res = spreadRumorToConnectedLocations(campaign, rumor);
    if (res.addedLocationIds.length === 0) {
      onNotice?.(res.reason ?? 'Слух не удалось распространить.');
      return;
    }
    onUpdateCampaign({
      ...campaign,
      rumors: rumors.map((r) => (r.id === rumor.id ? res.updated : r)),
    });
    const names = res.addedLocationIds.map((id) => locNameById.get(id) ?? id).join(', ');
    onNotice?.(`Слух распространился в: ${names}.`);
  };

  const toggleHidden = (rumorId: string) => {
    onUpdateCampaign({
      ...campaign,
      rumors: rumors.map((r) =>
        r.id === rumorId
          ? { ...r, isHidden: !r.isHidden, updatedAt: new Date().toISOString() }
          : r,
      ),
    });
  };

  const deleteRumor = (rumorId: string) => {
    onUpdateCampaign({
      ...campaign,
      rumors: rumors.filter((r) => r.id !== rumorId),
    });
  };

  return (
    <div className="space-y-6">
      {!enabled && (
        <div className="p-4 rounded-xl bg-surface border border-hairline text-xs text-secondary">
          Модуль «Динамическая репутация и слухи» сейчас выключен в настройках мира/кампании. Включите его, чтобы слухи автоматически учитывались Ведущим и распространялись по локациям.
        </div>
      )}

      {/* Reputation by faction/zone */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-primary">Репутация по фракциям и зонам</p>
          <span className="text-[11px] text-muted">
            {antiMeta
              ? 'Анти-метагейминг вкл: слухи идут только по свидетелям и связанным зонам'
              : 'Свободное распространение слухов'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {campaign.factions.map((fac) => (
            <div
              key={fac.id}
              className="p-3.5 rounded-xl bg-surface border border-hairline space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-primary truncate">{fac.name}</span>
                <span
                  className={`font-mono-data shrink-0 ${
                    fac.attitude >= 0 ? 'text-ok' : 'text-danger'
                  }`}
                >
                  {fac.attitude > 0 ? `+${fac.attitude}` : fac.attitude}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                <span>Влияние: {fac.influence}%</span>
                <span className="inline-flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 shrink-0" />
                  {fac.locationId ? locNameById.get(fac.locationId) ?? 'Зона' : 'Весь мир'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rumors feed */}
      <div className="space-y-3">
        <p className="text-sm font-semibold text-primary">Лента слухов ({rumors.length})</p>
        {rumors.length === 0 ? (
          <p className="text-xs text-muted p-4 rounded-xl bg-surface border border-hairline">
            Слухов пока нет. Добавьте первый ниже — или их создаст Ведущий в ходе игры.
          </p>
        ) : (
          <div className="space-y-2.5">
            {rumors.map((rm) => {
              const meta = RUMOR_RELIABILITY_META[rm.reliability];
              const reachedIds = Array.from(
                new Set([
                  ...(rm.locationId ? [rm.locationId] : []),
                  ...(rm.knownLocationIds ?? []),
                ]),
              );
              const reachedNames = reachedIds.map((id) => locNameById.get(id) ?? id).join(', ');
              return (
                <article
                  key={rm.id}
                  className={`p-4 rounded-xl bg-surface border space-y-2 text-xs ${
                    rm.isHidden ? 'border-hairline opacity-80' : 'border-hairline'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-primary text-sm">{rm.title}</h3>
                        <span className={`px-2 py-0.5 rounded border text-[10px] ${meta.toneClass}`}>
                          {meta.label}
                        </span>
                        {rm.isHidden && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-hairline text-[10px] text-muted">
                            <Lock className="w-3 h-3" />
                            Скрыт
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted">
                        Зона/фракция: <span className="text-secondary">{rm.zoneOrFaction}</span>
                        {reachedNames ? ` · Известен в: ${reachedNames}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSpread(rm)}
                        className="p-1.5 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
                        title="Распространить в соседние локации"
                        aria-label="Распространить слух"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleHidden(rm.id)}
                        className="p-1.5 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
                        title={rm.isHidden ? 'Сделать явным' : 'Скрыть слух'}
                        aria-label="Переключить скрытность слуха"
                      >
                        {rm.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRumor(rm.id)}
                        className="p-1.5 rounded-md text-muted hover:text-danger"
                        aria-label="Удалить слух"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-secondary leading-relaxed">{rm.content}</p>
                  <p className="text-[11px] text-muted">
                    Свидетели:{' '}
                    {rm.witnesses && rm.witnesses.length > 0
                      ? rm.witnesses.join(', ')
                      : 'не указаны (не пойдёт дальше при анти-метагейминге)'}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Add rumor form */}
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3 text-xs">
        <p className="text-sm font-semibold text-primary">Добавить слух</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Краткий заголовок слуха…"
            className="px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <input
            type="text"
            value={zoneOrFaction}
            onChange={(e) => setZoneOrFaction(e.target.value)}
            placeholder="Фракция или район…"
            className="px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          >
            {campaign.locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                Источник: {loc.name}
              </option>
            ))}
          </select>
          <select
            value={reliability}
            onChange={(e) => setReliability(e.target.value as RumorReliability)}
            className="px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
          >
            {RELIABILITY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                Достоверность: {RUMOR_RELIABILITY_META[opt].label}
              </option>
            ))}
          </select>
        </div>
        <textarea
          rows={2}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Что именно шепчут люди…"
          className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            value={witnessInput}
            onChange={(e) => setWitnessInput(e.target.value)}
            placeholder="Свидетели через запятую (напр. Томас, трактирщица)"
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
          <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={isHidden}
              onChange={(e) => setIsHidden(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Скрытый слух
          </label>
          <button
            type="button"
            onClick={handleAddRumor}
            disabled={!title.trim() || !content.trim()}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-accent font-medium disabled:opacity-45 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}

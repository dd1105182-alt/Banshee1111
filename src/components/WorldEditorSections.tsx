import { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSearch,
  Lock,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  BindingVowDef,
  Campaign,
  CanonMode,
  CurrencyDef,
  PowerSystemConfig,
  PowerTierDef,
  WorldCultureConfig,
  WorldEconomyConfig,
  WorldExtensionBlock,
  WorldSchema,
} from '../types/index.ts';
import {
  DEFAULT_ART_STYLE,
  DEFAULT_CULTURE,
  DEFAULT_ECONOMY,
  DEFAULT_NEGATIVE_PROMPT,
  DEFAULT_POWER_SYSTEM,
  WORLD_PRESETS,
  buildSmartWorldPromptContext,
} from '../services/worldPresets.ts';
import { buildWorldExportPayload, exportWorldAsJson } from '../services/worlds.ts';
import { JsonExamplesMenu } from './JsonExamplesMenu.tsx';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

interface PowerSystemTabProps {
  world: WorldSchema;
  onChange: (next: PowerSystemConfig) => void;
}

export function PowerSystemTab({ world, onChange }: PowerSystemTabProps) {
  const ps: PowerSystemConfig = world.powerSystem ?? DEFAULT_POWER_SYSTEM;

  const update = (patch: Partial<PowerSystemConfig>) => {
    onChange({ ...ps, ...patch });
  };

  const updateTier = (id: string, patch: Partial<PowerTierDef>) => {
    update({
      tiers: ps.tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div>
          <p className="text-sm font-medium text-primary">Ядро силовой системы</p>
          <p className="text-[11px] text-muted mt-0.5">
            Работает для любого аниме- и фэнтези-сеттинга: проклятая энергия, мана, нэн, дыхание, кибер-импланты, контракты.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-muted">Название ядра силы</span>
            <input
              value={ps.coreName}
              onChange={(e) => update({ coreName: e.target.value })}
              placeholder="Проклятая энергия, мана, нэн…"
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Основной ресурс</span>
            <input
              value={ps.resourceName}
              onChange={(e) => update({ resourceName: e.target.value })}
              placeholder="Резерв маны, выносливость, кровь…"
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-muted">Цена использования</span>
            <textarea
              rows={2}
              value={ps.cost}
              onChange={(e) => update({ cost: e.target.value })}
              placeholder="Истощение, откат, потеря рассудка, кровь…"
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Ограничения и слабые стороны</span>
            <textarea
              rows={2}
              value={ps.restrictions}
              onChange={(e) => update({ restrictions: e.target.value })}
              placeholder="Нужна видимость цели, дистанция, условия…"
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-muted">Способы активации</span>
            <input
              value={ps.activationMethods}
              onChange={(e) => update({ activationMethods: e.target.value })}
              placeholder="Печати руками, инкантация, стойка меча…"
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Редкие исключения</span>
            <input
              value={ps.rareExceptions}
              onChange={(e) => update({ rareExceptions: e.target.value })}
              placeholder="Запретные клятвы, реликвии, небесные ограничения…"
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-muted">Правило влияния разницы уровней на 1d100</span>
          <input
            value={ps.scaleRule}
            onChange={(e) => update({ scaleRule: e.target.value })}
            placeholder="Каждый ранг превосходства даёт +15% к цели проверки d100…"
            className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-primary">Шкала рангов / уровней ({ps.tiers.length})</p>
            <p className="text-[11px] text-muted">
              Модификатор d100 передаётся в промпт и подсказывает Судье перевес в проверках.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              update({
                tiers: [
                  ...ps.tiers,
                  {
                    id: makeId('tier'),
                    name: `Ранг ${ps.tiers.length + 1}`,
                    description: '',
                    d100Modifier: ps.tiers.length * 10,
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Ранг
          </button>
        </div>

        <div className="space-y-2">
          {ps.tiers.map((tier) => (
            <div key={tier.id} className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={tier.name}
                  onChange={(e) => updateTier(tier.id, { name: e.target.value })}
                  placeholder="Название ранга"
                  className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-surface border border-hairline text-primary font-medium"
                />
                <label className="inline-flex items-center gap-1.5 text-muted">
                  d100:
                  <input
                    type="number"
                    min={-50}
                    max={80}
                    value={tier.d100Modifier}
                    onChange={(e) =>
                      updateTier(tier.id, {
                        d100Modifier: Math.max(-50, Math.min(80, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-16 px-2 py-1 rounded bg-surface border border-hairline text-primary font-mono-data"
                  />
                </label>
                {ps.tiers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => update({ tiers: ps.tiers.filter((t) => t.id !== tier.id) })}
                    className="p-1 text-muted hover:text-danger"
                    aria-label="Удалить ранг"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <input
                value={tier.description}
                onChange={(e) => updateTier(tier.id, { description: e.target.value })}
                placeholder="Что способен делать персонаж на этом уровне"
                className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface EconomyVowsTabProps {
  world: WorldSchema;
  onChangeEconomy: (next: WorldEconomyConfig) => void;
  onChangeVows: (next: BindingVowDef[]) => void;
}

export function EconomyVowsTab({ world, onChangeEconomy, onChangeVows }: EconomyVowsTabProps) {
  const economy: WorldEconomyConfig = world.economy ?? DEFAULT_ECONOMY;
  const vows: BindingVowDef[] = world.vows ?? [];

  const updateEconomy = (patch: Partial<WorldEconomyConfig>) => {
    onChangeEconomy({ ...economy, ...patch });
  };

  const updateCurrency = (id: string, patch: Partial<CurrencyDef>) => {
    updateEconomy({
      currencies: economy.currencies.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const updateVow = (id: string, patch: Partial<BindingVowDef>) => {
    onChangeVows(vows.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-primary">
            Валюты мира ({economy.currencies.length})
          </p>
          <button
            type="button"
            onClick={() =>
              updateEconomy({
                currencies: [
                  ...economy.currencies,
                  {
                    id: makeId('cur'),
                    name: 'Новая валюта',
                    unit: 'ед.',
                    description: '',
                    isRare: false,
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Валюта
          </button>
        </div>

        <div className="space-y-2">
          {economy.currencies.map((cur) => (
            <div key={cur.id} className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={cur.name}
                  onChange={(e) => updateCurrency(cur.id, { name: e.target.value })}
                  placeholder="Название (иены, серебро, ядра…)"
                  className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-surface border border-hairline text-primary font-medium"
                />
                <input
                  value={cur.unit}
                  onChange={(e) => updateCurrency(cur.id, { unit: e.target.value })}
                  placeholder="Ед."
                  className="w-20 px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                />
                <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(cur.isRare)}
                    onChange={(e) => updateCurrency(cur.id, { isRare: e.target.checked })}
                  />
                  Редкая
                </label>
                {economy.currencies.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateEconomy({ currencies: economy.currencies.filter((c) => c.id !== cur.id) })
                    }
                    className="p-1 text-muted hover:text-danger"
                    aria-label="Удалить валюту"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <input
                value={cur.description}
                onChange={(e) => updateCurrency(cur.id, { description: e.target.value })}
                placeholder="Где ходит и как добывается"
                className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-hairline">
          <label className="space-y-1">
            <span className="text-muted">Правила долгов и кредитов</span>
            <textarea
              rows={2}
              value={economy.debtRule}
              onChange={(e) => updateEconomy({ debtRule: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Торговые заметки и цены</span>
            <textarea
              rows={2}
              value={economy.tradeNotes}
              onChange={(e) => updateEconomy({ tradeNotes: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-primary">
              Связывающие клятвы и контракты ({vows.length})
            </p>
            <p className="text-[11px] text-muted">
              Активные клятвы всегда включаются в промпт хода и учитываются при нарушениях.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeVows([
                ...vows,
                {
                  id: makeId('vow'),
                  title: 'Новая клятва',
                  rule: '',
                  penalty: '',
                  severity: 'major',
                  active: true,
                },
              ])
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Клятва
          </button>
        </div>

        {vows.length === 0 ? (
          <p className="text-muted">Клятв пока нет — добавьте ограничение, контракт или обет мира.</p>
        ) : (
          <div className="space-y-2">
            {vows.map((vow) => (
              <div key={vow.id} className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vow.active !== false}
                      onChange={(e) => updateVow(vow.id, { active: e.target.checked })}
                    />
                    Активна
                  </label>
                  <input
                    value={vow.title}
                    onChange={(e) => updateVow(vow.id, { title: e.target.value })}
                    placeholder="Название клятвы"
                    className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-surface border border-hairline text-primary font-medium"
                  />
                  <select
                    value={vow.severity}
                    onChange={(e) =>
                      updateVow(vow.id, { severity: e.target.value as BindingVowDef['severity'] })
                    }
                    className="px-2 py-1 rounded bg-surface border border-hairline text-primary"
                  >
                    <option value="minor">Лёгкая</option>
                    <option value="major">Тяжёлая</option>
                    <option value="fatal">Смертельная</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onChangeVows(vows.filter((x) => x.id !== vow.id))}
                    className="p-1 text-muted hover:text-danger"
                    aria-label="Удалить клятву"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  value={vow.rule}
                  onChange={(e) => updateVow(vow.id, { rule: e.target.value })}
                  placeholder="Условие / правило клятвы"
                  className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                />
                <input
                  value={vow.penalty}
                  onChange={(e) => updateVow(vow.id, { penalty: e.target.value })}
                  placeholder="Штраф при нарушении (урон, потеря силы, проклятие, охота гильдии…)"
                  className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface CanonCultureTabProps {
  world: WorldSchema;
  onChangeCanon: (canonMode: CanonMode, canonNotes: string) => void;
  onChangeCulture: (next: WorldCultureConfig) => void;
  onChangeExtensions: (next: WorldExtensionBlock[]) => void;
}

export function CanonCultureTab({
  world,
  onChangeCanon,
  onChangeCulture,
  onChangeExtensions,
}: CanonCultureTabProps) {
  const canonMode: CanonMode = world.canonMode ?? 'free_remix';
  const canonNotes = world.canonNotes ?? '';
  const culture: WorldCultureConfig = world.culture ?? DEFAULT_CULTURE;
  const extensions: WorldExtensionBlock[] = world.worldExtensions ?? [];

  const updateCulture = (patch: Partial<WorldCultureConfig>) => {
    onChangeCulture({ ...culture, ...patch });
  };

  const updateExt = (id: string, patch: Partial<WorldExtensionBlock>) => {
    onChangeExtensions(extensions.map((ext) => (ext.id === id ? { ...ext, ...patch } : ext)));
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <p className="text-sm font-medium text-primary">Канон и линия событий</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'parallel_canon', label: 'Параллельный канон (можно сдвигать события)' },
              { id: 'free_remix', label: 'Свободный ремикс (авторская история)' },
            ] as { id: CanonMode; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeCanon(opt.id, canonNotes)}
              className={`px-3 py-1.5 rounded-lg border transition-colors ${
                canonMode === opt.id
                  ? 'border-[var(--accent)] bg-accent-soft text-accent font-medium'
                  : 'border-hairline bg-elevated text-secondary hover:text-primary'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <textarea
          rows={2}
          value={canonNotes}
          onChange={(e) => onChangeCanon(canonMode, e.target.value)}
          placeholder="Опорные события, развилки, важные даты или что уже изменилось относительно оригинала…"
          className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
        />
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <p className="text-sm font-medium text-primary">Культура, титулы и быт</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-muted">Титулы и обращения</span>
            <input
              value={culture.titles}
              onChange={(e) => updateCulture({ titles: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Табу и запреты</span>
            <input
              value={culture.taboos}
              onChange={(e) => updateCulture({ taboos: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Отношение к расам / мутациям / чужакам</span>
            <textarea
              rows={2}
              value={culture.outsiderAndMutationStance}
              onChange={(e) => updateCulture({ outsiderAndMutationStance: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Повседневный быт</span>
            <textarea
              rows={2}
              value={culture.dailyLifeNotes}
              onChange={(e) => updateCulture({ dailyLifeNotes: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
            />
          </label>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-primary">
              Расширения мира (worldExtensions, {extensions.length})
            </p>
            <p className="text-[11px] text-muted">
              Умное разделение лора: блок подмешивается в промпт хода только по ключевым словам. Поля <code>isSecret</code> скрываются в предпросмотре и артах.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeExtensions([
                ...extensions,
                {
                  id: makeId('ext'),
                  key: `ext_${extensions.length + 1}`,
                  title: 'Новый блок лора',
                  category: 'Лор',
                  isSecret: false,
                  content: '',
                  keywords: [],
                },
              ])
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Блок
          </button>
        </div>

        {extensions.length === 0 ? (
          <p className="text-muted">Пока нет дополнительных блоков — добавьте термины, домены, школы или тайны сеттинга.</p>
        ) : (
          <div className="space-y-2.5">
            {extensions.map((ext) => (
              <div key={ext.id} className="p-3 rounded-lg bg-elevated border border-hairline space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={ext.title}
                    onChange={(e) => updateExt(ext.id, { title: e.target.value })}
                    placeholder="Заголовок"
                    className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-surface border border-hairline text-primary font-medium"
                  />
                  <input
                    value={ext.key}
                    onChange={(e) => updateExt(ext.id, { key: e.target.value })}
                    placeholder="ключ"
                    className="w-28 px-2.5 py-1 rounded bg-surface border border-hairline text-primary font-mono-data"
                  />
                  <input
                    value={ext.category}
                    onChange={(e) => updateExt(ext.id, { category: e.target.value })}
                    placeholder="Категория"
                    className="w-28 px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                  />
                  <label className="inline-flex items-center gap-1 text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ext.isSecret}
                      onChange={(e) => updateExt(ext.id, { isSecret: e.target.checked })}
                    />
                    <Lock className="w-3 h-3" /> Секрет
                  </label>
                  <button
                    type="button"
                    onClick={() => onChangeExtensions(extensions.filter((x) => x.id !== ext.id))}
                    className="p-1 text-muted hover:text-danger"
                    aria-label="Удалить блок"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  value={(ext.keywords ?? []).join(', ')}
                  onChange={(e) =>
                    updateExt(ext.id, {
                      keywords: e.target.value
                        .split(',')
                        .map((k) => k.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="Ключевые слова-триггеры через запятую (например: домен, печать, гильдия)"
                  className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                />
                <textarea
                  rows={2}
                  value={ext.content}
                  onChange={(e) => updateExt(ext.id, { content: e.target.value })}
                  placeholder="Содержимое блока"
                  className="w-full px-2.5 py-1 rounded bg-surface border border-hairline text-primary"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface StyleJsonTabProps {
  world: WorldSchema;
  onChangeStyle: (artStyle: string, negativePrompt: string) => void;
  onApplyPreset: (presetWorld: WorldSchema) => void;
  onNotice?: (msg: string) => void;
}

export function StyleJsonTab({ world, onChangeStyle, onApplyPreset, onNotice }: StyleJsonTabProps) {
  const [dryRunInput, setDryRunInput] = useState('');
  const [hideSecretInDryRun, setHideSecretInDryRun] = useState(true);
  const [showJson, setShowJson] = useState(false);

  const artStyle = world.artStyle ?? DEFAULT_ART_STYLE;
  const negativePrompt = world.negativePrompt ?? DEFAULT_NEGATIVE_PROMPT;

  const syntheticCampaign = useMemo<Campaign>(
    () => ({
      id: 'preview',
      worldId: world.id,
      title: world.title,
      subtitle: world.subtitle,
      backdropUrl: world.backdropUrl,
      createdAt: '',
      updatedAt: '',
      currentSession: 1,
      currentLocationId: world.startingLocations?.[0]?.id ?? '',
      calendar: {
        year: world.startingYear ?? 1,
        monthIndex: 0,
        day: world.startingDay ?? 1,
        hour: world.startingHour ?? 12,
        weather: world.startingWeather ?? 'Ясно',
        seasonNote: '',
      },
      sceneAtmosphere: world.startingLocations?.[0]?.atmosphere ?? '',
      turnCount: 1,
      sessions: [],
      characters: [],
      quests: [],
      turns: [],
      memories: [],
      factions: world.startingFactions ?? [],
      lore: [],
      locations: world.startingLocations ?? [],
      offscreenEvents: [],
      gallery: [],
      gmChat: [],
      saves: [],
      playTimeMinutes: 0,
      deathCount: 0,
      modules: {
        difficulty: 'medium',
        ironMan: false,
        ironManLockedOut: false,
        lifestyleEnabled: false,
        familyTreeEnabled: false,
        relayEnabled: true,
        mercyEnabled: true,
        mercyChance: 40,
        mercyUsedCount: 0,
        compressionLevel: 'gentle',
        worldRuleToggles: {
          antiMetagame: true,
          gachaSystem: false,
          hardcoreWounds: false,
          slowTravel: false,
          scarceResources: false,
          dynamicFactions: true,
          dynamicReputation: true,
        },
        customPromptNote: '',
      },
    }),
    [world],
  );

  const dryRunResult = useMemo(
    () =>
      buildSmartWorldPromptContext(world, syntheticCampaign, dryRunInput, {
        hideSecret: hideSecretInDryRun,
      }),
    [world, syntheticCampaign, dryRunInput, hideSecretInDryRun],
  );

  const exportPayload = useMemo(() => buildWorldExportPayload(world), [world]);
  const blueprint = exportPayload.characterBlueprint;

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(exportPayload, null, 2));
      onNotice?.('JSON мира (включая characterBlueprint) скопирован в буфер обмена.');
    } catch {
      onNotice?.('Не удалось скопировать JSON.');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div>
          <p className="text-sm font-medium text-primary">Единый визуальный стиль для генерации артов</p>
          <p className="text-[11px] text-muted mt-0.5">
            Автоматически подставляется во все генерации изображений внутри чата этого мира.
          </p>
        </div>
        <label className="block space-y-1">
          <span className="text-muted">Стиль мира (artStyle)</span>
          <textarea
            rows={2}
            value={artStyle}
            onChange={(e) => onChangeStyle(e.target.value, negativePrompt)}
            placeholder="anime dark fantasy illustration, cinematic lighting…"
            className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-muted">Negative prompt (что исключить)</span>
          <input
            value={negativePrompt}
            onChange={(e) => onChangeStyle(artStyle, e.target.value)}
            placeholder="lowres, blurry, extra fingers, watermark…"
            className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
          />
        </label>
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <FileSearch className="w-4 h-4 text-accent" />
            <p className="text-sm font-medium text-primary">Сухой прогон промпта</p>
          </div>
          <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={hideSecretInDryRun}
              onChange={(e) => setHideSecretInDryRun(e.target.checked)}
            />
            Скрыть isSecret
          </label>
        </div>
        <input
          value={dryRunInput}
          onChange={(e) => setDryRunInput(e.target.value)}
          placeholder="Введите пример действия игрока (например: «Использую печать домена»)"
          className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-hairline text-primary"
        />
        <div className="flex flex-wrap gap-3 text-[11px] text-secondary">
          <span>
            Токенов (прим.): <strong className="font-mono-data text-primary">{dryRunResult.estimatedTokens}</strong>
          </span>
          <span>
            Расширений по триггеру: <strong className="text-primary">{dryRunResult.matchedExtensions.length}</strong>
          </span>
          <span>
            Скрыто секретов: <strong className="text-primary">{dryRunResult.hiddenFilteredCount}</strong>
          </span>
        </div>
        <pre className="p-3 rounded-lg bg-elevated border border-hairline text-[11px] text-secondary whitespace-pre-wrap max-h-48 overflow-y-auto font-mono-data">
          {dryRunResult.promptBlock || 'Пока пусто — заполните локации, силовую систему или клятвы.'}
        </pre>
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <p className="text-sm font-medium text-primary">Готовые аниме-пресеты мира</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {WORLD_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset.build())}
              className="text-left p-3 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover space-y-1 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                <Sparkles className="w-3.5 h-3.5 text-accent" />
                {preset.label}
              </span>
              <span className="block text-[11px] text-muted leading-snug">{preset.description}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 rounded-xl bg-surface border border-hairline space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-primary">JSON конфигурации мира</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-secondary hover:text-primary"
            >
              {showJson ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showJson ? 'Скрыть' : 'Показать'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-secondary hover:text-primary"
            >
              <Copy className="w-3.5 h-3.5" /> Копировать
            </button>
            <button
              type="button"
              onClick={() => exportWorldAsJson(world)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent"
            >
              <Download className="w-3.5 h-3.5" /> Скачать JSON
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-elevated border border-hairline">
          <span className="text-[11px] text-secondary">
            Полные примеры (без скрытых полей) для внешних ИИ и импортёров:
          </span>
          <JsonExamplesMenu world={world} defaultPreviewKind="world" onNotice={onNotice} compact />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-elevated border border-hairline text-[11px]">
          <div>
            <span className="text-muted block">Схема (stat / тиры)</span>
            <strong className="font-mono-data text-primary">
              {blueprint.creationSchema.stats.length} / {blueprint.creationSchema.statTiers.length}
            </strong>
          </div>
          <div>
            <span className="text-muted block">Каталог способностей</span>
            <strong className="font-mono-data text-primary">
              {blueprint.abilityCatalog.length}
            </strong>
          </div>
          <div>
            <span className="text-muted block">Видимые / секретные поля</span>
            <strong className="font-mono-data text-primary">
              {blueprint.fieldVisibility?.visibleFields.length ?? 0} /{' '}
              {blueprint.fieldVisibility?.secretFields.length ?? 0}
            </strong>
          </div>
          <div>
            <span className="text-muted block">Стартовый лист</span>
            <strong className="text-primary">
              {blueprint.starterSheet ? 'Задан' : 'По умолчанию'}
            </strong>
          </div>
        </div>
        <p className="text-[11px] text-muted">
          При экспорте блок <span className="font-mono-data text-secondary">characterBlueprint</span> синхронизируется
          и в корне JSON, и внутри <span className="font-mono-data text-secondary">world.characterBlueprint</span>.
        </p>
        {showJson && (
          <pre className="p-3 rounded-lg bg-elevated border border-hairline text-[11px] text-secondary overflow-auto max-h-64 font-mono-data">
            {JSON.stringify(exportPayload, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}

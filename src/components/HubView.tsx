import { useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  Download,
  Edit3,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ApiSettings, Campaign, WorldSchema } from '../types/index.ts';
import {
  createDefaultWorldTemplate,
  duplicateWorld,
  exportWorldAsJson,
} from '../services/worlds.ts';
import { downloadCharacterTemplateJson } from '../services/characterJsonImport.ts';
import { SafeBackdrop } from './shared/AvatarFallback.tsx';
import { WorldEditorModal } from './WorldEditorModal.tsx';
import { CacheCleanupButton } from './CacheCleanupButton.tsx';

interface HubViewProps {
  worlds: WorldSchema[];
  campaigns: Campaign[];
  activeCampaignId: string | null;
  apiSettings?: ApiSettings;
  unusedWorldsCount?: number;
  onOpenCampaign: (id: string) => void;
  onStartBuilder: (world: WorldSchema) => void;
  onDeleteCampaign: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => void;
  onClearOldWorldCache?: () => Promise<void> | void;
  onSaveWorld: (world: WorldSchema) => void;
  onDeleteWorld: (worldId: string) => void;
  onImportWorldJson: (raw: string) => void;
  onNotice?: (msg: string) => void;
}

export function HubView({
  worlds,
  campaigns,
  activeCampaignId,
  apiSettings,
  unusedWorldsCount = 0,
  onOpenCampaign,
  onStartBuilder,
  onDeleteCampaign,
  onExportJson,
  onImportJson,
  onClearOldWorldCache,
  onSaveWorld,
  onDeleteWorld,
  onImportWorldJson,
  onNotice,
}: HubViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const worldFileRef = useRef<HTMLInputElement | null>(null);
  const [editorState, setEditorState] = useState<{
    world: WorldSchema;
    isNew: boolean;
  } | null>(null);

  const activeCampaign =
    campaigns.find((c) => c.id === activeCampaignId) ?? campaigns[0] ?? null;

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onImportJson(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleWorldFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onImportWorldJson(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleDuplicateWorld = (world: WorldSchema) => {
    const copy = duplicateWorld(world);
    onSaveWorld(copy);
    onNotice?.(`Создана копия мира «${copy.title}».`);
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-14">
      {/* Featured Active Campaign Split Hero */}
      {activeCampaign && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch border-b border-hairline pb-12">
          <div className="lg:col-span-5 flex flex-col justify-between py-2">
            <div className="space-y-4">
              <p className="text-xs text-secondary">
                Активная сессия {activeCampaign.currentSession}
                <span className="mx-2" aria-hidden="true">·</span>
                Ход {activeCampaign.turnCount}
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-semibold text-primary leading-[1.08] tracking-tight text-balance">
                {activeCampaign.title}
              </h1>
              <p className="text-sm sm:text-base text-secondary leading-relaxed max-w-md">
                {activeCampaign.subtitle}
              </p>
              <p className="text-xs text-muted leading-relaxed max-w-md">
                {activeCampaign.sceneAtmosphere}
              </p>
            </div>

            <div className="pt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenCampaign(activeCampaign.id)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-accent transition-colors whitespace-nowrap shrink-0"
              >
                Продолжить игру
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const world = worlds.find((w) => w.id === activeCampaign.worldId) ?? worlds[0];
                  if (world) onStartBuilder(world);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Новый герой
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 relative min-h-[280px] lg:min-h-[360px] rounded-2xl overflow-hidden border border-hairline">
            <SafeBackdrop
              src={activeCampaign.backdropUrl}
              alt={activeCampaign.title}
              className="w-full h-full lg:h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-[#f4efe6]">
              <p className="text-xs opacity-80">
                {activeCampaign.calendar.weather}
              </p>
              <p className="mt-1 text-sm font-medium">
                {activeCampaign.locations.find((l) => l.id === activeCampaign.currentLocationId)?.name ?? 'Сцена'}
                <span className="mx-2 opacity-60" aria-hidden="true">·</span>
                День {activeCampaign.calendar.day}, {String(activeCampaign.calendar.hour).padStart(2, '0')}:00
              </p>
            </div>
          </div>
        </section>
      )}

      {/* World Catalog */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl font-semibold text-primary">Каталог миров</h2>
            <p className="mt-1 text-sm text-secondary">
              Каждый мир задаётся JSON-схемой: локации, фракции, календарь, переключатели, умения и правила агентов.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setEditorState({ world: createDefaultWorldTemplate(), isNew: true })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-accent transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Создать мир
            </button>
            <button
              type="button"
              onClick={() => worldFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Импорт мира JSON
            </button>
            <input
              ref={worldFileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={handleWorldFile}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {worlds.map((world) => (
            <article
              key={world.id}
              className="flex flex-col bg-surface border border-hairline rounded-2xl overflow-hidden"
            >
              <div className="aspect-[16/10] w-full overflow-hidden border-b border-hairline">
                <SafeBackdrop
                  src={world.backdropUrl}
                  alt={world.title}
                  className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                />
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-muted">
                    {world.genre}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    {world.stats.length} характеристик
                    {world.isCustom && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="text-accent">Авторский</span>
                      </>
                    )}
                  </p>
                  <h3 className="mt-1.5 font-display text-2xl font-semibold text-primary">
                    {world.title}
                  </h3>
                  <p className="mt-2 text-xs text-secondary leading-relaxed line-clamp-3">
                    {world.description}
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => onStartBuilder(world)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary transition-colors"
                  >
                    Создать лист персонажа
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadCharacterTemplateJson(world);
                      onNotice?.(`Скачан пример персонажа (JSON) для мира «${world.title}».`);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Скачать пример персонажа (JSON)
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditorState({ world, isNew: false })}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary transition-colors whitespace-nowrap"
                    >
                      <Edit3 className="w-3 h-3" />
                      Редактировать
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateWorld(world)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary transition-colors whitespace-nowrap"
                    >
                      <Copy className="w-3 h-3" />
                      Дублировать
                    </button>
                    <button
                      type="button"
                      onClick={() => exportWorldAsJson(world)}
                      title="Экспорт мира в JSON"
                      aria-label={`Экспортировать мир ${world.title} в JSON`}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      JSON
                    </button>
                    {world.isCustom && worlds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteWorld(world.id)}
                        title="Удалить авторский мир"
                        aria-label={`Удалить мир ${world.title}`}
                        className="p-1.5 rounded-lg border border-hairline text-muted hover:text-danger hover:bg-danger-soft transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Active Sessions & Backups */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-2">
        <div className="lg:col-span-8 space-y-4">
          <h2 className="font-display text-2xl font-semibold text-primary">Активные кампании</h2>
          <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-hairline">
            {campaigns.length === 0 ? (
              <p className="py-8 text-sm text-secondary">
                Пока нет созданных кампаний. Выберите мир выше и соберите первого героя.
              </p>
            ) : (
              campaigns.map((camp) => (
                <div
                  key={camp.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenCampaign(camp.id)}
                      className="text-base font-medium text-primary hover:text-accent transition-colors text-left truncate block"
                    >
                      {camp.title}
                    </button>
                    <p className="mt-1 text-xs text-muted font-mono-data">
                      Ходов: {camp.turnCount}
                      <span className="mx-2 font-sans" aria-hidden="true">·</span>
                      Сессия {camp.currentSession}
                      <span className="mx-2 font-sans" aria-hidden="true">·</span>
                      Персонажей: {camp.characters.length}
                      <span className="mx-2 font-sans" aria-hidden="true">·</span>
                      Память: {camp.memories.length}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenCampaign(camp.id)}
                      className="px-4 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors whitespace-nowrap shrink-0"
                    >
                      Открыть стол
                    </button>
                    {campaigns.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteCampaign(camp.id)}
                        className="p-2 rounded-lg text-muted hover:text-danger hover:bg-danger-soft transition-colors"
                        aria-label={`Удалить кампанию ${camp.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <h2 className="font-display text-2xl font-semibold text-primary">Резервные копии</h2>
          <div className="p-5 rounded-2xl bg-surface border border-hairline space-y-4">
            <p className="text-xs text-secondary leading-relaxed">
              Весь прогресс, миры, листы героев и летописи автосохраняются в IndexedDB браузера (изображения и аватары вынесены в отдельное хранилище). Регулярно сохраняйте копию в JSON.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onExportJson}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-accent transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Экспорт JSON
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                Импорт JSON
              </button>
              {onClearOldWorldCache && (
                <CacheCleanupButton
                  fullWidth
                  unusedWorldsCount={unusedWorldsCount}
                  onExportJson={onExportJson}
                  onConfirmClear={onClearOldWorldCache}
                />
              )}
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleFile}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Non-active placeholder for social features (no backend) */}
      <section className="p-5 rounded-2xl bg-surface/60 border border-dashed border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-4 opacity-70">
        <div>
          <p className="text-xs font-medium text-muted">Сообщество · скоро (без сервера)</p>
          <p className="text-xs text-secondary mt-1">
            Подарки подписок, подписки на авторов и уведомления о комментариях появятся после подключения внешнего сервиса.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            disabled
            className="px-3 py-1.5 text-[11px] rounded-lg border border-hairline bg-elevated text-muted cursor-not-allowed"
          >
            Подписки
          </button>
          <button
            type="button"
            disabled
            className="px-3 py-1.5 text-[11px] rounded-lg border border-hairline bg-elevated text-muted cursor-not-allowed"
          >
            Подарки
          </button>
          <button
            type="button"
            disabled
            className="px-3 py-1.5 text-[11px] rounded-lg border border-hairline bg-elevated text-muted cursor-not-allowed"
          >
            Уведомления
          </button>
        </div>
      </section>

      {editorState && (
        <WorldEditorModal
          initialWorld={editorState.world}
          isNew={editorState.isNew}
          apiSettings={apiSettings}
          onSave={(saved) => {
            onSaveWorld(saved);
            setEditorState(null);
          }}
          onClose={() => setEditorState(null)}
          onNotice={onNotice}
        />
      )}
    </div>
  );
}

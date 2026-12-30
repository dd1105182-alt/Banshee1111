import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Globe,
  Map,
  MessageSquare,
  ScrollText,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type {
  AppRoute,
  AppState,
  Campaign,
  CampaignSubTab,
  CharacterProfile,
  ChronicleTab,
  WorldSchema,
} from './types/index.ts';
import { INITIAL_STATE } from './data/seedState.ts';
import {
  clearAllLocalData,
  exportCampaignAsJson,
  exportStateAsJson,
  parseImportedCampaignJson,
  parseImportedJsonFile,
} from './services/storage.ts';
import {
  clearAllPersistedData,
  clearOldWorldCache,
  countUnusedCustomWorlds,
  formatByteSize,
  loadAppStateAsync,
  saveAppStateAsync,
  type SaveStatusSnapshot,
} from './services/statePersistence.ts';
import { SaveStatusBadge } from './components/SaveStatusBadge.tsx';
import { createCampaignFromBuilder, type BuilderDraft } from './services/pipeline.ts';
import { parseImportedWorldJson } from './services/worlds.ts';
import { HubView } from './components/HubView.tsx';
import { ApiSettingsView } from './components/ApiSettingsView.tsx';
import { CharacterBuilderView } from './components/CharacterBuilderView.tsx';
import { GameTableView } from './components/GameTableView.tsx';
import { GmChatView } from './components/GmChatView.tsx';
import {
  CharactersTab,
  ChronicleTabView,
  GameSettingsTab,
  MapTab,
  OverviewTab,
  WorldTab,
} from './components/CampaignSubViews.tsx';

export default function App() {
  const [state, setState] = useState<AppState>(INITIAL_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatusSnapshot>({
    status: 'loading',
    backend: 'indexeddb',
  });
  const [route, setRoute] = useState<AppRoute>('hub');
  const [subTab, setSubTab] = useState<CampaignSubTab>('play');
  const [builderWorld, setBuilderWorld] = useState<WorldSchema | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [focusCharId, setFocusCharId] = useState<string | null>(null);
  const [focusFactionId, setFocusFactionId] = useState<string | null>(null);
  const [chronicleInitialSub, setChronicleInitialSub] = useState<ChronicleTab | null>(null);

  const latestStateRef = useRef<AppState>(state);
  latestStateRef.current = state;
  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);

  const runPersist = useCallback(async (snapshot: AppState) => {
    const seq = ++saveSeqRef.current;
    setSaveStatus((prev) => ({ ...prev, status: 'saving' }));
    const res = await saveAppStateAsync(snapshot);
    if (seq !== saveSeqRef.current) return res;
    setSaveStatus(res);
    if (res.status === 'memory_fallback' && res.error) {
      setNotice(res.error);
    }
    return res;
  }, []);

  // Hydrate full state from IndexedDB on mount (auto-migrating legacy localStorage if present)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded = await loadAppStateAsync();
      if (cancelled) return;
      hydratedRef.current = true;
      latestStateRef.current = loaded.state;
      setState(loaded.state);
      setHydrated(true);
      setSaveStatus({
        status: loaded.backend === 'memory' ? 'memory_fallback' : 'saved',
        backend: loaded.backend,
        lastSavedAt: loaded.lastSavedAt ?? new Date().toISOString(),
        byteSize: loaded.byteSize,
        error: loaded.warning,
      });
      if (loaded.migratedFromLocalStorage) {
        setNotice(
          `Сохранение перенесено в IndexedDB${loaded.rehydratedImages > 0 ? ` (изображений вынесено: ${loaded.rehydratedImages})` : ''}.`,
        );
      } else if (loaded.warning) {
        setNotice(loaded.warning);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce IndexedDB autosave after every turn/edit (only after initial hydration completes)
  useEffect(() => {
    if (!hydrated || !hydratedRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void runPersist(latestStateRef.current);
    }, 220);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [state, hydrated, runPersist]);

  // Flush pending autosave immediately on tab hide, pagehide, or reload
  useEffect(() => {
    const flushNow = () => {
      if (!hydratedRef.current) return;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      void saveAppStateAsync(latestStateRef.current).then((res) => {
        setSaveStatus(res);
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
    };
  }, []);

  // Apply reading theme attribute on root element
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.readingSettings.theme);
    if (state.readingSettings.theme === 'noir' || state.readingSettings.theme === 'nordic') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [state.readingSettings.theme]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const activeCampaign =
    state.campaigns.find((c) => c.id === state.activeCampaignId) ?? state.campaigns[0] ?? null;

  const activeWorld = activeCampaign
    ? state.worlds.find((w) => w.id === activeCampaign.worldId)
    : state.worlds[0];

  const updateCampaign = useCallback((next: Campaign) => {
    setState((prev) => ({
      ...prev,
      campaigns: prev.campaigns.map((c) => (c.id === next.id ? next : c)),
    }));
  }, []);

  const updateCharacterById = useCallback(
    (campaignId: string, charId: string, updater: (prev: CharacterProfile) => CharacterProfile) => {
      setState((prev) => ({
        ...prev,
        campaigns: prev.campaigns.map((c) =>
          c.id === campaignId
            ? {
                ...c,
                characters: c.characters.map((ch) => (ch.id === charId ? updater(ch) : ch)),
              }
            : c,
        ),
      }));
    },
    [],
  );

  const consumeFocusChar = useCallback(() => {
    setFocusCharId(null);
  }, []);

  const handleOpenCampaign = (id: string) => {
    setFocusCharId(null);
    setState((prev) => ({ ...prev, activeCampaignId: id }));
    setSubTab('play');
    setRoute('table');
  };

  const handleStartBuilder = (world: WorldSchema) => {
    setBuilderWorld(world);
    setRoute('builder');
  };

  const handleCompleteBuilder = (draft: BuilderDraft) => {
    if (!builderWorld) return;
    const created = createCampaignFromBuilder(builderWorld, draft);
    setFocusCharId(null);
    setState((prev) => ({
      ...prev,
      campaigns: [created, ...prev.campaigns],
      activeCampaignId: created.id,
    }));
    setBuilderWorld(null);
    setSubTab('play');
    setRoute('table');
    setNotice(`Кампания «${created.title}» создана.`);
  };

  const handleDeleteCampaign = (id: string) => {
    setFocusCharId(null);
    setState((prev) => {
      const remaining = prev.campaigns.filter((c) => c.id !== id);
      return {
        ...prev,
        campaigns: remaining,
        activeCampaignId: prev.activeCampaignId === id ? remaining[0]?.id ?? null : prev.activeCampaignId,
      };
    });
    setNotice('Кампания удалена.');
  };

  const handleImportJson = (raw: string) => {
    const parsed = parseImportedJsonFile(raw);
    if (parsed.error || !parsed.state) {
      setNotice(parsed.error ?? 'Ошибка импорта JSON.');
      return;
    }
    setState(parsed.state);
    setNotice(
      parsed.migrated
        ? 'Резервная копия восстановлена и автоматически обновлена до текущей схемы.'
        : 'Резервная копия успешно восстановлена.',
    );
  };

  const handleImportCampaignJson = (raw: string) => {
    const parsed = parseImportedCampaignJson(raw);
    if (parsed.error || !parsed.campaign) {
      setNotice(parsed.error ?? 'Ошибка импорта кампании.');
      return;
    }
    const imported = parsed.campaign;
    setState((prev) => {
      const exists = prev.campaigns.some((c) => c.id === imported.id);
      const nextCampaign = exists ? { ...imported, id: `cmp_${Date.now()}` } : imported;
      return {
        ...prev,
        campaigns: [nextCampaign, ...prev.campaigns],
        activeCampaignId: nextCampaign.id,
      };
    });
    setNotice(
      parsed.migrated
        ? `Кампания «${imported.title}» импортирована и мигрирована на текущую схему.`
        : `Кампания «${imported.title}» импортирована.`,
    );
  };

  const handleSaveWorld = (world: WorldSchema) => {
    const stamped: WorldSchema = {
      ...world,
      updatedAt: new Date().toISOString(),
    };
    setState((prev) => {
      const exists = prev.worlds.some((w) => w.id === stamped.id);
      return {
        ...prev,
        worlds: exists
          ? prev.worlds.map((w) => (w.id === stamped.id ? stamped : w))
          : [stamped, ...prev.worlds],
      };
    });
    setNotice(`Мир «${stamped.title}» сохранён.`);
  };

  const handleDeleteWorld = (worldId: string) => {
    setState((prev) => {
      if (prev.worlds.length <= 1) return prev;
      return {
        ...prev,
        worlds: prev.worlds.filter((w) => w.id !== worldId),
      };
    });
    setNotice('Мир удалён.');
  };

  const handleImportWorldJson = (raw: string) => {
    const parsed = parseImportedWorldJson(raw);
    if (parsed.error || !parsed.world) {
      setNotice(parsed.error ?? 'Ошибка импорта мира JSON.');
      return;
    }
    const imported = parsed.world;
    setState((prev) => {
      const exists = prev.worlds.some((w) => w.id === imported.id);
      const nextWorld: WorldSchema = exists
        ? {
            ...imported,
            id: `world_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            isCustom: true,
          }
        : { ...imported, isCustom: true };
      return {
        ...prev,
        worlds: [nextWorld, ...prev.worlds],
      };
    });
    const migrationNote =
      parsed.migrationLog && parsed.migrationLog.length > 0
        ? ` (${parsed.migrationLog[0]})`
        : '';
    setNotice(
      parsed.migrated
        ? `Мир «${imported.title}» импортирован и автоматически обновлён до текущей схемы${migrationNote}`
        : `Мир «${imported.title}» импортирован.`,
    );
  };

  const handleClearOldWorldCache = useCallback(async () => {
    const result = await clearOldWorldCache(latestStateRef.current);
    latestStateRef.current = result.updatedState;
    setState(result.updatedState);
    const saved = await runPersist(result.updatedState);
    const parts: string[] = [];
    if (result.removedWorlds > 0) parts.push(`удалено миров: ${result.removedWorlds}`);
    if (result.removedImages > 0) parts.push(`очищено изображений: ${result.removedImages}`);
    if (result.removedLegacyStorage) parts.push('очищен старый кэш localStorage');
    const sizeInfo = saved.byteSize ? ` · размер стейта: ${formatByteSize(saved.byteSize)}` : '';
    setNotice(
      parts.length > 0
        ? `Кэш очищен (${parts.join(', ')})${sizeInfo}.`
        : `Неиспользуемых данных не найдено${sizeInfo}.`,
    );
  }, [runPersist]);

  const handleResetAll = () => {
    clearAllLocalData();
    void clearAllPersistedData();
    setState(INITIAL_STATE);
    setRoute('hub');
    setSubTab('play');
    setNotice('Данные сброшены к начальному состоянию.');
  };

  const isInCampaignView = route === 'table' && activeCampaign !== null;

  return (
    <div className="h-screen flex flex-col bg-canvas text-primary overflow-hidden">
      {/* Clean 3-zone Top Bar Contract */}
      <header className="h-14 px-4 sm:px-6 border-b border-hairline bg-canvas/95 backdrop-blur-sm flex items-center justify-between gap-8 shrink-0 z-20">
        <button
          type="button"
          onClick={() => setRoute('hub')}
          className="font-display text-2xl font-semibold tracking-tight text-primary whitespace-nowrap shrink-0"
        >
          Баньши
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm text-secondary">
          <button
            type="button"
            onClick={() => setRoute('hub')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-primary ${
              route === 'hub' ? 'text-primary font-medium' : ''
            }`}
          >
            Главная
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeCampaign) {
                setSubTab('play');
                setRoute('table');
              } else if (state.worlds[0]) {
                handleStartBuilder(state.worlds[0]);
              }
            }}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-primary ${
              route === 'table' ? 'text-primary font-medium' : ''
            }`}
          >
            Игровой стол
          </button>
          <button
            type="button"
            onClick={() => setRoute('gm-chat')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-primary ${
              route === 'gm-chat' ? 'text-primary font-medium' : ''
            }`}
          >
            Ведущий
          </button>
          <button
            type="button"
            onClick={() => setRoute('api-settings')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-primary ${
              route === 'api-settings' ? 'text-primary font-medium' : ''
            }`}
          >
            Настройки API
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <SaveStatusBadge
            snapshot={saveStatus}
            onClick={() => {
              if (saveStatus.error) {
                setNotice(saveStatus.error);
              } else {
                void runPersist(latestStateRef.current).then((res) => {
                  if (res.status === 'saved') {
                    setNotice(
                      `Сохранено в IndexedDB${res.byteSize ? ` (${formatByteSize(res.byteSize)})` : ''}.`,
                    );
                  }
                });
              }
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (route === 'table') {
                setRoute('api-settings');
              } else if (activeCampaign) {
                setSubTab('play');
                setRoute('table');
              } else if (state.worlds[0]) {
                handleStartBuilder(state.worlds[0]);
              }
            }}
            className="px-4 py-1.5 text-xs font-medium rounded-lg bg-accent transition-colors whitespace-nowrap shrink-0"
          >
            {route === 'table' ? 'API' : 'К игре'}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto relative">
        {route === 'hub' && (
          <HubView
            worlds={state.worlds}
            campaigns={state.campaigns}
            activeCampaignId={state.activeCampaignId}
            apiSettings={state.apiSettings}
            unusedWorldsCount={countUnusedCustomWorlds(state)}
            onOpenCampaign={handleOpenCampaign}
            onStartBuilder={handleStartBuilder}
            onDeleteCampaign={handleDeleteCampaign}
            onExportJson={() => exportStateAsJson(state)}
            onImportJson={handleImportJson}
            onClearOldWorldCache={handleClearOldWorldCache}
            onSaveWorld={handleSaveWorld}
            onDeleteWorld={handleDeleteWorld}
            onImportWorldJson={handleImportWorldJson}
            onNotice={setNotice}
          />
        )}

        {route === 'builder' && builderWorld && (
          <CharacterBuilderView
            world={builderWorld}
            apiSettings={state.apiSettings}
            onSaveWorld={handleSaveWorld}
            onCancel={() => setRoute('hub')}
            onComplete={handleCompleteBuilder}
          />
        )}

        {route === 'api-settings' && (
          <ApiSettingsView
            apiSettings={state.apiSettings}
            saveStatus={saveStatus}
            unusedWorldsCount={countUnusedCustomWorlds(state)}
            onUpdate={(next) => setState((prev) => ({ ...prev, apiSettings: next }))}
            onExportJson={() => exportStateAsJson(state)}
            onImportJson={handleImportJson}
            onClearOldWorldCache={handleClearOldWorldCache}
            onResetAll={handleResetAll}
          />
        )}

        {route === 'gm-chat' && activeCampaign && (
          <GmChatView
            campaign={activeCampaign}
            apiSettings={state.apiSettings}
            onUpdateApiSettings={(next) =>
              setState((prev) => ({ ...prev, apiSettings: next }))
            }
            onUpdateCampaign={updateCampaign}
            onBackToTable={() => {
              setSubTab('play');
              setRoute('table');
            }}
          />
        )}

        {isInCampaignView && activeCampaign && (
          <div className="h-full flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto">
              {subTab === 'play' && (
                <GameTableView
                  campaign={activeCampaign}
                  world={activeWorld}
                  apiSettings={state.apiSettings}
                  readingSettings={state.readingSettings}
                  onUpdateCampaign={updateCampaign}
                  onOpenGmChat={() => setRoute('gm-chat')}
                  onOpenApiSettings={() => setRoute('api-settings')}
                  onOpenCharacter={(charId) => {
                    setFocusCharId(charId);
                    setSubTab('characters');
                  }}
                  onNotice={setNotice}
                />
              )}
              {subTab === 'overview' && (
                <OverviewTab
                  campaign={activeCampaign}
                  world={activeWorld}
                  onJumpToPlay={() => setSubTab('play')}
                  onExportCampaign={() => exportCampaignAsJson(activeCampaign)}
                  onImportCampaign={handleImportCampaignJson}
                />
              )}
              {subTab === 'characters' && (
                <CharactersTab
                  campaign={activeCampaign}
                  world={activeWorld}
                  apiSettings={state.apiSettings}
                  onUpdateCampaign={updateCampaign}
                  onUpdateCharacterById={(charId, updater) =>
                    updateCharacterById(activeCampaign.id, charId, updater)
                  }
                  onSaveWorld={handleSaveWorld}
                  onNotice={setNotice}
                  initialCharacterId={focusCharId}
                  onConsumeInitialCharacter={consumeFocusChar}
                  romanceMode={
                    state.readingSettings.romanceScenesMode ?? state.readingSettings.romanceLevel
                  }
                />
              )}
              {subTab === 'chronicle' && (
                <ChronicleTabView
                  campaign={activeCampaign}
                  apiSettings={state.apiSettings}
                  onUpdateCampaign={updateCampaign}
                  onNotice={setNotice}
                  initialSubTab={chronicleInitialSub}
                  initialFactionId={focusFactionId}
                />
              )}
              {subTab === 'world' && (
                <WorldTab
                  campaign={activeCampaign}
                  world={activeWorld}
                  apiSettings={state.apiSettings}
                  onUpdateCampaign={updateCampaign}
                  onSaveWorld={handleSaveWorld}
                  onNotice={setNotice}
                />
              )}
              {subTab === 'map' && (
                <MapTab
                  campaign={activeCampaign}
                  onUpdateCampaign={updateCampaign}
                  onNotice={setNotice}
                  onOpenCharacter={(charId) => {
                    setFocusCharId(charId);
                    setSubTab('characters');
                  }}
                  onOpenFaction={(factionId) => {
                    setFocusFactionId(factionId);
                    setChronicleInitialSub('factions');
                    setSubTab('chronicle');
                  }}
                />
              )}
              {subTab === 'settings' && (
                <GameSettingsTab
                  campaign={activeCampaign}
                  readingSettings={state.readingSettings}
                  onUpdateCampaign={updateCampaign}
                  onUpdateReading={(next) =>
                    setState((prev) => ({ ...prev, readingSettings: next }))
                  }
                  onNotice={setNotice}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Single Bottom Navigation Bar */}
      {(isInCampaignView || route !== 'builder') && (
        <nav
          className={`border-t border-hairline bg-canvas/95 backdrop-blur-sm px-2 sm:px-6 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 z-20 ${
            isInCampaignView
              ? 'h-14 justify-start sm:justify-center'
              : 'md:hidden h-14 justify-around'
          }`}
          aria-label={isInCampaignView ? 'Навигация кампании' : 'Основная навигация'}
        >
          {isInCampaignView
            ? (
                [
                  { id: 'play', label: 'Стол', icon: MessageSquare },
                  { id: 'overview', label: 'Обзор', icon: BookOpen },
                  { id: 'characters', label: 'Персонажи', icon: Users },
                  { id: 'chronicle', label: 'Летопись', icon: ScrollText },
                  { id: 'world', label: 'Мир', icon: Globe },
                  { id: 'map', label: 'Карта', icon: Map },
                  { id: 'settings', label: 'Настройки', icon: SlidersHorizontal },
                ] as { id: CampaignSubTab; label: string; icon: typeof Compass }[]
              ).map((item) => {
                const Icon = item.icon;
                const active = subTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setSubTab(item.id)}
                    className={`relative min-w-[48px] min-h-[44px] flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-3 py-1.5 rounded-lg text-[10px] sm:text-xs transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'text-accent font-medium bg-accent-soft'
                        : 'text-muted hover:text-primary'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--accent)]"
                      />
                    )}
                  </button>
                );
              })
            : (
                [
                  { id: 'hub', label: 'Главная', active: route === 'hub', onClick: () => setRoute('hub') },
                  {
                    id: 'table',
                    label: 'Стол',
                    active: route === 'table',
                    onClick: () => {
                      if (activeCampaign) {
                        setSubTab('play');
                        setRoute('table');
                      }
                    },
                  },
                  { id: 'gm-chat', label: 'Ведущий', active: route === 'gm-chat', onClick: () => setRoute('gm-chat') },
                  { id: 'api-settings', label: 'API', active: route === 'api-settings', onClick: () => setRoute('api-settings') },
                ]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={item.active ? 'page' : undefined}
                  onClick={item.onClick}
                  className={`relative min-w-[48px] min-h-[44px] flex items-center justify-center px-3 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 ${
                    item.active ? 'text-accent font-medium bg-accent-soft' : 'text-muted hover:text-primary'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--accent)]"
                    />
                  )}
                </button>
              ))}
        </nav>
      )}

      {/* Quiet Toast Notification */}
      {notice && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-elevated border border-strong text-xs text-primary shadow-sm max-w-[90vw] text-center"
        >
          {notice}
        </div>
      )}
    </div>
  );
}

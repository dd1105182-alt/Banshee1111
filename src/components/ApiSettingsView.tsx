import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ApiProfile, ApiSettings, ImageApiConfig, ProviderPreset } from '../types/index.ts';
import { PROVIDER_PRESETS } from '../services/llm/types.ts';
import { dispatchLlmRequest, fetchProviderModels } from '../services/llm/client.ts';
import {
  generateImageWithApi,
  getEffectiveImageApiConfig,
} from '../services/imageGenerator.ts';
import {
  formatByteSize,
  type SaveStatusSnapshot,
} from '../services/statePersistence.ts';
import { CacheCleanupButton } from './CacheCleanupButton.tsx';

interface ApiSettingsViewProps {
  apiSettings: ApiSettings;
  saveStatus?: SaveStatusSnapshot;
  unusedWorldsCount?: number;
  onUpdate: (next: ApiSettings) => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => void;
  onClearOldWorldCache?: () => Promise<void> | void;
  onResetAll: () => void;
}

interface TestState {
  status: 'idle' | 'loading' | 'ok' | 'error';
  message: string;
  isCors?: boolean;
}

export function ApiSettingsView({
  apiSettings,
  saveStatus,
  unusedWorldsCount = 0,
  onUpdate,
  onExportJson,
  onImportJson,
  onClearOldWorldCache,
  onResetAll,
}: ApiSettingsViewProps) {
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    apiSettings.activeProfileId || apiSettings.profiles[0]?.id || '',
  );
  const [showKey, setShowKey] = useState(false);
  const [testState, setTestState] = useState<TestState>({ status: 'idle', message: '' });
  const [modelsLoading, setModelsLoading] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<string>('');
  const [importNotice, setImportNotice] = useState<string>('');
  const [showImageKey, setShowImageKey] = useState(false);
  const [imageTestState, setImageTestState] = useState<{
    status: 'idle' | 'loading' | 'ok' | 'error';
    message: string;
    previewUrl?: string;
  }>({ status: 'idle', message: '' });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const imgCfg = getEffectiveImageApiConfig(apiSettings);
  const updateImageConfig = (patch: Partial<ImageApiConfig>) => {
    onUpdate({
      ...apiSettings,
      imageApiConfig: {
        ...imgCfg,
        ...patch,
      },
    });
  };

  const handleTestImageGen = async () => {
    setImageTestState({ status: 'loading', message: 'Отправляем тестовый запрос на генерацию…' });
    const res = await generateImageWithApi(
      apiSettings,
      'minimalist anime emblem of a glowing lantern on dark slate background, clean lineart',
      'text, watermark, blurry',
    );
    if (res.ok) {
      setImageTestState({
        status: 'ok',
        message: `Генерация работает (${res.providerLabel}).`,
        previewUrl: res.dataUrl,
      });
    } else {
      setImageTestState({
        status: 'error',
        message: res.error,
      });
    }
  };

  const selectedProfile =
    apiSettings.profiles.find((p) => p.id === selectedProfileId) ?? apiSettings.profiles[0];

  const updateProfile = (id: string, patch: Partial<ApiProfile>) => {
    onUpdate({
      ...apiSettings,
      profiles: apiSettings.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const handlePresetChange = (preset: ProviderPreset) => {
    if (!selectedProfile) return;
    const meta = PROVIDER_PRESETS.find((item) => item.id === preset);
    if (!meta) return;
    updateProfile(selectedProfile.id, {
      preset,
      baseUrl: meta.defaultBaseUrl,
      modelId: meta.defaultModelId,
    });
    setFetchedModels([]);
    setModelsError('');
    setTestState({ status: 'idle', message: '' });
  };

  const handleAddProfile = () => {
    const newId = `prof_${Date.now()}`;
    const presetMeta = PROVIDER_PRESETS[2]; // OpenRouter default for second profile
    const nextProfile: ApiProfile = {
      id: newId,
      name: `Профиль ${apiSettings.profiles.length + 1}`,
      preset: presetMeta.id,
      baseUrl: presetMeta.defaultBaseUrl,
      apiKey: '',
      modelId: presetMeta.defaultModelId,
      temperature: 0.85,
      maxTokens: 1600,
      enabled: true,
      priority: apiSettings.profiles.length + 1,
    };
    onUpdate({
      ...apiSettings,
      profiles: [...apiSettings.profiles, nextProfile],
    });
    setSelectedProfileId(newId);
  };

  const handleDeleteProfile = (id: string) => {
    if (apiSettings.profiles.length <= 1) return;
    const remaining = apiSettings.profiles.filter((p) => p.id !== id);
    const nextActive = apiSettings.activeProfileId === id ? remaining[0].id : apiSettings.activeProfileId;
    const nextGm = apiSettings.gmProfileId === id ? remaining[0].id : apiSettings.gmProfileId;
    onUpdate({
      ...apiSettings,
      profiles: remaining,
      activeProfileId: nextActive,
      gmProfileId: nextGm,
    });
    setSelectedProfileId(nextActive);
  };

  const handleTestConnection = async () => {
    if (!selectedProfile) return;
    setTestState({ status: 'loading', message: 'Проверка соединения…' });
    const res = await dispatchLlmRequest(
      selectedProfile,
      [{ role: 'user', content: 'Ответь одним словом: Работает' }],
      apiSettings.useProxy,
    );
    if (res.error) {
      setTestState({
        status: 'error',
        message: res.error,
        isCors: res.isCorsError,
      });
      return;
    }
    setTestState({
      status: 'ok',
      message: `Соединение успешно. Ответ модели: «${res.text.slice(0, 80)}».`,
    });
  };

  const handleLoadModels = async () => {
    if (!selectedProfile) return;
    setModelsLoading(true);
    setModelsError('');
    const result = await fetchProviderModels(selectedProfile, apiSettings.useProxy);
    setModelsLoading(false);
    if (result.error) {
      setModelsError(result.error);
      return;
    }
    setFetchedModels(result.models);
    if (result.models.length === 0) {
      setModelsError('Провайдер вернул пустой список моделей.');
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      onImportJson(content);
      setImportNotice(`Файл «${file.name}» обработан.`);
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold text-primary tracking-tight">
            Провайдеры и API-ключи
          </h1>
          <p className="mt-1.5 text-sm text-secondary max-w-2xl">
            Ключи, миры и кампании сохраняются локально в IndexedDB вашего браузера (изображения и аватары — отдельно, без base64 в основном JSON) и никогда не записываются на сервер.
            {saveStatus?.byteSize ? ` Текущий размер стейта: ${formatByteSize(saveStatus.byteSize)}.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Экспорт JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Импорт JSON
          </button>
          {onClearOldWorldCache && (
            <CacheCleanupButton
              unusedWorldsCount={unusedWorldsCount}
              onExportJson={onExportJson}
              onConfirmClear={onClearOldWorldCache}
            />
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>

      {importNotice && (
        <p className="text-xs text-accent">{importNotice}</p>
      )}

      {/* Global Transport & Fallback Settings */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-8 border-b border-hairline">
        <div className="space-y-4">
          <h2 className="text-base font-semibold text-primary">Маршрутизация и резерв</h2>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={apiSettings.useProxy}
              onChange={(e) => onUpdate({ ...apiSettings, useProxy: e.target.checked })}
              className="mt-1 accent-[var(--accent)]"
            />
            <div>
              <span className="text-sm font-medium text-primary block">
                Серверный прокси (обход CORS)
              </span>
              <span className="text-xs text-secondary block mt-0.5">
                Направляет запросы через локальный маршрут /api/llm-proxy без сохранения ключей.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={apiSettings.fallbackEnabled}
              onChange={(e) => onUpdate({ ...apiSettings, fallbackEnabled: e.target.checked })}
              className="mt-1 accent-[var(--accent)]"
            />
            <div>
              <span className="text-sm font-medium text-primary block">
                Автопереключение при ошибках и 429
              </span>
              <span className="text-xs text-secondary block mt-0.5">
                При превышении лимита или сбое 5xx пробует следующий включённый профиль по приоритету.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={apiSettings.allowMockFallback}
              onChange={(e) => onUpdate({ ...apiSettings, allowMockFallback: e.target.checked })}
              className="mt-1 accent-[var(--accent)]"
            />
            <div>
              <span className="text-sm font-medium text-primary block">
                Локальная заглушка при ошибке или без ключа
              </span>
              <span className="text-xs text-secondary block mt-0.5">
                Позволяет проверять игровой стол и конвейер без подключения платного ключа.
              </span>
            </div>
          </label>
        </div>

        <div className="space-y-4">
          <h2 className="text-base font-semibold text-primary">Отдельная модель для Ведущего</h2>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={apiSettings.useCustomGmProfile}
              onChange={(e) => onUpdate({ ...apiSettings, useCustomGmProfile: e.target.checked })}
              className="mt-1 accent-[var(--accent)]"
            />
            <div>
              <span className="text-sm font-medium text-primary block">
                Своя модель для чата с Ведущим
              </span>
              <span className="text-xs text-secondary block mt-0.5">
                По умолчанию используется тот же профиль и ключ, что и для ходов в игре.
              </span>
            </div>
          </label>

          {apiSettings.useCustomGmProfile && (
            <div className="pl-7">
              <label className="block text-xs text-secondary mb-1.5" htmlFor="gm-profile-select">
                Профиль для чата с Ведущим
              </label>
              <select
                id="gm-profile-select"
                value={apiSettings.gmProfileId}
                onChange={(e) => onUpdate({ ...apiSettings, gmProfileId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              >
                {apiSettings.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.modelId})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="pt-2">
            <label className="block text-xs text-secondary mb-1.5" htmlFor="active-profile-select">
              Основной профиль для игры
            </label>
            <select
              id="active-profile-select"
              value={apiSettings.activeProfileId}
              onChange={(e) => onUpdate({ ...apiSettings, activeProfileId: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
            >
              {apiSettings.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.modelId})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Profiles Master-Detail */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-primary">Профили ключей</h2>
            <button
              type="button"
              onClick={handleAddProfile}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Добавить профиль
            </button>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-xl overflow-hidden bg-surface">
            {apiSettings.profiles.map((profile) => {
              const isSelected = selectedProfile?.id === profile.id;
              const isPrimary = apiSettings.activeProfileId === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => {
                    setSelectedProfileId(profile.id);
                    setTestState({ status: 'idle', message: '' });
                    setFetchedModels([]);
                    setModelsError('');
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    isSelected ? 'bg-elevated' : 'hover:bg-theme-hover'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-primary truncate">{profile.name}</span>
                    {isPrimary && (
                      <span className="text-[11px] text-accent shrink-0">Основной</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted truncate">
                    {profile.preset}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    {profile.modelId}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    {profile.apiKey.trim() ? 'ключ задан' : 'без ключа'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {selectedProfile && (
          <div className="lg:col-span-8 space-y-5 bg-surface border border-hairline rounded-xl p-6">
            <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
              <div className="flex-1">
                <label className="block text-xs text-secondary mb-1" htmlFor="prof-name">
                  Название профиля
                </label>
                <input
                  id="prof-name"
                  type="text"
                  value={selectedProfile.name}
                  onChange={(e) => updateProfile(selectedProfile.id, { name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="flex items-center gap-3 pt-5 shrink-0">
                <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedProfile.enabled}
                    onChange={(e) => updateProfile(selectedProfile.id, { enabled: e.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                  Включён
                </label>
                {apiSettings.profiles.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteProfile(selectedProfile.id)}
                    className="p-2 rounded-lg text-muted hover:text-danger hover:bg-danger-soft transition-colors"
                    aria-label="Удалить профиль"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <span className="block text-xs text-secondary mb-2">Пресет провайдера</span>
              <div className="flex flex-wrap gap-2">
                {PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetChange(preset.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      selectedProfile.preset === preset.id
                        ? 'bg-accent border-transparent'
                        : 'bg-elevated border-hairline text-secondary hover:text-primary'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-secondary mb-1.5" htmlFor="prof-baseurl">
                  Base URL
                </label>
                <input
                  id="prof-baseurl"
                  type="url"
                  value={selectedProfile.baseUrl}
                  onChange={(e) => updateProfile(selectedProfile.id, { baseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                  className="w-full px-3 py-2 text-sm font-mono-data rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="block text-xs text-secondary mb-1.5" htmlFor="prof-priority">
                  Приоритет fallback (1 — высший)
                </label>
                <input
                  id="prof-priority"
                  type="number"
                  min={1}
                  max={20}
                  value={selectedProfile.priority}
                  onChange={(e) =>
                    updateProfile(selectedProfile.id, {
                      priority: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono-data rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-secondary mb-1.5" htmlFor="prof-key">
                API Key
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="prof-key"
                  type={showKey ? 'text' : 'password'}
                  value={selectedProfile.apiKey}
                  onChange={(e) => updateProfile(selectedProfile.id, { apiKey: e.target.value })}
                  placeholder="Вставьте ключ (хранится только в localStorage)"
                  autoComplete="off"
                  className="flex-1 px-3 py-2 text-sm font-mono-data rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="p-2 rounded-lg border border-hairline bg-elevated text-secondary hover:text-primary transition-colors"
                  aria-label={showKey ? 'Скрыть ключ' : 'Показать ключ'}
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs text-secondary" htmlFor="prof-model">
                  Model ID
                </label>
                <button
                  type="button"
                  onClick={handleLoadModels}
                  disabled={modelsLoading}
                  className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {modelsLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Загрузить /models
                </button>
              </div>
              <input
                id="prof-model"
                type="text"
                list="fetched-models-list"
                value={selectedProfile.modelId}
                onChange={(e) => updateProfile(selectedProfile.id, { modelId: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-data rounded-lg bg-elevated border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
              />
              {fetchedModels.length > 0 && (
                <datalist id="fetched-models-list">
                  {fetchedModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              )}
              {fetchedModels.length > 0 && (
                <div className="mt-2">
                  <select
                    aria-label="Выбор загруженной модели"
                    value={fetchedModels.includes(selectedProfile.modelId) ? selectedProfile.modelId : ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        updateProfile(selectedProfile.id, { modelId: e.target.value });
                      }
                    }}
                    className="w-full px-3 py-1.5 text-xs font-mono-data rounded-lg bg-elevated border border-hairline text-secondary focus:outline-none"
                  >
                    <option value="">Выберите из загруженных ({fetchedModels.length})…</option>
                    {fetchedModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {modelsError && <p className="mt-1.5 text-xs text-danger">{modelsError}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-secondary">Temperature</span>
                  <span className="font-mono-data text-primary">{selectedProfile.temperature.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={selectedProfile.temperature}
                  onChange={(e) =>
                    updateProfile(selectedProfile.id, { temperature: Number(e.target.value) })
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-secondary">max_tokens</span>
                  <span className="font-mono-data text-primary">{selectedProfile.maxTokens}</span>
                </div>
                <input
                  type="number"
                  min={128}
                  max={32768}
                  step={64}
                  value={selectedProfile.maxTokens}
                  onChange={(e) =>
                    updateProfile(selectedProfile.id, {
                      maxTokens: Math.min(Math.max(Number(e.target.value) || 512, 128), 32768),
                    })
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono-data rounded-lg bg-elevated border border-hairline text-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-hairline">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testState.status === 'loading'}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-accent transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {testState.status === 'loading' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Тест соединения
                </button>
                {apiSettings.activeProfileId !== selectedProfile.id && (
                  <button
                    type="button"
                    onClick={() => onUpdate({ ...apiSettings, activeProfileId: selectedProfile.id })}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated text-primary hover:bg-theme-hover transition-colors whitespace-nowrap shrink-0"
                  >
                    Сделать основным
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={onResetAll}
                className="text-xs text-muted hover:text-danger transition-colors whitespace-nowrap shrink-0"
              >
                Сбросить данные браузера
              </button>
            </div>

            {testState.status !== 'idle' && (
              <div
                className={`p-3.5 rounded-lg text-xs leading-relaxed flex items-start gap-2.5 ${
                  testState.status === 'ok'
                    ? 'bg-ok-soft text-ok'
                    : testState.status === 'error'
                      ? 'bg-danger-soft text-danger'
                      : 'bg-elevated text-secondary'
                }`}
              >
                {testState.status === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                {testState.status === 'error' && <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />}
                <div>
                  <p>{testState.message}</p>
                  {testState.isCors && (
                    <button
                      type="button"
                      onClick={() => onUpdate({ ...apiSettings, useProxy: true })}
                      className="mt-2 font-medium underline text-primary"
                    >
                      Включить прокси-режим сейчас
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Image Generation API Settings */}
      <section className="rounded-xl bg-surface border border-hairline p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-primary flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-accent" />
              Генерация изображений
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              Поддерживает Google Gemini / Imagen и любые OpenAI-совместимые endpoints (<code>/images/generations</code>).
              При включённом прокси запросы идут через <code>/api/llm-proxy</code>.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-primary cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={imgCfg.enabled}
              onChange={(e) => updateImageConfig({ enabled: e.target.checked })}
            />
            Включить
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1">
            <span className="text-secondary">Провайдер</span>
            <select
              value={imgCfg.provider}
              onChange={(e) => {
                const provider = e.target.value as ImageApiConfig['provider'];
                updateImageConfig({
                  provider,
                  modelId:
                    provider === 'gemini' ? 'imagen-3.0-generate-002' : 'gpt-image-1',
                  baseUrl:
                    provider === 'gemini'
                      ? imgCfg.baseUrl
                      : imgCfg.baseUrl || 'https://api.openai.com/v1',
                });
              }}
              className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
            >
              <option value="gemini">Google Gemini / Imagen</option>
              <option value="openai_compatible">OpenAI-compatible (/images/generations)</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-secondary">Размер изображения</span>
            <select
              value={imgCfg.size}
              onChange={(e) =>
                updateImageConfig({ size: e.target.value as ImageApiConfig['size'] })
              }
              className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary"
            >
              <option value="1024x1024">Квадрат (1024×1024)</option>
              <option value="1024x1792">Портрет (1024×1792 / 9:16)</option>
              <option value="1792x1024">Сцена (1792×1024 / 16:9)</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-secondary">Модель</span>
            <input
              value={imgCfg.modelId}
              onChange={(e) => updateImageConfig({ modelId: e.target.value })}
              placeholder={imgCfg.provider === 'gemini' ? 'imagen-3.0-generate-002' : 'gpt-image-1'}
              className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
            />
          </label>

          {imgCfg.provider === 'openai_compatible' && (
            <label className="space-y-1">
              <span className="text-secondary">Base URL</span>
              <input
                value={imgCfg.baseUrl}
                onChange={(e) => updateImageConfig({ baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
                className="w-full px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
            </label>
          )}
        </div>

        <div className="space-y-2.5 text-xs">
          <label className="inline-flex items-center gap-2 text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={imgCfg.useActiveKey}
              onChange={(e) => updateImageConfig({ useActiveKey: e.target.checked })}
            />
            Использовать ключ активного профиля API
          </label>

          {!imgCfg.useActiveKey && (
            <div className="relative">
              <input
                type={showImageKey ? 'text' : 'password'}
                value={imgCfg.apiKey}
                onChange={(e) => updateImageConfig({ apiKey: e.target.value })}
                placeholder="Отдельный API-ключ для генерации изображений"
                className="w-full pr-10 px-3 py-2 rounded-lg bg-elevated border border-hairline text-primary font-mono-data"
              />
              <button
                type="button"
                onClick={() => setShowImageKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-primary"
                aria-label="Показать или скрыть ключ"
              >
                {showImageKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-hairline">
          <button
            type="button"
            disabled={imageTestState.status === 'loading'}
            onClick={() => void handleTestImageGen()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-60"
          >
            {imageTestState.status === 'loading' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImageIcon className="w-3.5 h-3.5" />
            )}
            Проверить генерацию
          </button>
          <p className="text-[11px] text-muted max-w-md">
            Сгенерированные арты хранятся локально в IndexedDB браузера и не вшиваются в JSON-экспорт, чтобы не превысить лимит localStorage.
          </p>
        </div>

        {imageTestState.status !== 'idle' && (
          <div
            className={`p-3 rounded-lg text-xs flex flex-wrap items-start gap-3 ${
              imageTestState.status === 'ok'
                ? 'bg-ok-soft text-ok'
                : imageTestState.status === 'error'
                  ? 'bg-danger-soft text-danger'
                  : 'bg-elevated text-secondary'
            }`}
          >
            <div className="flex-1 min-w-[180px]">{imageTestState.message}</div>
            {imageTestState.previewUrl && (
              <img
                src={imageTestState.previewUrl}
                alt="Тестовый арт"
                className="w-16 h-16 rounded-lg object-cover border border-hairline shrink-0"
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
}

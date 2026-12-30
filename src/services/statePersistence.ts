import { SCHEMA_VERSION, type AppState } from '../types/index.ts';
import { INITIAL_STATE } from '../data/seedState.ts';
import {
  clearAllStoredImages,
  collectUsedMediaKeysFromState,
  deleteUnusedStoredImages,
  offloadBase64ImagesFromState,
  rehydrateOffloadedImagesInState,
  saveGeneratedImagesBatch,
} from './imageStorage.ts';
import { migrateState } from './storage.ts';

const STATE_DB_NAME = 'banshee_state_db_v1';
const STATE_STORE_NAME = 'app_state';
const STATE_DB_VERSION = 1;
const PRIMARY_KEY = 'primary';
const CORRUPT_BACKUP_KEY = 'corrupt_backup';
const LEGACY_LOCAL_STORAGE_KEY = 'banshee_chronicle_state_v1';
const LEGACY_CORRUPT_KEY = 'banshee_chronicle_corrupt_backup_v1';

export type PersistenceBackend = 'indexeddb' | 'memory';
export type SaveStatusKind = 'loading' | 'saving' | 'saved' | 'memory_fallback' | 'error';

export interface SaveStatusSnapshot {
  status: SaveStatusKind;
  backend: PersistenceBackend;
  lastSavedAt?: string;
  byteSize?: number;
  error?: string;
}

interface StoredStateRecord {
  key: string;
  state: AppState;
  updatedAt: string;
  byteSize: number;
}

interface StoredRawBackupRecord {
  key: string;
  raw: string;
  updatedAt: string;
}

let memoryFallbackState: AppState | null = null;
let memoryFallbackUpdatedAt: string | undefined;

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const domErr = err as { name?: string; code?: number };
  return (
    domErr.name === 'QuotaExceededError' ||
    domErr.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    domErr.code === 22 ||
    domErr.code === 1014
  );
}

function openStateDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(STATE_DB_NAME, STATE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STATE_STORE_NAME)) {
        db.createObjectStore(STATE_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть IndexedDB для стейта'));
  });
}

function estimateJsonBytes(value: unknown): number {
  try {
    const json = JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(json).byteLength;
    }
    return json.length * 2;
  } catch {
    return 0;
  }
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function getMemoryFallbackState(): AppState | null {
  return memoryFallbackState;
}

async function readPrimaryFromIdb(): Promise<StoredStateRecord | null> {
  if (!hasIndexedDb()) return null;
  const db = await openStateDb();
  try {
    return await new Promise<StoredStateRecord | null>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readonly');
      const store = tx.objectStore(STATE_STORE_NAME);
      const req = store.get(PRIMARY_KEY);
      req.onsuccess = () => resolve((req.result as StoredStateRecord | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения стейта из IndexedDB'));
    });
  } finally {
    db.close();
  }
}

async function writePrimaryToIdb(record: StoredStateRecord): Promise<void> {
  const db = await openStateDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(STATE_STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка записи стейта в IndexedDB'));
      tx.onabort = () => reject(tx.error ?? new Error('Транзакция записи прервана'));
    });
  } finally {
    db.close();
  }
}

async function writeCorruptBackupToIdb(raw: string): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const db = await openStateDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(STATE_STORE_NAME);
        const rec: StoredRawBackupRecord = {
          key: CORRUPT_BACKUP_KEY,
          raw,
          updatedAt: new Date().toISOString(),
        };
        store.put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Ошибка сохранения резервной копии'));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore backup failures
  }
}

/**
 * Loads AppState from IndexedDB, auto-migrating any legacy `localStorage` save on first run
 * (offloading base64 images to `banshee_media_db_v1` and freeing `localStorage` once safely migrated).
 * Never crashes or loses data — falls back cleanly to memory if IndexedDB is blocked/full.
 */
export async function loadAppStateAsync(): Promise<{
  state: AppState;
  backend: PersistenceBackend;
  lastSavedAt?: string;
  byteSize?: number;
  migratedFromLocalStorage: boolean;
  rehydratedImages: number;
  warning?: string;
}> {
  let idbAvailable = hasIndexedDb();
  let migratedFromLocalStorage = false;
  let loadedState: AppState | null = null;
  let lastSavedAt: string | undefined;
  let byteSize: number | undefined;
  let warning: string | undefined;

  if (idbAvailable) {
    try {
      const record = await readPrimaryFromIdb();
      if (record?.state) {
        const migrated = migrateState(record.state);
        if (migrated) {
          loadedState = migrated.state;
          lastSavedAt = record.updatedAt;
          byteSize = record.byteSize;
        }
      }
    } catch {
      idbAvailable = false;
      warning =
        'IndexedDB недоступна в текущем окружении — включён безопасный режим в памяти.';
    }
  }

  // Legacy localStorage migration path
  if (!loadedState && typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
      if (raw && raw.trim()) {
        try {
          const parsed: unknown = JSON.parse(raw);
          const migrated = migrateState(parsed);
          if (migrated) {
            loadedState = migrated.state;
            migratedFromLocalStorage = true;
            // Persist immediately to IndexedDB with base64 images offloaded
            if (idbAvailable) {
              const saved = await saveAppStateAsync(loadedState);
              lastSavedAt = saved.lastSavedAt;
              byteSize = saved.byteSize;
              if (saved.status === 'saved') {
                // Free localStorage quota now that IndexedDB holds the verified copy
                try {
                  window.localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
                } catch {
                  // ignore cleanup failures
                }
              } else if (saved.error) {
                warning = saved.error;
              }
            }
          } else {
            await writeCorruptBackupToIdb(raw);
            warning = 'Обнаружены повреждённые данные в localStorage — копия сохранена отдельно.';
          }
        } catch {
          await writeCorruptBackupToIdb(raw);
          warning = 'Не удалось разобрать старые данные localStorage — копия сохранена отдельно.';
        }
      }
    } catch {
      // localStorage blocked — ignore gracefully
    }
  }

  if (!loadedState) {
    if (memoryFallbackState) {
      loadedState = memoryFallbackState;
      lastSavedAt = memoryFallbackUpdatedAt;
    } else {
      loadedState = INITIAL_STATE;
    }
  }

  // Rehydrate offloaded `idb://banshee_media/...` markers into live URLs
  const rehydrated = await rehydrateOffloadedImagesInState(loadedState);
  memoryFallbackState = rehydrated.state;

  return {
    state: rehydrated.state,
    backend: idbAvailable ? 'indexeddb' : 'memory',
    lastSavedAt,
    byteSize,
    migratedFromLocalStorage,
    rehydratedImages: rehydrated.rehydratedCount,
    warning,
  };
}

/**
 * Offloads all inline base64 images to `banshee_media_db_v1`, then persists the compact
 * AppState JSON into IndexedDB (`banshee_state_db_v1`). Falls back safely to in-memory
 * storage on quota errors or blocked IndexedDB without losing data or rolling back UI state.
 */
export async function saveAppStateAsync(state: AppState): Promise<SaveStatusSnapshot> {
  const now = new Date().toISOString();
  // Always keep latest live copy in memory so data is never rolled back on storage failure
  memoryFallbackState = state;
  memoryFallbackUpdatedAt = now;

  const normalized: AppState = { ...state, schemaVersion: SCHEMA_VERSION };
  const { state: strippedState, writes } = offloadBase64ImagesFromState(normalized);
  const byteSize = estimateJsonBytes(strippedState);

  if (!hasIndexedDb()) {
    return {
      status: 'memory_fallback',
      backend: 'memory',
      lastSavedAt: now,
      byteSize,
      error: 'IndexedDB недоступна — изменения сохраняются в оперативной памяти (экспортируйте JSON).',
    };
  }

  try {
    if (writes.length > 0) {
      const imgRes = await saveGeneratedImagesBatch(writes);
      if (imgRes.fallbackOnly) {
        return {
          status: 'memory_fallback',
          backend: 'memory',
          lastSavedAt: now,
          byteSize,
          error:
            'Не удалось записать изображения в IndexedDB — активен безопасный режим в памяти. Экспортируйте JSON.',
        };
      }
    }

    await writePrimaryToIdb({
      key: PRIMARY_KEY,
      state: strippedState,
      updatedAt: now,
      byteSize,
    });

    return {
      status: 'saved',
      backend: 'indexeddb',
      lastSavedAt: now,
      byteSize,
    };
  } catch (err) {
    if (isQuotaError(err)) {
      return {
        status: 'memory_fallback',
        backend: 'memory',
        lastSavedAt: now,
        byteSize,
        error:
          'Квота IndexedDB переполнена (QuotaExceededError). Данные сохранены в памяти — экспортируйте JSON и очистите кэш старых миров.',
      };
    }
    return {
      status: 'memory_fallback',
      backend: 'memory',
      lastSavedAt: now,
      byteSize,
      error:
        'Ошибка записи в IndexedDB — данные безопасно удерживаются в памяти. Сделайте экспорт JSON.',
    };
  }
}

/**
 * Counts how many custom worlds are unused (not linked to any existing campaign)
 * so the UI can show an accurate preview before clearing old world cache.
 */
export function countUnusedCustomWorlds(state: AppState): number {
  const usedWorldIds = new Set(state.campaigns.map((c) => c.worldId));
  return state.worlds.filter((w) => w.isCustom && !usedWorldIds.has(w.id)).length;
}

/**
 * Removes unused custom worlds (not linked to any campaign), purges orphaned image blobs
 * from `banshee_media_db_v1`, removes legacy localStorage backup blobs, and clears stale
 * corrupt backups while keeping all active campaigns, their worlds, and built-in worlds intact.
 */
export async function clearOldWorldCache(state: AppState): Promise<{
  updatedState: AppState;
  removedWorlds: number;
  removedImages: number;
  removedLegacyStorage: boolean;
}> {
  const usedWorldIds = new Set(state.campaigns.map((c) => c.worldId));
  const keptWorlds = state.worlds.filter((w) => !w.isCustom || usedWorldIds.has(w.id));
  const removedWorlds = Math.max(0, state.worlds.length - keptWorlds.length);
  const updatedState: AppState =
    removedWorlds > 0 ? { ...state, worlds: keptWorlds } : state;

  const { state: strippedState } = offloadBase64ImagesFromState(updatedState);
  const keepKeys = collectUsedMediaKeysFromState(strippedState);
  const removedImages = await deleteUnusedStoredImages(keepKeys);

  let removedLegacyStorage = false;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      if (window.localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY) !== null) {
        window.localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
        removedLegacyStorage = true;
      }
      if (window.localStorage.getItem(LEGACY_CORRUPT_KEY) !== null) {
        window.localStorage.removeItem(LEGACY_CORRUPT_KEY);
        removedLegacyStorage = true;
      }
    } catch {
      // ignore storage errors
    }
  }

  if (hasIndexedDb()) {
    try {
      const db = await openStateDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
          tx.objectStore(STATE_STORE_NAME).delete(CORRUPT_BACKUP_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('Ошибка очистки резервного ключа'));
        });
      } finally {
        db.close();
      }
    } catch {
      // ignore cleanup failures
    }
  }

  await saveAppStateAsync(updatedState);

  return {
    updatedState,
    removedWorlds,
    removedImages,
    removedLegacyStorage,
  };
}

export async function clearAllPersistedData(): Promise<void> {
  memoryFallbackState = null;
  memoryFallbackUpdatedAt = undefined;
  await clearAllStoredImages();

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_CORRUPT_KEY);
    } catch {
      // ignore storage errors
    }
  }

  if (!hasIndexedDb()) return;
  try {
    const db = await openStateDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
        tx.objectStore(STATE_STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Ошибка очистки IndexedDB'));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore cleanup failures
  }
}

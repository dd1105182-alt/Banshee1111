const DB_NAME = 'banshee_media_db_v1';
const STORE_NAME = 'attachments';
const DB_VERSION = 1;

interface StoredImageRecord {
  key: string;
  dataUrl: string;
  createdAt: string;
}

const memoryFallback = new Map<string, string>();

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть IndexedDB'));
  });
}

export async function saveGeneratedImage(key: string, dataUrl: string): Promise<void> {
  memoryFallback.set(key, dataUrl);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredImageRecord = {
        key,
        dataUrl,
        createdAt: new Date().toISOString(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка сохранения изображения'));
    });
    db.close();
  } catch {
    // Keep in memory fallback so the UI never crashes in restricted contexts
  }
}

export async function loadGeneratedImage(key: string): Promise<string | null> {
  const cached = memoryFallback.get(key);
  if (cached) return cached;
  if (!hasIndexedDb()) return null;
  try {
    const db = await openDb();
    const res = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const record = req.result as StoredImageRecord | undefined;
        resolve(record?.dataUrl ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения изображения'));
    });
    db.close();
    if (res) memoryFallback.set(key, res);
    return res;
  } catch {
    return null;
  }
}

export async function deleteGeneratedImage(key: string): Promise<void> {
  memoryFallback.delete(key);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка удаления изображения'));
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}

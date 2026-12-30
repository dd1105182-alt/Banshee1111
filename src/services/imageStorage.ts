import type { AppState, MediaAttachment } from '../types/index.ts';

const DB_NAME = 'banshee_media_db_v1';
const STORE_NAME = 'attachments';
const DB_VERSION = 1;
export const IDB_IMAGE_PREFIX = 'idb://banshee_media/';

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

export function isBase64ImageDataUrl(value: string | undefined): boolean {
  if (!value) return false;
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(value.trim());
}

export function isOffloadedImageRef(value: string | undefined): boolean {
  if (!value) return false;
  return value.startsWith(IDB_IMAGE_PREFIX);
}

export function extractOffloadedImageKey(value: string | undefined): string | null {
  if (!value || !value.startsWith(IDB_IMAGE_PREFIX)) return null;
  const key = value.slice(IDB_IMAGE_PREFIX.length).trim();
  return key.length > 0 ? key : null;
}

export function makeOffloadedImageRef(key: string): string {
  return `${IDB_IMAGE_PREFIX}${key}`;
}

export function getCachedOffloadedImage(refOrKey: string): string | null {
  const key = extractOffloadedImageKey(refOrKey) ?? refOrKey;
  return memoryFallback.get(key) ?? null;
}

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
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

export async function saveGeneratedImagesBatch(
  entries: Array<{ key: string; dataUrl: string }>,
): Promise<{ saved: number; fallbackOnly: boolean }> {
  if (entries.length === 0) return { saved: 0, fallbackOnly: false };
  for (const entry of entries) {
    memoryFallback.set(entry.key, entry.dataUrl);
  }
  if (!hasIndexedDb()) return { saved: 0, fallbackOnly: true };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const now = new Date().toISOString();
      for (const entry of entries) {
        const record: StoredImageRecord = {
          key: entry.key,
          dataUrl: entry.dataUrl,
          createdAt: now,
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка пакетного сохранения изображений'));
    });
    db.close();
    return { saved: entries.length, fallbackOnly: false };
  } catch {
    return { saved: 0, fallbackOnly: true };
  }
}

export async function loadGeneratedImage(key: string): Promise<string | null> {
  const cleanKey = extractOffloadedImageKey(key) ?? key;
  const cached = memoryFallback.get(cleanKey);
  if (cached) return cached;
  if (!hasIndexedDb()) return null;
  try {
    const db = await openDb();
    const res = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cleanKey);
      req.onsuccess = () => {
        const record = req.result as StoredImageRecord | undefined;
        resolve(record?.dataUrl ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения изображения'));
    });
    db.close();
    if (res) memoryFallback.set(cleanKey, res);
    return res;
  } catch {
    return null;
  }
}

export async function deleteGeneratedImage(key: string): Promise<void> {
  const cleanKey = extractOffloadedImageKey(key) ?? key;
  memoryFallback.delete(cleanKey);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(cleanKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка удаления изображения'));
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}

export async function listStoredImageKeys(): Promise<string[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.keys());
  }
  try {
    const db = await openDb();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const raw = Array.isArray(req.result) ? req.result : [];
        resolve(raw.filter((k): k is string => typeof k === 'string'));
      };
      req.onerror = () => reject(req.error ?? new Error('Ошибка списка изображений'));
    });
    db.close();
    return keys;
  } catch {
    return Array.from(memoryFallback.keys());
  }
}

export async function deleteUnusedStoredImages(keepKeys: Set<string>): Promise<number> {
  let deleted = 0;
  for (const key of Array.from(memoryFallback.keys())) {
    if (!keepKeys.has(key)) {
      memoryFallback.delete(key);
      deleted += 1;
    }
  }
  if (!hasIndexedDb()) return deleted;
  try {
    const allKeys = await listStoredImageKeys();
    const toRemove = allKeys.filter((k) => !keepKeys.has(k));
    if (toRemove.length === 0) return deleted;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const k of toRemove) {
        store.delete(k);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка очистки изображений'));
    });
    db.close();
    return Math.max(deleted, toRemove.length);
  } catch {
    return deleted;
  }
}

export async function clearAllStoredImages(): Promise<void> {
  memoryFallback.clear();
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка очистки медиа-кэша'));
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}

/**
 * Strips all inline base64 `data:image/...` strings out of AppState before JSON persistence,
 * replacing them with compact `idb://banshee_media/<key>` references and collecting blobs
 * to store in `banshee_media_db_v1`.
 */
export function offloadBase64ImagesFromState(state: AppState): {
  state: AppState;
  writes: Array<{ key: string; dataUrl: string }>;
} {
  const writes: Array<{ key: string; dataUrl: string }> = [];
  const seenKeys = new Set<string>();

  const register = (keyPrefix: string, rawUrl: string | undefined): string | undefined => {
    if (!rawUrl || !isBase64ImageDataUrl(rawUrl)) return rawUrl;
    const key = `${keyPrefix}_${shortHash(rawUrl)}`;
    memoryFallback.set(key, rawUrl);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      writes.push({ key, dataUrl: rawUrl });
    }
    return makeOffloadedImageRef(key);
  };

  const offloadAttachments = (
    attachments: MediaAttachment[] | undefined,
    prefix: string,
  ): MediaAttachment[] | undefined => {
    if (!attachments || attachments.length === 0) return attachments;
    let changed = false;
    const next = attachments.map((att, idx) => {
      if (!att.url || !isBase64ImageDataUrl(att.url)) return att;
      changed = true;
      const key = att.indexedDbKey?.trim() || `${prefix}_${att.id || idx}_${shortHash(att.url)}`;
      memoryFallback.set(key, att.url);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        writes.push({ key, dataUrl: att.url });
      }
      return {
        ...att,
        indexedDbKey: key,
        url: undefined,
      };
    });
    return changed ? next : attachments;
  };

  let worldsChanged = false;
  const nextWorlds = state.worlds.map((world) => {
    const offBackdrop = register(`world_${world.id}_backdrop`, world.backdropUrl);
    if (offBackdrop === world.backdropUrl) return world;
    worldsChanged = true;
    return { ...world, backdropUrl: offBackdrop ?? '' };
  });

  let campaignsChanged = false;
  const nextCampaigns = state.campaigns.map((camp) => {
    let campChanged = false;
    const offBackdrop = register(`camp_${camp.id}_backdrop`, camp.backdropUrl);
    if (offBackdrop !== camp.backdropUrl) campChanged = true;

    let charsChanged = false;
    const nextChars = camp.characters.map((ch) => {
      const offPortrait = register(`char_${camp.id}_${ch.id}_portrait`, ch.portraitUrl);
      const offAvatar = register(`char_${camp.id}_${ch.id}_avatar`, ch.avatarUrl);
      const offAtts = offloadAttachments(ch.attachments, `char_${camp.id}_${ch.id}_att`);
      if (
        offPortrait === ch.portraitUrl &&
        offAvatar === ch.avatarUrl &&
        offAtts === ch.attachments
      ) {
        return ch;
      }
      charsChanged = true;
      return {
        ...ch,
        portraitUrl: offPortrait ?? '',
        avatarUrl: offAvatar,
        attachments: offAtts,
      };
    });
    if (charsChanged) campChanged = true;

    let galleryChanged = false;
    const nextGallery = camp.gallery.map((item) => {
      const offUrl = register(`gal_${camp.id}_${item.id}`, item.url);
      if (offUrl === item.url) return item;
      galleryChanged = true;
      return { ...item, url: offUrl ?? '' };
    });
    if (galleryChanged) campChanged = true;

    let turnsChanged = false;
    const nextTurns = camp.turns.map((turn) => {
      const offAtts = offloadAttachments(turn.attachments, `turn_${camp.id}_${turn.id}_att`);
      if (offAtts === turn.attachments) return turn;
      turnsChanged = true;
      return { ...turn, attachments: offAtts };
    });
    if (turnsChanged) campChanged = true;

    if (!campChanged) return camp;
    campaignsChanged = true;
    return {
      ...camp,
      backdropUrl: offBackdrop ?? '',
      characters: charsChanged ? nextChars : camp.characters,
      gallery: galleryChanged ? nextGallery : camp.gallery,
      turns: turnsChanged ? nextTurns : camp.turns,
    };
  });

  if (!worldsChanged && !campaignsChanged) {
    return { state, writes };
  }

  return {
    state: {
      ...state,
      worlds: worldsChanged ? nextWorlds : state.worlds,
      campaigns: campaignsChanged ? nextCampaigns : state.campaigns,
    },
    writes,
  };
}

/**
 * Restores `idb://banshee_media/<key>` references back to data URLs inside in-memory AppState
 * so existing <img> elements render without any component changes.
 */
export async function rehydrateOffloadedImagesInState(state: AppState): Promise<{
  state: AppState;
  rehydratedCount: number;
}> {
  const keysToLoad = new Set<string>();
  const collectRef = (value: string | undefined) => {
    const key = extractOffloadedImageKey(value);
    if (key) keysToLoad.add(key);
  };

  for (const world of state.worlds) {
    collectRef(world.backdropUrl);
  }
  for (const camp of state.campaigns) {
    collectRef(camp.backdropUrl);
    for (const ch of camp.characters) {
      collectRef(ch.portraitUrl);
      collectRef(ch.avatarUrl);
    }
    for (const g of camp.gallery) {
      collectRef(g.url);
    }
  }

  if (keysToLoad.size === 0) {
    return { state, rehydratedCount: 0 };
  }

  const resolved = new Map<string, string>();
  await Promise.all(
    Array.from(keysToLoad).map(async (key) => {
      const dataUrl = await loadGeneratedImage(key);
      if (dataUrl) resolved.set(key, dataUrl);
    }),
  );

  if (resolved.size === 0) {
    return { state, rehydratedCount: 0 };
  }

  let rehydratedCount = 0;
  const resolveRef = (value: string | undefined): string | undefined => {
    const key = extractOffloadedImageKey(value);
    if (!key) return value;
    const dataUrl = resolved.get(key);
    if (!dataUrl) return value;
    rehydratedCount += 1;
    return dataUrl;
  };

  const nextWorlds = state.worlds.map((w) => {
    const nextBackdrop = resolveRef(w.backdropUrl);
    return nextBackdrop === w.backdropUrl ? w : { ...w, backdropUrl: nextBackdrop ?? '' };
  });

  const nextCampaigns = state.campaigns.map((camp) => {
    const nextBackdrop = resolveRef(camp.backdropUrl);
    const nextChars = camp.characters.map((ch) => {
      const nextPortrait = resolveRef(ch.portraitUrl);
      const nextAvatar = resolveRef(ch.avatarUrl);
      if (nextPortrait === ch.portraitUrl && nextAvatar === ch.avatarUrl) return ch;
      return {
        ...ch,
        portraitUrl: nextPortrait ?? '',
        avatarUrl: nextAvatar,
      };
    });
    const nextGallery = camp.gallery.map((g) => {
      const nextUrl = resolveRef(g.url);
      return nextUrl === g.url ? g : { ...g, url: nextUrl ?? '' };
    });
    return {
      ...camp,
      backdropUrl: nextBackdrop ?? '',
      characters: nextChars,
      gallery: nextGallery,
    };
  });

  return {
    state: {
      ...state,
      worlds: nextWorlds,
      campaigns: nextCampaigns,
    },
    rehydratedCount,
  };
}

/**
 * Collects every media storage key actively referenced by the current AppState
 * so orphaned image cleanup never deletes live avatars, backdrops, or turn art.
 */
export function collectUsedMediaKeysFromState(state: AppState): Set<string> {
  const used = new Set<string>();
  const addRef = (value: string | undefined) => {
    const key = extractOffloadedImageKey(value);
    if (key) used.add(key);
  };

  for (const w of state.worlds) {
    addRef(w.backdropUrl);
  }
  for (const camp of state.campaigns) {
    addRef(camp.backdropUrl);
    for (const ch of camp.characters) {
      addRef(ch.portraitUrl);
      addRef(ch.avatarUrl);
      for (const att of ch.attachments ?? []) {
        if (att.indexedDbKey) used.add(att.indexedDbKey);
        addRef(att.url);
      }
    }
    for (const g of camp.gallery) {
      addRef(g.url);
    }
    for (const turn of camp.turns) {
      for (const att of turn.attachments ?? []) {
        if (att.indexedDbKey) used.add(att.indexedDbKey);
        addRef(att.url);
      }
    }
  }
  return used;
}

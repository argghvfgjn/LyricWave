import type { CachedLyricsEntry, LyricsTrackQuery } from './types';

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const CACHE_VERSION = 2;
const CACHE_PREFIX = 'lyricwave:lyrics_cache:v2:';
const CACHE_INDEX_KEY = 'lyricwave:lyrics_cache_index:v2';
const OFFSET_PREFIX = 'lyricwave:lyrics_offset:v1:';

const memoryFallback = new Map<string, string>();
const memoryStorage: KeyValueStorage = {
  async getItem(key) {
    return memoryFallback.get(key) ?? null;
  },
  async setItem(key, value) {
    memoryFallback.set(key, value);
  },
  async removeItem(key) {
    memoryFallback.delete(key);
  },
};

let activeStorage: KeyValueStorage | null = null;

async function getStorage(): Promise<KeyValueStorage> {
  if (activeStorage) return activeStorage;
  try {
    // Lazy require so pure Node unit tests work without React Native runtime
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-async-storage/async-storage');
    const asyncStorage = mod?.default ?? mod;
    if (asyncStorage && typeof asyncStorage.getItem === 'function') {
      activeStorage = asyncStorage as KeyValueStorage;
      return activeStorage;
    }
  } catch {
    // Fall through to memory storage
  }
  activeStorage = memoryStorage;
  return activeStorage;
}

export function setLyricsStorageAdapter(adapter: KeyValueStorage | null): void {
  activeStorage = adapter;
}

export function buildLyricsCacheKey(query: LyricsTrackQuery): string {
  const norm = (s?: string) =>
    (s || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  const durBucket = Math.round(query.durationSec || 0);
  return `${norm(query.artist)}::${norm(query.title)}::${durBucket}`;
}

export async function getCachedLyrics(
  query: LyricsTrackQuery
): Promise<CachedLyricsEntry | null> {
  const storage = await getStorage();
  const key = buildLyricsCacheKey(query);
  try {
    const raw = await storage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedLyricsEntry;
    if (parsed.version !== CACHE_VERSION || !Array.isArray(parsed.lines) || parsed.lines.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveCachedLyrics(entry: CachedLyricsEntry): Promise<void> {
  const storage = await getStorage();
  try {
    await storage.setItem(`${CACHE_PREFIX}${entry.cacheKey}`, JSON.stringify(entry));
    const rawIndex = await storage.getItem(CACHE_INDEX_KEY);
    const keys: string[] = rawIndex ? JSON.parse(rawIndex) : [];
    if (!keys.includes(entry.cacheKey)) {
      keys.push(entry.cacheKey);
      await storage.setItem(CACHE_INDEX_KEY, JSON.stringify(keys));
    }
  } catch {
    // Ignore quota failures gracefully
  }
}

export async function removeCachedLyrics(query: LyricsTrackQuery): Promise<void> {
  const storage = await getStorage();
  const key = buildLyricsCacheKey(query);
  try {
    await storage.removeItem(`${CACHE_PREFIX}${key}`);
    const rawIndex = await storage.getItem(CACHE_INDEX_KEY);
    if (rawIndex) {
      const keys: string[] = JSON.parse(rawIndex);
      const next = keys.filter((k) => k !== key);
      await storage.setItem(CACHE_INDEX_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore
  }
}

export async function getLyricsCacheStats(): Promise<{ count: number; keys: string[] }> {
  const storage = await getStorage();
  try {
    const rawIndex = await storage.getItem(CACHE_INDEX_KEY);
    const keys: string[] = rawIndex ? JSON.parse(rawIndex) : [];
    return { count: keys.length, keys };
  } catch {
    return { count: 0, keys: [] };
  }
}

export async function clearAllLyricsCache(): Promise<void> {
  const storage = await getStorage();
  try {
    const rawIndex = await storage.getItem(CACHE_INDEX_KEY);
    const keys: string[] = rawIndex ? JSON.parse(rawIndex) : [];
    await Promise.all(keys.map((k) => storage.removeItem(`${CACHE_PREFIX}${k}`)));
    await storage.removeItem(CACHE_INDEX_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Per-track user manual sync offset persistence (in milliseconds).
 * Positive offset advances lyrics (lyrics appear earlier); negative delays lyrics.
 */
export async function getTrackLyricsOffsetMs(trackId: string): Promise<number> {
  const storage = await getStorage();
  try {
    const raw = await storage.getItem(`${OFFSET_PREFIX}${trackId}`);
    if (raw === null) return 0;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n) : 0;
  } catch {
    return 0;
  }
}

export async function setTrackLyricsOffsetMs(trackId: string, offsetMs: number): Promise<void> {
  const storage = await getStorage();
  const clamped = Math.max(-15000, Math.min(15000, Math.round(offsetMs)));
  try {
    if (clamped === 0) {
      await storage.removeItem(`${OFFSET_PREFIX}${trackId}`);
    } else {
      await storage.setItem(`${OFFSET_PREFIX}${trackId}`, String(clamped));
    }
  } catch {
    // Ignore
  }
}

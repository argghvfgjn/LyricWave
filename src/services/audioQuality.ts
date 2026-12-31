import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { Track } from '../types/music';
import {
  AudioCodecKind,
  AudioQualityInfo,
  classifyAudioQualityLabel,
  detectAudioQualityFromBytes,
} from './audioQualityParser';

export type { AudioCodecKind, AudioQualityInfo };
export { classifyAudioQualityLabel, detectAudioQualityFromBytes };

const STORAGE_KEY = 'lyricwave:audio_quality:v1';
const MAX_STORED_ENTRIES = 500;
const HEADER_READ_BYTES = 65536;

const memCache = new Map<string, AudioQualityInfo>();
let storageLoaded = false;
let storageLoadPromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function buildKey(track: Pick<Track, 'id' | 'uri' | 'fileName'>): string {
  return `${track.id}::${track.fileName || ''}`;
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const buf = (globalThis as any).Buffer?.from?.(b64, 'base64');
  return buf ? new Uint8Array(buf) : new Uint8Array(0);
}

async function ensureStorageLoaded(): Promise<void> {
  if (storageLoaded) return;
  if (storageLoadPromise) return storageLoadPromise;
  storageLoadPromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, AudioQualityInfo>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (v && typeof v.codec === 'string') {
              memCache.set(k, v);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt cache gracefully
    } finally {
      storageLoaded = true;
    }
  })();
  return storageLoadPromise;
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const entries = Array.from(memCache.entries()).slice(-MAX_STORED_ENTRIES);
      const obj: Record<string, AudioQualityInfo> = {};
      for (const [k, v] of entries) {
        obj[k] = v;
      }
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(obj)).catch(() => {});
    } catch {
      // Ignore storage errors
    }
  }, 500);
}

export function getCachedAudioQuality(track: Track | null | undefined): AudioQualityInfo | null {
  if (!track) return null;
  return memCache.get(buildKey(track)) ?? null;
}

async function readHeadBytes(uri: string): Promise<Uint8Array | null> {
  try {
    if (Platform.OS === 'web') {
      if (uri.startsWith('blob:') || uri.startsWith('data:')) {
        const res = await fetch(uri, { headers: { Range: `bytes=0-${HEADER_READ_BYTES - 1}` } });
        const buf = await res.arrayBuffer();
        return new Uint8Array(buf.slice(0, HEADER_READ_BYTES));
      }
      return null;
    }

    if (/^(file|content):\/\//i.test(uri)) {
      const LegacyFS = await import('expo-file-system/legacy');
      const b64 = await LegacyFS.readAsStringAsync(uri, {
        encoding: LegacyFS.EncodingType.Base64,
        position: 0,
        length: HEADER_READ_BYTES,
      });
      if (b64) {
        return base64ToBytes(b64);
      }
    }
  } catch {
    // Graceful extension fallback when container header cannot be read directly
  }
  return null;
}

export async function resolveAudioQualityForTrack(track: Track): Promise<AudioQualityInfo> {
  await ensureStorageLoaded();
  const key = buildKey(track);
  const hit = memCache.get(key);
  if (hit) return hit;

  const bytes = await readHeadBytes(track.uri);
  const info = detectAudioQualityFromBytes(bytes, track.fileName || track.uri);
  memCache.set(key, info);
  schedulePersist();
  return info;
}

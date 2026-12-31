import { Platform } from 'react-native';
import type { Track } from '../types/music';

/**
 * Resolves local embedded track artwork (`data:image/...;base64,...`, `content://...`, or `file://...`)
 * into a local `file://` URI inside the app cache directory.
 *
 * Why this is essential on Android:
 * Native MediaSession lockscreen metadata expects a `java.net.URL`-parseable URL.
 * Passing `data:` or `content://` directly throws `MalformedURLException`, silently breaking
 * foreground notification & lockscreen registration. Materializing embedded artwork to a
 * local `file://` cache path keeps everything 100% offline/on-device while giving Android
 * SystemUI, lockscreen controls, and Bluetooth full album artwork.
 */

const resolvedCache = new Map<string, string>();
let artDirReady = false;
let prunePending = false;
const MAX_CACHED_ART_FILES = 80;

function hashKey(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function inferImageExt(uri: string): 'png' | 'webp' | 'jpg' {
  const lower = uri.toLowerCase();
  if (lower.includes('.png') || lower.includes('image/png')) return 'png';
  if (lower.includes('.webp') || lower.includes('image/webp')) return 'webp';
  return 'jpg';
}

async function pruneArtworkCacheIfNeeded(LegacyFS: any, artDir: string): Promise<void> {
  if (prunePending) return;
  prunePending = true;
  try {
    const names: string[] = await LegacyFS.readDirectoryAsync(artDir).catch(() => []);
    if (names.length > MAX_CACHED_ART_FILES) {
      const toDelete = names.slice(0, names.length - Math.floor(MAX_CACHED_ART_FILES * 0.75));
      for (const name of toDelete) {
        await LegacyFS.deleteAsync(`${artDir}${name}`, { idempotent: true }).catch(() => {});
      }
      resolvedCache.clear();
    }
  } finally {
    prunePending = false;
  }
}

export function getCachedLockScreenArtworkUrl(track: Track): string | undefined {
  if (Platform.OS === 'web') return undefined;
  const raw = track.artworkUri?.trim();
  if (!raw || /^https?:\/\//i.test(raw)) return undefined;
  const cacheKey = `${track.id}::${raw.length}::${raw.slice(0, 48)}`;
  return resolvedCache.get(cacheKey);
}

export async function resolveLockScreenArtworkUrl(track: Track): Promise<string | undefined> {
  if (Platform.OS === 'web') return undefined;
  const raw = track.artworkUri?.trim();
  if (!raw) return undefined;

  // Strictly disallow remote HTTP/HTTPS artwork URLs
  if (/^https?:\/\//i.test(raw)) return undefined;

  const cacheKey = `${track.id}::${raw.length}::${raw.slice(0, 48)}`;
  const memHit = resolvedCache.get(cacheKey);
  if (memHit) return memHit;

  try {
    const LegacyFS = await import('expo-file-system/legacy');
    const baseDir = LegacyFS.cacheDirectory;
    if (!baseDir) {
      return /^file:\/\//i.test(raw) ? encodeURI(raw) : undefined;
    }

    const artDir = `${baseDir}lw_lockart/`;
    if (!artDirReady) {
      await LegacyFS.makeDirectoryAsync(artDir, { intermediates: true }).catch(() => {});
      artDirReady = true;
    }

    // Include track.id in filename so two songs sharing the same album cover get distinct
    // file:// URLs (prevents AudioControlsService from skipping notification text updates
    // when url == currentArtworkUrl) AND guarantees ASCII-safe paths for java.net.URL.
    const fileHash = hashKey(`${track.id}:${raw.length}:${raw.slice(0, 32)}`);

    // Case 1: Embedded base64 data URI (`data:image/jpeg;base64,...` or `data:image/png;base64,...`)
    const dataMatch = raw.match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i);
    if (dataMatch) {
      const subtype = dataMatch[1].toLowerCase();
      const ext = subtype.includes('png') ? 'png' : subtype.includes('webp') ? 'webp' : 'jpg';
      const destUri = `${artDir}art_${fileHash}.${ext}`;
      const info: any = await LegacyFS.getInfoAsync(destUri).catch(() => ({ exists: false }));
      if (!info.exists || (typeof info.size === 'number' && info.size <= 0)) {
        await LegacyFS.writeAsStringAsync(destUri, dataMatch[2], {
          encoding: LegacyFS.EncodingType.Base64,
        });
      }
      const verify: any = await LegacyFS.getInfoAsync(destUri).catch(() => ({ exists: false }));
      if (verify.exists && (typeof verify.size !== 'number' || verify.size > 0)) {
        resolvedCache.set(cacheKey, destUri);
        pruneArtworkCacheIfNeeded(LegacyFS, artDir).catch(() => {});
        return destUri;
      }
      return undefined;
    }

    // Case 2: Local Android MediaStore `content://` or local `file://` artwork URI
    if (/^(content|file):\/\//i.test(raw)) {
      const ext = inferImageExt(raw);
      const destUri = `${artDir}art_${fileHash}.${ext}`;
      const info: any = await LegacyFS.getInfoAsync(destUri).catch(() => ({ exists: false }));
      if (!info.exists || (typeof info.size === 'number' && info.size <= 0)) {
        await LegacyFS.copyAsync({ from: raw, to: destUri });
      }
      const verify: any = await LegacyFS.getInfoAsync(destUri).catch(() => ({ exists: false }));
      if (verify.exists && (typeof verify.size !== 'number' || verify.size > 0)) {
        resolvedCache.set(cacheKey, destUri);
        pruneArtworkCacheIfNeeded(LegacyFS, artDir).catch(() => {});
        return destUri;
      }
      if (/^file:\/\//i.test(raw)) {
        const safeFallback = encodeURI(raw);
        resolvedCache.set(cacheKey, safeFallback);
        return safeFallback;
      }
    }
  } catch {
    if (/^file:\/\//i.test(raw)) {
      return encodeURI(raw);
    }
    // Gracefully omit artwork rather than breaking MediaSession activation
  }

  return undefined;
}

export async function getLockScreenArtworkCacheCount(): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    const LegacyFS = await import('expo-file-system/legacy');
    const baseDir = LegacyFS.cacheDirectory;
    if (!baseDir) return 0;
    const artDir = `${baseDir}lw_lockart/`;
    const names: string[] = await LegacyFS.readDirectoryAsync(artDir).catch(() => []);
    return names.length;
  } catch {
    return 0;
  }
}

export async function clearLockScreenArtworkCache(): Promise<void> {
  resolvedCache.clear();
  artDirReady = false;
  if (Platform.OS === 'web') return;
  try {
    const LegacyFS = await import('expo-file-system/legacy');
    const baseDir = LegacyFS.cacheDirectory;
    if (!baseDir) return;
    const artDir = `${baseDir}lw_lockart/`;
    await LegacyFS.deleteAsync(artDir, { idempotent: true }).catch(() => {});
  } catch {
    // Ignore cleanup errors
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { Platform } from 'react-native';
import { AppLanguage, getStrings } from '../i18n/strings';
import { Track } from '../types/music';
import {
  cleanMediaTitle,
  deriveAmbientPalette,
  parseEmbeddedAudioMetadata,
  parseMetadataFromFilename,
} from './audioMetadata';
import { isCompleteMediaStoreListing } from './playbackState';

// v3 keys ensure full-file embedded metadata + local MediaStore albumart refresh cleanly!
const IMPORTED_TRACKS_KEY = 'lyricwave:imported_tracks:v3';
const SCANNED_TRACKS_KEY = 'lyricwave:scanned_tracks:v3';
const FAVORITES_KEY = 'lyricwave:favorites:v1';
const MAX_MEDIA_LIBRARY_PAGES = 50; // Up to 25,000 tracks at 500/page

let embeddedArtDirReady = false;
const lastSavedJsonByKey = new Map<string, string>();

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Persist embedded `data:image/...;base64,...` cover art to local app `documentDirectory`
 * so `AsyncStorage` only stores compact `file://` URIs and never hits Android's ~2MB
 * SQLite `CursorWindow` overflow. Stored under `documentDirectory` (not `cacheDirectory`)
 * so clearing temporary lock-screen artwork cache never deletes library jackets.
 */
async function persistEmbeddedArtworkToFile(
  trackId: string,
  dataUri: string
): Promise<string> {
  if (Platform.OS === 'web') return dataUri;
  const match = dataUri.match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i);
  if (!match) return dataUri;
  try {
    const LegacyFS = await import('expo-file-system/legacy');
    const baseDir = LegacyFS.documentDirectory || LegacyFS.cacheDirectory;
    if (!baseDir) return dataUri;
    const artDir = `${baseDir}lw_embedded_art/`;
    if (!embeddedArtDirReady) {
      await LegacyFS.makeDirectoryAsync(artDir, { intermediates: true }).catch(() => {});
      embeddedArtDirReady = true;
    }
    const subtype = match[1].toLowerCase();
    const ext = subtype.includes('png') ? 'png' : subtype.includes('webp') ? 'webp' : 'jpg';
    const hash = hashString(`${trackId}:${dataUri.length}:${match[2].slice(0, 48)}`);
    const destUri = `${artDir}emb_${hash}.${ext}`;
    const info: any = await LegacyFS.getInfoAsync(destUri).catch(() => ({ exists: false }));
    if (!info.exists || (typeof info.size === 'number' && info.size <= 0)) {
      await LegacyFS.writeAsStringAsync(destUri, match[2], {
        encoding: LegacyFS.EncodingType.Base64,
      });
    }
    return destUri;
  } catch {
    return dataUri;
  }
}

async function compactTracksForStorage(tracks: Track[]): Promise<Track[]> {
  const out: Track[] = [];
  for (const raw of tracks) {
    const clean = sanitizeTrackEmbeddedOnly(raw);
    if (
      clean.artworkUri &&
      /^data:image\/[a-z0-9+.-]+;base64,/i.test(clean.artworkUri)
    ) {
      const fileUri = await persistEmbeddedArtworkToFile(clean.id, clean.artworkUri);
      out.push({ ...clean, artworkUri: fileUri });
    } else {
      out.push(clean);
    }
  }
  return out;
}

/**
 * Strictly validate that a URI points to a real, playable local audio resource.
 * Rejects empty strings, remote HTTP/HTTPS URLs, and legacy/synthetic URIs.
 */
export function isValidPlayableTrackUri(uri: string | undefined | null): boolean {
  if (typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed) return false;
  if (/^(https?|demo):\/\//i.test(trimmed)) return false;
  if (Platform.OS === 'web') {
    return /^(blob:|data:audio\/|file:\/\/|content:\/\/)/i.test(trimmed);
  }
  return /^(file:\/\/|content:\/\/|ph:\/\/|assets-library:\/\/)/i.test(trimmed);
}

/**
 * Strictly disallow remote HTTP/HTTPS artwork URLs from being saved or loaded.
 * Only artwork embedded directly inside the music file (`data:` or local `file:`) is permitted.
 */
export function sanitizeTrackEmbeddedOnly(track: Track): Track {
  const isRemoteArt =
    typeof track.artworkUri === 'string' &&
    /^https?:\/\//i.test(track.artworkUri.trim());
  return {
    ...track,
    title: cleanMediaTitle(track.title) || track.title,
    artworkUri: isRemoteArt ? undefined : track.artworkUri,
    artworkIsEmbedded: isRemoteArt ? false : Boolean(track.artworkIsEmbedded && track.artworkUri),
  };
}

export async function loadSavedImportedTracks(): Promise<Track[]> {
  try {
    const raw = await AsyncStorage.getItem(IMPORTED_TRACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(sanitizeTrackEmbeddedOnly) : [];
  } catch {
    return [];
  }
}

export async function saveImportedTracks(tracks: Track[]): Promise<void> {
  try {
    const compacted = await compactTracksForStorage(tracks);
    const json = JSON.stringify(compacted);
    if (lastSavedJsonByKey.get(IMPORTED_TRACKS_KEY) === json) return;
    await AsyncStorage.setItem(IMPORTED_TRACKS_KEY, json);
    lastSavedJsonByKey.set(IMPORTED_TRACKS_KEY, json);
  } catch {
    // Ignore quota / CursorWindow failures without wiping existing saved tracks
  }
}

export async function loadSavedScannedTracks(): Promise<Track[]> {
  try {
    const raw = await AsyncStorage.getItem(SCANNED_TRACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(sanitizeTrackEmbeddedOnly) : [];
  } catch {
    return [];
  }
}

export async function saveScannedTracks(tracks: Track[]): Promise<void> {
  try {
    const compacted = await compactTracksForStorage(tracks);
    const json = JSON.stringify(compacted);
    if (lastSavedJsonByKey.get(SCANNED_TRACKS_KEY) === json) return;
    await AsyncStorage.setItem(SCANNED_TRACKS_KEY, json);
    lastSavedJsonByKey.set(SCANNED_TRACKS_KEY, json);
  } catch {
    // Ignore quota / CursorWindow failures without wiping existing saved tracks
  }
}

export async function loadFavoriteIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveFavoriteIds(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(ids));
  } catch {
    // Ignore
  }
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Read FULL audio file bytes (for files <= 18MB) so trailing MP4 `moov` atoms
 * (`covr`, `©ART`, `©nam`, `©wrt`) and trailing ID3v1 tags are ALWAYS found!
 * Falls back to header+tail chunks or `expo-file-system/legacy`.
 */
async function readAudioHeaderBytes(uri: string, maxBytes = 18 * 1024 * 1024): Promise<Uint8Array | null> {
  if (!uri) return null;

  if (Platform.OS === 'web') {
    try {
      const res = await fetch(uri);
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf.slice(0, maxBytes));
    } catch {
      return null;
    }
  }

  // Primary: Official Expo SDK 58 `File` API via arrayBuffer() (reads trailing moov too!)
  try {
    const { File } = await import('expo-file-system');
    const file = new File(uri);
    const info = (file as any).size;
    if (!info || info <= maxBytes) {
      const ab = await file.arrayBuffer();
      if (ab && ab.byteLength > 0) {
        return new Uint8Array(ab);
      }
    } else {
      const stream = file.readableStream();
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      const cap = 4 * 1024 * 1024;
      try {
        while (total < cap) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          chunks.push(value);
          total += value.byteLength;
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      if (total > 0) {
        const combined = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          combined.set(c, offset);
          offset += c.byteLength;
        }
        return combined;
      }
    }
  } catch {
    // Fall through to official legacy subpath
  }

  // Secondary fallback: Official `expo-file-system/legacy` subpath (read full file for trailing moov)
  try {
    const LegacyFS = await import('expo-file-system/legacy');
    try {
      const b64 = await LegacyFS.readAsStringAsync(uri, {
        encoding: LegacyFS.EncodingType.Base64,
      });
      if (b64) return base64ToBytes(b64);
    } catch {
      if (LegacyFS.cacheDirectory) {
        const tempPath = `${LegacyFS.cacheDirectory}lw_meta_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 7)}.tmp`;
        try {
          await LegacyFS.copyAsync({ from: uri, to: tempPath });
          const b64 = await LegacyFS.readAsStringAsync(tempPath, {
            encoding: LegacyFS.EncodingType.Base64,
          });
          await LegacyFS.deleteAsync(tempPath, { idempotent: true }).catch(() => {});
          if (b64) return base64ToBytes(b64);
        } catch {
          await LegacyFS.deleteAsync(tempPath, { idempotent: true }).catch(() => {});
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

async function probeWebAudioDuration(uri: string): Promise<number> {
  if (Platform.OS !== 'web' || typeof Audio === 'undefined') return 0;
  return new Promise<number>((resolve) => {
    try {
      const audio = new Audio();
      audio.preload = 'metadata';
      const cleanup = () => {
        audio.src = '';
      };
      audio.onloadedmetadata = () => {
        const dur = Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0;
        cleanup();
        resolve(dur);
      };
      audio.onerror = () => {
        cleanup();
        resolve(0);
      };
      audio.src = uri;
      setTimeout(() => resolve(0), 3000);
    } catch {
      resolve(0);
    }
  });
}

function normalizeDurationSec(raw: number | null | undefined): number {
  if (!raw || !Number.isFinite(raw) || raw <= 0) return 0;
  // Android MediaStore sometimes returns milliseconds (e.g. 242000 for a 4:02 song)
  if (raw > 36000) return Math.round(raw / 1000);
  // Also handle values between 3600 and 36000 (e.g. 30-600min unlikely for songs -> likely ms for <36s)
  return Math.round(raw);
}

/**
 * Fallback duration probe using `expo-audio` only when MediaStore & file tags both report 0.
 */
async function probeNativeAudioDurationSec(uri: string): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    const ExpoAudio = await import('expo-audio');
    if (typeof ExpoAudio.createAudioPlayer !== 'function') return 0;
    const p = ExpoAudio.createAudioPlayer({ uri });
    try {
      for (let i = 0; i < 12; i++) {
        if (typeof p.duration === 'number' && p.duration > 0) {
          return Math.round(p.duration);
        }
        await new Promise((r) => setTimeout(r, 80));
      }
      return 0;
    } finally {
      try {
        p.remove?.();
      } catch {
        // Ignore
      }
    }
  } catch {
    return 0;
  }
}

async function enrichTrackFromEmbeddedFile(track: Track, mediaStoreId?: string): Promise<void> {
  const bytes = await readAudioHeaderBytes(track.uri);
  if (bytes) {
    const meta = parseEmbeddedAudioMetadata(bytes);
    if (meta.title) track.title = cleanMediaTitle(meta.title) || meta.title;
    if (meta.artist) track.artist = meta.artist;
    if (meta.composer) track.composer = meta.composer;
    if (meta.album) track.album = meta.album;
    if (meta.isrc) track.isrc = meta.isrc;
    if (meta.embeddedLyrics) track.embeddedLyrics = meta.embeddedLyrics;
    if (meta.durationSec && meta.durationSec > 0 && track.durationSec <= 0) {
      track.durationSec = meta.durationSec;
    }
    if (meta.artworkDataUri) {
      track.artworkUri = await persistEmbeddedArtworkToFile(
        track.id,
        meta.artworkDataUri
      );
      track.artworkIsEmbedded = true;
    }
    track.palette = deriveAmbientPalette(`${track.artist}-${track.title}`);
  }

  // On Android, fallback to local device MediaStore embedded album art URI (100% local on-device storage)
  if (!track.artworkUri && Platform.OS === 'android' && mediaStoreId && /^\d+$/.test(mediaStoreId)) {
    track.artworkUri = `content://media/external/audio/media/${mediaStoreId}/albumart`;
    track.artworkIsEmbedded = true;
  }

  // Ensure true duration is NEVER left at 0:00
  if (!track.durationSec || track.durationSec <= 0) {
    const probed = await probeNativeAudioDurationSec(track.uri);
    if (probed > 0) {
      track.durationSec = probed;
    }
  }
}

/**
 * Detect call recordings & voice-recorder memos so they are automatically excluded
 * from scanned local music libraries without accidentally filtering real songs
 * (e.g. "Call Me Maybe", "Calling", "Recall").
 */
const EXCLUDED_RECORDING_PATH_RE =
  /(?:^|[\\/])(?:calls?|call[_\s-]*recordings?|call[_\s-]*rec|recordings?[\\/]calls?|voice[_\s-]*recorder|sound[_\s-]*recorder|miui[\\/]sound_recorder|acr|cubecall|callrecorder|通話録音|通話|ボイスレコーダー|音声録音|録音)(?:[\\/]|$)/i;

const EXCLUDED_RECORDING_NAME_RE =
  /^(?:call[_\s-]*rec(?:ording)?|voice[_\s-]*rec(?:ording)?|call\s+recording|通話録音|通話[_\s-]|ボイスレコーダー|新規録音|音声録音|録音[_\s-\d])/i;

const EXCLUDED_RECORDING_ANYWHERE_RE =
  /(?:call[_\s-]*recording|通話録音|ボイスレコーダー|cubecall|\bacr[_\s-]*\d{4})/i;

export function isExcludedRecordingTrack(track: {
  uri?: string;
  fileName?: string;
  title?: string;
  album?: string;
}): boolean {
  let decodedUri = '';
  if (track.uri) {
    try {
      decodedUri = decodeURIComponent(track.uri);
    } catch {
      decodedUri = track.uri;
    }
  }
  const fileName = (track.fileName || '').trim();
  const title = (track.title || '').trim();
  const album = (track.album || '').trim();

  if (decodedUri && EXCLUDED_RECORDING_PATH_RE.test(decodedUri)) return true;
  if (album && EXCLUDED_RECORDING_PATH_RE.test(`/${album}/`)) return true;
  if (fileName && (EXCLUDED_RECORDING_NAME_RE.test(fileName) || EXCLUDED_RECORDING_ANYWHERE_RE.test(fileName))) {
    return true;
  }
  if (title && (EXCLUDED_RECORDING_NAME_RE.test(title) || EXCLUDED_RECORDING_ANYWHERE_RE.test(title))) {
    return true;
  }
  return false;
}

/**
 * Remove any previously scanned/imported tracks that no longer exist on disk.
 * For Android MediaStore `content://` tracks, pass `liveMediaStoreIds` (when available)
 * so deleted MediaStore entries are pruned reliably as well.
 */
export type MediaStoreAvailability =
  | { status: 'ok'; ids: Set<string> }
  | { status: 'permission_denied' }
  | { status: 'incomplete' };

export interface PruneTracksOptions {
  mediaStorePermissionDenied?: boolean;
}

export async function pruneMissingLocalTracks(
  tracks: Track[],
  liveMediaStoreIds?: Set<string>,
  options?: PruneTracksOptions
): Promise<{ tracks: Track[]; removedIds: string[] }> {
  if (tracks.length === 0) {
    return { tracks, removedIds: [] };
  }

  let FileClass: any = null;
  let LegacyFS: any = null;
  if (Platform.OS !== 'web') {
    try {
      const mod = await import('expo-file-system');
      FileClass = mod?.File ?? null;
    } catch {
      // Optional fallback below
    }
    try {
      LegacyFS = await import('expo-file-system/legacy');
    } catch {
      // Optional
    }
  }

  const checkUriExists = async (uri: string): Promise<boolean> => {
    if (!isValidPlayableTrackUri(uri)) return false;
    if (Platform.OS === 'web') return true;
    // Non-file content:// URIs are validated via liveMediaStoreIds / mediaStorePermissionDenied
    if (!uri.startsWith('file://')) return true;
    try {
      if (FileClass) {
        const f = new FileClass(uri);
        if (typeof f.exists === 'boolean') {
          if (!f.exists) return false;
          if (typeof f.size === 'number' && f.size <= 0) return false;
          return true;
        }
      }
    } catch {
      // Try legacy fallback
    }
    try {
      if (LegacyFS && typeof LegacyFS.getInfoAsync === 'function') {
        const info = await LegacyFS.getInfoAsync(uri);
        if (!info?.exists) return false;
        if (typeof info.size === 'number' && info.size <= 0) return false;
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  const kept: Track[] = [];
  const removedIds: string[] = [];

  for (const track of tracks) {
    if (!isValidPlayableTrackUri(track.uri)) {
      removedIds.push(track.id);
      continue;
    }
    if (track.source === 'media_library' && isExcludedRecordingTrack(track)) {
      removedIds.push(track.id);
      continue;
    }
    if (track.source === 'media_library' && options?.mediaStorePermissionDenied) {
      removedIds.push(track.id);
      continue;
    }
    if (
      track.source === 'media_library' &&
      liveMediaStoreIds &&
      !liveMediaStoreIds.has(track.id)
    ) {
      removedIds.push(track.id);
      continue;
    }
    const exists = await checkUriExists(track.uri);
    if (!exists) {
      removedIds.push(track.id);
      continue;
    }
    kept.push(track);
  }

  return { tracks: kept, removedIds };
}

/**
 * Lightweight MediaStore availability + ID check used silently on app startup
 * (NEVER prompts for permissions!) to verify tracks are genuinely playable.
 */
export async function verifyMediaStoreAvailabilitySilently(): Promise<MediaStoreAvailability> {
  if (Platform.OS === 'web') return { status: 'incomplete' };
  try {
    const LegacyMediaLibrary = await import('expo-media-library/legacy');
    const perm = await LegacyMediaLibrary.getPermissionsAsync(false, ['audio']);
    if (!perm.granted && perm.status !== 'granted') {
      return { status: 'permission_denied' };
    }
    const ids = new Set<string>();
    let after: string | undefined;
    let hasNextPage = false;
    let hitPageCap = false;
    for (let pageIdx = 0; pageIdx < MAX_MEDIA_LIBRARY_PAGES; pageIdx++) {
      const page = await LegacyMediaLibrary.getAssetsAsync({
        mediaType: 'audio',
        first: 500,
        after,
      });
      for (const asset of page.assets || []) {
        if (!isValidPlayableTrackUri(asset.uri)) continue;
        const parsedName = parseMetadataFromFilename(asset.filename || '');
        if (
          isExcludedRecordingTrack({
            uri: asset.uri,
            fileName: asset.filename,
            title: parsedName.title,
          })
        ) {
          continue;
        }
        ids.add(`media-${asset.id}`);
      }
      const rawHasNext = Boolean(page.hasNextPage);
      if (!rawHasNext) {
        hasNextPage = false;
        break;
      }
      if (!page.endCursor || page.endCursor === after || pageIdx === MAX_MEDIA_LIBRARY_PAGES - 1) {
        hasNextPage = true;
        hitPageCap = true;
        break;
      }
      hasNextPage = true;
      after = page.endCursor;
    }
    if (
      !isCompleteMediaStoreListing({
        gotListing: true,
        hitPageCap,
        hasNextPage,
      })
    ) {
      return { status: 'incomplete' };
    }
    return { status: 'ok', ids };
  } catch {
    return { status: 'incomplete' };
  }
}

/**
 * Lightweight MediaStore ID check retained for callers expecting `Set<string> | null`.
 */
export async function fetchExistingMediaStoreIdsSilently(): Promise<Set<string> | null> {
  const res = await verifyMediaStoreAvailabilitySilently();
  return res.status === 'ok' ? res.ids : null;
}

/**
 * Scan local device audio library using official SDK 58 APIs.
 * - Reads real MediaStore duration (checks `expo-media-library/legacy` + `Query` + `getInfo()` + file header + `expo-audio`)
 * - Automatically excludes call recordings / voice recorder memos
 * - Reads embedded cover artwork (`APIC` / `covr` / `PICTURE`), artist, composer, album straight from the music file!
 * - NEVER downloads or saves online jacket artwork!
 */
export async function scanDeviceAudioLibrary(
  language: AppLanguage = 'ja'
): Promise<{
  tracks: Track[];
  liveIds?: Set<string>;
  excludedCount?: number;
  permissionDenied?: boolean;
  message: string;
}> {
  const s = getStrings(language);
  if (Platform.OS === 'web') {
    return {
      tracks: [],
      message: s.scanWebHint,
    };
  }

  let scanned: Track[] = [];
  let permissionDenied = false;
  let excludedCount = 0;
  const liveIds = new Set<string>();
  let gotListing = false;
  let hitPageCap = false;
  let hasNextPage = false;
  let fallbackLimitHit = false;

  // Prefer official `expo-media-library/legacy` first on Android because `getAssetsAsync`
  // reliably populates `duration` (seconds) and `file://` / `content://` URIs from MediaStore!
  try {
    const LegacyMediaLibrary = await import('expo-media-library/legacy');
    const perm = await LegacyMediaLibrary.requestPermissionsAsync(false, ['audio']);
    if (!perm.granted && perm.status !== 'granted') {
      permissionDenied = true;
    } else {
      gotListing = true;
      let after: string | undefined;
      for (let pageIdx = 0; pageIdx < MAX_MEDIA_LIBRARY_PAGES; pageIdx++) {
        const page = await LegacyMediaLibrary.getAssetsAsync({
          mediaType: 'audio',
          first: 500,
          after,
        });
        for (const asset of page.assets || []) {
          const parsedName = parseMetadataFromFilename(asset.filename || 'Unknown.mp3');
          if (
            isExcludedRecordingTrack({
              uri: asset.uri,
              fileName: asset.filename,
              title: parsedName.title,
            })
          ) {
            excludedCount += 1;
            continue;
          }
          const trackId = `media-${asset.id}`;
          liveIds.add(trackId);
          scanned.push({
            id: trackId,
            title: parsedName.title,
            artist: parsedName.artist,
            album: '',
            durationSec: normalizeDurationSec(asset.duration),
            uri: asset.uri,
            palette: deriveAmbientPalette(`${parsedName.artist}-${parsedName.title}`),
            source: 'media_library',
            fileName: asset.filename,
            addedAt: asset.creationTime || Date.now(),
          });
        }
        const rawHasNext = Boolean(page.hasNextPage);
        if (!rawHasNext) {
          hasNextPage = false;
          break;
        }
        if (!page.endCursor || page.endCursor === after || pageIdx === MAX_MEDIA_LIBRARY_PAGES - 1) {
          hasNextPage = true;
          hitPageCap = true;
          break;
        }
        hasNextPage = true;
        after = page.endCursor;
      }
    }
  } catch {
    // Fall back to SDK 58 class-based Query API
    try {
      const { AssetField, MediaType, Query, requestPermissionsAsync } = await import(
        'expo-media-library'
      );
      const perm = await requestPermissionsAsync(false, ['audio']);
      if (!perm.granted && perm.status !== 'granted') {
        permissionDenied = true;
      } else {
        gotListing = true;
        const assets = await new Query()
          .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
          .limit(500)
          .exe();
        if (assets.length >= 500) {
          fallbackLimitHit = true;
        }

        for (const asset of assets) {
          try {
            const [info, filenameRaw, uriRaw, durationRaw, creationRaw] = await Promise.all([
              asset.getInfo().catch(() => null),
              asset.getFilename().catch(() => 'Unknown.mp3'),
              asset.getUri().catch(() => asset.id),
              asset.getDuration().catch(() => 0),
              asset.getCreationTime().catch(() => null),
            ]);

            const uri = (info as any)?.uri || uriRaw || asset.id;
            if (!uri) continue;

            const filename = (info as any)?.filename || filenameRaw || 'Unknown.mp3';
            const parsedName = parseMetadataFromFilename(filename);
            if (isExcludedRecordingTrack({ uri, fileName: filename, title: parsedName.title })) {
              excludedCount += 1;
              continue;
            }
            const rawDur = (info as any)?.duration || durationRaw || 0;
            const creationMs =
              typeof creationRaw === 'number' && creationRaw > 0
                ? creationRaw < 1e12
                  ? creationRaw * 1000
                  : creationRaw
                : Date.now();

            const trackId = `media-${asset.id}`;
            liveIds.add(trackId);
            scanned.push({
              id: trackId,
              title: parsedName.title,
              artist: parsedName.artist,
              album: '',
              durationSec: normalizeDurationSec(rawDur),
              uri,
              palette: deriveAmbientPalette(`${parsedName.artist}-${parsedName.title}`),
              source: 'media_library',
              fileName: filename,
              addedAt: creationMs,
            });
          } catch {
            // Skip unreadable single asset safely
          }
        }
      }
    } catch (err) {
      return {
        tracks: [],
        message: `${s.scanFailedPrefix}${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (permissionDenied) {
    return {
      tracks: [],
      permissionDenied: true,
      message: s.scanPermissionDenied,
    };
  }

  // Extract embedded artwork, title, artist, composer, album & true duration directly from files
  // Process in small concurrent batches (2 at a time) so memory stays lean on Android while reading full files
  for (let i = 0; i < scanned.length; i += 2) {
    const slice = scanned.slice(i, i + 2);
    await Promise.allSettled(
      slice.map((track) => {
        const rawId = track.id.replace(/^media-/, '');
        const numericId = rawId.match(/(\d+)$/)?.[1];
        return enrichTrackFromEmbeddedFile(track, numericId);
      })
    );
  }

  // Also filter out any track whose URI is unplayable or whose embedded tags identify it as a call recording
  const finalTracks: Track[] = [];
  for (const track of scanned) {
    if (!isValidPlayableTrackUri(track.uri) || isExcludedRecordingTrack(track)) {
      excludedCount += 1;
      liveIds.delete(track.id);
      continue;
    }
    finalTracks.push(sanitizeTrackEmbeddedOnly(track));
  }
  const { tracks: verifiedTracks } = await pruneMissingLocalTracks(finalTracks, undefined);
  const verifiedIds = new Set(verifiedTracks.map((t) => t.id));
  for (const id of Array.from(liveIds)) {
    if (!verifiedIds.has(id)) liveIds.delete(id);
  }

  const listingComplete = isCompleteMediaStoreListing({
    gotListing,
    hitPageCap,
    hasNextPage,
    fallbackLimitHit,
  });

  return {
    tracks: verifiedTracks,
    liveIds: listingComplete ? liveIds : undefined,
    excludedCount,
    message:
      verifiedTracks.length > 0
        ? s.scanLoadedCount(verifiedTracks.length)
        : s.scanNoAudioFound,
  };
}

/**
 * Manual audio file import via expo-document-picker (supports Android, iOS, and Web).
 * ONLY extracts embedded artwork/metadata directly from the audio file itself!
 */
export async function pickAndImportAudioFiles(): Promise<Track[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['audio/*'],
    multiple: true,
    copyToCacheDirectory: Platform.OS !== 'web',
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return [];
  }

  const imported: Track[] = [];
  for (const asset of result.assets) {
    const fileName = asset.name || 'Imported Audio.mp3';
    const fallback = parseMetadataFromFilename(fileName);
    const track: Track = {
      id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: fallback.title,
      artist: fallback.artist,
      album: '',
      durationSec: Platform.OS === 'web' ? await probeWebAudioDuration(asset.uri) : 0,
      uri: asset.uri,
      palette: deriveAmbientPalette(`${fallback.artist}-${fallback.title}`),
      source: 'imported',
      fileName,
      addedAt: Date.now(),
    };
    await enrichTrackFromEmbeddedFile(track);
    if (isValidPlayableTrackUri(track.uri)) {
      imported.push(sanitizeTrackEmbeddedOnly(track));
    }
  }

  if (Platform.OS === 'web') return imported;
  const { tracks: verified } = await pruneMissingLocalTracks(imported);
  return verified;
}

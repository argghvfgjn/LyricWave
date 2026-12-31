import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import {
  clearAllLyricsCache,
  getLyricsCacheStats,
  getTrackLyricsOffsetMs,
  removeCachedLyrics,
  saveCachedLyrics,
  setTrackLyricsOffsetMs,
} from '../lyrics/cache';
import { AppLanguage, getStrings } from '../i18n/strings';
import {
  computeLyricsFingerprint,
  fetchLyricsForTrack,
  parseCustomLyricsInput,
} from '../lyrics/engine';
import { clearFuriganaMemoryCache } from '../lyrics/katakana';
import { CachedLyricsEntry } from '../lyrics/types';
import {
  cleanMediaTitle,
  isPlaceholderArtist,
} from '../services/audioMetadata';
import { isTrackBlacklisted } from '../services/blacklist';
import {
  formatLocalDateKey,
  getOrCreateTodayPlaylist,
  loadDailyPickHistory,
  saveDailyPickHistory,
  selectDailyPlaylist,
} from '../services/dailyPick';
import {
  isExcludedRecordingTrack,
  isValidPlayableTrackUri,
  loadFavoriteIds,
  loadSavedImportedTracks,
  loadSavedScannedTracks,
  pickAndImportAudioFiles,
  pruneMissingLocalTracks,
  saveFavoriteIds,
  saveImportedTracks,
  saveScannedTracks,
  scanDeviceAudioLibrary,
  verifyMediaStoreAvailabilitySilently,
} from '../services/localLibrary';
import {
  clearLockScreenArtworkCache,
  getCachedLockScreenArtworkUrl,
  getLockScreenArtworkCacheCount,
  resolveLockScreenArtworkUrl,
} from '../services/lockScreenArtwork';
import {
  buildNativeUpcomingWindow,
  computeNativeTopUpTracks,
  MAX_NATIVE_HISTORY,
  shuffleTracksCopy,
} from '../services/playbackQueue';
import { reconcileNativePlayingStatus } from '../services/playbackState';
import {
  measureDisplayRefreshRate,
  resolveEffectiveRefreshRateHz,
} from '../services/displayRefreshRate';
import {
  DailyPickResult,
  Playlist,
  RefreshRatePreset,
  RepeatMode,
  Track,
} from '../types/music';

export type MainCategoryTab = 'daily' | 'favorites' | 'playlists' | 'tracks' | 'artists' | 'folders';

const SHOW_FURIGANA_KEY = 'lyricwave:show_furigana:v1';
const PLAYER_TAB_KEY = 'lyricwave:player_tab:v1';
const TABLET_SPLIT_SCREEN_KEY = 'lyricwave:tablet_split_screen:v1';
const LIGHTWEIGHT_MODE_KEY = 'lyricwave:lightweight_mode:v1';
const DYNAMIC_BACKDROP_BETA_KEY = 'lyricwave:dynamic_backdrop_beta:v1';
const REFRESH_RATE_PRESET_KEY = 'lyricwave:refresh_rate_preset:v1';
const APP_LANGUAGE_KEY = 'lyricwave:app_language:v1';
const MAIN_TAB_KEY = 'lyricwave:main_tab:v1';
const PLAYLISTS_KEY = 'lyricwave:playlists:v1';
const DELETED_TRACKS_KEY = 'lyricwave:deleted_tracks:v1';

const VALID_MAIN_TABS = new Set<MainCategoryTab>([
  'daily',
  'favorites',
  'playlists',
  'tracks',
  'artists',
  'folders',
]);

const LOCK_SCREEN_OPTIONS = {
  showNextTrack: true,
  showPreviousTrack: true,
  showSeekForward: false,
  showSeekBackward: false,
};

export type LyricsLoadStatus = 'idle' | 'loading' | 'ready' | 'not_found' | 'error';

export interface LyricsState {
  status: LyricsLoadStatus;
  trackId?: string;
  data: CachedLyricsEntry | null;
  fromCache: boolean;
  phase2Triggered: boolean;
  evaluatedCount: number;
  rejectedCount: number;
  diagnostics: string[];
}

interface PlaybackPositionContextValue {
  positionMs: number;
  durationMs: number;
}

interface PlayerContextValue {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  positionRef: React.MutableRefObject<number>;
  seekNonce: number;
  queue: Track[];
  history: Track[];
  favorites: Set<string>;
  playlists: Playlist[];
  deletedTracks: Track[];
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  showFurigana: boolean;
  tabletSplitScreen: boolean;
  lightweightMode: boolean;
  dynamicBackdropBeta: boolean;
  refreshRatePreset: RefreshRatePreset;
  detectedRefreshRateHz: number;
  effectiveRefreshRateHz: number;
  language: AppLanguage;
  isPlayerOpen: boolean;
  playerOpenNonce: number;
  playerTab: 'artwork' | 'lyrics' | 'queue';
  lyricsState: LyricsState;
  lyricsOffsetMs: number;
  lyricsStatusNotice: string | null;
  dailyPick: DailyPickResult | null;
  cacheCount: number;
  artworkCacheCount: number;
  scanStatusMessage: string | null;
  isScanning: boolean;
  openPlayer: (tab?: 'artwork' | 'lyrics' | 'queue') => void;
  closePlayer: () => void;
  setPlayerTab: (tab: 'artwork' | 'lyrics' | 'queue') => void;
  playTrack: (track: Track, customQueue?: Track[]) => void;
  playTrackList: (list: Track[], startIndex?: number) => void;
  togglePlayPause: () => void;
  seekToMs: (ms: number) => void;
  playNext: () => void;
  playPrevious: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  toggleAutoplay: () => void;
  toggleFurigana: () => void;
  setShowFurigana: (enabled: boolean) => void;
  setTabletSplitScreen: (enabled: boolean) => void;
  setLightweightMode: (enabled: boolean) => void;
  setDynamicBackdropBeta: (enabled: boolean) => void;
  setRefreshRatePreset: (preset: RefreshRatePreset) => void;
  setLanguage: (lang: AppLanguage) => void;
  createPlaylist: (name: string) => Playlist | null;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  deleteTrack: (trackId: string) => void;
  restoreDeletedTrack: (trackId: string) => void;
  restoreAllDeletedTracks: () => void;
  toggleFavorite: (trackId: string) => void;
  moveQueueItem: (fromIdx: number, toIdx: number) => void;
  removeQueueItem: (index: number) => void;
  addTrackToQueue: (track: Track) => void;
  clearHistory: () => void;
  refreshCurrentLyrics: () => Promise<void>;
  refetchAlternativeLyrics: () => Promise<void>;
  adjustLyricsOffsetMs: (deltaMs: number) => void;
  resetLyricsOffsetMs: () => void;
  importCustomLyricsFromText: (rawText: string, fileName?: string) => Promise<boolean>;
  revertCustomLyrics: () => Promise<void>;
  clearLyricsStatusNotice: () => void;
  scanLocalMusic: () => Promise<void>;
  importLocalMusic: () => Promise<void>;
  clearCache: () => Promise<void>;
  refreshCacheStats: () => Promise<void>;
  rerollDailyPickForTest?: () => Promise<void>;
}

const INITIAL_LYRICS_STATE: LyricsState = {
  status: 'idle',
  data: null,
  fromCache: false,
  phase2Triggered: false,
  evaluatedCount: 0,
  rejectedCount: 0,
  diagnostics: [],
};

const PlayerContext = createContext<PlayerContextValue | null>(null);
const MainTabContext = createContext<{
  mainTab: MainCategoryTab;
  setMainTab: (tab: MainCategoryTab) => void;
}>({
  mainTab: 'tracks',
  setMainTab: () => {},
});
const PlaybackPositionContext = createContext<PlaybackPositionContextValue>({
  positionMs: 0,
  durationMs: 0,
});

function triggerLightHaptic() {
  if (Platform.OS !== 'web') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

function toNativeAudioSource(track: Track, preResolvedArtworkUrl?: string) {
  const artworkUrl =
    preResolvedArtworkUrl !== undefined
      ? preResolvedArtworkUrl
      : getCachedLockScreenArtworkUrl(track);
  const durationMs =
    track.durationSec && track.durationSec > 0
      ? Math.round(track.durationSec * 1000)
      : undefined;
  return {
    uri: track.uri,
    name: track.title || 'Unknown Track',
    id: track.id,
    title: track.title || 'Unknown Track',
    artist: track.artist || 'Unknown Artist',
    ...(track.album ? { albumTitle: track.album } : {}),
    ...(artworkUrl ? { artworkUrl } : {}),
    ...(durationMs ? { durationMs } : {}),
  };
}

function mapRepeatToNativeLoop(mode: RepeatMode): 'none' | 'single' | 'all' {
  if (mode === 'one') return 'single';
  if (mode === 'all') return 'all';
  return 'none';
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [seekNonce, setSeekNonce] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [queue, setQueue] = useState<Track[]>([]);
  const [history, setHistory] = useState<Track[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [deletedTracks, setDeletedTracks] = useState<Track[]>([]);
  const deletedTracksRef = useRef<Track[]>([]);
  const [mainTab, setMainTabState] = useState<MainCategoryTab>('tracks');
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [autoplay, setAutoplay] = useState(true);
  const [showFurigana, setShowFuriganaState] = useState(true);
  const [tabletSplitScreen, setTabletSplitScreenState] = useState(false);
  const [lightweightMode, setLightweightModeState] = useState(false);
  const [dynamicBackdropBeta, setDynamicBackdropBetaState] = useState(false);
  const [refreshRatePreset, setRefreshRatePresetState] = useState<RefreshRatePreset>('auto');
  const [detectedRefreshRateHz, setDetectedRefreshRateHz] = useState<number>(60);
  const [language, setLanguageState] = useState<AppLanguage>('ja');

  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [playerOpenNonce, setPlayerOpenNonce] = useState(0);
  const [playerTab, setPlayerTabState] = useState<'artwork' | 'lyrics' | 'queue'>('lyrics');

  const [lyricsState, setLyricsState] = useState<LyricsState>(INITIAL_LYRICS_STATE);
  const [lyricsOffsetMs, setLyricsOffsetMs] = useState(0);
  const [lyricsStatusNotice, setLyricsStatusNotice] = useState<string | null>(null);
  const lyricsOffsetRef = useRef(0);
  const excludedFingerprintsRef = useRef<Map<string, string[]>>(new Map());
  const lyricsStateRef = useRef<LyricsState>(INITIAL_LYRICS_STATE);
  lyricsStateRef.current = lyricsState;
  const [dailyPick, setDailyPick] = useState<DailyPickResult | null>(null);
  const [cacheCount, setCacheCount] = useState(0);
  const [artworkCacheCount, setArtworkCacheCount] = useState(0);
  const [scanStatusMessage, setScanStatusMessage] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  // Refs for persistent native AudioPlaylist (keeps Android MediaSession & foreground service alive!)
  const nativePlaylistRef = useRef<any>(null);
  const nativeSubscriptionsRef = useRef<Array<{ remove?: () => void }>>([]);
  const nativeLockScreenActiveRef = useRef(false);
  const nativePlaylistErroredRef = useRef(false);
  const consecutiveErrorCountRef = useRef(0);
  const nativeTracksRef = useRef<Track[]>([]);
  const nativeCurrentIndexRef = useRef(0);
  const isAppForegroundRef = useRef(AppState.currentState === 'active' || AppState.currentState === 'unknown');
  const isProgrammaticOpRef = useRef(false);
  const autoPlayWantedRef = useRef(false);
  const autoPlayRetryCountRef = useRef(0);
  const autoPlayKickTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const playlistOpSeqRef = useRef(0);

  const clearAutoPlayKickTimers = useCallback(() => {
    for (const id of autoPlayKickTimersRef.current) {
      clearTimeout(id);
    }
    autoPlayKickTimersRef.current = [];
  }, []);
  const metadataSeqRef = useRef(0);
  const notificationPermRequestedRef = useRef(false);
  const audioModeConfiguredRef = useRef(false);

  // Web HTMLAudioElement ref
  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);

  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const seekIgnoreUntilRef = useRef(0);
  const pauseResumeIgnoreUntilRef = useRef(0);
  const playStateIgnoreUntilRef = useRef(0);
  const playStateExpectedRef = useRef(false);
  const currentTrackRef = useRef<Track | null>(currentTrack);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const queueRef = useRef<Track[]>(queue);
  const historyRef = useRef<Track[]>(history);
  const favoritesRef = useRef<Set<string>>(favorites);
  const playlistsRef = useRef<Playlist[]>(playlists);
  const repeatModeRef = useRef<RepeatMode>(repeatMode);
  const shuffleRef = useRef<boolean>(shuffle);
  const autoplayRef = useRef<boolean>(autoplay);
  const tracksRef = useRef<Track[]>(tracks);
  const languageRef = useRef<AppLanguage>(language);
  const lyricsRequestSeqRef = useRef(0);
  const lastStatePushRef = useRef(0);
  const persistedDurIdsRef = useRef<Set<string>>(new Set());

  currentTrackRef.current = currentTrack;
  isPlayingRef.current = isPlaying;
  durationRef.current = durationMs;
  queueRef.current = queue;
  historyRef.current = history;
  favoritesRef.current = favorites;
  playlistsRef.current = playlists;
  repeatModeRef.current = repeatMode;
  shuffleRef.current = shuffle;
  autoplayRef.current = autoplay;
  tracksRef.current = tracks;
  languageRef.current = language;

  const refreshCacheStats = useCallback(async () => {
    const [stats, artCount] = await Promise.all([
      getLyricsCacheStats(),
      getLockScreenArtworkCacheCount(),
    ]);
    setCacheCount(stats.count);
    setArtworkCacheCount(artCount);
  }, []);

  const setShowFurigana = useCallback((enabled: boolean) => {
    setShowFuriganaState(enabled);
    AsyncStorage.setItem(SHOW_FURIGANA_KEY, enabled ? 'true' : 'false').catch(() => {});
  }, []);

  const setTabletSplitScreen = useCallback((enabled: boolean) => {
    setTabletSplitScreenState(enabled);
    AsyncStorage.setItem(TABLET_SPLIT_SCREEN_KEY, enabled ? 'true' : 'false').catch(() => {});
  }, []);

  const setLightweightMode = useCallback((enabled: boolean) => {
    setLightweightModeState(enabled);
    AsyncStorage.setItem(LIGHTWEIGHT_MODE_KEY, enabled ? 'true' : 'false').catch(() => {});
  }, []);

  const setDynamicBackdropBeta = useCallback((enabled: boolean) => {
    setDynamicBackdropBetaState(enabled);
    AsyncStorage.setItem(DYNAMIC_BACKDROP_BETA_KEY, enabled ? 'true' : 'false').catch(() => {});
  }, []);

  const setRefreshRatePreset = useCallback((preset: RefreshRatePreset) => {
    setRefreshRatePresetState(preset);
    AsyncStorage.setItem(REFRESH_RATE_PRESET_KEY, String(preset)).catch(() => {});
  }, []);

  const effectiveRefreshRateHz = useMemo(
    () => resolveEffectiveRefreshRateHz(refreshRatePreset, detectedRefreshRateHz),
    [refreshRatePreset, detectedRefreshRateHz]
  );

  // Sample device maximum display refresh rate on mount
  useEffect(() => {
    let active = true;
    measureDisplayRefreshRate(32)
      .then((hz) => {
        if (active) setDetectedRefreshRateHz(hz);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setLanguage = useCallback((lang: AppLanguage) => {
    languageRef.current = lang;
    setLanguageState(lang);
    AsyncStorage.setItem(APP_LANGUAGE_KEY, lang).catch(() => {});
  }, []);

  const setMainTab = useCallback((tab: MainCategoryTab) => {
    setMainTabState(tab);
    AsyncStorage.setItem(MAIN_TAB_KEY, tab).catch(() => {});
  }, []);

  const persistPlaylists = useCallback((next: Playlist[]) => {
    AsyncStorage.setItem(PLAYLISTS_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const createPlaylist = useCallback(
    (name: string): Playlist | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const now = Date.now();
      const created: Playlist = {
        id: `pl-${now}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        trackIds: [],
        createdAt: now,
        updatedAt: now,
      };
      const next = [created, ...playlistsRef.current];
      playlistsRef.current = next;
      setPlaylists(next);
      persistPlaylists(next);
      return created;
    },
    [persistPlaylists]
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      const next = playlistsRef.current.filter((p) => p.id !== playlistId);
      playlistsRef.current = next;
      setPlaylists(next);
      persistPlaylists(next);
    },
    [persistPlaylists]
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      let changed = false;
      const next = playlistsRef.current.map((p) => {
        if (p.id !== playlistId) return p;
        if (p.trackIds.includes(trackId)) return p;
        changed = true;
        return {
          ...p,
          trackIds: [...p.trackIds, trackId],
          updatedAt: Date.now(),
        };
      });
      if (!changed) return;
      playlistsRef.current = next;
      setPlaylists(next);
      persistPlaylists(next);
    },
    [persistPlaylists]
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      const next = playlistsRef.current.map((p) => {
        if (p.id !== playlistId) return p;
        return {
          ...p,
          trackIds: p.trackIds.filter((id) => id !== trackId),
          updatedAt: Date.now(),
        };
      });
      playlistsRef.current = next;
      setPlaylists(next);
      persistPlaylists(next);
    },
    [persistPlaylists]
  );

  const setPlayerTab = useCallback((tab: 'artwork' | 'lyrics' | 'queue') => {
    setPlayerTabState(tab);
    AsyncStorage.setItem(PLAYER_TAB_KEY, tab).catch(() => {});
  }, []);

  const openPlayer = useCallback(
    (tab?: 'artwork' | 'lyrics' | 'queue') => {
      if (tab !== undefined) {
        setPlayerTab(tab);
      }
      setIsPlayerOpen(true);
      setPlayerOpenNonce((n) => n + 1);
    },
    [setPlayerTab]
  );

  const closePlayer = useCallback(() => {
    setIsPlayerOpen(false);
  }, []);

  const toggleFurigana = useCallback(() => {
    triggerLightHaptic();
    setShowFuriganaState((prev) => {
      const next = !prev;
      AsyncStorage.setItem(SHOW_FURIGANA_KEY, next ? 'true' : 'false').catch(() => {});
      return next;
    });
  }, []);

  // Configure persistent background audio session once on native platforms
  const ensureNativeAudioMode = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      const ExpoAudio = await import('expo-audio');
      if (!audioModeConfiguredRef.current) {
        if (typeof ExpoAudio.setIsAudioActiveAsync === 'function') {
          await ExpoAudio.setIsAudioActiveAsync(true).catch(() => {});
        }
        if (typeof ExpoAudio.setAudioModeAsync === 'function') {
          await ExpoAudio.setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: true,
            interruptionMode: 'doNotMixPersistent',
            allowsRecording: false,
            shouldRouteThroughEarpiece: false,
          }).catch(() => {});
        }
        audioModeConfiguredRef.current = true;
      }
      if (
        Platform.OS === 'android' &&
        !notificationPermRequestedRef.current &&
        typeof ExpoAudio.requestNotificationPermissionsAsync === 'function'
      ) {
        notificationPermRequestedRef.current = true;
        // Fire non-blockingly so tapping Play starts audio immediately without waiting on a dialog
        ExpoAudio.requestNotificationPermissionsAsync().catch(() => {});
      }
    } catch {
      // Ignore if native module unavailable in tests
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      import('expo-audio')
        .then((ExpoAudio) => {
          if (typeof ExpoAudio.setAudioModeAsync === 'function') {
            ExpoAudio.setAudioModeAsync({
              playsInSilentMode: true,
              shouldPlayInBackground: true,
              interruptionMode: 'doNotMixPersistent',
              allowsRecording: false,
              shouldRouteThroughEarpiece: false,
            })
              .then(() => {
                audioModeConfiguredRef.current = true;
              })
              .catch(() => {});
          }
          if (
            Platform.OS === 'android' &&
            !notificationPermRequestedRef.current &&
            typeof ExpoAudio.requestNotificationPermissionsAsync === 'function'
          ) {
            notificationPermRequestedRef.current = true;
            ExpoAudio.requestNotificationPermissionsAsync().catch(() => {});
          }
        })
        .catch(() => {});
    }
  }, []);

  // Load persisted local tracks, favorites, furigana & last active player tab
  useEffect(() => {
    let mounted = true;
    let prewarmTimer: ReturnType<typeof setTimeout> | null = null;
    let deferPruneTimer: ReturnType<typeof setTimeout> | null = null;
    (async () => {
      const [
        imported,
        scanned,
        favIds,
        rawFurigana,
        rawPlayerTab,
        rawSplitScreen,
        rawLightweight,
        rawDynamicBackdropBeta,
        rawRefreshPreset,
        rawLanguage,
        rawMainTab,
        rawPlaylists,
        rawDeletedTracks,
      ] = await Promise.all([
        loadSavedImportedTracks(),
        loadSavedScannedTracks(),
        loadFavoriteIds(),
        AsyncStorage.getItem(SHOW_FURIGANA_KEY).catch(() => null),
        AsyncStorage.getItem(PLAYER_TAB_KEY).catch(() => null),
        AsyncStorage.getItem(TABLET_SPLIT_SCREEN_KEY).catch(() => null),
        AsyncStorage.getItem(LIGHTWEIGHT_MODE_KEY).catch(() => null),
        AsyncStorage.getItem(DYNAMIC_BACKDROP_BETA_KEY).catch(() => null),
        AsyncStorage.getItem(REFRESH_RATE_PRESET_KEY).catch(() => null),
        AsyncStorage.getItem(APP_LANGUAGE_KEY).catch(() => null),
        AsyncStorage.getItem(MAIN_TAB_KEY).catch(() => null),
        AsyncStorage.getItem(PLAYLISTS_KEY).catch(() => null),
        AsyncStorage.getItem(DELETED_TRACKS_KEY).catch(() => null),
      ]);
      if (!mounted) return;

      if (rawFurigana === 'false') {
        setShowFuriganaState(false);
      } else {
        setShowFuriganaState(true);
      }
      if (rawSplitScreen === 'true') {
        setTabletSplitScreenState(true);
      }
      if (rawLightweight === 'true') {
        setLightweightModeState(true);
      }
      if (rawDynamicBackdropBeta === 'true') {
        setDynamicBackdropBetaState(true);
      }
      if (
        rawRefreshPreset === 'auto' ||
        rawRefreshPreset === '60' ||
        rawRefreshPreset === '90' ||
        rawRefreshPreset === '120' ||
        rawRefreshPreset === '144'
      ) {
        setRefreshRatePresetState(
          rawRefreshPreset === 'auto' ? 'auto' : (Number(rawRefreshPreset) as RefreshRatePreset)
        );
      }
      if (rawLanguage === 'en' || rawLanguage === 'ja') {
        languageRef.current = rawLanguage;
        setLanguageState(rawLanguage);
      }
      if (rawMainTab && VALID_MAIN_TABS.has(rawMainTab as MainCategoryTab)) {
        setMainTabState(rawMainTab as MainCategoryTab);
      }
      if (rawPlaylists) {
        try {
          const parsed = JSON.parse(rawPlaylists);
          if (Array.isArray(parsed)) {
            playlistsRef.current = parsed;
            setPlaylists(parsed);
          }
        } catch {
          // Ignore malformed persisted playlists
        }
      }
      if (rawPlayerTab === 'artwork' || rawPlayerTab === 'lyrics' || rawPlayerTab === 'queue') {
        setPlayerTabState(rawPlayerTab);
      }

      let loadedDeleted: Track[] = [];
      if (rawDeletedTracks) {
        try {
          const parsedDel = JSON.parse(rawDeletedTracks);
          if (Array.isArray(parsedDel)) {
            loadedDeleted = parsedDel;
            deletedTracksRef.current = parsedDel;
            setDeletedTracks(parsedDel);
          }
        } catch {
          // Ignore malformed persisted blacklist
        }
      }
      const seen = new Set<string>();
      const candidateMerged: Track[] = [];
      for (const item of [...imported, ...scanned]) {
        if (!isValidPlayableTrackUri(item.uri)) {
          continue;
        }
        if (item.source === 'media_library' && isExcludedRecordingTrack(item)) {
          continue;
        }
        if (isTrackBlacklisted(item, loadedDeleted)) {
          continue;
        }
        if (!seen.has(item.id)) {
          seen.add(item.id);
          candidateMerged.push(item);
        }
      }

      // Strictly verify playable tracks BEFORE exposing them in any tab, mini-player,
      // favorites, playlists, or Daily Pick (never show unscanned/deleted/unplayable tracks!).
      let merged = candidateMerged;
      if (Platform.OS !== 'web' && candidateMerged.length > 0) {
        const availability = await verifyMediaStoreAvailabilitySilently();
        if (!mounted) return;
        const { tracks: verifiedTracks } = await pruneMissingLocalTracks(
          candidateMerged,
          availability.status === 'ok' ? availability.ids : undefined,
          {
            mediaStorePermissionDenied: availability.status === 'permission_denied',
          }
        );
        if (!mounted) return;
        merged = verifiedTracks;
      }

      const mergedIdSet = new Set(merged.map((t) => t.id));
      const cleanScanned = merged.filter((i) => i.source === 'media_library');
      const cleanImported = merged.filter((i) => i.source === 'imported');
      const hasLegacyBase64Imported = imported.some(
        (i) => typeof i.artworkUri === 'string' && /^data:image\//i.test(i.artworkUri)
      );
      const hasLegacyBase64Scanned = cleanScanned.some(
        (i) => typeof i.artworkUri === 'string' && /^data:image\//i.test(i.artworkUri)
      );
      if (cleanScanned.length !== scanned.length || hasLegacyBase64Scanned) {
        saveScannedTracks(cleanScanned);
      }
      if (cleanImported.length !== imported.length || hasLegacyBase64Imported) {
        saveImportedTracks(cleanImported);
      }

      tracksRef.current = merged;
      setTracks(merged);
      if (merged.length > 0) {
        currentTrackRef.current = merged[0];
        setCurrentTrack(merged[0]);
        setDurationMs(Math.max(0, (merged[0].durationSec || 0) * 1000));
        const initQ = merged.slice(1);
        queueRef.current = initQ;
        setQueue(initQ);
      } else {
        currentTrackRef.current = null;
        setCurrentTrack(null);
        setDurationMs(0);
        queueRef.current = [];
        setQueue([]);
      }
      if (favIds.length > 0) {
        const initFavs = new Set(favIds.filter((id) => mergedIdSet.has(id)));
        favoritesRef.current = initFavs;
        setFavorites(initFavs);
        if (initFavs.size !== favIds.length) {
          saveFavoriteIds(Array.from(initFavs));
        }
      }
      if (Platform.OS !== 'web' && merged.length > 0) {
        prewarmTimer = setTimeout(() => {
          if (!mounted) return;
          const firstTrack = currentTrackRef.current ?? merged[0];
          if (firstTrack) {
            resolveLockScreenArtworkUrl(firstTrack).catch(() => {});
          }
        }, 250);
        deferPruneTimer = setTimeout(async () => {
          if (!mounted) return;
          await refreshCacheStats();
        }, 1200);
      } else {
        await refreshCacheStats();
      }
    })();
    return () => {
      mounted = false;
      if (prewarmTimer) clearTimeout(prewarmTimer);
      if (deferPruneTimer) clearTimeout(deferPruneTimer);
    };
  }, [refreshCacheStats]);

  // Persist real audio duration back into tracks & AsyncStorage once player reports it
  const persistRealTrackDuration = useCallback((trackId: string, sec: number) => {
    const rounded = Math.round(sec);
    if (rounded <= 0 || persistedDurIdsRef.current.has(`${trackId}:${rounded}`)) return;
    persistedDurIdsRef.current.add(`${trackId}:${rounded}`);

    const prev = tracksRef.current;
    let changed = false;
    const next = prev.map((t) => {
      if (t.id === trackId && Math.abs((t.durationSec || 0) - rounded) >= 1) {
        changed = true;
        return { ...t, durationSec: rounded };
      }
      return t;
    });
    if (changed) {
      tracksRef.current = next;
      setTracks(next);
      saveImportedTracks(next.filter((i) => i.source === 'imported'));
      saveScannedTracks(next.filter((i) => i.source === 'media_library'));
    }
    const cur = currentTrackRef.current;
    if (cur && cur.id === trackId && Math.abs((cur.durationSec || 0) - rounded) >= 1) {
      const updated = { ...cur, durationSec: rounded };
      currentTrackRef.current = updated;
      setCurrentTrack(updated);
    }
  }, []);

  // Re-evaluate daily pick ONCE per unique library track-ID set (never re-runs on duration updates!)
  const dailyPickTrackIdsKey = useMemo(
    () => tracks.map((t) => t.id).sort().join('|'),
    [tracks]
  );
  useEffect(() => {
    if (tracksRef.current.length === 0 || !dailyPickTrackIdsKey) return;
    let active = true;
    getOrCreateTodayPlaylist(tracksRef.current, formatLocalDateKey(), 3)
      .then((res) => {
        if (active) setDailyPick(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dailyPickTrackIdsKey]);

  const stopWebMedia = useCallback(() => {
    if (htmlAudioRef.current) {
      try {
        htmlAudioRef.current.pause();
        htmlAudioRef.current.src = '';
      } catch {
        // Ignore
      }
      htmlAudioRef.current = null;
    }
  }, []);

  const destroyNativePlaylist = useCallback(() => {
    for (const sub of nativeSubscriptionsRef.current) {
      try {
        sub.remove?.();
      } catch {
        // Ignore
      }
    }
    nativeSubscriptionsRef.current = [];
    if (nativePlaylistRef.current) {
      try {
        nativePlaylistRef.current.pause?.();
        nativePlaylistRef.current.clearLockScreenControls?.();
        nativePlaylistRef.current.clear?.();
        nativePlaylistRef.current.destroy?.();
      } catch {
        // Ignore
      }
      nativePlaylistRef.current = null;
      nativeLockScreenActiveRef.current = false;
      nativePlaylistErroredRef.current = false;
    }
  }, []);

  // Cleanup on unmount only (NEVER between tracks so foreground service & MediaSession stay alive!)
  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const wasBg = !isAppForegroundRef.current;
      isAppForegroundRef.current = nextState === 'active';
      // Auto-sync active track & playback position immediately upon waking from sleep/background
      if (wasBg && nextState === 'active') {
        const playlist = nativePlaylistRef.current;
        if (Platform.OS !== 'web' && playlist) {
          try {
            const st = playlist.currentStatus;
            const nTracks = nativeTracksRef.current;
            let activeTrack = currentTrackRef.current;
            if (st) {
              if (typeof st.currentIndex === 'number' && nTracks[st.currentIndex]) {
                nativeCurrentIndexRef.current = st.currentIndex;
                activeTrack = nTracks[st.currentIndex];
              } else if (typeof st.mediaId === 'string' && st.mediaId) {
                const found = nTracks.find((t) => t.id === st.mediaId) || tracksRef.current.find((t) => t.id === st.mediaId);
                if (found) activeTrack = found;
              }
              if (activeTrack && (!currentTrackRef.current || activeTrack.id !== currentTrackRef.current.id)) {
                currentTrackRef.current = activeTrack;
                setCurrentTrack(activeTrack);
              }
              if (typeof st.duration === 'number' && st.duration > 0) {
                const dMs = Math.round(st.duration * 1000);
                durationRef.current = dMs;
                setDurationMs(dMs);
              }
              if (typeof st.currentTime === 'number' && Number.isFinite(st.currentTime)) {
                const curMs = Math.max(0, Math.round(st.currentTime * 1000));
                positionRef.current = curMs;
                setPositionMs(curMs);
                setSeekNonce((n) => n + 1);
              }
              if (typeof st.playing === 'boolean') {
                isPlayingRef.current = st.playing;
                setIsPlaying(st.playing);
              }
            }
          } catch {
            // Ignore transient native read error
          }
        } else if (Platform.OS === 'web' && htmlAudioRef.current) {
          const curMs = Math.max(0, Math.round(htmlAudioRef.current.currentTime * 1000));
          positionRef.current = curMs;
          setPositionMs(curMs);
          setSeekNonce((n) => n + 1);
          const playingNow = !htmlAudioRef.current.paused;
          isPlayingRef.current = playingNow;
          setIsPlaying(playingNow);
        }
      }
    });
    return () => {
      appStateSub.remove();
      clearAutoPlayKickTimers();
      stopWebMedia();
      destroyNativePlaylist();
    };
  }, [clearAutoPlayKickTimers, stopWebMedia, destroyNativePlaylist]);

  // Helper to update native MediaSession metadata (with accurate durationMs) & file:// artwork without tearing down the service
  const pushNativeLockScreenMetadata = useCallback(
    async (playlist: any, track: Track, preResolvedArtworkUrl?: string) => {
      if (!playlist || Platform.OS === 'web') return;
      const seq = ++metadataSeqRef.current;

      const resolvedDurationMs =
        track.durationSec && track.durationSec > 0
          ? Math.round(track.durationSec * 1000)
          : undefined;
      const baseMeta = {
        mediaId: track.id,
        title: track.title || 'Unknown Track',
        artist: track.artist || 'Unknown Artist',
        ...(track.album ? { albumTitle: track.album } : {}),
        ...(resolvedDurationMs ? { durationMs: resolvedDurationMs } : {}),
      };

      const artworkUrl =
        preResolvedArtworkUrl !== undefined
          ? preResolvedArtworkUrl
          : await resolveLockScreenArtworkUrl(track);
      if (seq !== metadataSeqRef.current || nativePlaylistRef.current !== playlist) return;

      const fullMeta = artworkUrl ? { ...baseMeta, artworkUrl } : baseMeta;
      try {
        if (!nativeLockScreenActiveRef.current) {
          if (typeof playlist.setActiveForLockScreen === 'function') {
            playlist.setActiveForLockScreen(true, fullMeta, LOCK_SCREEN_OPTIONS);
            nativeLockScreenActiveRef.current = true;
          }
        } else if (typeof playlist.updateLockScreenMetadata === 'function') {
          playlist.updateLockScreenMetadata(fullMeta);
        }
      } catch {
        // Retry without artworkUrl if platform rejects a malformed artwork file
        try {
          if (!nativeLockScreenActiveRef.current) {
            playlist.setActiveForLockScreen?.(true, baseMeta, LOCK_SCREEN_OPTIONS);
            nativeLockScreenActiveRef.current = true;
          } else {
            playlist.updateLockScreenMetadata?.(baseMeta);
          }
        } catch {
          // Never block playback
        }
      }
    },
    []
  );

  // Build bounded upcoming window (max 25 tracks) so ExoPlayer auto-advances for hours
  // in background without flooding synchronous main-thread bridge calls on large libraries!
  const buildUpcomingTracksForNative = useCallback(
    (activeTrack: Track, explicitQueue: Track[]): Track[] =>
      buildNativeUpcomingWindow({
        activeTrack,
        explicitQueue,
        libraryTracks: tracksRef.current,
        autoplay: autoplayRef.current,
        repeatMode: repeatModeRef.current,
        shuffle: shuffleRef.current,
      }),
    []
  );

  // Sync upcoming tracks (> currentIndex) in the active native AudioPlaylist without interrupting playback!
  const syncUpcomingNativeQueue = useCallback(
    (nextQueue: Track[]) => {
      const playlist = nativePlaylistRef.current;
      const curTrack = currentTrackRef.current;
      if (
        !playlist ||
        nativePlaylistErroredRef.current ||
        !curTrack ||
        Platform.OS === 'web'
      ) {
        return;
      }
      const curIdx = nativeCurrentIndexRef.current;
      const upcoming = buildUpcomingTracksForNative(curTrack, nextQueue);
      isProgrammaticOpRef.current = true;
      const seq = ++playlistOpSeqRef.current;
      try {
        const count =
          typeof playlist.trackCount === 'number'
            ? playlist.trackCount
            : nativeTracksRef.current.length;
        for (let i = count - 1; i > curIdx; i--) {
          playlist.remove?.(i);
        }
        nativeTracksRef.current = nativeTracksRef.current.slice(0, curIdx + 1);
        for (const t of upcoming) {
          playlist.add?.(toNativeAudioSource(t));
          nativeTracksRef.current.push(t);
          if (t.artworkUri && !getCachedLockScreenArtworkUrl(t)) {
            resolveLockScreenArtworkUrl(t).catch(() => {});
          }
        }
      } catch {
        // Ignore transient mutation errors
      } finally {
        setTimeout(() => {
          if (playlistOpSeqRef.current === seq) {
            isProgrammaticOpRef.current = false;
          }
        }, 120);
      }
    },
    [buildUpcomingTracksForNative]
  );

  // Load lyrics whenever currentTrack changes
  const loadLyricsForTrack = useCallback(
    async (rawTrack: Track, forceRefresh = false) => {
      const reqId = ++lyricsRequestSeqRef.current;
      setLyricsState({
        ...INITIAL_LYRICS_STATE,
        status: 'loading',
        trackId: rawTrack.id,
      });

      const track: Track = {
        ...rawTrack,
        title: cleanMediaTitle(rawTrack.title) || rawTrack.title,
      };

      let realDurSec = track.durationSec || 0;
      if (
        realDurSec <= 0 &&
        nativePlaylistRef.current &&
        typeof nativePlaylistRef.current.duration === 'number' &&
        nativePlaylistRef.current.duration > 0
      ) {
        realDurSec = Math.round(nativePlaylistRef.current.duration);
        persistRealTrackDuration(track.id, realDurSec);
      }

      try {
        const res = await fetchLyricsForTrack(
          {
            trackId: track.id,
            title: track.title,
            artist: isPlaceholderArtist(track.artist) ? '' : track.artist,
            composer: track.composer,
            album: track.album,
            durationSec: realDurSec,
            isrc: track.isrc,
            embeddedLyrics: track.embeddedLyrics,
          },
          { forceRefresh }
        );
        if (lyricsRequestSeqRef.current !== reqId) return;

        setLyricsState({
          status: res.lyrics ? 'ready' : 'not_found',
          trackId: rawTrack.id,
          data: res.lyrics,
          fromCache: res.fromCache,
          phase2Triggered: res.phase2Triggered,
          evaluatedCount: res.evaluatedCount,
          rejectedCount: res.rejectedCount,
          diagnostics: res.diagnostics,
        });
        refreshCacheStats();
      } catch (err) {
        if (lyricsRequestSeqRef.current !== reqId) return;
        setLyricsState({
          status: 'error',
          trackId: rawTrack.id,
          data: null,
          fromCache: false,
          phase2Triggered: false,
          evaluatedCount: 0,
          rejectedCount: 0,
          diagnostics: [err instanceof Error ? err.message : String(err)],
        });
      }
    },
    [refreshCacheStats, persistRealTrackDuration]
  );

  useEffect(() => {
    if (currentTrack) {
      loadLyricsForTrack(currentTrack, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id, loadLyricsForTrack]);

  // Handle native ExoPlayer track transition (auto-advance with screen off, lockscreen/headset Next/Prev)
  const handleNativeTrackTransition = useCallback(
    (previousIndex: number, currentIndex: number) => {
      if (isProgrammaticOpRef.current) return;
      const list = nativeTracksRef.current;
      if (currentIndex < 0 || currentIndex >= list.length) return;
      if (
        currentIndex === nativeCurrentIndexRef.current &&
        currentTrackRef.current?.id === list[currentIndex]?.id
      ) {
        return;
      }

      const prevTrack = list[previousIndex] ?? currentTrackRef.current;
      const nextTrack = list[currentIndex];
      if (!nextTrack) return;

      // Immediately discard any pending progress updates / auto-play timers from the old track
      clearAutoPlayKickTimers();
      seekIgnoreUntilRef.current = Date.now() + 350;
      nativeCurrentIndexRef.current = currentIndex;
      positionRef.current = 0;
      setPositionMs(0);
      setSeekNonce((n) => n + 1);
      setDurationMs(Math.max(1000, (nextTrack.durationSec || 0) * 1000));
      currentTrackRef.current = nextTrack;
      // Synchronously clear previous track's lyrics in the SAME render batch so they never flash!
      lyricsRequestSeqRef.current += 1;
      setLyricsState({
        ...INITIAL_LYRICS_STATE,
        status: 'loading',
        trackId: nextTrack.id,
      });
      setCurrentTrack(nextTrack);

      const movedBackward =
        currentIndex < previousIndex && !(previousIndex === list.length - 1 && currentIndex === 0);

      let nextQueue = queueRef.current;
      if (movedBackward) {
        const nextHistory = historyRef.current.filter((t) => t.id !== nextTrack.id);
        historyRef.current = nextHistory;
        setHistory(nextHistory);
        if (prevTrack && prevTrack.id !== nextTrack.id) {
          nextQueue = [prevTrack, ...queueRef.current.filter((t) => t.id !== nextTrack.id)];
          queueRef.current = nextQueue;
          setQueue(nextQueue);
        }
      } else {
        if (prevTrack && prevTrack.id !== nextTrack.id) {
          const nextHistory = [
            prevTrack,
            ...historyRef.current.filter((t) => t.id !== prevTrack.id),
          ].slice(0, 30);
          historyRef.current = nextHistory;
          setHistory(nextHistory);
        }
        if (queueRef.current.length > 0) {
          if (queueRef.current[0]?.id === nextTrack.id) {
            const rest = queueRef.current.slice(1);
            if (repeatModeRef.current === 'all' && prevTrack) {
              rest.push(prevTrack);
            }
            nextQueue = rest;
          } else {
            const idx = queueRef.current.findIndex((t) => t.id === nextTrack.id);
            if (idx >= 0) {
              const copy = queueRef.current.filter((_, i) => i !== idx);
              if (repeatModeRef.current === 'all' && prevTrack) copy.push(prevTrack);
              nextQueue = copy;
            }
          }
          queueRef.current = nextQueue;
          setQueue(nextQueue);
        }
      }

      const playlist = nativePlaylistRef.current;
      if (playlist && !nativePlaylistErroredRef.current) {
        const isForeground = isAppForegroundRef.current;
        if (isForeground) {
          // Foreground in-app chaining: force 0:00 if player lingered past 50ms & refresh metadata immediately
          if (typeof playlist.currentTime === 'number' && playlist.currentTime > 0.05) {
            try {
              playlist.seekTo?.(0);
            } catch {
              // Ignore
            }
          }
          pushNativeLockScreenMetadata(playlist, nextTrack);
        } else {
          // Background chaining: Kotlin AudioPlaylist + AudioControlsService own the transition as a
          // completely separate MediaItem starting strictly at 0:00. Only push artwork lazily if absent!
          if (!getCachedLockScreenArtworkUrl(nextTrack)) {
            resolveLockScreenArtworkUrl(nextTrack)
              .then((resolvedArt) => {
                if (
                  resolvedArt &&
                  currentTrackRef.current?.id === nextTrack.id &&
                  nativePlaylistRef.current === playlist
                ) {
                  pushNativeLockScreenMetadata(playlist, nextTrack, resolvedArt);
                }
              })
              .catch(() => {});
          }
        }

        // Proactively top up native ExoPlayer playlist WITHOUT mutating live queue aggressively in background
        const scheduledAhead = nativeTracksRef.current.slice(currentIndex + 1);
        if (isForeground || scheduledAhead.length <= 2) {
          const toAppend = computeNativeTopUpTracks({
            currentTrack: nextTrack,
            scheduledAhead,
            remainingQueue: nextQueue,
            libraryTracks: tracksRef.current,
            autoplay: autoplayRef.current,
            repeatMode: repeatModeRef.current,
            shuffle: shuffleRef.current,
          });
          if (toAppend.length > 0) {
            const appendItems = (resolved: Array<{ item: Track; art?: string }>) => {
              if (nativePlaylistRef.current !== playlist || nativePlaylistErroredRef.current) {
                return;
              }
              for (const { item, art } of resolved) {
                try {
                  playlist.add?.(toNativeAudioSource(item, art));
                  nativeTracksRef.current.push(item);
                } catch {
                  break;
                }
              }
            };
            const needsResolve = toAppend.some(
              (item) => item.artworkUri && !getCachedLockScreenArtworkUrl(item)
            );
            if (!needsResolve) {
              appendItems(toAppend.map((item) => ({ item })));
            } else {
              const opSeqSnapshot = playlistOpSeqRef.current;
              Promise.all(
                toAppend.map(async (item) => ({
                  item,
                  art:
                    getCachedLockScreenArtworkUrl(item) ??
                    (await resolveLockScreenArtworkUrl(item).catch(() => undefined)),
                }))
              )
                .then((resolved) => {
                  if (playlistOpSeqRef.current !== opSeqSnapshot) return;
                  appendItems(resolved);
                })
                .catch(() => {
                  if (playlistOpSeqRef.current !== opSeqSnapshot) return;
                  appendItems(toAppend.map((item) => ({ item })));
                });
            }
          }
        }
      }
    },
    [clearAutoPlayKickTimers, pushNativeLockScreenMetadata]
  );

  const playNextRef = useRef<(fromAutoEnd?: boolean) => void>(() => {});
  const playPreviousRef = useRef<() => void>(() => {});
  const togglePlayPauseRef = useRef<() => void>(() => {});
  const seekToMsRef = useRef<(ms: number) => void>(() => {});

  // Load audio source using persistent native AudioPlaylist (Android/iOS) or HTMLAudio + MediaSession (Web)
  const startAudioSource = useCallback(
    async (
      track: Track,
      autoPlay: boolean,
      explicitQueue?: Track[],
      explicitHistory?: Track[]
    ) => {
      positionRef.current = 0;
      setPositionMs(0);
      setSeekNonce((n) => n + 1);
      setDurationMs(Math.max(1000, (track.durationSec || 0) * 1000));
      lastTickRef.current = Date.now();

      if (!isValidPlayableTrackUri(track.uri)) {
        isPlayingRef.current = false;
        setIsPlaying(false);
        return;
      }

      if (Platform.OS === 'web' && typeof Audio !== 'undefined') {
        stopWebMedia();
        const audio = new Audio(track.uri);
        htmlAudioRef.current = audio;
        audio.onloadedmetadata = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setDurationMs(Math.round(audio.duration * 1000));
          }
        };
        audio.onended = () => {
          playNextRef.current(true);
        };
        audio.onplay = () => {
          isPlayingRef.current = true;
          setIsPlaying(true);
        };
        audio.onpause = () => {
          isPlayingRef.current = false;
          setIsPlaying(false);
        };
        if (autoPlay) {
          audio.play().catch(() => {});
        }
        isPlayingRef.current = autoPlay;
        setIsPlaying(autoPlay);

        // Browser MediaSession support on Web
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          try {
            const navSession = (navigator as any).mediaSession;
            if (typeof (globalThis as any).MediaMetadata === 'function') {
              navSession.metadata = new (globalThis as any).MediaMetadata({
                title: track.title,
                artist: track.artist,
                album: track.album || '',
                artwork: track.artworkUri ? [{ src: track.artworkUri }] : [],
              });
            }
            navSession.setActionHandler('play', () => {
              if (!isPlayingRef.current) togglePlayPauseRef.current();
            });
            navSession.setActionHandler('pause', () => {
              if (isPlayingRef.current) togglePlayPauseRef.current();
            });
            navSession.setActionHandler('nexttrack', () => playNextRef.current(false));
            navSession.setActionHandler('previoustrack', () => playPreviousRef.current());
            navSession.setActionHandler('seekto', (details: any) => {
              if (typeof details?.seekTime === 'number') {
                seekToMsRef.current(details.seekTime * 1000);
              }
            });
          } catch {
            // Optional on Web
          }
        }
        return;
      }

      // Native Android / iOS: persistent AudioPlaylist for MediaSession, lockscreen Next/Prev & screen-off auto-advance
      clearAutoPlayKickTimers();
      seekIgnoreUntilRef.current = Date.now() + 350;
      const opSeq = ++playlistOpSeqRef.current;
      isProgrammaticOpRef.current = true;
      autoPlayWantedRef.current = autoPlay;
      autoPlayRetryCountRef.current = 0;

      try {
        // Resolve local file:// lockscreen artwork BEFORE mutating playlist so there is zero
        // silence/focus-release gap during disk I/O!
        const [, ExpoAudio, preResolvedArtworkUrl] = await Promise.all([
          ensureNativeAudioMode(),
          import('expo-audio'),
          resolveLockScreenArtworkUrl(track),
        ]);
        if (opSeq !== playlistOpSeqRef.current) return;

        // If ExoPlayer previously entered STATE_IDLE from a fatal PlaybackException on a corrupt file,
        // recreate AudioPlaylist cleanly so `loadInitialPlaylist()` calls `ref.prepare()` again!
        if (nativePlaylistErroredRef.current) {
          destroyNativePlaylist();
        }

        const histList = (explicitHistory ?? historyRef.current)
          .filter((t) => t.id !== track.id && isValidPlayableTrackUri(t.uri))
          .slice(0, MAX_NATIVE_HISTORY)
          .reverse();
        const upcomingList = buildUpcomingTracksForNative(
          track,
          explicitQueue ?? queueRef.current
        );
        const orderedTracks: Track[] = [...histList, track, ...upcomingList];
        const targetIndex = histList.length;

        // Pre-resolve upcoming queue artwork URLs (with a 600ms soft cap) so background
        // auto-advance MediaItems already carry local file:// artworkUri without delaying start!
        const artworkUrlById = new Map<string, string>();
        if (preResolvedArtworkUrl) {
          artworkUrlById.set(track.id, preResolvedArtworkUrl);
        }
        const uncachedUpcoming = upcomingList.filter((t) => {
          const cached = getCachedLockScreenArtworkUrl(t);
          if (cached) {
            artworkUrlById.set(t.id, cached);
            return false;
          }
          return Boolean(t.artworkUri);
        });
        if (uncachedUpcoming.length > 0) {
          const upcomingResolvePromise = Promise.allSettled(
            uncachedUpcoming.map(async (t) => {
              const url = await resolveLockScreenArtworkUrl(t);
              if (url) artworkUrlById.set(t.id, url);
            })
          );
          await Promise.race([
            upcomingResolvePromise,
            new Promise<void>((resolve) => setTimeout(resolve, 600)),
          ]);
          if (opSeq !== playlistOpSeqRef.current) return;
        }
        const sources = orderedTracks.map((t) =>
          toNativeAudioSource(t, artworkUrlById.get(t.id))
        );
        const nativeLoop = mapRepeatToNativeLoop(repeatModeRef.current);

        let playlist = nativePlaylistRef.current;

        if (!playlist && typeof ExpoAudio.createAudioPlaylist === 'function') {
          playlist = ExpoAudio.createAudioPlaylist({
            sources,
            updateInterval: 100,
            loop: nativeLoop,
          });
          nativePlaylistRef.current = playlist;
          nativePlaylistErroredRef.current = false;
          nativeTracksRef.current = orderedTracks;
          nativeCurrentIndexRef.current = targetIndex;

          try {
            playlist.muted = false;
            playlist.volume = 1.0;
          } catch {
            // Ignore
          }

          if (targetIndex > 0) {
            playlist.skipTo?.(targetIndex);
          }

          // Subscribe to native ExoPlayer events (works reliably even when screen is off!)
          const statusSub = playlist.addListener?.('playlistStatusUpdate', (status: any) => {
            if (!status) return;

            if (status.error) {
              nativePlaylistErroredRef.current = true;
              if (!isProgrammaticOpRef.current) {
                const s = getStrings(languageRef.current);
                const errMsg =
                  typeof status.error === 'string'
                    ? status.error
                    : status.error?.message || s.playbackErrorPrefix;
                setScanStatusMessage(`${s.playbackErrorPrefix}${errMsg}`);
                // Evict unplayable track immediately so it cannot remain visible across tabs/queues
                const failedTrackId = currentTrackRef.current?.id;
                if (failedTrackId) {
                  const remainingTracks = tracksRef.current.filter((t) => t.id !== failedTrackId);
                  tracksRef.current = remainingTracks;
                  setTracks(remainingTracks);
                  saveScannedTracks(remainingTracks.filter((i) => i.source === 'media_library'));
                  saveImportedTracks(remainingTracks.filter((i) => i.source === 'imported'));
                  const nextQ = queueRef.current.filter((t) => t.id !== failedTrackId);
                  queueRef.current = nextQ;
                  setQueue(nextQ);
                  const nextH = historyRef.current.filter((t) => t.id !== failedTrackId);
                  historyRef.current = nextH;
                  setHistory(nextH);
                  if (favoritesRef.current.has(failedTrackId)) {
                    const nextFavs = new Set(favoritesRef.current);
                    nextFavs.delete(failedTrackId);
                    favoritesRef.current = nextFavs;
                    setFavorites(nextFavs);
                    saveFavoriteIds(Array.from(nextFavs));
                  }
                  const nextPl = playlistsRef.current.map((p) =>
                    p.trackIds.includes(failedTrackId)
                      ? { ...p, trackIds: p.trackIds.filter((id) => id !== failedTrackId) }
                      : p
                  );
                  playlistsRef.current = nextPl;
                  setPlaylists(nextPl);
                }
                if (
                  consecutiveErrorCountRef.current < 3 &&
                  (queueRef.current.length > 0 || tracksRef.current.length > 0)
                ) {
                  consecutiveErrorCountRef.current += 1;
                  playNextRef.current(false);
                } else {
                  currentTrackRef.current = null;
                  setCurrentTrack(null);
                  isPlayingRef.current = false;
                  autoPlayWantedRef.current = false;
                  setIsPlaying(false);
                }
              }
              return;
            }

            if (typeof status.playing === 'boolean') {
              const nowForPlay = Date.now();
              const needsLiveCheck =
                nowForPlay < playStateIgnoreUntilRef.current ||
                Boolean(status.isBuffering) ||
                status.playing !== isPlayingRef.current;
              const liveNativePlaying =
                needsLiveCheck && typeof playlist.playing === 'boolean'
                  ? playlist.playing
                  : undefined;
              const decision = reconcileNativePlayingStatus({
                statusPlaying: status.playing,
                liveNativePlaying,
                currentIsPlaying: isPlayingRef.current,
                nowMs: nowForPlay,
                ignoreUntilMs: playStateIgnoreUntilRef.current,
                expectedPlaying: playStateExpectedRef.current,
                isProgrammaticOp: isProgrammaticOpRef.current,
                autoPlayWanted: autoPlayWantedRef.current,
                isLoaded: Boolean(status.isLoaded),
                isBuffering: Boolean(status.isBuffering),
                hasError: Boolean(status.error),
                autoPlayRetryCount: autoPlayRetryCountRef.current,
              });
              autoPlayWantedRef.current = decision.nextAutoPlayWanted;
              autoPlayRetryCountRef.current = decision.nextRetryCount;
              if (decision.clearIgnoreWindow) {
                playStateIgnoreUntilRef.current = 0;
              }
              if (decision.shouldRetryAutoPlay) {
                try {
                  playlist.muted = false;
                  playlist.volume = 1.0;
                  playlist.play?.();
                } catch {
                  // Ignore
                }
                return;
              }
              if (decision.accept) {
                if (decision.nextIsPlaying) {
                  consecutiveErrorCountRef.current = 0;
                }
                isPlayingRef.current = decision.nextIsPlaying;
                setIsPlaying(decision.nextIsPlaying);
              }
            }

            if (
              !isProgrammaticOpRef.current &&
              typeof status.currentIndex === 'number' &&
              status.currentIndex !== nativeCurrentIndexRef.current &&
              status.currentIndex >= 0 &&
              status.currentIndex < nativeTracksRef.current.length
            ) {
              handleNativeTrackTransition(nativeCurrentIndexRef.current, status.currentIndex);
            }

            const now = Date.now();
            const cur = currentTrackRef.current;
            const statusMediaIdMismatch =
              typeof status.mediaId === 'string' &&
              status.mediaId.length > 0 &&
              cur !== null &&
              status.mediaId !== cur.id;
            const statusIndexMismatch =
              typeof status.currentIndex === 'number' &&
              status.currentIndex !== nativeCurrentIndexRef.current;
            if (
              cur &&
              !isProgrammaticOpRef.current &&
              !statusMediaIdMismatch &&
              !statusIndexMismatch &&
              now >= seekIgnoreUntilRef.current
            ) {
              if (typeof status.duration === 'number' && status.duration > 0) {
                const durMs = Math.round(status.duration * 1000);
                if (Math.abs(durMs - durationRef.current) > 250) {
                  setDurationMs(durMs);
                }
                persistRealTrackDuration(cur.id, status.duration);
              }
              if (typeof status.currentTime === 'number' && Number.isFinite(status.currentTime)) {
                const curMs = Math.max(0, Math.round(status.currentTime * 1000));
                const prevMs = positionRef.current;
                // Guard against stale/buffered backward ticks emitted right on pause/resume
                const isStalePauseRewind =
                  (!isPlayingRef.current || now < pauseResumeIgnoreUntilRef.current) &&
                  curMs < prevMs &&
                  prevMs - curMs < 900;
                if (!isStalePauseRewind) {
                  positionRef.current = curMs;
                  if (now - lastStatePushRef.current >= 200) {
                    lastStatePushRef.current = now;
                    setPositionMs(curMs);
                  }
                }
              }
            }

            // Native playlist reached the very end (only when loop === 'none' and last track finished)
            if (status.didJustFinish && !isProgrammaticOpRef.current) {
              if (autoplayRef.current && tracksRef.current.length > 0) {
                playNextRef.current(true);
              } else {
                isPlayingRef.current = false;
                autoPlayWantedRef.current = false;
                setIsPlaying(false);
              }
            }
          });

          const trackSub = playlist.addListener?.(
            'trackChanged',
            (evt: { previousIndex: number; currentIndex: number }) => {
              if (!evt) return;
              handleNativeTrackTransition(evt.previousIndex, evt.currentIndex);
            }
          );

          nativeSubscriptionsRef.current = [statusSub, trackSub].filter(Boolean);

          // Activate MediaSession + Foreground Notification with file:// artwork BEFORE starting playback
          await pushNativeLockScreenMetadata(playlist, track, preResolvedArtworkUrl);
          if (opSeq !== playlistOpSeqRef.current) return;

          const shouldAutoPlay = autoPlay && autoPlayWantedRef.current;
          if (shouldAutoPlay) {
            try {
              playlist.muted = false;
              playlist.volume = 1.0;
            } catch {
              // Ignore
            }
            playStateExpectedRef.current = true;
            playStateIgnoreUntilRef.current = Date.now() + 500;
            playlist.play?.();
            // Safety kick in case AudioControlsService async bind delayed ExoPlayer start
            const kick = (delayMs: number) => {
              const tid = setTimeout(() => {
                if (
                  playlistOpSeqRef.current !== opSeq ||
                  nativePlaylistRef.current !== playlist ||
                  nativePlaylistErroredRef.current ||
                  !autoPlayWantedRef.current
                ) {
                  return;
                }
                if (!playlist.playing) {
                  try {
                    playlist.muted = false;
                    playlist.volume = 1.0;
                    playlist.play?.();
                  } catch {
                    // Ignore
                  }
                }
              }, delayMs);
              autoPlayKickTimersRef.current.push(tid);
            };
            kick(220);
            kick(560);
          }
          isPlayingRef.current = shouldAutoPlay;
          setIsPlaying(shouldAutoPlay);
        } else if (playlist) {
          // Reuse the SAME AudioPlaylist & active ForegroundService / MediaSession with a SINGLE
          // atomic Timeline + MediaItem transition at 0:00 (eliminates clear->add->skipTo storm!).
          playlist.loop = nativeLoop;
          nativeTracksRef.current = orderedTracks;
          nativeCurrentIndexRef.current = targetIndex;
          if (typeof playlist.replaceAll === 'function') {
            playlist.replaceAll(sources, targetIndex);
          } else {
            playlist.clear?.();
            for (const src of sources) {
              playlist.add?.(src);
            }
            playlist.skipTo?.(targetIndex);
          }

          await pushNativeLockScreenMetadata(playlist, track, preResolvedArtworkUrl);
          if (opSeq !== playlistOpSeqRef.current) return;

          const shouldAutoPlay = autoPlay && autoPlayWantedRef.current;
          if (shouldAutoPlay) {
            try {
              playlist.muted = false;
              playlist.volume = 1.0;
            } catch {
              // Ignore
            }
            playStateExpectedRef.current = true;
            playStateIgnoreUntilRef.current = Date.now() + 500;
            playlist.play?.();
            const kick = (delayMs: number) => {
              const tid = setTimeout(() => {
                if (
                  playlistOpSeqRef.current !== opSeq ||
                  nativePlaylistRef.current !== playlist ||
                  nativePlaylistErroredRef.current ||
                  !autoPlayWantedRef.current
                ) {
                  return;
                }
                if (!playlist.playing) {
                  try {
                    playlist.muted = false;
                    playlist.volume = 1.0;
                    playlist.play?.();
                  } catch {
                    // Ignore
                  }
                }
              }, delayMs);
              autoPlayKickTimersRef.current.push(tid);
            };
            kick(220);
            kick(560);
          }
          isPlayingRef.current = shouldAutoPlay;
          setIsPlaying(shouldAutoPlay);
        }
      } catch (err) {
        nativePlaylistErroredRef.current = true;
        const s = getStrings(languageRef.current);
        setScanStatusMessage(
          `${s.playbackErrorPrefix}${err instanceof Error ? err.message : String(err)}`
        );
        isPlayingRef.current = false;
        autoPlayWantedRef.current = false;
        setIsPlaying(false);
      } finally {
        setTimeout(() => {
          if (playlistOpSeqRef.current === opSeq) {
            isProgrammaticOpRef.current = false;
          }
        }, 160);
      }
    },
    [
      buildUpcomingTracksForNative,
      clearAutoPlayKickTimers,
      destroyNativePlaylist,
      ensureNativeAudioMode,
      handleNativeTrackTransition,
      persistRealTrackDuration,
      pushNativeLockScreenMetadata,
      stopWebMedia,
    ]
  );

  const playTrack = useCallback(
    (track: Track, customQueue?: Track[]) => {
      triggerLightHaptic();
      const prev = currentTrackRef.current;
      let nextHistory = historyRef.current;
      if (prev && prev.id !== track.id) {
        nextHistory = [prev, ...historyRef.current.filter((t) => t.id !== prev.id)].slice(0, 30);
        historyRef.current = nextHistory;
        setHistory(nextHistory);
      }
      const nextQueue = customQueue
        ? customQueue
        : queueRef.current.filter((t) => t.id !== track.id);
      currentTrackRef.current = track;
      queueRef.current = nextQueue;
      // Synchronously clear previous track's lyrics in the SAME render batch so cached tracks never flash stale text!
      if (prev?.id !== track.id) {
        lyricsRequestSeqRef.current += 1;
        setLyricsState({
          ...INITIAL_LYRICS_STATE,
          status: 'loading',
          trackId: track.id,
        });
      }
      setCurrentTrack(track);
      setQueue(nextQueue);
      startAudioSource(track, true, nextQueue, nextHistory);
    },
    [startAudioSource]
  );

  const playTrackList = useCallback(
    (list: Track[], startIndex = 0) => {
      if (list.length === 0) return;
      const safeIdx = Math.max(0, Math.min(list.length - 1, startIndex));
      const target = list[safeIdx];
      const baseUpcoming = [...list.slice(safeIdx + 1), ...list.slice(0, safeIdx)];
      const upcoming = shuffleRef.current ? shuffleTracksCopy(baseUpcoming) : baseUpcoming;
      playTrack(target, upcoming);
    },
    [playTrack]
  );

  const playNext = useCallback(
    (fromAutoEnd = false) => {
      const cur = currentTrackRef.current;
      const q = queueRef.current;
      const rep = repeatModeRef.current;

      // Only auto-loop the same track when naturally reaching track end in Repeat One mode;
      // pressing Next manually skips cleanly to the next track (matching Android lockscreen Next!).
      if (fromAutoEnd && rep === 'one' && cur) {
        positionRef.current = 0;
        setPositionMs(0);
        setSeekNonce((n) => n + 1);
        if (
          nativePlaylistRef.current &&
          !nativePlaylistErroredRef.current &&
          Platform.OS !== 'web'
        ) {
          nativePlaylistRef.current.seekTo?.(0);
          autoPlayWantedRef.current = true;
          playStateExpectedRef.current = true;
          playStateIgnoreUntilRef.current = Date.now() + 450;
          isPlayingRef.current = true;
          nativePlaylistRef.current.play?.();
          setIsPlaying(true);
        } else {
          startAudioSource(cur, true);
        }
        return;
      }

      // Use native playlist.next() when healthy & next track is already queued in ExoPlayer
      if (
        Platform.OS !== 'web' &&
        nativePlaylistRef.current &&
        !nativePlaylistErroredRef.current &&
        cur &&
        nativeCurrentIndexRef.current + 1 < nativeTracksRef.current.length
      ) {
        triggerLightHaptic();
        positionRef.current = 0;
        setPositionMs(0);
        setSeekNonce((n) => n + 1);
        seekIgnoreUntilRef.current = Date.now() + 400;
        autoPlayWantedRef.current = true;
        playStateExpectedRef.current = true;
        playStateIgnoreUntilRef.current = Date.now() + 450;
        isPlayingRef.current = true;
        setIsPlaying(true);
        nativePlaylistRef.current.next?.();
        nativePlaylistRef.current.play?.();
        return;
      }

      if (q.length > 0) {
        const nextTrack = q[0];
        const remaining = q.slice(1);
        if (rep === 'all' && cur) {
          remaining.push(cur);
        }
        playTrack(nextTrack, remaining);
        return;
      }

      if (autoplayRef.current || rep === 'all') {
        const pool = tracksRef.current.filter((t) => t.id !== cur?.id);
        if (pool.length > 0) {
          const ordered = shuffleRef.current ? shuffleTracksCopy(pool) : pool;
          const nextTrack = ordered[0];
          const rest = ordered.slice(1);
          playTrack(nextTrack, rest);
          return;
        }
      }

      isPlayingRef.current = false;
      autoPlayWantedRef.current = false;
      setIsPlaying(false);
    },
    [playTrack, startAudioSource]
  );

  playNextRef.current = playNext;

  const playPrevious = useCallback(() => {
    triggerLightHaptic();
    const cur = currentTrackRef.current;

    if (positionRef.current > 3500) {
      // Restart current song if more than 3.5s in
      positionRef.current = 0;
      setPositionMs(0);
      setSeekNonce((n) => n + 1);
      seekIgnoreUntilRef.current = Date.now() + 300;
      if (htmlAudioRef.current) htmlAudioRef.current.currentTime = 0;
      if (nativePlaylistRef.current?.seekTo && !nativePlaylistErroredRef.current) {
        nativePlaylistRef.current.seekTo(0);
      }
      return;
    }

    if (
      Platform.OS !== 'web' &&
      nativePlaylistRef.current &&
      !nativePlaylistErroredRef.current &&
      cur &&
      nativeCurrentIndexRef.current > 0
    ) {
      autoPlayWantedRef.current = true;
      playStateExpectedRef.current = true;
      playStateIgnoreUntilRef.current = Date.now() + 450;
      isPlayingRef.current = true;
      setIsPlaying(true);
      nativePlaylistRef.current.previous?.();
      nativePlaylistRef.current.play?.();
      return;
    }

    const hist = historyRef.current;
    if (hist.length > 0) {
      const [prevTrack, ...restHistory] = hist;
      historyRef.current = restHistory;
      setHistory(restHistory);
      const nextQ = cur ? [cur, ...queueRef.current] : queueRef.current;
      currentTrackRef.current = prevTrack;
      queueRef.current = nextQ;
      setCurrentTrack(prevTrack);
      setQueue(nextQ);
      startAudioSource(prevTrack, true, nextQ, restHistory);
    } else {
      // Always seek actual audio playback back to 0:00 even when history is empty
      positionRef.current = 0;
      setPositionMs(0);
      setSeekNonce((n) => n + 1);
      seekIgnoreUntilRef.current = Date.now() + 300;
      if (htmlAudioRef.current) htmlAudioRef.current.currentTime = 0;
      if (nativePlaylistRef.current?.seekTo && !nativePlaylistErroredRef.current) {
        nativePlaylistRef.current.seekTo(0);
      }
    }
  }, [clearAutoPlayKickTimers, startAudioSource]);

  playPreviousRef.current = playPrevious;

  const togglePlayPause = useCallback(() => {
    triggerLightHaptic();
    const cur = currentTrackRef.current;
    if (!cur) return;

    // Cold-launch or post-error recovery: initialize native AudioPlaylist or Web HTMLAudio now!
    if (
      (Platform.OS !== 'web' &&
        (!nativePlaylistRef.current || nativePlaylistErroredRef.current)) ||
      (Platform.OS === 'web' && !htmlAudioRef.current)
    ) {
      startAudioSource(cur, true);
      return;
    }

    const now = Date.now();
    const playlist = nativePlaylistRef.current;
    const next = !isPlayingRef.current;
    if (!next) {
      clearAutoPlayKickTimers();
    }
    autoPlayWantedRef.current = next;
    autoPlayRetryCountRef.current = 0;
    playStateExpectedRef.current = next;
    playStateIgnoreUntilRef.current = now + 500;
    pauseResumeIgnoreUntilRef.current = now + 750;
    isPlayingRef.current = next;
    lastTickRef.current = now;
    if (htmlAudioRef.current) {
      if (next) htmlAudioRef.current.play().catch(() => {});
      else htmlAudioRef.current.pause();
    }
    if (playlist) {
      if (next) {
        try {
          playlist.muted = false;
          playlist.volume = 1.0;
        } catch {
          // Ignore
        }
        playlist.play?.();
      } else {
        playlist.pause?.();
      }
    }
    setIsPlaying(next);
  }, [clearAutoPlayKickTimers, startAudioSource]);

  togglePlayPauseRef.current = togglePlayPause;

  const seekToMs = useCallback((ms: number) => {
    const cur = currentTrackRef.current;
    const maxMs = Math.max(1000, durationRef.current || (cur?.durationSec || 240) * 1000);
    const clamped = Math.max(0, Math.min(maxMs, Math.round(ms)));
    pauseResumeIgnoreUntilRef.current = 0;
    positionRef.current = clamped;
    setPositionMs(clamped);
    setSeekNonce((n) => n + 1);
    seekIgnoreUntilRef.current = Date.now() + 350;
    lastTickRef.current = Date.now();
    if (htmlAudioRef.current) {
      try {
        htmlAudioRef.current.currentTime = clamped / 1000;
      } catch {
        // Ignore
      }
    }
    if (nativePlaylistRef.current?.seekTo && !nativePlaylistErroredRef.current) {
      try {
        nativePlaylistRef.current.seekTo(clamped / 1000);
      } catch {
        // Ignore
      }
    }
  }, []);

  seekToMsRef.current = seekToMs;

  // Web playback clock (native platforms use event-driven ExoPlayer `playlistStatusUpdate`)
  useEffect(() => {
    if (!isPlaying || Platform.OS !== 'web') {
      lastTickRef.current = null;
      return;
    }

    lastTickRef.current = Date.now();
    const interval = setInterval(() => {
      const now = Date.now();
      const active = currentTrackRef.current;
      if (!active || !htmlAudioRef.current || now < seekIgnoreUntilRef.current) return;

      const curMs = Math.round(htmlAudioRef.current.currentTime * 1000);
      positionRef.current = curMs;
      if (htmlAudioRef.current.duration > 0) {
        const dSec = htmlAudioRef.current.duration;
        const dMs = Math.round(dSec * 1000);
        if (Math.abs(dMs - durationRef.current) > 250) {
          setDurationMs(dMs);
        }
        persistRealTrackDuration(active.id, dSec);
      }
      if (now - lastStatePushRef.current >= 220) {
        lastStatePushRef.current = now;
        setPositionMs(curMs);
      }
    }, 50);

    return () => clearInterval(interval);
  }, [isPlaying, currentTrack?.id, persistRealTrackDuration]);

  const toggleFavorite = useCallback((trackId: string) => {
    triggerLightHaptic();
    const next = new Set(favoritesRef.current);
    if (next.has(trackId)) next.delete(trackId);
    else next.add(trackId);
    favoritesRef.current = next;
    setFavorites(next);
    saveFavoriteIds(Array.from(next));
  }, []);

  const moveQueueItem = useCallback(
    (fromIdx: number, toIdx: number) => {
      const prev = queueRef.current;
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length) {
        return;
      }
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      queueRef.current = copy;
      setQueue(copy);
      syncUpcomingNativeQueue(copy);
    },
    [syncUpcomingNativeQueue]
  );

  const removeQueueItem = useCallback(
    (index: number) => {
      const next = queueRef.current.filter((_, i) => i !== index);
      queueRef.current = next;
      setQueue(next);
      syncUpcomingNativeQueue(next);
    },
    [syncUpcomingNativeQueue]
  );

  const addTrackToQueue = useCallback(
    (track: Track) => {
      triggerLightHaptic();
      const next = [...queueRef.current, track];
      queueRef.current = next;
      setQueue(next);
      syncUpcomingNativeQueue(next);
    },
    [syncUpcomingNativeQueue]
  );

  const toggleShuffle = useCallback(() => {
    const next = !shuffleRef.current;
    shuffleRef.current = next;
    setShuffle(next);
    // When turning shuffle ON, reorder the visible queue too so QueueView always matches ExoPlayer!
    let nextQueue = queueRef.current;
    if (next && nextQueue.length > 1) {
      nextQueue = shuffleTracksCopy(nextQueue);
      queueRef.current = nextQueue;
      setQueue(nextQueue);
    }
    syncUpcomingNativeQueue(nextQueue);
  }, [syncUpcomingNativeQueue]);

  const cycleRepeatMode = useCallback(() => {
    const prev = repeatModeRef.current;
    const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
    repeatModeRef.current = next;
    setRepeatMode(next);
    if (nativePlaylistRef.current && !nativePlaylistErroredRef.current) {
      try {
        nativePlaylistRef.current.loop = mapRepeatToNativeLoop(next);
      } catch {
        // Ignore
      }
    }
    syncUpcomingNativeQueue(queueRef.current);
  }, [syncUpcomingNativeQueue]);

  const toggleAutoplay = useCallback(() => {
    const next = !autoplayRef.current;
    autoplayRef.current = next;
    setAutoplay(next);
    syncUpcomingNativeQueue(queueRef.current);
  }, [syncUpcomingNativeQueue]);

  const clearHistory = useCallback(() => {
    historyRef.current = [];
    setHistory([]);
  }, []);

  // Load persisted per-track lyrics sync offset whenever currentTrack changes
  useEffect(() => {
    const id = currentTrack?.id;
    setLyricsStatusNotice(null);
    if (!id) {
      lyricsOffsetRef.current = 0;
      setLyricsOffsetMs(0);
      return;
    }
    let alive = true;
    getTrackLyricsOffsetMs(id)
      .then((ms) => {
        if (!alive) return;
        lyricsOffsetRef.current = ms;
        setLyricsOffsetMs(ms);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [currentTrack?.id]);

  const clearLyricsStatusNotice = useCallback(() => {
    setLyricsStatusNotice(null);
  }, []);

  const adjustLyricsOffsetMs = useCallback((deltaMs: number) => {
    const cur = currentTrackRef.current;
    const next = Math.max(-15000, Math.min(15000, Math.round(lyricsOffsetRef.current + deltaMs)));
    lyricsOffsetRef.current = next;
    setLyricsOffsetMs(next);
    if (cur) {
      setTrackLyricsOffsetMs(cur.id, next).catch(() => {});
    }
  }, []);

  const resetLyricsOffsetMs = useCallback(() => {
    const cur = currentTrackRef.current;
    lyricsOffsetRef.current = 0;
    setLyricsOffsetMs(0);
    if (cur) {
      setTrackLyricsOffsetMs(cur.id, 0).catch(() => {});
    }
  }, []);

  const refreshCurrentLyrics = useCallback(async () => {
    const cur = currentTrackRef.current;
    if (!cur) return;
    excludedFingerprintsRef.current.delete(cur.id);
    setLyricsStatusNotice(null);
    await loadLyricsForTrack(cur, true);
  }, [loadLyricsForTrack]);

  const refetchAlternativeLyrics = useCallback(async () => {
    const cur = currentTrackRef.current;
    if (!cur) return;
    const s = getStrings(languageRef.current);
    const prevState = lyricsStateRef.current;
    const prevEntry = prevState.data;
    const excludeList = [...(excludedFingerprintsRef.current.get(cur.id) ?? [])];
    if (prevEntry) {
      const fp =
        prevEntry.fingerprint ||
        computeLyricsFingerprint({
          source: prevEntry.source,
          providerDetail: prevEntry.providerDetail,
          lines: prevEntry.lines,
        });
      if (!excludeList.includes(fp)) {
        excludeList.push(fp);
      }
      excludedFingerprintsRef.current.set(cur.id, excludeList);
    }

    const reqId = ++lyricsRequestSeqRef.current;
    setLyricsStatusNotice(s.lyricsSearchingAlternative);
    try {
      let realDurSec = cur.durationSec || 0;
      if (
        realDurSec <= 0 &&
        nativePlaylistRef.current &&
        typeof nativePlaylistRef.current.duration === 'number' &&
        nativePlaylistRef.current.duration > 0
      ) {
        realDurSec = Math.round(nativePlaylistRef.current.duration);
      }
      const res = await fetchLyricsForTrack(
        {
          trackId: cur.id,
          title: cleanMediaTitle(cur.title) || cur.title,
          artist: isPlaceholderArtist(cur.artist) ? '' : cur.artist,
          composer: cur.composer,
          album: cur.album,
          durationSec: realDurSec,
          isrc: cur.isrc,
          embeddedLyrics: cur.embeddedLyrics,
        },
        { forceRefresh: true, excludeFingerprints: excludeList }
      );
      if (lyricsRequestSeqRef.current !== reqId) return;

      if (res.lyrics) {
        setLyricsState({
          status: 'ready',
          data: res.lyrics,
          fromCache: false,
          phase2Triggered: res.phase2Triggered,
          evaluatedCount: res.evaluatedCount,
          rejectedCount: res.rejectedCount,
          diagnostics: res.diagnostics,
        });
        setLyricsStatusNotice(s.lyricsAlternativeLoaded);
        refreshCacheStats();
      } else {
        // Restore/preserve previous lyrics when no other candidate passes
        if (prevEntry) {
          setLyricsState(prevState);
        }
        setLyricsStatusNotice(s.lyricsNoAlternativeFound);
      }
    } catch {
      if (lyricsRequestSeqRef.current !== reqId) return;
      if (prevEntry) setLyricsState(prevState);
      setLyricsStatusNotice(s.lyricsNoAlternativeFound);
    }
  }, [refreshCacheStats]);

  const importCustomLyricsFromText = useCallback(
    async (rawText: string, fileName?: string): Promise<boolean> => {
      const cur = currentTrackRef.current;
      if (!cur) return false;
      const s = getStrings(languageRef.current);
      const entry = parseCustomLyricsInput(
        rawText,
        {
          trackId: cur.id,
          title: cleanMediaTitle(cur.title) || cur.title,
          artist: isPlaceholderArtist(cur.artist) ? '' : cur.artist,
          composer: cur.composer,
          album: cur.album,
          durationSec: cur.durationSec || 0,
        },
        fileName
      );
      if (!entry) {
        setLyricsStatusNotice(s.customLyricsParseFailed);
        return false;
      }
      await saveCachedLyrics(entry);
      excludedFingerprintsRef.current.delete(cur.id);
      setLyricsState({
        status: 'ready',
        data: entry,
        fromCache: false,
        phase2Triggered: false,
        evaluatedCount: 1,
        rejectedCount: 0,
        diagnostics: [`CUSTOM IMPORT: ${entry.providerDetail} (${entry.syncType})`],
      });
      setLyricsStatusNotice(s.customLyricsImported);
      refreshCacheStats();
      return true;
    },
    [refreshCacheStats]
  );

  const revertCustomLyrics = useCallback(async () => {
    const cur = currentTrackRef.current;
    if (!cur) return;
    excludedFingerprintsRef.current.delete(cur.id);
    setLyricsStatusNotice(null);
    await removeCachedLyrics({
      trackId: cur.id,
      title: cleanMediaTitle(cur.title) || cur.title,
      artist: isPlaceholderArtist(cur.artist) ? '' : cur.artist,
      durationSec: cur.durationSec || 0,
    });
    await loadLyricsForTrack(cur, true);
  }, [loadLyricsForTrack]);

  const scanLocalMusic = useCallback(async () => {
    const s = getStrings(languageRef.current);
    setIsScanning(true);
    setScanStatusMessage(null);
    try {
      const res = await scanDeviceAudioLibrary(languageRef.current);
      setScanStatusMessage(res.message);
      if (res.liveIds || res.tracks.length > 0) {
        const resById = new Map(res.tracks.map((r) => [r.id, r]));
        const removedIds: string[] = [];
        // Auto-remove previously scanned tracks that were deleted from device or match call-recording filters
        const surviving = tracksRef.current.filter((t) => {
          if (t.source !== 'media_library') return true;
          if (isExcludedRecordingTrack(t)) {
            removedIds.push(t.id);
            return false;
          }
          if (res.liveIds && !res.liveIds.has(t.id)) {
            removedIds.push(t.id);
            return false;
          }
          return true;
        });
        const existingIds = new Set(surviving.map((t) => t.id));
        const blacklist = deletedTracksRef.current;
        const fresh = res.tracks.filter(
          (t) => !existingIds.has(t.id) && !isTrackBlacklisted(t, blacklist)
        );
        const updatedExisting = surviving.map((t) => {
          const match = resById.get(t.id);
          if (!match) return t;
          return {
            ...t,
            artworkUri: match.artworkIsEmbedded ? match.artworkUri : t.artworkUri || match.artworkUri,
            artworkIsEmbedded: match.artworkIsEmbedded || t.artworkIsEmbedded,
            composer: t.composer || match.composer,
          };
        });
        const merged = [...fresh, ...updatedExisting];
        tracksRef.current = merged;
        setTracks(merged);
        saveScannedTracks(merged.filter((item) => item.source === 'media_library'));

        if (removedIds.length > 0) {
          const removedSet = new Set(removedIds);
          const nextQ = queueRef.current.filter((t) => !removedSet.has(t.id));
          queueRef.current = nextQ;
          setQueue(nextQ);
          const nextH = historyRef.current.filter((t) => !removedSet.has(t.id));
          historyRef.current = nextH;
          setHistory(nextH);
          const nextFavs = new Set(
            Array.from(favoritesRef.current).filter((id) => !removedSet.has(id))
          );
          if (nextFavs.size !== favoritesRef.current.size) {
            favoritesRef.current = nextFavs;
            setFavorites(nextFavs);
            saveFavoriteIds(Array.from(nextFavs));
          }
          if (currentTrackRef.current && removedSet.has(currentTrackRef.current.id)) {
            const fallback = merged[0] ?? null;
            currentTrackRef.current = fallback;
            setCurrentTrack(fallback);
            positionRef.current = 0;
            setPositionMs(0);
            setSeekNonce((n) => n + 1);
            setDurationMs(fallback ? Math.max(0, (fallback.durationSec || 0) * 1000) : 0);
          }
          setScanStatusMessage(s.scanLoadedWithRemoved(res.tracks.length, removedIds.length));
        } else if (!currentTrackRef.current && merged.length > 0) {
          currentTrackRef.current = merged[0];
          setCurrentTrack(merged[0]);
          setDurationMs(Math.max(0, (merged[0].durationSec || 0) * 1000));
          const initQ = merged.slice(1);
          queueRef.current = initQ;
          setQueue(initQ);
        }
      }
    } finally {
      setIsScanning(false);
    }
  }, []);

  const deleteTrack = useCallback((trackId: string) => {
    const target = tracksRef.current.find((t) => t.id === trackId);
    if (!target) return;
    const nextDeleted = [
      target,
      ...deletedTracksRef.current.filter((d) => d.id !== target.id),
    ];
    deletedTracksRef.current = nextDeleted;
    setDeletedTracks(nextDeleted);
    AsyncStorage.setItem(DELETED_TRACKS_KEY, JSON.stringify(nextDeleted)).catch(() => {});

    const nextTracks = tracksRef.current.filter((t) => t.id !== trackId);
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    saveScannedTracks(nextTracks.filter((item) => item.source === 'media_library'));
    saveImportedTracks(nextTracks.filter((item) => item.source === 'imported'));

    const nextQ = queueRef.current.filter((t) => t.id !== trackId);
    queueRef.current = nextQ;
    setQueue(nextQ);
    const nextH = historyRef.current.filter((t) => t.id !== trackId);
    historyRef.current = nextH;
    setHistory(nextH);

    if (favoritesRef.current.has(trackId)) {
      const nextFavs = new Set(favoritesRef.current);
      nextFavs.delete(trackId);
      favoritesRef.current = nextFavs;
      setFavorites(nextFavs);
      saveFavoriteIds(Array.from(nextFavs));
    }

    if (currentTrackRef.current?.id === trackId) {
      const fallback = nextTracks[0] ?? null;
      currentTrackRef.current = fallback;
      setCurrentTrack(fallback);
      positionRef.current = 0;
      setPositionMs(0);
      setSeekNonce((n) => n + 1);
      setDurationMs(fallback ? Math.max(0, (fallback.durationSec || 0) * 1000) : 0);
      if (!fallback) {
        isPlayingRef.current = false;
        autoPlayWantedRef.current = false;
        setIsPlaying(false);
        stopWebMedia();
        destroyNativePlaylist();
      }
    }
  }, [stopWebMedia, destroyNativePlaylist]);

  const restoreDeletedTrack = useCallback((trackId: string) => {
    const target = deletedTracksRef.current.find((d) => d.id === trackId);
    if (!target) return;
    const nextDeleted = deletedTracksRef.current.filter((d) => d.id !== trackId);
    deletedTracksRef.current = nextDeleted;
    setDeletedTracks(nextDeleted);
    AsyncStorage.setItem(DELETED_TRACKS_KEY, JSON.stringify(nextDeleted)).catch(() => {});

    if (!tracksRef.current.some((t) => t.id === target.id)) {
      const nextTracks = [target, ...tracksRef.current];
      tracksRef.current = nextTracks;
      setTracks(nextTracks);
      saveScannedTracks(nextTracks.filter((item) => item.source === 'media_library'));
      saveImportedTracks(nextTracks.filter((item) => item.source === 'imported'));
      if (!currentTrackRef.current) {
        currentTrackRef.current = target;
        setCurrentTrack(target);
        setDurationMs(Math.max(0, (target.durationSec || 0) * 1000));
      }
    }
  }, []);

  const restoreAllDeletedTracks = useCallback(() => {
    const toRestore = deletedTracksRef.current;
    if (toRestore.length === 0) return;
    deletedTracksRef.current = [];
    setDeletedTracks([]);
    AsyncStorage.setItem(DELETED_TRACKS_KEY, JSON.stringify([])).catch(() => {});

    const existingIds = new Set(tracksRef.current.map((t) => t.id));
    const uniqueRestored = toRestore.filter((t) => !existingIds.has(t.id));
    if (uniqueRestored.length > 0) {
      const nextTracks = [...uniqueRestored, ...tracksRef.current];
      tracksRef.current = nextTracks;
      setTracks(nextTracks);
      saveScannedTracks(nextTracks.filter((item) => item.source === 'media_library'));
      saveImportedTracks(nextTracks.filter((item) => item.source === 'imported'));
      if (!currentTrackRef.current) {
        currentTrackRef.current = uniqueRestored[0];
        setCurrentTrack(uniqueRestored[0]);
        setDurationMs(Math.max(0, (uniqueRestored[0].durationSec || 0) * 1000));
      }
    }
  }, []);

  const importLocalMusic = useCallback(async () => {
    const s = getStrings(languageRef.current);
    setIsScanning(true);
    setScanStatusMessage(null);
    try {
      const rawAdded = await pickAndImportAudioFiles();
      const added = rawAdded.filter((t) => !isTrackBlacklisted(t, deletedTracksRef.current));
      if (added.length > 0) {
        const next = [...added, ...tracksRef.current];
        tracksRef.current = next;
        setTracks(next);
        saveImportedTracks(next.filter((t) => t.source === 'imported'));
        if (!currentTrackRef.current) {
          currentTrackRef.current = added[0];
          setCurrentTrack(added[0]);
          setDurationMs(Math.max(0, (added[0].durationSec || 0) * 1000));
          const initQ = next.slice(1);
          queueRef.current = initQ;
          setQueue(initQ);
        }
        setScanStatusMessage(s.importAddedCount(added.length));
      }
    } catch (err) {
      setScanStatusMessage(
        `${s.importFailedPrefix}${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsScanning(false);
    }
  }, []);

  const clearCache = useCallback(async () => {
    clearFuriganaMemoryCache();
    await Promise.all([clearAllLyricsCache(), clearLockScreenArtworkCache()]);
    await refreshCacheStats();
  }, [refreshCacheStats]);

  const rerollDailyPickForTest = useCallback(async () => {
    const hist = await loadDailyPickHistory();
    const res = selectDailyPlaylist(
      tracksRef.current,
      hist,
      formatLocalDateKey(),
      3,
      Math.random,
      true
    );
    await saveDailyPickHistory(res.history);
    setDailyPick(res);
  }, []);

  const playNextManual = useCallback(() => {
    playNext(false);
  }, [playNext]);

  const positionValue = useMemo<PlaybackPositionContextValue>(
    () => ({ positionMs, durationMs }),
    [positionMs, durationMs]
  );

  const mainTabValue = useMemo(
    () => ({ mainTab, setMainTab }),
    [mainTab, setMainTab]
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      tracks,
      currentTrack,
      isPlaying,
      positionRef,
      seekNonce,
      queue,
      history,
      favorites,
      playlists,
      deletedTracks,
      shuffle,
      repeatMode,
      autoplay,
      showFurigana,
      tabletSplitScreen,
      lightweightMode,
      dynamicBackdropBeta,
      refreshRatePreset,
      detectedRefreshRateHz,
      effectiveRefreshRateHz,
      language,
      isPlayerOpen,
      playerOpenNonce,
      playerTab,
      lyricsState,
      lyricsOffsetMs,
      lyricsStatusNotice,
      dailyPick,
      cacheCount,
      artworkCacheCount,
      scanStatusMessage,
      isScanning,
      openPlayer,
      closePlayer,
      setPlayerTab,
      playTrack,
      playTrackList,
      togglePlayPause,
      seekToMs,
      playNext: playNextManual,
      playPrevious,
      toggleShuffle,
      cycleRepeatMode,
      toggleAutoplay,
      toggleFurigana,
      setShowFurigana,
      setTabletSplitScreen,
      setLightweightMode,
      setDynamicBackdropBeta,
      setRefreshRatePreset,
      setLanguage,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      deleteTrack,
      restoreDeletedTrack,
      restoreAllDeletedTracks,
      toggleFavorite,
      moveQueueItem,
      removeQueueItem,
      addTrackToQueue,
      clearHistory,
      refreshCurrentLyrics,
      refetchAlternativeLyrics,
      adjustLyricsOffsetMs,
      resetLyricsOffsetMs,
      importCustomLyricsFromText,
      revertCustomLyrics,
      clearLyricsStatusNotice,
      scanLocalMusic,
      importLocalMusic,
      clearCache,
      refreshCacheStats,
      rerollDailyPickForTest,
    }),
    [
      tracks,
      currentTrack,
      isPlaying,
      positionRef,
      seekNonce,
      queue,
      history,
      favorites,
      playlists,
      deletedTracks,
      shuffle,
      repeatMode,
      autoplay,
      showFurigana,
      tabletSplitScreen,
      lightweightMode,
      dynamicBackdropBeta,
      refreshRatePreset,
      detectedRefreshRateHz,
      effectiveRefreshRateHz,
      language,
      isPlayerOpen,
      playerOpenNonce,
      playerTab,
      lyricsState,
      lyricsOffsetMs,
      lyricsStatusNotice,
      dailyPick,
      cacheCount,
      artworkCacheCount,
      scanStatusMessage,
      isScanning,
      openPlayer,
      closePlayer,
      setPlayerTab,
      playTrack,
      playTrackList,
      togglePlayPause,
      seekToMs,
      playNextManual,
      playPrevious,
      toggleShuffle,
      cycleRepeatMode,
      toggleAutoplay,
      toggleFurigana,
      setShowFurigana,
      setTabletSplitScreen,
      setLightweightMode,
      setDynamicBackdropBeta,
      setRefreshRatePreset,
      setLanguage,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      deleteTrack,
      restoreDeletedTrack,
      restoreAllDeletedTracks,
      toggleFavorite,
      moveQueueItem,
      removeQueueItem,
      addTrackToQueue,
      clearHistory,
      refreshCurrentLyrics,
      refetchAlternativeLyrics,
      adjustLyricsOffsetMs,
      resetLyricsOffsetMs,
      importCustomLyricsFromText,
      revertCustomLyrics,
      clearLyricsStatusNotice,
      scanLocalMusic,
      importLocalMusic,
      clearCache,
      refreshCacheStats,
      rerollDailyPickForTest,
    ]
  );

  return (
    <MainTabContext.Provider value={mainTabValue}>
      <PlayerContext.Provider value={value}>
        <PlaybackPositionContext.Provider value={positionValue}>
          {children}
        </PlaybackPositionContext.Provider>
      </PlayerContext.Provider>
    </MainTabContext.Provider>
  );
}

export function useMainTab() {
  return useContext(MainTabContext);
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer must be used within PlayerProvider');
  }
  return ctx;
}

export function usePlaybackPosition(): PlaybackPositionContextValue {
  return useContext(PlaybackPositionContext);
}

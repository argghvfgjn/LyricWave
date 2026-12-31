import type { RepeatMode, Track } from '../types/music';

export const MAX_NATIVE_HISTORY = 5;
export const MAX_NATIVE_UPCOMING = 25;
export const NATIVE_TOP_UP_THRESHOLD = 10;

export function isPlayableLocalTrack(track: Track | undefined | null): track is Track {
  if (!track || typeof track.uri !== 'string') return false;
  const trimmed = track.uri.trim();
  if (!trimmed) return false;
  return /^(file:\/\/|content:\/\/|ph:\/\/|assets-library:\/\/|blob:|data:audio\/)/i.test(trimmed);
}

export function shuffleTracksCopy(list: Track[], rng: () => number = Math.random): Track[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Builds a bounded sliding window (max `maxCount`, default 25) of real upcoming tracks
 * for native ExoPlayer AudioPlaylist.
 *
 * Why bounded:
 * - 25 upcoming tracks gives ~1.5-2 hours of uninterrupted screen-off playback even if JS is suspended.
 * - Avoids calling synchronous main-thread `playlist.add()` 500-1,000 times on large libraries.
 * - Preserves exact `explicitQueue` order so `QueueView` ("次に再生する") always matches ExoPlayer.
 */
export function buildNativeUpcomingWindow(params: {
  activeTrack: Track;
  explicitQueue: Track[];
  libraryTracks: Track[];
  autoplay: boolean;
  repeatMode: RepeatMode;
  shuffle: boolean;
  maxCount?: number;
  rng?: () => number;
}): Track[] {
  const {
    activeTrack,
    explicitQueue,
    libraryTracks,
    autoplay,
    repeatMode,
    shuffle,
    maxCount = MAX_NATIVE_UPCOMING,
    rng = Math.random,
  } = params;

  const result: Track[] = [];
  const realQueue = explicitQueue.filter(isPlayableLocalTrack);

  for (const t of realQueue) {
    if (result.length >= maxCount) return result;
    result.push(t);
  }

  if (result.length >= maxCount || repeatMode === 'one') {
    return result;
  }

  if (!autoplay && repeatMode !== 'all') {
    return result;
  }

  const tailId = result.length > 0 ? result[result.length - 1].id : activeTrack.id;

  // When repeatMode === 'all' with an explicit session list (e.g. Favorites / Daily 3),
  // cycle over [activeTrack, ...realQueue] rather than pulling unrelated library tracks!
  if (repeatMode === 'all' && realQueue.length > 0) {
    const sessionCycle = [activeTrack, ...realQueue].filter(isPlayableLocalTrack);
    if (sessionCycle.length > 0) {
      let lastId = tailId;
      let guard = 0;
      while (result.length < maxCount && guard < 12) {
        guard++;
        const batch = shuffle ? shuffleTracksCopy(sessionCycle, rng) : sessionCycle;
        for (const item of batch) {
          if (result.length >= maxCount) break;
          if (sessionCycle.length > 1 && item.id === lastId) continue;
          result.push(item);
          lastId = item.id;
        }
      }
      return result;
    }
  }

  // Autoplay / empty-queue repeat-all: draw from full local library without duplicating
  // tracks that are still waiting in `realQueue` before cycling.
  const libraryReal = libraryTracks.filter(isPlayableLocalTrack);
  if (libraryReal.length === 0) return result;

  const alreadyPendingIds = new Set(result.map((t) => t.id));
  const unseenPool = libraryReal.filter(
    (t) => t.id !== activeTrack.id && !alreadyPendingIds.has(t.id)
  );
  const firstPool =
    unseenPool.length > 0
      ? unseenPool
      : libraryReal.filter((t) => t.id !== tailId);
  const effectivePool = firstPool.length > 0 ? firstPool : libraryReal;

  const ordered = shuffle ? shuffleTracksCopy(effectivePool, rng) : effectivePool;
  let lastId = tailId;
  for (const item of ordered) {
    if (result.length >= maxCount) break;
    if (effectivePool.length > 1 && item.id === lastId) continue;
    result.push(item);
    lastId = item.id;
  }

  return result;
}

/**
 * Computes strictly NEW tracks to append to the tail of the native ExoPlayer playlist
 * when fewer than `threshold` tracks remain ahead of `currentIndex`.
 * Never duplicates tracks already sitting ahead in `scheduledAhead`!
 */
export function computeNativeTopUpTracks(params: {
  currentTrack: Track;
  scheduledAhead: Track[];
  remainingQueue: Track[];
  libraryTracks: Track[];
  autoplay: boolean;
  repeatMode: RepeatMode;
  shuffle: boolean;
  threshold?: number;
  maxAhead?: number;
  rng?: () => number;
}): Track[] {
  const {
    currentTrack,
    scheduledAhead,
    remainingQueue,
    libraryTracks,
    autoplay,
    repeatMode,
    shuffle,
    threshold = NATIVE_TOP_UP_THRESHOLD,
    maxAhead = MAX_NATIVE_UPCOMING,
    rng = Math.random,
  } = params;

  if (repeatMode === 'one') return [];
  if (scheduledAhead.length >= threshold) return [];

  const need = Math.max(0, maxAhead - scheduledAhead.length);
  if (need === 0) return [];

  const toAppend: Track[] = [];
  const realRemaining = remainingQueue.filter(isPlayableLocalTrack);

  // First schedule any items from `remainingQueue` beyond what is already scheduled ahead
  if (realRemaining.length > scheduledAhead.length) {
    for (let i = scheduledAhead.length; i < realRemaining.length && toAppend.length < need; i++) {
      toAppend.push(realRemaining[i]);
    }
  }

  if (toAppend.length >= need || (!autoplay && repeatMode !== 'all')) {
    return toAppend;
  }

  const tailTrack =
    toAppend.length > 0
      ? toAppend[toAppend.length - 1]
      : scheduledAhead.length > 0
        ? scheduledAhead[scheduledAhead.length - 1]
        : currentTrack;

  const libraryReal = libraryTracks.filter(isPlayableLocalTrack);
  if (libraryReal.length === 0) return toAppend;

  const pool =
    libraryReal.length > 1
      ? libraryReal.filter((t) => t.id !== tailTrack.id)
      : libraryReal;
  const ordered = shuffle ? shuffleTracksCopy(pool, rng) : pool;

  for (const item of ordered) {
    if (toAppend.length >= need) break;
    toAppend.push(item);
  }

  return toAppend;
}

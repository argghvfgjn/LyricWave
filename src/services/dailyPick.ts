import type { KeyValueStorage } from '../lyrics/cache';
import type { DailyPickRecord, DailyPickResult, Track } from '../types/music';

const DAILY_PICK_STORAGE_KEY = 'lyricwave:daily_pick_history:v1';
const MAX_HISTORY_DAYS = 30;

/**
 * Weight multipliers enforcing the Daily Pick streak-suppression specification:
 * - Normal track (not picked yesterday): weight 1.0
 * - 2nd consecutive day (picked yesterday, NOT day before): weight 0.08 (~92% reduction!)
 * - 3rd consecutive day (picked BOTH yesterday AND day before): weight 0.0 (STRICTLY EXCLUDED)
 */
export const DAILY_PICK_WEIGHT_NORMAL = 1.0;
export const DAILY_PICK_WEIGHT_TWO_DAY_STREAK = 0.08;
export const DAILY_PICK_WEIGHT_THREE_DAY_STREAK = 0.0;

const memoryFallback = new Map<string, string>();
let storageAdapter: KeyValueStorage | null = null;

async function getStorage(): Promise<KeyValueStorage> {
  if (storageAdapter) return storageAdapter;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-async-storage/async-storage');
    const asyncStorage = mod?.default ?? mod;
    if (asyncStorage && typeof asyncStorage.getItem === 'function') {
      storageAdapter = asyncStorage as KeyValueStorage;
      return storageAdapter;
    }
  } catch {
    // Fallback for Node unit tests
  }
  storageAdapter = {
    async getItem(k) {
      return memoryFallback.get(k) ?? null;
    },
    async setItem(k, v) {
      memoryFallback.set(k, v);
    },
    async removeItem(k) {
      memoryFallback.delete(k);
    },
  };
  return storageAdapter;
}

export function setDailyPickStorageAdapter(adapter: KeyValueStorage | null): void {
  storageAdapter = adapter;
}

/** Format a Date in local timezone as YYYY-MM-DD */
export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Shift a YYYY-MM-DD local date string by deltaDays (e.g. -1 for yesterday, -2 for 2 days ago) */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDateKey(dt);
}

/**
 * Compute selection weight for a candidate track on `targetDate`.
 * - Picked on BOTH (D-1) and (D-2): 0 (strictly never selected 3 consecutive days)
 * - Picked on (D-1) only: 0.08 (drastically reduced probability on Day 2)
 * - Otherwise: 1.0
 */
export function computeDailyTrackWeight(
  trackId: string,
  yesterdayIds: Set<string>,
  dayBeforeIds: Set<string>
): number {
  const pickedYesterday = yesterdayIds.has(trackId);
  const pickedDayBefore = dayBeforeIds.has(trackId);

  if (pickedYesterday && pickedDayBefore) {
    return DAILY_PICK_WEIGHT_THREE_DAY_STREAK;
  }
  if (pickedYesterday) {
    return DAILY_PICK_WEIGHT_TWO_DAY_STREAK;
  }
  return DAILY_PICK_WEIGHT_NORMAL;
}

/**
 * Weighted random sampling WITHOUT replacement.
 */
function sampleWeightedWithoutReplacement<T>(
  items: Array<{ item: T; weight: number }>,
  count: number,
  rng: () => number
): T[] {
  const pool = items.filter((e) => e.weight > 0).map((e) => ({ ...e }));
  const chosen: T[] = [];

  while (chosen.length < count && pool.length > 0) {
    const totalWeight = pool.reduce((sum, e) => sum + e.weight, 0);
    if (totalWeight <= 0) break;

    let threshold = rng() * totalWeight;
    let selectedIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      threshold -= pool[i].weight;
      if (threshold <= 0) {
        selectedIdx = i;
        break;
      }
    }

    chosen.push(pool[selectedIdx].item);
    pool.splice(selectedIdx, 1);
  }

  return chosen;
}

/**
 * Pure deterministic/testable selection engine for "今日の3曲" (Today's 3 Tracks).
 */
export function selectDailyPlaylist(
  tracks: Track[],
  history: DailyPickRecord[],
  targetDate: string = formatLocalDateKey(),
  count = 3,
  rng: () => number = Math.random,
  forceRegenerate = false
): DailyPickResult {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const yesterdayKey = shiftDateKey(targetDate, -1);
  const dayBeforeKey = shiftDateKey(targetDate, -2);

  const yesterdayRec = history.find((h) => h.date === yesterdayKey);
  const dayBeforeRec = history.find((h) => h.date === dayBeforeKey);

  const yesterdayIds = new Set(yesterdayRec?.trackIds ?? []);
  const dayBeforeIds = new Set(dayBeforeRec?.trackIds ?? []);

  let blockedThreeDayCount = 0;
  let dampenedTwoDayCount = 0;
  let normalPoolCount = 0;

  const weighted = tracks.map((track) => {
    const weight = computeDailyTrackWeight(track.id, yesterdayIds, dayBeforeIds);
    if (weight === 0) blockedThreeDayCount++;
    else if (weight < DAILY_PICK_WEIGHT_NORMAL) dampenedTwoDayCount++;
    else normalPoolCount++;
    return { item: track, weight };
  });

  // Return existing locked pick for today if still valid and not forced to regenerate
  if (!forceRegenerate) {
    const existing = history.find((h) => h.date === targetDate);
    if (existing && existing.trackIds.length > 0) {
      const existingTracks = existing.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t));
      const targetSize = Math.min(count, tracks.length);
      if (existingTracks.length === targetSize) {
        return {
          date: targetDate,
          tracks: existingTracks,
          history,
          blockedThreeDayCount,
          dampenedTwoDayCount,
          normalPoolCount,
          fallbackUsed: false,
        };
      }
    }
  }

  const desiredCount = Math.min(count, tracks.length);
  const chosen = sampleWeightedWithoutReplacement(weighted, desiredCount, rng);

  // Graceful fallback ONLY if the user's entire library has fewer than `desiredCount`
  // non-blocked tracks (e.g., library has only 1–3 total songs)
  let fallbackUsed = false;
  if (chosen.length < desiredCount) {
    fallbackUsed = true;
    const chosenIds = new Set(chosen.map((t) => t.id));
    const remaining = tracks.filter((t) => !chosenIds.has(t.id));
    while (chosen.length < desiredCount && remaining.length > 0) {
      const idx = Math.floor(rng() * remaining.length);
      chosen.push(remaining.splice(idx, 1)[0]);
    }
  }

  const nextRecord: DailyPickRecord = {
    date: targetDate,
    trackIds: chosen.map((t) => t.id),
    generatedAt: Date.now(),
  };

  const nextHistory = [
    nextRecord,
    ...history.filter((h) => h.date !== targetDate),
  ]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAX_HISTORY_DAYS);

  return {
    date: targetDate,
    tracks: chosen,
    history: nextHistory,
    blockedThreeDayCount,
    dampenedTwoDayCount,
    normalPoolCount,
    fallbackUsed,
  };
}

export async function loadDailyPickHistory(): Promise<DailyPickRecord[]> {
  const storage = await getStorage();
  try {
    const raw = await storage.getItem(DAILY_PICK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveDailyPickHistory(history: DailyPickRecord[]): Promise<void> {
  const storage = await getStorage();
  try {
    await storage.setItem(DAILY_PICK_STORAGE_KEY, JSON.stringify(history.slice(0, MAX_HISTORY_DAYS)));
  } catch {
    // Ignore
  }
}

export async function getOrCreateTodayPlaylist(
  tracks: Track[],
  targetDate: string = formatLocalDateKey(),
  count = 3
): Promise<DailyPickResult> {
  const history = await loadDailyPickHistory();
  const result = selectDailyPlaylist(tracks, history, targetDate, count);
  await saveDailyPickHistory(result.history);
  return result;
}

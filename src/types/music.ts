export type TrackSource = 'media_library' | 'imported' | 'demo';

export interface Track {
  id: string;
  title: string;
  artist: string;
  composer?: string;
  album: string;
  /** Duration in seconds */
  durationSec: number;
  /** Playable URI (file://, content://, blob:, or demo synth identifier) */
  uri: string;
  /** Cover artwork URI (https://, file://, or data:image/...) */
  artworkUri?: string;
  /** True when artworkUri was extracted directly from the audio file itself */
  artworkIsEmbedded?: boolean;
  /** Three ambient palette colors [top/primary, mid/accent, deep/base] */
  palette: [string, string, string];
  source: TrackSource;
  isrc?: string;
  embeddedLyrics?: string;
  fileName?: string;
  addedAt: number;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemePreference = 'system' | 'light' | 'dark';

export type RefreshRatePreset = 'auto' | 60 | 90 | 120 | 144;

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface DailyPickRecord {
  /** Local calendar date formatted as YYYY-MM-DD */
  date: string;
  trackIds: string[];
  generatedAt: number;
}

export interface DailyPickResult {
  date: string;
  tracks: Track[];
  history: DailyPickRecord[];
  blockedThreeDayCount: number;
  dampenedTwoDayCount: number;
  normalPoolCount: number;
  fallbackUsed: boolean;
}

export type LyricsSource =
  | 'better_lyrics'
  | 'ttml_catalog'
  | 'lyrics_plus'
  | 'lrclib'
  | 'embedded'
  | 'custom';

export type SyncType = 'word' | 'line' | 'plain';

export interface LyricsTrackQuery {
  trackId: string;
  title: string;
  artist: string;
  composer?: string;
  album?: string;
  /** Duration in seconds */
  durationSec: number;
  isrc?: string;
  embeddedLyrics?: string;
}

export interface LyricsWord {
  text: string;
  startMs: number;
  endMs: number;
  /** Trailing whitespace preserved from TTML/syllable spans */
  trailingSpace?: boolean;
  /** Optional syllable-level phonetic/romanization hint */
  transliteration?: string;
}

export interface LyricsLine {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  words?: LyricsWord[];
  /** Speaker / vocalist identifier from TTML ttm:agent (e.g., "v1", "v2") */
  agent?: string;
  /** True when line represents background vocals (ttm:role="x-bg") */
  isBackground?: boolean;
  /** Optional pronunciation / romanization / katakana guide */
  transliteration?: string;
  /** Optional translated text (when supplied natively by TTML/LyricsPlus) */
  translation?: string;
}

export interface LyricsCandidate {
  source: LyricsSource;
  providerDetail: string;
  syncType: SyncType;
  lines: LyricsLine[];
  /** Candidate-reported track duration in seconds (if provided by API) */
  reportedDurationSec?: number;
  /** Candidate-reported title/artist/composer for strict metadata verification */
  matchedTitle?: string;
  matchedArtist?: string;
  matchedAlbum?: string;
  matchedComposer?: string;
  matchedSongWriters?: string[];
  isrc?: string;
  attributionUrl?: string;
  rawFormat: 'ttml' | 'lyricsplus_v2' | 'elrc' | 'lrc' | 'lyricsfile' | 'qrc' | 'plain';
  downgradedFromWordSync?: boolean;
}

export interface QualityMetrics {
  effectiveLineCount: number;
  strippedCharCount: number;
  wordCount: number;
  uniqueLineCount: number;
  topLineRatio: number;
  nonLexicalRatio: number;
  mojibakeCount: number;
  symbolJunkRatio: number;
  kanjiCount: number;
  kanaCount: number;
  hangulCount: number;
  simplifiedOnlyCount: number;
  maxTimestampBucketRatio: number;
  maxTimestampSec: number;
  exceed8SecRatio: number;
  overallWordProgression: number;
  minSectionWordProgression: number;
  linesPerMinute: number;
  maxInternalGapSec: number;
  lyricsCoverage: number;
}

export interface QualityEvaluation {
  passed: boolean;
  wordSyncEligible: boolean;
  reasons: string[];
  metrics: QualityMetrics;
}

export type MissingSeverity = 'none' | 'mild' | 'severe';

export interface SparseCheckResult {
  isSparse: boolean;
  reasons: string[];
}

export interface MissingCheckResult {
  severity: MissingSeverity;
  reasons: string[];
  lineRatio?: number;
  wordRatio?: number;
  coverageDiff?: number;
}

export interface EvaluatedCandidate {
  candidate: LyricsCandidate;
  quality: QualityEvaluation;
  sparse: SparseCheckResult;
  missing: MissingCheckResult;
  durationDiffSec: number;
  durationWithinTolerance: boolean;
  durationIdeal: boolean;
  score: number;
}

export interface CachedLyricsEntry {
  version: number;
  cacheKey: string;
  savedAt: number;
  source: LyricsSource;
  providerDetail: string;
  syncType: SyncType;
  lines: LyricsLine[];
  isrc?: string;
  attributionUrl?: string;
  downgradedFromWordSync?: boolean;
  /** Deterministic fingerprint used to exclude current candidate on manual refetch */
  fingerprint?: string;
  /** True when user imported/pasted custom lyrics for this track */
  isCustom?: boolean;
  qualitySummary: {
    score: number;
    effectiveLineCount: number;
    durationDiffSec: number;
    missingSeverity: MissingSeverity;
    isSparse: boolean;
  };
}

export interface LyricsFetchResult {
  lyrics: CachedLyricsEntry | null;
  fromCache: boolean;
  phase2Triggered: boolean;
  evaluatedCount: number;
  rejectedCount: number;
  diagnostics: string[];
}

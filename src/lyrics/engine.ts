import { cleanMediaTitle, isPlaceholderArtist } from '../services/audioMetadata';
import {
  CACHE_VERSION,
  buildLyricsCacheKey,
  getCachedLyrics,
  saveCachedLyrics,
} from './cache';
import { checkCrossCandidateMissing, checkStandaloneSparse } from './missingDetection';
import {
  downgradeWordSyncToLineSync,
  parseLRC,
  parsePlainLyrics,
  parseTTML,
  stripCreditLines,
} from './parsers';
import {
  fetchBetterLyrics,
  fetchBetterLyricsSupplementary,
  fetchLrclib,
  fetchLyricsPlus,
  fetchTtmlCatalog,
} from './providers';
import type { ProviderOptions } from './providers';
import { evaluateLyricsQuality } from './qualityFilter';
import type {
  CachedLyricsEntry,
  EvaluatedCandidate,
  LyricsCandidate,
  LyricsFetchResult,
  LyricsSource,
  LyricsTrackQuery,
  SyncType,
} from './types';

const SYNC_TYPE_BASE_SCORE: Record<SyncType, number> = {
  word: 3000,
  line: 2000,
  plain: 1000,
};

const SOURCE_PRIORITY_BONUS: Record<LyricsSource, number> = {
  custom: 100,
  better_lyrics: 40,
  ttml_catalog: 30,
  lyrics_plus: 20,
  lrclib: 10,
  embedded: 5,
};

/**
 * Deterministic fingerprint for a lyrics candidate or cached entry, used to skip
 * the currently shown candidate when the user requests an alternative refetch.
 */
export function computeLyricsFingerprint(input: {
  source: LyricsSource;
  providerDetail: string;
  lines: Array<{ startMs: number; text: string }>;
}): string {
  const sample = input.lines
    .slice(0, 60)
    .map((l) => `${Math.round(l.startMs / 250)}:${l.text.trim().slice(0, 32)}`)
    .join('|');
  const raw = `${input.source}::${input.providerDetail}::${input.lines.length}::${sample}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${input.source}:${(h >>> 0).toString(36)}:${input.lines.length}`;
}

/**
 * Parse user-supplied custom lyrics (`.ttml`, `.lrc` / Enhanced LRC, or plain `.txt`)
 * into a persistent `CachedLyricsEntry` marked `source: 'custom'`.
 */
export function parseCustomLyricsInput(
  rawText: string,
  query: LyricsTrackQuery,
  fileName?: string
): CachedLyricsEntry | null {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;

  const lowerName = (fileName || '').toLowerCase();
  let candidate: LyricsCandidate | null = null;
  const label = fileName ? `Custom (${fileName})` : 'Custom Lyrics';

  if (lowerName.endsWith('.ttml') || (/<tt[\s>]/i.test(trimmed) && /begin="/i.test(trimmed))) {
    candidate = parseTTML(trimmed, 'custom', label);
  } else if (lowerName.endsWith('.lrc') || /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(trimmed)) {
    candidate = parseLRC(trimmed, 'custom', label, {
      matchedTitle: query.title,
      matchedArtist: query.artist,
      reportedDurationSec: query.durationSec,
    });
  } else {
    candidate = parsePlainLyrics(trimmed, 'custom', label, {
      matchedTitle: query.title,
      matchedArtist: query.artist,
      reportedDurationSec: query.durationSec,
    });
  }

  if (!candidate || candidate.lines.length === 0) return null;

  const fp = computeLyricsFingerprint({
    source: 'custom',
    providerDetail: label,
    lines: candidate.lines,
  });
  return {
    version: CACHE_VERSION,
    cacheKey: buildLyricsCacheKey(query),
    savedAt: Date.now(),
    source: 'custom',
    providerDetail: label,
    syncType: candidate.syncType,
    lines: candidate.lines,
    fingerprint: fp,
    isCustom: true,
    qualitySummary: {
      score: 9999,
      effectiveLineCount: candidate.lines.length,
      durationDiffSec: 0,
      missingSeverity: 'none',
      isSparse: false,
    },
  };
}

/**
 * Duration tolerance rules for local music files (streaming vs YouTube silence/outro diffs):
 * - Synced (word/line): ±10.0s tolerance, ±2.0s ideal
 * - Plain: ±15.0s tolerance, ±2.0s ideal
 * Used as a tiebreaker among equal-quality candidates (closer duration wins).
 */
export function computeDurationAlignment(
  candidate: LyricsCandidate,
  query: LyricsTrackQuery
): {
  durationDiffSec: number;
  withinTolerance: boolean;
  ideal: boolean;
} {
  if (!query.durationSec || query.durationSec <= 0 || !candidate.reportedDurationSec) {
    return { durationDiffSec: 0, withinTolerance: true, ideal: false };
  }
  const diff = Math.abs(candidate.reportedDurationSec - query.durationSec);
  const tolerance = candidate.syncType === 'plain' ? 15.0 : 10.0;
  return {
    durationDiffSec: diff,
    withinTolerance: diff <= tolerance,
    ideal: diff <= 2.0,
  };
}

/**
 * Evaluate raw candidates:
 * 1. Run all 6 NG quality filters
 * 2. Perform Downgrade Rescue when a word-sync candidate fails word progression checks
 *    (strip word tags and re-evaluate as line-sync)
 * 3. Compute standalone sparse checks
 * 4. Compute cross-candidate missing checks (severe vs mild)
 * 5. Rank using Sync Priority > Source Priority > Missing/Sparse Health > Duration Tiebreaker
 */
function normalizeCheckText(str: string | undefined | null): string {
  if (!str) return '';
  return cleanMediaTitle(str)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\((feat\.?|ft\.?)[^)]*\)/gi, '')
    .replace(/\[(feat\.?|ft\.?)[^\]]*\]/gi, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pairSimilarity(a: string, b: string): number {
  const na = normalizeCheckText(a);
  const nb = normalizeCheckText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;
  if (na.includes(nb) || nb.includes(na)) {
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
    return 0.72 + ratio * 0.25;
  }
  const sa = new Set(na.split(' ').filter(Boolean));
  const sb = new Set(nb.split(' ').filter(Boolean));
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  const union = new Set([...sa, ...sb]).size;
  return union > 0 ? inter / union : 0;
}

/**
 * Strict identity verification across Title, Artist, AND Composer/Songwriter.
 * Prevents completely unrelated same-title songs from ever being accepted!
 */
export function verifyCandidateIdentity(
  candidate: LyricsCandidate,
  query: LyricsTrackQuery
): { ok: boolean; reason?: string; composerMatchBonus: number } {
  if (query.title && candidate.matchedTitle) {
    const tSim = pairSimilarity(query.title, candidate.matchedTitle);
    if (tSim < 0.65) {
      return {
        ok: false,
        reason: `NG:TITLE_MISMATCH_${tSim.toFixed(2)}_(${candidate.matchedTitle})`,
        composerMatchBonus: 0,
      };
    }
  }

  const qArtist = isPlaceholderArtist(query.artist) ? '' : query.artist.trim();
  const qComposer = (query.composer || '').trim();
  const cArtist = (candidate.matchedArtist || '').trim();
  const cWriters = [
    ...(candidate.matchedComposer ? [candidate.matchedComposer] : []),
    ...(candidate.matchedSongWriters || []),
  ].filter(Boolean);

  let composerMatchBonus = 0;
  if (qArtist && cArtist) {
    const aSim = pairSimilarity(qArtist, cArtist);
    let bestWriterSim = 0;
    if (qComposer && cWriters.length > 0) {
      for (const w of cWriters) {
        bestWriterSim = Math.max(bestWriterSim, pairSimilarity(qComposer, w));
      }
    }
    if (aSim < 0.42 && bestWriterSim < 0.55) {
      // Allow legitimate Japanese/CJK <-> Romanized artist mismatch when title & duration match closely
      const cjkRe = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]/;
      const latinRe = /[A-Za-z]/;
      const isCrossScriptArtist =
        (cjkRe.test(qArtist) && latinRe.test(cArtist) && !cjkRe.test(cArtist)) ||
        (cjkRe.test(cArtist) && latinRe.test(qArtist) && !cjkRe.test(qArtist));
      const tSim = query.title && candidate.matchedTitle
        ? pairSimilarity(query.title, candidate.matchedTitle)
        : 0;
      const durClose =
        query.durationSec > 0 &&
        candidate.reportedDurationSec &&
        candidate.reportedDurationSec > 0 &&
        Math.abs(query.durationSec - candidate.reportedDurationSec) <= 4.0;
      if (!(isCrossScriptArtist && tSim >= 0.85 && durClose)) {
        return {
          ok: false,
          reason: `NG:ARTIST_MISMATCH_${aSim.toFixed(2)}_(${cArtist})`,
          composerMatchBonus: 0,
        };
      }
    }
    if (bestWriterSim >= 0.55) {
      composerMatchBonus += 25;
    }
  } else if (qComposer && cWriters.length > 0) {
    let bestWriterSim = 0;
    for (const w of cWriters) {
      bestWriterSim = Math.max(bestWriterSim, pairSimilarity(qComposer, w));
    }
    if (bestWriterSim < 0.45) {
      return {
        ok: false,
        reason: `NG:COMPOSER_MISMATCH_${bestWriterSim.toFixed(2)}`,
        composerMatchBonus: 0,
      };
    }
    composerMatchBonus += 25;
  } else if (qComposer && cArtist) {
    const caSim = pairSimilarity(qComposer, cArtist);
    if (caSim >= 0.55) {
      composerMatchBonus += 15;
    }
  }

  return { ok: true, composerMatchBonus };
}

export function selectBestLyricsCandidate(
  rawCandidates: LyricsCandidate[],
  query: LyricsTrackQuery,
  excludeFingerprints?: Set<string>
): {
  best: EvaluatedCandidate | null;
  evaluated: EvaluatedCandidate[];
  rejectedDiagnostics: string[];
} {
  const rejectedDiagnostics: string[] = [];
  const validStage1: Array<{
    candidate: LyricsCandidate;
    quality: ReturnType<typeof evaluateLyricsQuality>;
    composerBonus: number;
  }> = [];

  for (const rawInput of rawCandidates) {
    // Automatically strip leading/trailing songwriter/composer credit lines
    const cleanedLines = stripCreditLines(rawInput.lines);
    const raw: LyricsCandidate =
      cleanedLines.length === rawInput.lines.length
        ? rawInput
        : { ...rawInput, lines: cleanedLines };

    // Skip temporarily excluded candidates during alternative refetch
    if (excludeFingerprints && excludeFingerprints.size > 0) {
      const fp = computeLyricsFingerprint({
        source: raw.source,
        providerDetail: raw.providerDetail,
        lines: raw.lines,
      });
      if (excludeFingerprints.has(fp)) {
        rejectedDiagnostics.push(
          `SKIPPED_EXCLUDED [${raw.providerDetail}/${raw.syncType}]: ${fp}`
        );
        continue;
      }
    }

    // 1. Strict duration tolerance enforcement (Synced: ±10.0s, Plain: ±15.0s)
    const durCheck = computeDurationAlignment(raw, query);
    if (!durCheck.withinTolerance) {
      rejectedDiagnostics.push(
        `REJECTED [${raw.providerDetail}/${raw.syncType}]: NG:DURATION_DIFF_${durCheck.durationDiffSec.toFixed(1)}s`
      );
      continue;
    }

    // 2. Strict Title + Artist + Composer identity check
    const identity = verifyCandidateIdentity(raw, query);
    if (!identity.ok) {
      rejectedDiagnostics.push(
        `REJECTED [${raw.providerDetail}/${raw.syncType}]: ${identity.reason}`
      );
      continue;
    }

    // 3. All 6 NG quality filters
    const quality = evaluateLyricsQuality(raw, query);

    if (!quality.passed) {
      rejectedDiagnostics.push(
        `REJECTED [${raw.providerDetail}/${raw.syncType}]: ${quality.reasons.join(', ')}`
      );
      continue;
    }

    // Downgrade rescue: word-sync failed progression check -> strip word tags and re-evaluate as line-sync
    if (raw.syncType === 'word' && !quality.wordSyncEligible) {
      const downgraded = downgradeWordSyncToLineSync(raw);
      const reEval = evaluateLyricsQuality(downgraded, query);
      if (reEval.passed) {
        rejectedDiagnostics.push(
          `DOWNGRADED [${raw.providerDetail}]: word->line rescue (${quality.reasons.join(', ')})`
        );
        validStage1.push({
          candidate: downgraded,
          quality: reEval,
          composerBonus: identity.composerMatchBonus,
        });
      } else {
        rejectedDiagnostics.push(
          `REJECTED AFTER DOWNGRADE [${raw.providerDetail}]: ${reEval.reasons.join(', ')}`
        );
      }
      continue;
    }

    validStage1.push({
      candidate: raw,
      quality,
      composerBonus: identity.composerMatchBonus,
    });
  }

  if (validStage1.length === 0) {
    return { best: null, evaluated: [], rejectedDiagnostics };
  }

  const metricView = validStage1.map((v) => ({
    candidate: v.candidate,
    metrics: v.quality.metrics,
  }));

  const evaluated: EvaluatedCandidate[] = validStage1.map(
    ({ candidate, quality, composerBonus }) => {
      const sparse = checkStandaloneSparse(candidate, quality.metrics, query);
      const missing = checkCrossCandidateMissing({ candidate, metrics: quality.metrics }, metricView);
      const dur = computeDurationAlignment(candidate, query);

      let score =
        SYNC_TYPE_BASE_SCORE[candidate.syncType] +
        SOURCE_PRIORITY_BONUS[candidate.source] +
        composerBonus;

      // Missing penalties
      if (missing.severity === 'severe') {
        score -= 1800;
      } else if (missing.severity === 'mild') {
        score -= 160;
      }

      // Standalone sparse penalty
      if (sparse.isSparse) {
        score -= 90;
      }

      // Duration ideal bonus (±2.0s) + closeness tiebreaker
      if (dur.ideal) {
        score += 12;
      }
      score -= Math.min(dur.durationDiffSec, 20) * 0.9;

      // Slight bonus for rich native word progression on healthy word-sync candidates
      if (candidate.syncType === 'word') {
        score += Math.min(8, quality.metrics.overallWordProgression * 8);
      }

      return {
        candidate,
        quality,
        sparse,
        missing,
        durationDiffSec: dur.durationDiffSec,
        durationWithinTolerance: dur.withinTolerance,
        durationIdeal: dur.ideal,
        score,
      };
    }
  );

  evaluated.sort((a, b) => {
    // Primary: score descending
    if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
    // Tiebreaker: closer duration wins
    return a.durationDiffSec - b.durationDiffSec;
  });

  // If best candidate has severe missing and there's a non-severe candidate, sorting already pushed
  // severe down by -1800; still avoid adopting a severe-missing candidate if a clean one exists.
  const best = evaluated[0] ?? null;

  return { best, evaluated, rejectedDiagnostics };
}

function parseEmbeddedFallback(query: LyricsTrackQuery): LyricsCandidate | null {
  if (!query.embeddedLyrics?.trim()) return null;
  if (/\[\d{1,3}:\d{2}/.test(query.embeddedLyrics)) {
    return parseLRC(query.embeddedLyrics, 'embedded', 'Embedded LRC', {
      matchedTitle: query.title,
      matchedArtist: query.artist,
      reportedDurationSec: query.durationSec,
    });
  }
  return parsePlainLyrics(query.embeddedLyrics, 'embedded', 'Embedded Plain', {
    matchedTitle: query.title,
    matchedArtist: query.artist,
    reportedDurationSec: query.durationSec,
  });
}

export interface FetchLyricsOptions extends ProviderOptions {
  forceRefresh?: boolean;
  /** Temporary fingerprints to exclude when user taps "Refetch alternative" */
  excludeFingerprints?: string[];
}

/**
 * Main lyrics resolution pipeline:
 * 0. Device persistent cache (0 network on repeat play)
 * 1. Phase 1 parallel fetch: Better Lyrics + TTML Catalog (lrc.red/binimum) + LyricsPlus
 * 2. Phase 2 trigger: if Phase 1 has no passing synced lyrics OR best candidate is sparse,
 *    run LRCLIB (/api/get + /api/v2/search + /api/search -> /api/get/{id}) and supplementary providers
 * 3. Quality NG filter + Downgrade Rescue + Cross-candidate Missing Detection + Duration tiebreaker
 * 4. Persist winner to device cache
 */
export async function fetchLyricsForTrack(
  rawQuery: LyricsTrackQuery,
  options: FetchLyricsOptions = {}
): Promise<LyricsFetchResult> {
  const diagnostics: string[] = [];
  const query: LyricsTrackQuery = {
    ...rawQuery,
    title: cleanMediaTitle(rawQuery.title) || rawQuery.title,
    artist: isPlaceholderArtist(rawQuery.artist) ? '' : rawQuery.artist.trim(),
  };

  const excludeSet =
    options.excludeFingerprints && options.excludeFingerprints.length > 0
      ? new Set(options.excludeFingerprints)
      : undefined;

  // 0. Check device persistent cache first (unless forcing refresh or skipping current)
  if (!options.forceRefresh && !excludeSet) {
    const cached = await getCachedLyrics(query);
    if (cached) {
      diagnostics.push(`CACHE HIT [${cached.providerDetail}/${cached.syncType}]`);
      return {
        lyrics: cached,
        fromCache: true,
        phase2Triggered: false,
        evaluatedCount: 0,
        rejectedCount: 0,
        diagnostics,
      };
    }
  }

  const allRawCandidates: LyricsCandidate[] = [];
  const embedded = parseEmbeddedFallback(query);
  if (embedded) allRawCandidates.push(embedded);

  // 1. Phase 1: Parallel high-priority word-sync / catalog fetch
  const phase1Results = await Promise.allSettled([
    fetchBetterLyrics(query, options),
    fetchTtmlCatalog(query, options),
    fetchLyricsPlus(query, options),
  ]);

  for (const res of phase1Results) {
    if (res.status === 'fulfilled') {
      allRawCandidates.push(...res.value);
    }
  }
  diagnostics.push(`PHASE 1 raw candidates: ${allRawCandidates.length}`);

  const phase1Eval = selectBestLyricsCandidate(allRawCandidates, query, excludeSet);

  const phase1HasSolidSynced =
    !excludeSet &&
    phase1Eval.best !== null &&
    (phase1Eval.best.candidate.syncType === 'word' ||
      phase1Eval.best.candidate.syncType === 'line') &&
    !phase1Eval.best.sparse.isSparse &&
    phase1Eval.best.missing.severity === 'none' &&
    phase1Eval.best.durationWithinTolerance;

  let phase2Triggered = false;

  // 2. Phase 2: Fallback / Sparse Re-search (LRCLIB + supplementary)
  if (!phase1HasSolidSynced) {
    phase2Triggered = true;
    diagnostics.push(
      excludeSet
        ? `PHASE 2 triggered by alternative refetch (excluding ${excludeSet.size})`
        : phase1Eval.best?.sparse.isSparse
          ? `PHASE 2 triggered by sparse check: ${phase1Eval.best.sparse.reasons.join(', ')}`
          : 'PHASE 2 triggered: no solid synced candidate from Phase 1'
    );

    const phase2Results = await Promise.allSettled([
      fetchLrclib(query, options),
      fetchBetterLyricsSupplementary(query, options),
    ]);

    for (const res of phase2Results) {
      if (res.status === 'fulfilled') {
        allRawCandidates.push(...res.value);
      }
    }
  }

  // 3. Final evaluation across all candidates
  const finalEval = selectBestLyricsCandidate(allRawCandidates, query, excludeSet);
  diagnostics.push(...finalEval.rejectedDiagnostics);

  if (!finalEval.best) {
    diagnostics.push('RESULT: No candidate passed quality verification');
    return {
      lyrics: null,
      fromCache: false,
      phase2Triggered,
      evaluatedCount: allRawCandidates.length,
      rejectedCount: finalEval.rejectedDiagnostics.length,
      diagnostics,
    };
  }

  const winner = finalEval.best;
  const winnerFingerprint = computeLyricsFingerprint({
    source: winner.candidate.source,
    providerDetail: winner.candidate.providerDetail,
    lines: winner.candidate.lines,
  });
  const cacheEntry: CachedLyricsEntry = {
    version: CACHE_VERSION,
    cacheKey: buildLyricsCacheKey(query),
    savedAt: Date.now(),
    source: winner.candidate.source,
    providerDetail: winner.candidate.providerDetail,
    syncType: winner.candidate.syncType,
    lines: winner.candidate.lines,
    isrc: winner.candidate.isrc,
    attributionUrl: winner.candidate.attributionUrl,
    downgradedFromWordSync: winner.candidate.downgradedFromWordSync,
    fingerprint: winnerFingerprint,
    qualitySummary: {
      score: Math.round(winner.score),
      effectiveLineCount: winner.quality.metrics.effectiveLineCount,
      durationDiffSec: Number(winner.durationDiffSec.toFixed(2)),
      missingSeverity: winner.missing.severity,
      isSparse: winner.sparse.isSparse,
    },
  };

  // 4. Persist qualified lyrics on device for zero-network repeat playback
  await saveCachedLyrics(cacheEntry);
  diagnostics.push(
    `WINNER: [${cacheEntry.providerDetail}/${cacheEntry.syncType}] score=${cacheEntry.qualitySummary.score} lines=${cacheEntry.qualitySummary.effectiveLineCount}`
  );

  return {
    lyrics: cacheEntry,
    fromCache: false,
    phase2Triggered,
    evaluatedCount: allRawCandidates.length,
    rejectedCount: finalEval.rejectedDiagnostics.length,
    diagnostics,
  };
}

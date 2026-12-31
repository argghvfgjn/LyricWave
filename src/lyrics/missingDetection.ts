import type {
  LyricsCandidate,
  LyricsTrackQuery,
  MissingCheckResult,
  QualityMetrics,
  SparseCheckResult,
} from './types';

/**
 * Section 4 (Standalone sparse check / Phase 2 re-search trigger):
 * When track duration >= 85s and ANY of the following holds:
 * - lineCount < 14
 * - linesPerMinute < 7.2
 * - maxInternalGapSec >= 28 (synced)
 * - lyricsCoverage < 0.45 (synced)
 * treat candidate as incomplete/sparse and continue querying other sources / Phase 2.
 */
export function checkStandaloneSparse(
  candidate: LyricsCandidate,
  metrics: QualityMetrics,
  query: LyricsTrackQuery
): SparseCheckResult {
  const durationSec = Math.max(0, query.durationSec || candidate.reportedDurationSec || 0);
  const reasons: string[] = [];

  if (durationSec < 85) {
    return { isSparse: false, reasons };
  }

  if (metrics.effectiveLineCount < 14) {
    reasons.push(`SPARSE:LINE_COUNT_${metrics.effectiveLineCount}_LT_14`);
  }
  if (metrics.linesPerMinute < 7.2) {
    reasons.push(`SPARSE:LPM_${metrics.linesPerMinute.toFixed(2)}_LT_7.2`);
  }

  const isSynced = candidate.syncType === 'word' || candidate.syncType === 'line';
  if (isSynced) {
    if (metrics.maxInternalGapSec >= 28) {
      reasons.push(`SPARSE:INTERNAL_GAP_${metrics.maxInternalGapSec.toFixed(1)}s_GTE_28`);
    }
    if (metrics.lyricsCoverage < 0.45) {
      reasons.push(`SPARSE:COVERAGE_${metrics.lyricsCoverage.toFixed(2)}_LT_0.45`);
    }
  }

  return {
    isSparse: reasons.length > 0,
    reasons,
  };
}

/**
 * Section 4 (Cross-candidate missing / gap detection):
 * Runs whenever there is at least one other valid reference candidate with >= 14 lines.
 *
 * Severe missing (major penalty / reject adoption):
 * - lineRatio < 0.62
 * - OR wordRatio < 0.56
 * - OR (refMaxGap <= 20 && candMaxGap >= 42 && lineRatio < 0.78)
 *
 * Mild missing (score penalty):
 * - lineRatio < 0.78
 * - OR wordRatio < 0.74
 * - OR candMaxGap >= 32
 * - OR (coverageDiff > 0.25 && lineRatio < 0.85)
 */
export function checkCrossCandidateMissing(
  target: { candidate: LyricsCandidate; metrics: QualityMetrics },
  allValid: Array<{ candidate: LyricsCandidate; metrics: QualityMetrics }>
): MissingCheckResult {
  const referencePool = allValid.filter(
    (item) => item.candidate !== target.candidate && item.metrics.effectiveLineCount >= 14
  );

  if (referencePool.length === 0) {
    return { severity: 'none', reasons: [] };
  }

  // Pick the most complete reference (prioritizing high line count & word count)
  const ref = referencePool.reduce((best, cur) => {
    const bestScore = best.metrics.effectiveLineCount * 2 + best.metrics.wordCount * 0.25;
    const curScore = cur.metrics.effectiveLineCount * 2 + cur.metrics.wordCount * 0.25;
    return curScore > bestScore ? cur : best;
  });

  const lineRatio = target.metrics.effectiveLineCount / Math.max(1, ref.metrics.effectiveLineCount);
  const wordRatio = target.metrics.wordCount / Math.max(1, ref.metrics.wordCount);
  const targetIsSynced =
    target.candidate.syncType === 'word' || target.candidate.syncType === 'line';
  const refIsSynced = ref.candidate.syncType === 'word' || ref.candidate.syncType === 'line';
  const coverageDiff =
    targetIsSynced && refIsSynced
      ? ref.metrics.lyricsCoverage - target.metrics.lyricsCoverage
      : 0;

  const severeReasons: string[] = [];
  if (lineRatio < 0.62) {
    severeReasons.push(`SEVERE_MISSING:LINE_RATIO_${lineRatio.toFixed(2)}_LT_0.62`);
  }
  if (wordRatio < 0.56) {
    severeReasons.push(`SEVERE_MISSING:WORD_RATIO_${wordRatio.toFixed(2)}_LT_0.56`);
  }
  if (
    targetIsSynced &&
    refIsSynced &&
    ref.metrics.maxInternalGapSec <= 20 &&
    target.metrics.maxInternalGapSec >= 42 &&
    lineRatio < 0.78
  ) {
    severeReasons.push(
      `SEVERE_MISSING:GAP_42S_(cand=${target.metrics.maxInternalGapSec.toFixed(1)}s,ref=${ref.metrics.maxInternalGapSec.toFixed(1)}s,lineRatio=${lineRatio.toFixed(2)})`
    );
  }

  if (severeReasons.length > 0) {
    return {
      severity: 'severe',
      reasons: severeReasons,
      lineRatio,
      wordRatio,
      coverageDiff,
    };
  }

  const mildReasons: string[] = [];
  if (lineRatio < 0.78) {
    mildReasons.push(`MILD_MISSING:LINE_RATIO_${lineRatio.toFixed(2)}_LT_0.78`);
  }
  if (wordRatio < 0.74) {
    mildReasons.push(`MILD_MISSING:WORD_RATIO_${wordRatio.toFixed(2)}_LT_0.74`);
  }
  if (targetIsSynced && target.metrics.maxInternalGapSec >= 32) {
    mildReasons.push(`MILD_MISSING:INTERNAL_GAP_${target.metrics.maxInternalGapSec.toFixed(1)}s_GTE_32`);
  }
  if (targetIsSynced && refIsSynced && coverageDiff > 0.25 && lineRatio < 0.85) {
    mildReasons.push(
      `MILD_MISSING:COVERAGE_DIFF_${coverageDiff.toFixed(2)}_LINE_RATIO_${lineRatio.toFixed(2)}`
    );
  }

  if (mildReasons.length > 0) {
    return {
      severity: 'mild',
      reasons: mildReasons,
      lineRatio,
      wordRatio,
      coverageDiff,
    };
  }

  return {
    severity: 'none',
    reasons: [],
    lineRatio,
    wordRatio,
    coverageDiff,
  };
}

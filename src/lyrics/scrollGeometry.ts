import type { LyricsLine } from './types';

export const INTERLUDE_DOTS_HEIGHT = 40;
export const TOP_ANCHOR_RATIO = 0;
export const UNIFORM_INACTIVE_LYRIC_ALPHA = 0.21;
export const MAX_OVERLAP_PIN_LINES = 100;
export const OVERLAP_MIN_MS = 180;
export const EDGE_FADE_TOP_DP = 18;
export const EDGE_FADE_BOTTOM_DP = 40;
export const LYRICS_TOP_PADDING = 10;

export interface OverlapGroup {
  startMs: number;
  endMs: number;
  indices: number[];
}

export interface OverlapMeta {
  effectiveEndMs: number[];
  litUntilMs: number[];
  groupIndexOf: number[];
  groups: OverlapGroup[];
}

export interface InterludeState {
  beforeIndex: number;
  startMs: number;
  endMs: number;
  progress: number;
}

/**
 * Group consecutive lines that overlap in time (2–4+ simultaneous vocals, duets,
 * choruses, or background vocals) so earlier lines stay lit until the whole group finishes.
 */
export function buildOverlapGroups(lines: LyricsLine[]): OverlapMeta {
  const count = lines.length;
  const effectiveEndMs: number[] = new Array(count);
  const groupIndexOf: number[] = new Array(count);
  const groups: OverlapGroup[] = [];

  for (let i = 0; i < count; i++) {
    const l = lines[i];
    const next = i + 1 < count ? lines[i + 1] : null;
    const lastWordEnd =
      l.words && l.words.length > 0 ? l.words[l.words.length - 1].endMs : 0;
    const baseEnd =
      l.endMs > l.startMs
        ? Math.max(l.endMs, lastWordEnd)
        : lastWordEnd > l.startMs
          ? lastWordEnd
          : next
            ? Math.min(next.startMs - 40, l.startMs + 4500)
            : l.startMs + 4500;
    effectiveEndMs[i] = baseEnd;
  }

  for (let i = 0; i < count; i++) {
    const l = lines[i];
    const start = l.startMs;
    const end = effectiveEndMs[i];
    const prevGroup = groups.length > 0 ? groups[groups.length - 1] : null;
    const overlapMs = prevGroup ? prevGroup.endMs - start : -1;
    const overlapsPrev = prevGroup !== null && overlapMs >= OVERLAP_MIN_MS;
    if (prevGroup && overlapsPrev) {
      prevGroup.indices.push(i);
      if (end > prevGroup.endMs) prevGroup.endMs = end;
      if (start < prevGroup.startMs) prevGroup.startMs = start;
      groupIndexOf[i] = groups.length - 1;
    } else {
      groupIndexOf[i] = groups.length;
      groups.push({ startMs: start, endMs: end, indices: [i] });
    }
  }

  // Per-line overlapping hold (NO chain drift, NO artificial line limit):
  // Line `i` stays lit until `max(ownEnd[i], effectiveEndMs[j])` for every later line `j`
  // that starts while line `i` itself is still singing (`startMs[j] <= ownEnd[i] - OVERLAP_MIN_MS`).
  // Example: L1(0-3s), L2(2-6s), L3(5-9s) -> L1 ends WITH L2 at 6s; L2 ends WITH L3 at 9s.
  const litUntilMs: number[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const ownEnd = effectiveEndMs[i];
    let holdUntil = ownEnd;
    for (let j = i + 1; j < count; j++) {
      if (lines[j].startMs <= ownEnd - OVERLAP_MIN_MS) {
        if (effectiveEndMs[j] > holdUntil) {
          holdUntil = effectiveEndMs[j];
        }
      } else {
        break;
      }
    }
    litUntilMs[i] = holdUntil;
  }

  return { effectiveEndMs, litUntilMs, groupIndexOf, groups };
}

/**
 * Single source of truth for BOTH intro and mid-song interlude 3-dot detection.
 * Used identically by the rAF boundary clock AND the React memo so there is ZERO
 * dead-zone mismatch between entering an interlude and rendering the 3-dot mark.
 */
export function computeInterludeState(params: {
  lines: LyricsLine[];
  overlapMeta: OverlapMeta;
  effectivePosMs: number;
  leadMs: number;
  gapThresholdMs: number;
  startBufferMs?: number;
}): InterludeState | null {
  const {
    lines,
    overlapMeta,
    effectivePosMs,
    leadMs,
    gapThresholdMs,
    startBufferMs = 100,
  } = params;

  if (lines.length === 0) return null;

  const first = lines[0];
  const introEndMs = Math.max(1, first.startMs - leadMs);
  if (effectivePosMs < introEndMs && first.startMs >= 1800) {
    return {
      beforeIndex: 0,
      startMs: 0,
      endMs: introEndMs,
      progress: Math.max(0, Math.min(1, effectivePosMs / introEndMs)),
    };
  }

  let lastStartedIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    if (effectivePosMs >= lines[i].startMs - leadMs) {
      lastStartedIndex = i;
    } else {
      break;
    }
  }

  if (lastStartedIndex >= 0 && lastStartedIndex < lines.length - 1) {
    const groupIdx = overlapMeta.groupIndexOf[lastStartedIndex];
    const group = overlapMeta.groups[groupIdx];
    const groupEndMs = group ? group.endMs : overlapMeta.effectiveEndMs[lastStartedIndex];
    const lastInGroup = group ? group.indices[group.indices.length - 1] : lastStartedIndex;
    const nextIdx = lastInGroup + 1;
    if (nextIdx >= lines.length) return null;
    const next = lines[nextIdx];
    const gapDur = next.startMs - groupEndMs;
    const dotStartMs = groupEndMs + startBufferMs;
    const dotEndMs = next.startMs - leadMs;
    if (
      gapDur >= gapThresholdMs &&
      effectivePosMs >= dotStartMs &&
      effectivePosMs < dotEndMs
    ) {
      return {
        beforeIndex: nextIdx,
        startMs: dotStartMs,
        endMs: Math.max(dotStartMs + 1, dotEndMs),
        progress: Math.max(
          0,
          Math.min(1, (effectivePosMs - dotStartMs) / Math.max(1, dotEndMs - dotStartMs))
        ),
      };
    }
  }

  return null;
}

/**
 * Compute all currently active lyric line indices without extinguishing earlier lines
 * when a 2nd, 3rd, or 4th simultaneous overlapping line begins. Also reports when playback
 * has passed the final sung group so the view can scroll to the end source footer.
 */
export function computeActiveLineIndices(params: {
  lines: LyricsLine[];
  overlapMeta: OverlapMeta;
  effectivePosMs: number;
  interludeActive: boolean;
  leadMs: number;
  holdMs: number;
  interludeThresholdMs: number;
}): { indices: number[]; isAfterFinalLine: boolean } {
  const {
    lines,
    overlapMeta,
    effectivePosMs,
    interludeActive,
    leadMs,
    holdMs,
    interludeThresholdMs,
  } = params;

  if (lines.length === 0 || overlapMeta.groups.length === 0) {
    return { indices: [], isAfterFinalLine: false };
  }

  const lastGroupEndMs = overlapMeta.groups[overlapMeta.groups.length - 1].endMs;

  if (interludeActive) {
    return { indices: [], isAfterFinalLine: false };
  }

  const activeSet = new Set<number>();
  let lastStartedIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    if (effectivePosMs >= lines[i].startMs - leadMs) {
      lastStartedIndex = i;
    } else {
      break;
    }
  }

  // Per-line overlapping hold:
  // Each line `i` stays lit from `startMs[i] - leadMs` until `litUntilMs[i] + holdMs`,
  // so Line 1 goes dark right when overlapping Line 2 ends even if Line 3 started mid-Line 2!
  for (let i = 0; i < lines.length; i++) {
    const holdEnd = overlapMeta.litUntilMs?.[i] ?? overlapMeta.effectiveEndMs[i];
    if (
      effectivePosMs >= lines[i].startMs - leadMs &&
      effectivePosMs <= holdEnd + holdMs
    ) {
      activeSet.add(i);
    }
  }

  // Short mid-song pause below interlude threshold: keep latest group active (not after final line)
  if (activeSet.size === 0 && lastStartedIndex >= 0) {
    const gIdx = overlapMeta.groupIndexOf[lastStartedIndex];
    const group = overlapMeta.groups[gIdx];
    const hasNextGroup = gIdx + 1 < overlapMeta.groups.length;
    if (hasNextGroup && group) {
      const nextGroup = overlapMeta.groups[gIdx + 1];
      const gapToNext = nextGroup.startMs - group.endMs;
      if (
        gapToNext < interludeThresholdMs &&
        effectivePosMs < nextGroup.startMs - leadMs
      ) {
        for (let k = 0; k < group.indices.length; k++) {
          const idx = group.indices[k];
          if (idx <= lastStartedIndex) activeSet.add(idx);
        }
      }
    }
  }

  const indices = Array.from(activeSet).sort((a, b) => a - b);
  const isAfterFinalLine = indices.length === 0 && effectivePosMs > lastGroupEndMs + holdMs;
  return { indices, isAfterFinalLine };
}

/**
 * Choose which active line stays pinned at Line 1 (just under the narrow top fade):
 * - Single active line -> pinned at Line 1.
 * - Overlapping lines -> keep the EARLIEST still-lit line pinned at Line 1 (up to
 *   `maxPinLines = 4`) so the previous line stays lit above while newer lines light below.
 * - Only advance the top pin 1 line at a time when the newest active line would overflow
 *   the bottom edge of the visible lyrics viewport.
 */
export function computeOverlapPinAnchorIndex(params: {
  activeIndices: number[];
  lineLayouts: Record<number, { y: number; height: number }>;
  viewportHeight: number;
  topPadding?: number;
  bottomFade?: number;
  maxPinLines?: number;
}): number {
  const {
    activeIndices,
    lineLayouts,
    viewportHeight,
    topPadding = LYRICS_TOP_PADDING,
    bottomFade = EDGE_FADE_BOTTOM_DP,
    maxPinLines = MAX_OVERLAP_PIN_LINES,
  } = params;

  if (activeIndices.length === 0) return -1;
  const sorted = activeIndices.length > 1
    ? [...activeIndices].sort((a, b) => a - b)
    : activeIndices;

  let startPos = 0;
  while (sorted.length - startPos > Math.max(1, maxPinLines)) {
    startPos++;
  }

  if (viewportHeight > 0 && sorted.length - startPos > 1) {
    const availHeight = Math.max(60, viewportHeight - topPadding - bottomFade);
    const lastIdx = sorted[sorted.length - 1];
    const lastLayout = lineLayouts[lastIdx];
    if (lastLayout) {
      while (startPos < sorted.length - 1) {
        const pinLayout = lineLayouts[sorted[startPos]];
        if (!pinLayout) break;
        const span = (lastLayout.y + lastLayout.height) - pinLayout.y;
        if (span <= availHeight) break;
        startPos++;
      }
    }
  }

  return sorted[startPos];
}

/**
 * Scroll offset placing the end-of-song `歌詞提供：〇〇` footer neatly at the top of the viewport (phone).
 */
export function computeEndFooterScrollY(footerY: number | null): number | null {
  if (footerY === null || !Number.isFinite(footerY)) return null;
  return Math.max(0, footerY - 10);
}

/**
 * Scroll offset pushing the final lyric line AND footer completely above the top edge (tablet).
 */
export function computeEndDismissScrollY(
  footerY: number | null,
  footerHeight = 0
): number | null {
  if (footerY === null || !Number.isFinite(footerY)) return null;
  return Math.max(0, footerY + Math.max(48, footerHeight) + 24);
}

/**
 * Compute the exact ScrollView Y offset required after toggling katakana ON/OFF
 * so the highlighted lyric line stays pinned at the exact same screen Y coordinate.
 */
export function computeAnchoredScrollYForKanaToggle(
  newAnchorY: number,
  pinnedScreenY: number
): number {
  if (!Number.isFinite(newAnchorY) || !Number.isFinite(pinnedScreenY)) return 0;
  return Math.max(0, newAnchorY - pinnedScreenY);
}

/**
 * Pure scroll target computation anchoring the active (or earliest pinned overlapping) line
 * at Line 1 directly beneath the narrow top edge fade:
 * - Intro 3-dots anchor strictly at y = 0; once intro dots exit, Line 0 glides cleanly to
 *   `curLayout.y - contentPaddingTop` (e.g. 0 -> 40dp) while dots fade out off-screen above.
 * - Mid-song active 3-dots anchor at `dotsTopY - contentPaddingTop` (subtracting 40dp when
 *   Fabric has already shifted `curLayout.y` down below the expanded slot) so all 3 dots sit
 *   crisp and unclipped directly below the narrow top fade.
 * - Completed interludes stay expanded off-screen above so the next line glides smoothly
 *   +40dp onto Line 1 without any snap.
 */
export function computeLyricScrollTargetY(params: {
  anchorIndex: number;
  lineLayouts: Record<number, { y: number; height: number }>;
  introDotsVisible: boolean;
  interludeBeforeIndex: number | null;
  contentPaddingTop: number;
  centerActiveLine?: boolean;
  viewportHeight?: number;
}): number | null {
  const {
    anchorIndex,
    lineLayouts,
    introDotsVisible,
    interludeBeforeIndex,
    contentPaddingTop,
    centerActiveLine = false,
    viewportHeight = 0,
  } = params;

  if (anchorIndex < 0) return null;
  if (anchorIndex === 0 && !centerActiveLine && (introDotsVisible || interludeBeforeIndex === 0)) {
    return 0;
  }

  const curLayout = lineLayouts[anchorIndex];
  const prevLayout = lineLayouts[anchorIndex - 1];
  if (!curLayout) return null;

  if (interludeBeforeIndex === anchorIndex && anchorIndex > 0) {
    const hasExpandedSlotAbove =
      prevLayout !== undefined &&
      curLayout.y - (prevLayout.y + prevLayout.height) > INTERLUDE_DOTS_HEIGHT * 0.5;
    const dotsTopY = hasExpandedSlotAbove
      ? curLayout.y - INTERLUDE_DOTS_HEIGHT
      : curLayout.y;
    if (centerActiveLine && viewportHeight > 0) {
      return Math.max(0, dotsTopY + INTERLUDE_DOTS_HEIGHT * 0.5 - viewportHeight * 0.5);
    }
    return Math.max(0, dotsTopY - Math.max(0, contentPaddingTop));
  }

  if (centerActiveLine && viewportHeight > 0) {
    return Math.max(0, curLayout.y + curLayout.height * 0.5 - viewportHeight * 0.5);
  }

  return Math.max(0, curLayout.y - Math.max(0, contentPaddingTop));
}

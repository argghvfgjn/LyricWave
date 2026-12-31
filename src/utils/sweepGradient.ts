/**
 * Pure geometry helper for watertight, virtually stepless non-overlapping
 * horizontal text sweep slices (zero gaps, zero overlap, zero AA flash!).
 * Zero React Native imports so unit tests can run directly under Node.
 */

export interface SweepSlice {
  index: number;
  x0: number;
  width: number;
  alpha: number;
}

export interface SweepGeometry {
  solidEnd: number;
  unlitStart: number;
  slices: SweepSlice[];
}

export function computeAdaptiveSliceCount(
  featherPx: number,
  minSlices: number,
  maxSlices: number
): number {
  const f = Number.isFinite(featherPx) ? featherPx : minSlices;
  return Math.max(minSlices, Math.min(maxSlices, Math.ceil(f)));
}

/**
 * Produce pixel-snapped, strictly contiguous non-overlapping gradient slices
 * spanning from `solidEnd` (peak white) to `unlitStart` (`baseAlpha`).
 */
export function computeSweepSliceGeometry(params: {
  rawEdge: number;
  featherPx: number;
  safeInnerWidth: number;
  baseAlpha: number;
  sliceCount: number;
  snap?: (value: number) => number;
}): SweepGeometry {
  const { rawEdge, featherPx, safeInnerWidth, baseAlpha, sliceCount } = params;
  const snap = params.snap ?? ((v: number) => Math.round(v));
  const safeW = Math.max(0, Number.isFinite(safeInnerWidth) ? safeInnerWidth : 0);
  const safeFeather = Math.max(1, Number.isFinite(featherPx) ? featherPx : 1);
  const count = Math.max(1, Math.floor(sliceCount));

  const clampX = (x: number) => Math.max(0, Math.min(safeW, snap(x)));
  const startRaw = rawEdge - safeFeather;
  const solidEnd = clampX(startRaw);
  const unlitStart = clampX(rawEdge);

  const slices: SweepSlice[] = [];
  let cursor = solidEnd;
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const rawX1 = startRaw + ((i + 1) / count) * safeFeather;
    const x1 = isLast ? unlitStart : Math.max(cursor, Math.min(unlitStart, clampX(rawX1)));
    const width = x1 - cursor;
    if (width > 0) {
      const frac = (i + 0.5) / count;
      const smooth = frac * frac * (3 - 2 * frac);
      const alpha = 1 + (baseAlpha - 1) * smooth;
      slices.push({
        index: i,
        x0: cursor,
        width,
        alpha,
      });
      cursor = x1;
    }
  }

  return {
    solidEnd,
    unlitStart: Math.max(solidEnd, cursor),
    slices,
  };
}

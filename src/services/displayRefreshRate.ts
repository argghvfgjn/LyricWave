import type { RefreshRatePreset } from '../types/music';

export const REFRESH_RATE_TIERS = [60, 90, 120, 144] as const;
export type SupportedRefreshRateHz = (typeof REFRESH_RATE_TIERS)[number];

/**
 * Snap a measured display refresh rate (Hz) to the nearest supported tier
 * (`60`, `90`, `120`, `144`), biasing upward slightly when within 8Hz of a higher tier
 * so 118.4Hz/119.8Hz panels cleanly detect as `120Hz` and 141Hz panels detect as `144Hz`.
 */
export function snapRefreshRateHz(rawHz: number): SupportedRefreshRateHz {
  if (!Number.isFinite(rawHz) || rawHz <= 0) return 60;
  if (rawHz >= 132) return 144;
  if (rawHz >= 106) return 120;
  if (rawHz >= 76) return 90;
  return 60;
}

/**
 * Resolve effective refresh rate Hz from user preset and detected device max Hz.
 */
export function resolveEffectiveRefreshRateHz(
  preset: RefreshRatePreset,
  detectedHz: number
): SupportedRefreshRateHz {
  if (preset === 'auto') {
    return snapRefreshRateHz(detectedHz);
  }
  return preset;
}

/**
 * Target frame interval in milliseconds for pacing rAF-driven lyric sweep updates.
 */
export function computeTargetFrameMs(
  preset: RefreshRatePreset,
  detectedHz: number
): number {
  const hz = resolveEffectiveRefreshRateHz(preset, detectedHz);
  return 1000 / hz;
}

/**
 * Sample actual display VSync cadence using `requestAnimationFrame` timestamps
 * and return the snapped maximum tier (`60 | 90 | 120 | 144`).
 */
export function measureDisplayRefreshRate(sampleFrames = 32): Promise<SupportedRefreshRateHz> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve(60);
      return;
    }
    const deltas: number[] = [];
    let lastTs = 0;
    let count = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (deltas.length < 4) {
        resolve(60);
        return;
      }
      // Filter extreme outlier frames (e.g. background pause or GC hiccup)
      const valid = deltas.filter((d) => d >= 4 && d <= 40).sort((a, b) => a - b);
      if (valid.length === 0) {
        resolve(60);
        return;
      }
      // Use lower-quartile / 25th percentile to capture the device's TRUE max Hz
      // even if a few frames were slightly slower during startup!
      const qIdx = Math.max(0, Math.floor((valid.length - 1) * 0.25));
      const measuredHz = 1000 / valid[qIdx];
      resolve(snapRefreshRateHz(measuredHz));
    };

    const timer = setTimeout(finish, 1800);

    const step = (ts: number) => {
      if (settled) return;
      if (lastTs > 0) {
        deltas.push(ts - lastTs);
      }
      lastTs = ts;
      count += 1;
      if (count >= sampleFrames) {
        clearTimeout(timer);
        finish();
        return;
      }
      requestAnimationFrame(step);
    };

    requestAnimationFrame(step);
  });
}

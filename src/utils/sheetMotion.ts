/**
 * Pure math helpers for Now Playing sheet open/close motion.
 * Zero React Native imports so unit tests can run directly under Node.
 */

export const SHEET_OPEN_BASE_MS = 460;
export const SHEET_CLOSE_BASE_MS = 400;
export const CHROME_FADE_START = 0.76;
export const CHROME_FADE_END = 1.0;

/**
 * Velocity-aware continuous timing duration (ms) for opening or closing the sheet.
 * Tuned for a calm, unhurried, silky deceleration landing for BOTH tap and manual
 * drag release (never slams shut/open at 150ms!).
 */
export function computeSheetTimingDuration(
  distance: number,
  velocity = 0,
  isOpening = true
): number {
  const clampedDist = Math.max(0, Math.min(1, Number.isFinite(distance) ? distance : 1));
  if (clampedDist <= 0.001) return 0;
  const base = isOpening ? SHEET_OPEN_BASE_MS : SHEET_CLOSE_BASE_MS;
  const speed = Number.isFinite(velocity) ? Math.abs(velocity) : 0;
  // Gentle velocity trim (max 85ms) + pow(0.72) curve keeps short & fast flicks landing smoothly
  const scaled = Math.pow(clampedDist, 0.72) * base - Math.min(85, speed * 18);
  const minMs = isOpening ? 300 : 260;
  const maxMs = isOpening ? 500 : 440;
  return Math.round(Math.max(minMs, Math.min(maxMs, scaled)));
}

/**
 * Smoothstep opacity curve over the final ~24% of the open animation (0.76 -> 1.0).
 * Both start and end slopes are 0 so controls & lyrics arrive with zero hard cliff.
 */
export function computeSeamlessChromeOpacity(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  if (progress <= CHROME_FADE_START) return 0;
  if (progress >= CHROME_FADE_END) return 1;
  const t = (progress - CHROME_FADE_START) / (CHROME_FADE_END - CHROME_FADE_START);
  return t * t * (3 - 2 * t);
}

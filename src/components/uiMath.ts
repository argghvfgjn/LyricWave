/**
 * Pure geometry helpers for smartphone front-camera-centered TopCategoryBar.
 */

export function computePhoneTabSidePadding(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 180;
  return Math.max(24, Math.ceil(viewportWidth / 2));
}

export function computeCenteredTabScrollX(
  itemCenterX: number,
  viewportWidth: number
): number {
  if (!Number.isFinite(itemCenterX) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return 0;
  }
  return Math.max(0, itemCenterX - viewportWidth / 2);
}

/**
 * Interpolate continuous tab center X from horizontal pager offset `pagerX`
 * so the top category strip tracks swipes 1:1 and lands dead-center under the front camera.
 */
export function computeInterpolatedTabCenterX(
  pagerX: number,
  canvasWidth: number,
  centers: ReadonlyArray<number>
): number | null {
  const count = centers.length;
  if (count === 0 || !Number.isFinite(canvasWidth) || canvasWidth <= 0) return null;
  if (count === 1) return centers[0];

  const rawIdx = -pagerX / canvasWidth;
  const clamped = Math.max(0, Math.min(count - 1, rawIdx));
  const lo = Math.floor(clamped);
  const hi = Math.min(count - 1, lo + 1);
  const frac = clamped - lo;
  const c0 = centers[lo];
  const c1 = centers[hi];
  if (!Number.isFinite(c0) || !Number.isFinite(c1)) return null;
  return c0 + (c1 - c0) * frac;
}

/**
 * Pure helper for 1-pane tablet left/right 25% vertical swipe-down dismiss zones.
 */
export function isInTabletSideDismissZone(x: number, width: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0) return false;
  return x <= width * 0.25 || x >= width * 0.75;
}

/**
 * Convert hex color to rgba() with optional RGB darkening factor (0..1)
 * for seamless ambient bottom gradients without hardcoded flat slabs.
 */
export function hexToRgba(
  hex: string | undefined,
  alpha: number,
  darkenFactor = 1
): string {
  const fallbackR = 14;
  const fallbackG = 14;
  const fallbackB = 18;
  const safeAlpha = Math.max(0, Math.min(1, alpha));
  const factor = Math.max(0, Math.min(1, darkenFactor));

  if (!hex || typeof hex !== 'string') {
    return `rgba(${fallbackR},${fallbackG},${fallbackB},${safeAlpha.toFixed(3)})`;
  }
  const clean = hex.trim().replace(/^#/, '');
  let r = fallbackR;
  let g = fallbackG;
  let b = fallbackB;
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (/^[0-9a-f]{6}$/i.test(clean)) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  }
  r = Math.round(r * factor);
  g = Math.round(g * factor);
  b = Math.round(b * factor);
  return `rgba(${r},${g},${b},${safeAlpha.toFixed(3)})`;
}

/**
 * Compute continuous cross-dissolve opacities for smartphone Artwork opening morph
 * (prevents double-artwork ghosting and discontinuous jumps at h = 0.5).
 */
export function computePhoneArtworkOpacities(
  sheetProgress: number,
  compactHeaderProgress: number
): { fullBleedOpacity: number; sharedArtOpacity: number } {
  const p = Math.max(0, Math.min(1, sheetProgress));
  const h = Math.max(0, Math.min(1, compactHeaderProgress));
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const fullBleedSheetAlpha = clamp01((p - 0.62) / (0.86 - 0.62));
  const fullBleedOpacity = fullBleedSheetAlpha * (1 - h);

  // Smooth dissolve from floating hero jacket -> full-bleed artwork (h=0)
  // and strictly continuous linear blend to 1.0 as h -> 1 (zero jump at h=0.5!)
  const artDissolve = 1 - clamp01((p - 0.60) / (0.82 - 0.60));
  const sharedArtOpacity = artDissolve + (1 - artDissolve) * h;

  return { fullBleedOpacity, sharedArtOpacity };
}

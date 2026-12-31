/**
 * Pure geometry helpers for AmbientBackdrop cropping.
 * Zero React Native imports so unit tests can run directly under Node.
 */

export interface BackdropBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Compute an explicit centered box that crops ANY landscape image (e.g. 16:9 thumbnail
 * containing left/right pillarbox bars around a square album cover) to its center square
 * and expands that square across the entire viewport width — cropping top/bottom cleanly
 * while guaranteeing zero left/right bars on tablets even if `blurRadius` alters scaling.
 */
export function computeCenterSquareBackdropBox(params: {
  viewWidth: number;
  viewHeight: number;
  sourceWidth?: number | null;
  sourceHeight?: number | null;
  overscan?: number;
}): BackdropBox {
  const viewW = Math.max(1, Number.isFinite(params.viewWidth) ? params.viewWidth : 1);
  const viewH = Math.max(1, Number.isFinite(params.viewHeight) ? params.viewHeight : 1);
  const overscan = Math.max(1, Number.isFinite(params.overscan) ? params.overscan! : 1.12);

  const srcW =
    params.sourceWidth && Number.isFinite(params.sourceWidth) && params.sourceWidth > 0
      ? params.sourceWidth
      : 1;
  const srcH =
    params.sourceHeight && Number.isFinite(params.sourceHeight) && params.sourceHeight > 0
      ? params.sourceHeight
      : 1;
  const srcRatio = srcW / srcH;

  // Target: the center square (side = min(srcW, srcH)) fills at least max(viewW, viewH) * overscan?
  // For tablets (landscape: viewW > viewH), matching center square to viewW * overscan fills 100% width
  // and crops extra top/bottom. For tall viewports (viewH > viewW), match center square to viewH * overscan.
  const targetSquareSide = Math.max(viewW, viewH) * overscan;

  let width: number;
  let height: number;
  if (srcRatio >= 1) {
    // Landscape or square: height holds the center square; width extends left/right past edges to crop bars!
    height = targetSquareSide;
    width = targetSquareSide * srcRatio;
  } else {
    // Portrait: width holds the center square; height extends top/bottom past edges.
    width = targetSquareSide;
    height = targetSquareSide / srcRatio;
  }

  return {
    left: (viewW - width) / 2,
    top: (viewH - height) / 2,
    width,
    height,
  };
}

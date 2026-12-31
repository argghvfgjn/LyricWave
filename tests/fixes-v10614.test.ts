import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCenterSquareBackdropBox } from '../src/utils/backdropLayout.ts';
import { computeSheetTimingDuration } from '../src/utils/sheetMotion.ts';
import {
  computeAdaptiveSliceCount,
  computeSweepSliceGeometry,
} from '../src/utils/sweepGradient.ts';

test('computeCenterSquareBackdropBox crops 16:9 YouTube pillarbox bars off tablet edges', () => {
  const box = computeCenterSquareBackdropBox({
    viewWidth: 1280,
    viewHeight: 800,
    sourceWidth: 1280,
    sourceHeight: 720,
    overscan: 1.12,
  });
  // Center square (720/1280 of image width) spans full tablet width * 1.12
  const centerSquareLeft = box.left + box.width * ((1280 - 720) / 2 / 1280);
  const centerSquareRight = box.left + box.width * ((1280 + 720) / 2 / 1280);
  assert.ok(centerSquareLeft < 0, `expected left edge < 0, got ${centerSquareLeft}`);
  assert.ok(centerSquareRight > 1280, `expected right edge > 1280, got ${centerSquareRight}`);
  assert.ok(box.top < 0);
  assert.ok(box.top + box.height > 800);
});

test('computeCenterSquareBackdropBox covers 100% tablet width for 1:1 square artwork', () => {
  const box = computeCenterSquareBackdropBox({
    viewWidth: 1280,
    viewHeight: 800,
    sourceWidth: 1000,
    sourceHeight: 1000,
    overscan: 1.12,
  });
  assert.ok(box.width >= 1280 * 1.12 - 0.1);
  assert.ok(box.height >= 1280 * 1.12 - 0.1);
  assert.ok(box.left < 0);
  assert.ok(box.top < 0);
});

test('computeCenterSquareBackdropBox falls back safely to square before onLoad fires', () => {
  const box = computeCenterSquareBackdropBox({
    viewWidth: 1280,
    viewHeight: 800,
    sourceWidth: null,
    sourceHeight: undefined,
    overscan: 1.12,
  });
  assert.equal(Math.round(box.width), Math.round(1280 * 1.12));
  assert.equal(Math.round(box.height), Math.round(1280 * 1.12));
  assert.ok(box.left < 0 && box.left + box.width > 1280);
});

test('computeCenterSquareBackdropBox handles portrait artwork without side gaps', () => {
  const box = computeCenterSquareBackdropBox({
    viewWidth: 1280,
    viewHeight: 800,
    sourceWidth: 800,
    sourceHeight: 1200,
    overscan: 1.1,
  });
  assert.ok(box.width >= 1280 * 1.1 - 0.1);
  assert.ok(box.height > box.width);
  assert.ok(box.left < 0 && box.top < 0);
});

test('computeAdaptiveSliceCount produces 1dp-level smooth slice density', () => {
  assert.equal(computeAdaptiveSliceCount(28, 16, 32), 28);
  assert.equal(computeAdaptiveSliceCount(10, 16, 32), 16);
  assert.equal(computeAdaptiveSliceCount(60, 16, 32), 32);
});

test('computeSweepSliceGeometry is strictly contiguous, non-overlapping, and virtually stepless', () => {
  const geo = computeSweepSliceGeometry({
    rawEdge: 96,
    featherPx: 28,
    safeInnerWidth: 140,
    baseAlpha: 0.34,
    sliceCount: 28,
  });
  assert.equal(geo.solidEnd, 68);
  assert.equal(geo.unlitStart, 96);
  assert.equal(geo.slices.length, 28);

  let expectedX = geo.solidEnd;
  let prevAlpha = 1;
  for (const s of geo.slices) {
    assert.equal(s.x0, expectedX, 'zero gap and zero overlap between slices');
    assert.ok(s.width > 0);
    assert.ok(s.alpha <= prevAlpha, 'alpha must decrease monotonically');
    assert.ok(prevAlpha - s.alpha < 0.04, `alpha step too large: ${prevAlpha - s.alpha}`);
    expectedX += s.width;
    prevAlpha = s.alpha;
  }
  assert.equal(expectedX, geo.unlitStart);
});

test('sheet timing duration prevents overly fast manual flick slamming', () => {
  // Even a very fast manual flick stays >= 300ms on open and >= 260ms on close
  assert.ok(computeSheetTimingDuration(0.3, 8.0, true) >= 300);
  assert.ok(computeSheetTimingDuration(0.3, 8.0, false) >= 260);
  // Full tap open/close feels calm and unified
  const tapOpen = computeSheetTimingDuration(1, 0, true);
  const tapClose = computeSheetTimingDuration(1, 0, false);
  assert.equal(tapOpen, 460);
  assert.equal(tapClose, 400);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { computeAnchoredScrollYForKanaToggle } from '../src/lyrics/scrollGeometry.ts';
import {
  CHROME_FADE_END,
  CHROME_FADE_START,
  computeSeamlessChromeOpacity,
  computeSheetTimingDuration,
} from '../src/utils/sheetMotion.ts';

test('katakana toggle anchor pins highlighted line at exact screen Y on expand', () => {
  const oldAnchorY = 420;
  const oldScrollY = 310;
  const pinnedScreenY = oldAnchorY - oldScrollY; // 110px from top
  const newAnchorY = 560; // lines above expanded by +140px
  const nextScrollY = computeAnchoredScrollYForKanaToggle(newAnchorY, pinnedScreenY);
  assert.equal(nextScrollY, 450);
  assert.equal(newAnchorY - nextScrollY, pinnedScreenY);
});

test('katakana toggle anchor pins highlighted line at exact screen Y on collapse', () => {
  const oldAnchorY = 560;
  const oldScrollY = 450;
  const pinnedScreenY = oldAnchorY - oldScrollY; // 110px from top
  const newAnchorY = 420; // lines above collapsed by -140px
  const nextScrollY = computeAnchoredScrollYForKanaToggle(newAnchorY, pinnedScreenY);
  assert.equal(nextScrollY, 310);
  assert.equal(newAnchorY - nextScrollY, pinnedScreenY);
});

test('katakana toggle anchor clamps safely to 0 near top of lyrics', () => {
  assert.equal(computeAnchoredScrollYForKanaToggle(40, 120), 0);
  assert.equal(computeAnchoredScrollYForKanaToggle(Number.NaN, 120), 0);
  assert.equal(computeAnchoredScrollYForKanaToggle(200, Number.POSITIVE_INFINITY), 0);
});

test('katakana toggle anchor stays drift-free across repeated ON/OFF toggles', () => {
  let y = 360;
  let scrollY = 260;
  const originalScreenY = y - scrollY;
  for (let i = 0; i < 20; i++) {
    const pinned = y - scrollY;
    y += i % 2 === 0 ? 115 : -115;
    scrollY = computeAnchoredScrollYForKanaToggle(y, pinned);
    assert.equal(y - scrollY, originalScreenY);
  }
});

test('seamless chrome fade smoothstep completes at exact 1.0 with zero end cliff', () => {
  assert.equal(computeSeamlessChromeOpacity(0), 0);
  assert.equal(computeSeamlessChromeOpacity(CHROME_FADE_START), 0);
  assert.equal(computeSeamlessChromeOpacity(CHROME_FADE_END), 1);
  assert.equal(computeSeamlessChromeOpacity(1.2), 1);
  // Midpoint of smoothstep is exactly 0.5
  const mid = (CHROME_FADE_START + CHROME_FADE_END) / 2;
  assert.ok(Math.abs(computeSeamlessChromeOpacity(mid) - 0.5) < 1e-9);
  // Monotonically increasing & gentle near endpoints
  const nearStart = computeSeamlessChromeOpacity(CHROME_FADE_START + 0.01);
  const nearEnd = computeSeamlessChromeOpacity(CHROME_FADE_END - 0.01);
  assert.ok(nearStart > 0 && nearStart < 0.01);
  assert.ok(nearEnd < 1 && nearEnd > 0.99);
});

test('sheet timing duration scales smoothly with remaining distance and flick velocity', () => {
  assert.equal(computeSheetTimingDuration(0, 0, true), 0);
  const fullOpen = computeSheetTimingDuration(1, 0, true);
  const halfOpen = computeSheetTimingDuration(0.5, 0, true);
  const fastFlick = computeSheetTimingDuration(0.8, 3.0, true);
  assert.ok(fullOpen >= 420 && fullOpen <= 500);
  assert.ok(halfOpen < fullOpen && halfOpen >= 300);
  assert.ok(fastFlick < computeSheetTimingDuration(0.8, 0, true));
  const fullClose = computeSheetTimingDuration(1, 0, false);
  assert.ok(fullClose >= 360 && fullClose <= 440);
});

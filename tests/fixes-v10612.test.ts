import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOverlapGroups,
  computeActiveLineIndices,
  computeEndFooterScrollY,
} from '../src/lyrics/scrollGeometry.ts';
import type { LyricsLine } from '../src/lyrics/types.ts';

function line(id: string, text: string, startMs: number, endMs: number): LyricsLine {
  return { id, text, startMs, endMs };
}

test('2-line overlapping vocals keep earlier line lit until entire group ends', () => {
  const lines = [
    line('l1', 'First overlapping line', 10000, 18000),
    line('l2', 'Second overlapping line', 13000, 19000),
    line('l3', 'After group line', 24000, 28000),
  ];
  const overlapMeta = buildOverlapGroups(lines);
  assert.equal(overlapMeta.groups.length, 2);
  assert.deepEqual(overlapMeta.groups[0].indices, [0, 1]);

  // Mid-overlap: both active
  const r1 = computeActiveLineIndices({
    lines,
    overlapMeta,
    effectivePosMs: 15000,
    interludeActive: false,
    leadMs: 140,
    holdMs: 15,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(r1.indices, [0, 1]);
  assert.equal(r1.isAfterFinalLine, false);

  // Past line 1's own endMs (18000) but line 2 still singing -> BOTH stay lit
  const r2 = computeActiveLineIndices({
    lines,
    overlapMeta,
    effectivePosMs: 18500,
    interludeActive: false,
    leadMs: 140,
    holdMs: 15,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(r2.indices, [0, 1]);

  // Past entire group endMs -> both clear
  const r3 = computeActiveLineIndices({
    lines,
    overlapMeta,
    effectivePosMs: 19500,
    interludeActive: false,
    leadMs: 140,
    holdMs: 15,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(r3.indices, []);
});

test('3-line simultaneous overlapping chorus keeps all 3 lines lit together until end', () => {
  const lines = [
    line('c1', 'Chorus part 1', 10000, 16000),
    line('c2', 'Chorus part 2', 11000, 18000),
    line('c3', 'Chorus part 3', 14000, 21000),
  ];
  const overlapMeta = buildOverlapGroups(lines);
  assert.equal(overlapMeta.groups.length, 1);
  assert.deepEqual(overlapMeta.groups[0].indices, [0, 1, 2]);

  const mid = computeActiveLineIndices({
    lines,
    overlapMeta,
    effectivePosMs: 15000,
    interludeActive: false,
    leadMs: 140,
    holdMs: 15,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(mid.indices, [0, 1, 2]);

  // Line 1 & 2 already past their individual endMs, line 3 still active -> all 3 remain lit
  const late = computeActiveLineIndices({
    lines,
    overlapMeta,
    effectivePosMs: 19000,
    interludeActive: false,
    leadMs: 140,
    holdMs: 15,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(late.indices, [0, 1, 2]);
  assert.equal(late.isAfterFinalLine, false);

  // After final line ends -> all clear and trigger end-of-song footer scroll
  const after = computeActiveLineIndices({
    lines,
    overlapMeta,
    effectivePosMs: 21500,
    interludeActive: false,
    leadMs: 140,
    holdMs: 15,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(after.indices, []);
  assert.equal(after.isAfterFinalLine, true);
});

test('computeEndFooterScrollY places source credit cleanly at top of viewport', () => {
  assert.equal(computeEndFooterScrollY(1200), 1190);
  assert.equal(computeEndFooterScrollY(5), 0);
  assert.equal(computeEndFooterScrollY(null), null);
});

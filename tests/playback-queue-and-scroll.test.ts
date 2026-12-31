import assert from 'node:assert/strict';
import test from 'node:test';
import { computeLyricScrollTargetY } from '../src/lyrics/scrollGeometry.ts';
import {
  buildNativeUpcomingWindow,
  computeNativeTopUpTracks,
  MAX_NATIVE_UPCOMING,
} from '../src/services/playbackQueue.ts';
import type { Track } from '../src/types/music.ts';

function makeTrack(id: string): Track {
  return {
    id,
    title: `Track ${id}`,
    artist: 'Artist',
    album: 'Album',
    durationSec: 200,
    uri: `file:///storage/emulated/0/Music/${id}.mp3`,
    palette: ['#111111', '#222222', '#333333'],
    source: 'media_library',
  };
}

test('buildNativeUpcomingWindow bounds ExoPlayer playlist size on 500-track libraries', () => {
  const lib = Array.from({ length: 500 }, (_, i) => makeTrack(`t${i}`));
  const upcoming = buildNativeUpcomingWindow({
    activeTrack: lib[0],
    explicitQueue: lib.slice(1),
    libraryTracks: lib,
    autoplay: true,
    repeatMode: 'off',
    shuffle: false,
  });

  assert.equal(upcoming.length, MAX_NATIVE_UPCOMING);
  assert.equal(upcoming[0].id, 't1');
  assert.equal(upcoming[24].id, 't25');
});

test('buildNativeUpcomingWindow preserves explicit session subset in repeat-all mode', () => {
  const favA = makeTrack('favA');
  const favB = makeTrack('favB');
  const favC = makeTrack('favC');
  const other = makeTrack('other');

  const upcoming = buildNativeUpcomingWindow({
    activeTrack: favA,
    explicitQueue: [favB, favC],
    libraryTracks: [favA, favB, favC, other],
    autoplay: true,
    repeatMode: 'all',
    shuffle: false,
    maxCount: 8,
  });

  assert.equal(upcoming.length, 8);
  assert.ok(
    upcoming.every((t) => t.id !== 'other'),
    'Repeat-all on explicit Favorites/Daily-3 subset should not pull unrelated library tracks'
  );
  // Exact cycle: favB, favC, favA, favB, favC, favA, favB, favC
  assert.deepEqual(
    upcoming.map((t) => t.id),
    ['favB', 'favC', 'favA', 'favB', 'favC', 'favA', 'favB', 'favC']
  );
});

test('computeNativeTopUpTracks never duplicates already-scheduled tracks or consecutive tail track', () => {
  const a = makeTrack('A');
  const b = makeTrack('B');
  const c = makeTrack('C');

  // When B is active and C is already scheduled ahead, topping up must NOT duplicate C right after C!
  const toAppend = computeNativeTopUpTracks({
    currentTrack: b,
    scheduledAhead: [c],
    remainingQueue: [c],
    libraryTracks: [a, b, c],
    autoplay: true,
    repeatMode: 'off',
    shuffle: false,
    threshold: 5,
    maxAhead: 5,
  });

  assert.ok(toAppend.length > 0);
  assert.notEqual(toAppend[0].id, 'C', 'Must never schedule C immediately after C');
  assert.equal(toAppend[0].id, 'A');
  assert.equal(toAppend[1].id, 'B');
});

test('computeNativeTopUpTracks returns empty when enough tracks remain ahead or repeatMode is one', () => {
  const lib = Array.from({ length: 20 }, (_, i) => makeTrack(`s${i}`));

  const enoughAhead = computeNativeTopUpTracks({
    currentTrack: lib[0],
    scheduledAhead: lib.slice(1, 13),
    remainingQueue: lib.slice(1),
    libraryTracks: lib,
    autoplay: true,
    repeatMode: 'off',
    shuffle: false,
  });
  assert.equal(enoughAhead.length, 0);

  const repeatOne = computeNativeTopUpTracks({
    currentTrack: lib[0],
    scheduledAhead: [],
    remainingQueue: lib.slice(1),
    libraryTracks: lib,
    autoplay: true,
    repeatMode: 'one',
    shuffle: false,
  });
  assert.equal(repeatOne.length, 0);
});

test('computeLyricScrollTargetY anchors intro 3-dots at y=0 and glides Line 0 smoothly into Line 1 on exit', () => {
  // Intro 3-dots (40px) sit at y=14..54, Line 0 sits at y=54
  const introLayouts = {
    0: { y: 54, height: 110 },
    1: { y: 164, height: 110 },
    2: { y: 274, height: 110 },
  };

  // During intro 3-dots -> strictly y = 0 so dots sit cleanly below contentPaddingTop
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 0,
      lineLayouts: introLayouts,
      introDotsVisible: true,
      interludeBeforeIndex: 0,
      contentPaddingTop: 14,
    }),
    0
  );
  // Once intro 3-dots finish -> Line 0 glides smoothly to 54 - 14 = 40 (no snap, dots fade out off-screen above)
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 0,
      lineLayouts: introLayouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 14,
    }),
    40
  );

  // Line 1 anchors cleanly at Line 1 beneath contentPaddingTop (164 - 14 = 150)
  const line1Target = computeLyricScrollTargetY({
    anchorIndex: 1,
    lineLayouts: introLayouts,
    introDotsVisible: false,
    interludeBeforeIndex: null,
    contentPaddingTop: 14,
  });
  assert.equal(line1Target, 150);
});

test('computeLyricScrollTargetY anchors active mid-song 3-dots unclipped and glides smoothly onto next line', () => {
  // Before Fabric onLayout reflects +40px expanded mid-song InterludeDots slot before Line 3
  const preExpandLayouts = {
    2: { y: 230, height: 110 },
    3: { y: 340, height: 110 },
    4: { y: 450, height: 110 },
  };
  // After Fabric onLayout expands the 40px InterludeDots slot before Line 3 (Line 3 sits at 380)
  const expandedLayouts = {
    2: { y: 230, height: 110 },
    3: { y: 380, height: 110 },
    4: { y: 490, height: 110 },
  };

  // Both before and after onLayout, active mid-song 3-dots target exact same unclipped top (340 - 22 = 318)
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 3,
      lineLayouts: preExpandLayouts,
      introDotsVisible: false,
      interludeBeforeIndex: 3,
      contentPaddingTop: 22,
    }),
    340 - 22
  );
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 3,
      lineLayouts: expandedLayouts,
      introDotsVisible: false,
      interludeBeforeIndex: 3,
      contentPaddingTop: 22,
    }),
    340 - 22
  );

  // Once mid-song interlude ends (slot stays expanded off-screen above), Line 3 glides +40px to 380 - 22 = 358
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 3,
      lineLayouts: expandedLayouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 22,
    }),
    380 - 22
  );
});

test('computeLyricScrollTargetY vertically centers the active line in tablet split-screen mode', () => {
  const layouts = {
    0: { y: 300, height: 80 },
    1: { y: 380, height: 100 },
    2: { y: 520, height: 100 }, // expanded 40px interlude slot stays above Line 2
  };

  // Line 0 center is 300 + 40 = 340; viewport half is 360 -> clamped to 0
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 0,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 300,
      centerActiveLine: true,
      viewportHeight: 720,
    }),
    0
  );

  // Line 1 center is 380 + 50 = 430; viewport half is 360 -> target 70
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 1,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 300,
      centerActiveLine: true,
      viewportHeight: 720,
    }),
    70
  );

  // Line 2 active center is 520 + 50 = 570 -> 570 - 360 = 210
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 2,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 300,
      centerActiveLine: true,
      viewportHeight: 720,
    }),
    210
  );

  // Active mid-song interlude before Line 2 centers the 40px dots slot (y=480..520, center=500 -> 140)
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 2,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: 2,
      contentPaddingTop: 300,
      centerActiveLine: true,
      viewportHeight: 720,
    }),
    140
  );
});

test('computeLyricScrollTargetY anchors active line at Line 1 beneath narrow top padding', () => {
  const layouts = {
    0: { y: 80, height: 120 },
    1: { y: 200, height: 100 },
    2: { y: 340, height: 100 }, // expanded 40px interlude slot above Line 2
  };

  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 0,
      lineLayouts: layouts,
      introDotsVisible: true,
      interludeBeforeIndex: 0,
      contentPaddingTop: 22,
      centerActiveLine: false,
      viewportHeight: 600,
    }),
    0
  );

  // Line 1 top (200) - contentPaddingTop (22) = 178
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 1,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 22,
      centerActiveLine: false,
      viewportHeight: 600,
    }),
    178
  );

  // Line 2 active top (340) - contentPaddingTop (22) = 318
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 2,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: 22,
      centerActiveLine: false,
      viewportHeight: 600,
    }),
    318
  );
});

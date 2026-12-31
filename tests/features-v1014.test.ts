import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildOverlapGroups,
  computeActiveLineIndices,
  computeOverlapPinAnchorIndex,
  MAX_OVERLAP_PIN_LINES,
  OVERLAP_MIN_MS,
} from '../src/lyrics/scrollGeometry.ts';
import type { LyricsLine } from '../src/lyrics/types.ts';
import {
  classifyAudioQualityLabel,
  detectAudioQualityFromBytes,
} from '../src/services/audioQualityParser.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function mkLine(id: string, startMs: number, endMs: number): LyricsLine {
  return { id, startMs, endMs, text: id };
}

function makeFlacHeader(sampleRateHz: number, bitDepth: number): Uint8Array {
  const b = new Uint8Array(42);
  // "fLaC"
  b[0] = 0x66;
  b[1] = 0x4c;
  b[2] = 0x61;
  b[3] = 0x43;
  // STREAMINFO block header (type 0, length 34)
  b[4] = 0x80;
  b[5] = 0x00;
  b[6] = 0x00;
  b[7] = 0x22;
  // Payload starts at offset 8; sampleRate(20b) + ch-1(3b) + bps-1(5b) at payload +10..+13
  const bpsMinus1 = bitDepth - 1;
  b[18] = (sampleRateHz >>> 12) & 0xff;
  b[19] = (sampleRateHz >>> 4) & 0xff;
  b[20] = ((sampleRateHz & 0x0f) << 4) | ((bpsMinus1 >>> 4) & 0x01);
  b[21] = (bpsMinus1 & 0x0f) << 4;
  return b;
}

function makeWavHeader(sampleRateHz: number, bitDepth: number): Uint8Array {
  const b = new Uint8Array(44);
  const putStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) b[off + i] = s.charCodeAt(i);
  };
  putStr(0, 'RIFF');
  putStr(8, 'WAVE');
  putStr(12, 'fmt ');
  b[16] = 16; // chunk size 16 LE
  b[20] = 1; // PCM
  b[22] = 2; // stereo
  // sampleRate LE at 24..27
  b[24] = sampleRateHz & 0xff;
  b[25] = (sampleRateHz >>> 8) & 0xff;
  b[26] = (sampleRateHz >>> 16) & 0xff;
  b[27] = (sampleRateHz >>> 24) & 0xff;
  // bitDepth LE at 34..35
  b[34] = bitDepth & 0xff;
  b[35] = (bitDepth >>> 8) & 0xff;
  return b;
}

test('v1.0.14 Overlap rules: ignores tiny bleed (<180ms), keeps per-line litUntilMs exact with zero chain drift, and pins effectively unlimited lines', () => {
  assert.equal(OVERLAP_MIN_MS, 180);
  assert.ok(MAX_OVERLAP_PIN_LINES >= 100);

  // 100ms tiny overlap is NOT treated as simultaneous singing
  const tinyBleed = [mkLine('l0', 1000, 3100), mkLine('l1', 3000, 5000)];
  const tinyMeta = buildOverlapGroups(tinyBleed);
  assert.equal(tinyMeta.groups.length, 2);

  // Exact per-line hold (NO chain drift!):
  // a(1.0–3.5s) overlaps b(3.0–6.0s) -> a stays lit until b ends (6.0s), NOT c(7.5s)
  // b(3.0–6.0s) overlaps c(5.2–7.5s) -> b stays lit until c ends (7.5s)
  // c(5.2–7.5s) overlaps d(7.0–9.0s) -> c stays lit until d ends (9.0s)
  // d(7.0–9.0s) overlaps e(8.5–10.5s) -> d stays lit until e ends (10.5s)
  const realOverlap = [
    mkLine('a', 1000, 3500),
    mkLine('b', 3000, 6000),
    mkLine('c', 5200, 7500),
    mkLine('d', 7000, 9000),
    mkLine('e', 8500, 10500),
  ];
  const meta = buildOverlapGroups(realOverlap);
  assert.equal(meta.litUntilMs.length, 5);
  assert.equal(meta.litUntilMs[0], 6000);
  assert.equal(meta.litUntilMs[1], 7500);
  assert.equal(meta.litUntilMs[2], 9000);
  assert.equal(meta.litUntilMs[3], 10500);
  assert.equal(meta.litUntilMs[4], 10500);

  // At 5500ms, a + b + c are all simultaneously active
  const activeEarly = computeActiveLineIndices({
    lines: realOverlap,
    overlapMeta: meta,
    effectivePosMs: 5500,
    interludeActive: false,
    leadMs: 140,
    holdMs: 80,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(activeEarly.indices, [0, 1, 2]);

  // At 6500ms (after b ended at 6000+80ms), 'a' turns OFF while b + c remain lit!
  const activeAfterB = computeActiveLineIndices({
    lines: realOverlap,
    overlapMeta: meta,
    effectivePosMs: 6500,
    interludeActive: false,
    leadMs: 140,
    holdMs: 80,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(activeAfterB.indices, [1, 2]);

  // At 8800ms, only c + d + e are active (a & b already ended cleanly)
  const activeLate = computeActiveLineIndices({
    lines: realOverlap,
    overlapMeta: meta,
    effectivePosMs: 8800,
    interludeActive: false,
    leadMs: 140,
    holdMs: 80,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(activeLate.indices, [2, 3, 4]);

  // After final line ends (10500 + 80 = 10580), ALL turn off cleanly
  const activeDone = computeActiveLineIndices({
    lines: realOverlap,
    overlapMeta: meta,
    effectivePosMs: 10800,
    interludeActive: false,
    leadMs: 140,
    holdMs: 80,
    interludeThresholdMs: 4500,
  });
  assert.deepEqual(activeDone.indices, []);
  assert.equal(activeDone.isAfterFinalLine, true);

  // Pinning stays on line 0 when all 5 fit in viewport, advances ONLY when bottom line overflows
  const layouts = {
    0: { y: 22, height: 60 },
    1: { y: 82, height: 60 },
    2: { y: 142, height: 60 },
    3: { y: 202, height: 60 },
    4: { y: 262, height: 60 },
  };
  assert.equal(
    computeOverlapPinAnchorIndex({
      activeIndices: [0, 1, 2, 3, 4],
      lineLayouts: layouts,
      viewportHeight: 420,
    }),
    0
  );
  assert.equal(
    computeOverlapPinAnchorIndex({
      activeIndices: [0, 1, 2, 3, 4],
      lineLayouts: layouts,
      viewportHeight: 300, // avail = 250dp (with 10dp top padding) -> shows lines 1..4 (span 240)
    }),
    1
  );
  assert.equal(
    computeOverlapPinAnchorIndex({
      activeIndices: [0, 1, 2, 3, 4],
      lineLayouts: layouts,
      viewportHeight: 280, // avail = 230dp -> shows lines 2..4 (span 180)
    }),
    2
  );
});

test('v1.0.14 Audio quality detector classifies Hi-Res Lossless (incl. 24bit/48kHz), Lossless, AAC, MP3, OGG, and OPUS', () => {
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(makeFlacHeader(44100, 16), 'a.flac')),
    'ロスレス'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(makeFlacHeader(48000, 24), 'a.flac')),
    'ハイレゾロスレス'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(makeFlacHeader(96000, 24), 'a.flac')),
    'ハイレゾロスレス'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(makeWavHeader(44100, 16), 'a.wav')),
    'ロスレス'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(makeWavHeader(48000, 24), 'a.wav')),
    'ハイレゾロスレス'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(makeFlacHeader(96000, 24), 'a.flac'), 'en'),
    'Hi-Res Lossless'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(null, 'song.m4a')),
    'AAC'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(null, 'song.mp3')),
    'MP3'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(null, 'song.ogg')),
    'OGG'
  );
  assert.equal(
    classifyAudioQualityLabel(detectAudioQualityFromBytes(null, 'song.opus')),
    'OPUS'
  );
});

test('v1.0.14 Pause freeze, stale-lyrics synchronous clear, fade-in, and plain-text seekbar quality label are wired', () => {
  const lyricsSrc = read('src/components/SyncedLyricsView.tsx');
  assert.ok(lyricsSrc.includes('const frozenPos ='));
  assert.ok(lyricsSrc.includes('isStaleTrackLyrics'));
  assert.ok(lyricsSrc.includes('lyricsFadeOpacity'));
  assert.ok(lyricsSrc.includes('lyricsFadeAnimStyle'));

  const ctxSrc = read('src/context/PlayerContext.tsx');
  assert.ok(ctxSrc.includes('trackId: nextTrack.id'));
  assert.ok(ctxSrc.includes('trackId: track.id'));

  const barSrc = read('src/components/ProgressBar.tsx');
  assert.ok(barSrc.includes('qualityPill'));
  assert.ok(barSrc.includes('qualityWaveIcon'));
  assert.ok(barSrc.includes('qualityLabelText'));
  assert.ok(barSrc.includes('qualityLabel ?'));

  // 3-dot interlude exit freeze + frosted 1:1 compact Artwork UI
  assert.ok(lyricsSrc.includes('frozenProgressSV'));
  assert.ok(lyricsSrc.includes('activeFlagSV'));
  const modalSrc = read('src/components/NowPlayingModal.tsx');
  assert.ok(modalSrc.includes('useCompactSquareSplit'));
  assert.ok(modalSrc.includes('frosted={useCompactSquareSplit}'));
  assert.ok(modalSrc.includes('compactSplitArtworkStage'));
  const backdropSrc = read('src/components/AmbientBackdrop.tsx');
  assert.ok(backdropSrc.includes('frosted?: boolean'));
});

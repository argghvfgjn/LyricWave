import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeEndDismissScrollY,
  computeEndFooterScrollY,
  LYRICS_TOP_PADDING,
} from '../src/lyrics/scrollGeometry.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.15 Kotlin LyricWaveSweepTextView shares single Choreographer clock and preserves partial sweep during fade-out', () => {
  const kt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveSweepTextView.kt');
  assert.ok(kt.includes('private val activeViews = LinkedHashSet<LyricWaveSweepTextView>()'));
  assert.ok(kt.includes('private val sharedFrameCallback = object : Choreographer.FrameCallback'));
  assert.ok(kt.includes('private var exitFrozenProgress: Float = 0f'));
  assert.ok(kt.includes('applySweepShaderAt(exitFrozenProgress, peakAlpha)'));
});

test('v1.0.15 Pause/resume rewind guard, higher Line 1 top padding, and tablet end full slide-out', () => {
  assert.equal(LYRICS_TOP_PADDING, 10);
  assert.equal(computeEndFooterScrollY(1000), 990);
  assert.equal(computeEndDismissScrollY(1000, 40), 1072);
  assert.equal(computeEndDismissScrollY(null, 40), null);

  const ctx = read('src/context/PlayerContext.tsx');
  assert.ok(ctx.includes('pauseResumeIgnoreUntilRef'));
  assert.ok(ctx.includes('isStalePauseRewind'));

  const lyrics = read('src/components/SyncedLyricsView.tsx');
  assert.ok(lyrics.includes('computeEndDismissScrollY'));
  assert.ok(lyrics.includes('shouldHideEndFooter'));
  assert.ok(lyrics.includes('nativeClockPosMs={nativeClockSync.posMs}'));
  assert.ok(lyrics.includes('compactSplit={compactSplit}'));
});

test('v1.0.15 Tablet 2-pane lyrics alignment and synced version >= 1.0.15', () => {
  const modal = read('src/components/NowPlayingModal.tsx');
  assert.ok(modal.includes('hideEndFooter={true}'));
  assert.ok(modal.includes('top: 8'));

  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.1[5-9]\d*$/);
  assert.match(appJson.expo.runtimeVersion, /^1\.0\.1[5-9]\d*$/);
  assert.ok(appJson.expo.android.versionCode >= 17);
});

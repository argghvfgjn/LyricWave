import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildOverlapGroups,
  computeInterludeState,
  computeLyricScrollTargetY,
  computeOverlapPinAnchorIndex,
  EDGE_FADE_BOTTOM_DP,
  EDGE_FADE_TOP_DP,
  LYRICS_TOP_PADDING,
  MAX_OVERLAP_PIN_LINES,
  UNIFORM_INACTIVE_LYRIC_ALPHA,
} from '../src/lyrics/scrollGeometry.ts';
import type { LyricsLine } from '../src/lyrics/types.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function mkLine(id: string, startMs: number, endMs: number, text = 'line'): LyricsLine {
  return { id, startMs, endMs, text };
}

test('v1.0.13+ MediaSession v6 removes PlaybackParameters(0f) crash, keeps atomic replaceAll, artworkData, and pre-resolved upcoming art', () => {
  const metaKt = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/MetadataInjectingPlayer.kt'
  );
  assert.ok(metaKt.includes('/* lw-clean-metadata-player-v7 */'));
  assert.ok(!metaKt.includes('PlaybackParameters(0f)'));
  assert.ok(!metaKt.includes('transitionHoldActive'));
  assert.ok(!metaKt.includes('watchdogRunnable'));
  assert.ok(!metaKt.includes('setArtworkData(null'));
  assert.ok(metaKt.includes('setInitialMetadata(metadata: Metadata?)'));
  assert.ok(metaKt.includes('builder.setArtworkData(cachedBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER)'));
  assert.ok(metaKt.includes('MAX_ARTWORK_DIM_PX = 512'));

  const plKt = read('node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioPlaylist.kt');
  assert.ok(plKt.includes('/* lw-replace-all-v1 */'));
  assert.ok(plKt.includes('ref.setMediaItems(mediaItems, clampedStart, 0L)'));
  assert.ok(plKt.includes('ref.currentPosition > 250L'));

  const modKt = read('node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioModule.kt');
  assert.ok(modKt.includes('Function("replaceAll")'));

  const svcKt = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/AudioControlsService.kt'
  );
  assert.ok(svcKt.includes('/* lw-transition-meta-v6 */'));
  assert.ok(svcKt.includes('/* lw-set-active-v6 */'));
  assert.ok(svcKt.includes('/* lw-set-options-v6 */'));
  assert.ok(svcKt.includes('MediaSession.Builder(this@AudioControlsService, sessionPlayer)'));
  assert.ok(!svcKt.includes('p.seekTo(p.currentMediaItemIndex, 0L)'));

  const ctxSrc = read('src/context/PlayerContext.tsx');
  assert.ok(ctxSrc.includes('playlist.replaceAll(sources, targetIndex)'));
  assert.ok(ctxSrc.includes('upcomingResolvePromise'));
  assert.ok(ctxSrc.includes('artworkUrlById'));

  const expoModCfg = JSON.parse(read('node_modules/expo-audio/expo-module.config.json'));
  assert.equal(
    expoModCfg.android?.publication,
    undefined,
    'expo-audio must build from patched Kotlin source instead of unpatched local-maven-repo AAR'
  );
});

test('v1.0.13 Fix 2: Kotlin LyricWaveSweepTextView uses DPI-independent 10..20dp 12-stop gradient, DITHER, nanoTime, and commitProps batching', () => {
  const sweepKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveSweepTextView.kt');
  assert.ok(sweepKt.includes('Paint.DITHER_FLAG'));
  assert.ok(sweepKt.includes('PixelUtil.toPixelFromDIP(10f)'));
  assert.ok(sweepKt.includes('PixelUtil.toPixelFromDIP(20f)'));
  assert.ok(sweepKt.includes('val stopCount = 12'));
  assert.ok(sweepKt.includes('System.nanoTime()'));
  assert.ok(sweepKt.includes('fun commitProps()'));

  const mgrKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveSweepTextManager.kt');
  assert.ok(mgrKt.includes('override fun onAfterUpdateTransaction'));
  assert.ok(mgrKt.includes('view.commitProps()'));
});

test('v1.0.13 Fix 3: computeInterludeState eliminates 85ms dead-zone bug for intro & mid-song interludes', () => {
  const lines = [mkLine('a', 5000, 9000), mkLine('b', 16000, 20000)];
  const meta = buildOverlapGroups(lines);

  const intro = computeInterludeState({
    lines,
    overlapMeta: meta,
    effectivePosMs: 2430,
    leadMs: 140,
    gapThresholdMs: 4500,
  });
  assert.ok(intro && intro.beforeIndex === 0);
  assert.ok(intro.progress > 0.4 && intro.progress < 0.6);

  // Mid-song gap 9000..16000 (7000ms >= 4500ms): null at +16ms, ACTIVE at +100ms!
  assert.equal(
    computeInterludeState({
      lines,
      overlapMeta: meta,
      effectivePosMs: 9016,
      leadMs: 140,
      gapThresholdMs: 4500,
    }),
    null
  );
  const mid = computeInterludeState({
    lines,
    overlapMeta: meta,
    effectivePosMs: 9100,
    leadMs: 140,
    gapThresholdMs: 4500,
  });
  assert.ok(mid && mid.beforeIndex === 1);
  assert.equal(mid.progress, 0);

  const midHalf = computeInterludeState({
    lines,
    overlapMeta: meta,
    effectivePosMs: 12480,
    leadMs: 140,
    gapThresholdMs: 4500,
  });
  assert.ok(midHalf && midHalf.progress > 0.48 && midHalf.progress < 0.52);

  // Shared helper used in SyncedLyricsView rAF clock & memo
  const lyricsSrc = read('src/components/SyncedLyricsView.tsx');
  assert.ok(lyricsSrc.includes('computeInterludeState('));
  assert.ok(lyricsSrc.includes('interludeProgressSV'));
  assert.ok(!lyricsSrc.includes("height: v <= 0.005 ? 0 : interpolate(v, [0, 1], [0, INTERLUDE_DOTS_HEIGHT]"));
});

test('v1.0.13+ Line 1 anchor, uniform 0.21 opacity, effectively unlimited overlap pin with overflow advance, and narrow fadingEdgeLength', () => {
  assert.equal(UNIFORM_INACTIVE_LYRIC_ALPHA, 0.21);
  assert.ok(MAX_OVERLAP_PIN_LINES >= 100);
  assert.equal(EDGE_FADE_TOP_DP, 18);
  assert.equal(EDGE_FADE_BOTTOM_DP, 40);

  const layouts = {
    0: { y: 22, height: 80 },
    1: { y: 102, height: 80 },
    2: { y: 182, height: 80 },
    3: { y: 262, height: 80 },
    4: { y: 342, height: 80 },
  };

  // 2 overlapping lines stay pinned at line 0
  assert.equal(
    computeOverlapPinAnchorIndex({ activeIndices: [0, 1], lineLayouts: layouts, viewportHeight: 500 }),
    0
  );
  // 4 overlapping lines still fit inside 500dp -> keep line 0 pinned
  assert.equal(
    computeOverlapPinAnchorIndex({ activeIndices: [0, 1, 2, 3], lineLayouts: layouts, viewportHeight: 500 }),
    0
  );
  // 5 overlapping lines still fit inside 500dp (avail 438dp >= span 400dp) -> keep line 0 pinned!
  assert.equal(
    computeOverlapPinAnchorIndex({ activeIndices: [0, 1, 2, 3, 4], lineLayouts: layouts, viewportHeight: 500 }),
    0
  );
  // Once viewport shrinks below 400dp span -> advances pin 1 line at a time so newest line stays visible
  assert.equal(
    computeOverlapPinAnchorIndex({ activeIndices: [0, 1, 2, 3, 4], lineLayouts: layouts, viewportHeight: 400 }),
    1
  );
  // Tight viewport (220dp -> avail 170dp with 10dp top padding) shows lines 1..2 (span 160)
  assert.equal(
    computeOverlapPinAnchorIndex({ activeIndices: [0, 1, 2], lineLayouts: layouts, viewportHeight: 220 }),
    1
  );
  // Extra-tight viewport (200dp -> avail 150dp) advances to line 2 so newest line stays visible
  assert.equal(
    computeOverlapPinAnchorIndex({ activeIndices: [0, 1, 2], lineLayouts: layouts, viewportHeight: 200 }),
    2
  );

  // Line 1 anchors directly beneath LYRICS_TOP_PADDING
  assert.equal(
    computeLyricScrollTargetY({
      anchorIndex: 1,
      lineLayouts: layouts,
      introDotsVisible: false,
      interludeBeforeIndex: null,
      contentPaddingTop: LYRICS_TOP_PADDING,
      viewportHeight: 500,
    }),
    102 - LYRICS_TOP_PADDING
  );

  const lyricsSrc = read('src/components/SyncedLyricsView.tsx');
  assert.ok(!lyricsSrc.includes('distanceAlpha'));
  assert.ok(lyricsSrc.includes('PREWARM_AHEAD_ROWS = 4'));
  assert.ok(!lyricsSrc.includes('runOnUI('), 'Direct JS-launched scroll avoids runOnUI freeze');
  assert.ok(!lyricsSrc.includes('useAnimatedScrollHandler'), 'Direct ref onScroll avoids stale liveScrollY');
  assert.ok(lyricsSrc.includes('userDraggingRef'), 'Ignores programmatic momentum events from Android ReactScrollView');
  assert.ok(
    lyricsSrc.includes('prevCacheKeyRef.current !== lyricsData?.cacheKey'),
    'Resets lineLayoutMapRef synchronously during render before Fabric onLayout'
  );
  assert.ok(
    !lyricsSrc.match(/useEffect\(\(\) => \{\s*lineLayoutMapRef\.current = \{\};/),
    'Passive useEffect must NOT wipe lineLayoutMapRef after Fabric onLayout'
  );
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_DURATION_MS = 360'));
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_EASING = ReanimatedEasing.bezier(0.32, 0.72, 0.16, 1)'));
  assert.ok(lyricsSrc.includes('scrollTo(animatedScrollRef, 0, uiScrollY.value, false)'));
  assert.ok(lyricsSrc.includes('slotExpanded ? INTERLUDE_DOTS_HEIGHT : 0'), 'No 40dp hole ahead of upcoming mid-song interludes');
  assert.ok(!lyricsSrc.includes('onScroll={'), 'Zero JS bridge onScroll events during 120Hz lyric scroll');
  assert.ok(lyricsSrc.includes('fadingEdgeLength='));
  assert.ok(lyricsSrc.includes('nativeClockPosMs={nativeClockSync.posMs}'));
});

test('v1.0.13 Fix 6 & 7: Constant blurRadius, static jacket borderRadius, 120Hz display mode, MainTabContext, and version 1.0.13', () => {
  const backdrop = read('src/components/AmbientBackdrop.tsx');
  assert.ok(backdrop.includes('const androidBlur ='));

  const modal = read('src/components/NowPlayingModal.tsx');
  assert.ok(modal.includes('export const NowPlayingModal = React.memo('));
  assert.ok(modal.includes("intensity={useSplitLayout || playerTab === 'lyrics' ? 'lyrics' : 'normal'}"));
  assert.ok(modal.includes('isSheetOpen={isPlayerOpen}'));

  const mainActivity = read('android/app/src/main/java/com/lyricwave/app/MainActivity.kt');
  assert.ok(mainActivity.includes('requestHighestRefreshRate()'));
  assert.ok(mainActivity.includes('preferredDisplayModeId'));

  const ctx = read('src/context/PlayerContext.tsx');
  assert.ok(ctx.includes('export function useMainTab()'));

  const appTsx = read('App.tsx');
  assert.ok(appTsx.includes('useMainTab()'));
  assert.ok(appTsx.includes('isActiveTab={mainTab ==='));

  const topBar = read('src/components/TopCategoryBar.tsx');
  assert.ok(topBar.includes('phoneStripAnimStyle'));
  assert.ok(topBar.includes('scrollContentPhone'), 'Unconstrained absolute strip prevents Yoga ellipsis truncation');
  assert.ok(topBar.includes('computeSafeTabMinWidth'), 'Explicit CJK/Latin minWidth prevents Samsung font clipping');
  assert.ok(topBar.includes('1.02'), 'Uses tight wide character multiplier');
  assert.ok(topBar.includes('estCenters'), 'Seeds deterministic tab centers so recentering never freezes');
  assert.ok(!topBar.includes('scrollTo(animatedScrollRef'));

  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.1[3-9]\d*$/);
  assert.equal(appJson.expo.runtimeVersion, appJson.expo.version);
  assert.ok(appJson.expo.android.versionCode >= 15);
});

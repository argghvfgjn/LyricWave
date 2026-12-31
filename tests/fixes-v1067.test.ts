import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCenteredTabScrollX,
  computeInterpolatedTabCenterX,
  computePhoneArtworkOpacities,
  computePhoneTabSidePadding,
  hexToRgba,
  isInTabletSideDismissZone,
} from '../src/components/uiMath.ts';
import {
  isCompleteMediaStoreListing,
  reconcileNativePlayingStatus,
} from '../src/services/playbackState.ts';

test('reconcileNativePlayingStatus ignores stale playing=true immediately after pause tap', () => {
  // User tapped Pause at t=1000 -> ignoreUntil=1500, expectedPlaying=false
  const stale = reconcileNativePlayingStatus({
    statusPlaying: true,
    liveNativePlaying: true,
    currentIsPlaying: false,
    nowMs: 1120,
    ignoreUntilMs: 1500,
    expectedPlaying: false,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(stale.accept, false);
  assert.equal(stale.nextIsPlaying, false);
  assert.equal(stale.clearIgnoreWindow, false);

  // Native confirms pause at t=1200 -> accepts immediately & clears grace window
  const confirmed = reconcileNativePlayingStatus({
    statusPlaying: false,
    liveNativePlaying: false,
    currentIsPlaying: false,
    nowMs: 1200,
    ignoreUntilMs: 1500,
    expectedPlaying: false,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(confirmed.accept, true);
  assert.equal(confirmed.nextIsPlaying, false);
  assert.equal(confirmed.clearIgnoreWindow, true);
});

test('reconcileNativePlayingStatus prefers liveNativePlaying during grace window and accepts external pause afterward', () => {
  // Queued event payload still carries statusPlaying=true even though liveNativePlaying is already false
  const crossChecked = reconcileNativePlayingStatus({
    statusPlaying: true,
    liveNativePlaying: false,
    currentIsPlaying: false,
    nowMs: 1100,
    ignoreUntilMs: 1500,
    expectedPlaying: false,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(crossChecked.accept, true);
  assert.equal(crossChecked.nextIsPlaying, false);
  assert.equal(crossChecked.clearIgnoreWindow, true);

  // After grace window expires, OS/Bluetooth pause updates UI immediately
  const externalPause = reconcileNativePlayingStatus({
    statusPlaying: false,
    liveNativePlaying: false,
    currentIsPlaying: true,
    nowMs: 2000,
    ignoreUntilMs: 1500,
    expectedPlaying: true,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(externalPause.accept, true);
  assert.equal(externalPause.nextIsPlaying, false);
});

test('reconcileNativePlayingStatus keeps autoplay retry bounded and never fires while paused', () => {
  const retry = reconcileNativePlayingStatus({
    statusPlaying: false,
    currentIsPlaying: true,
    nowMs: 2000,
    ignoreUntilMs: 0,
    expectedPlaying: true,
    isProgrammaticOp: false,
    autoPlayWanted: true,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 2,
  });
  assert.equal(retry.shouldRetryAutoPlay, true);
  assert.equal(retry.nextRetryCount, 3);
  assert.equal(retry.accept, false);

  const exhausted = reconcileNativePlayingStatus({
    statusPlaying: false,
    currentIsPlaying: true,
    nowMs: 2000,
    ignoreUntilMs: 0,
    expectedPlaying: true,
    isProgrammaticOp: false,
    autoPlayWanted: true,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 4,
  });
  assert.equal(exhausted.shouldRetryAutoPlay, false);
  assert.equal(exhausted.accept, true);
  assert.equal(exhausted.nextIsPlaying, false);
});

test('isCompleteMediaStoreListing refuses to trust truncated results', () => {
  assert.equal(
    isCompleteMediaStoreListing({
      gotListing: true,
      hitPageCap: false,
      hasNextPage: false,
    }),
    true
  );
  assert.equal(
    isCompleteMediaStoreListing({
      gotListing: true,
      hitPageCap: true,
      hasNextPage: true,
    }),
    false
  );
  assert.equal(
    isCompleteMediaStoreListing({
      gotListing: true,
      hitPageCap: false,
      hasNextPage: false,
      fallbackLimitHit: true,
    }),
    false
  );
  assert.equal(
    isCompleteMediaStoreListing({
      gotListing: false,
      hitPageCap: false,
      hasNextPage: false,
    }),
    false
  );
});

test('TopCategoryBar centering math centers leftmost, middle, and rightmost tabs identically', () => {
  const vw = 390;
  const sidePad = computePhoneTabSidePadding(vw);
  assert.equal(sidePad, 195);

  // Leftmost narrow tab starts at x=195, width=60 -> center=225 -> scrollX=30 (>= 0!)
  assert.equal(computeCenteredTabScrollX(sidePad + 30, vw), 30);

  // Rightmost tab at center=780 -> scrollX=585
  const centers = [240, 340, 460, 560, 660, 780];
  assert.equal(computeCenteredTabScrollX(centers[5], vw), 585);

  // Live swipe interpolation halfway between tab 0 and tab 1
  const interp = computeInterpolatedTabCenterX(-vw * 0.5, vw, centers);
  assert.equal(interp, 290);

  // Overscroll clamps cleanly to leftmost and rightmost tab centers
  assert.equal(computeInterpolatedTabCenterX(120, vw, centers), centers[0]);
  assert.equal(computeInterpolatedTabCenterX(-vw * 9, vw, centers), centers[5]);
});

test('isInTabletSideDismissZone matches outer left/right 25% exactly', () => {
  assert.equal(isInTabletSideDismissZone(0, 1000), true);
  assert.equal(isInTabletSideDismissZone(250, 1000), true);
  assert.equal(isInTabletSideDismissZone(251, 1000), false);
  assert.equal(isInTabletSideDismissZone(500, 1000), false);
  assert.equal(isInTabletSideDismissZone(749, 1000), false);
  assert.equal(isInTabletSideDismissZone(750, 1000), true);
  assert.equal(isInTabletSideDismissZone(1000, 1000), true);
  assert.equal(isInTabletSideDismissZone(100, 0), false);
});

test('hexToRgba darkens palette safely and computePhoneArtworkOpacities is strictly continuous', () => {
  assert.equal(hexToRgba('#646464', 0.5, 0.5), 'rgba(50,50,50,0.500)');
  assert.equal(hexToRgba('#fff', 1, 0.2), 'rgba(51,51,51,1.000)');
  assert.equal(hexToRgba(undefined, 0.8), 'rgba(14,14,18,0.800)');

  // Check continuity across h = 0.49 -> 0.50 -> 0.51 at p = 1.0 (zero jump!)
  const a = computePhoneArtworkOpacities(1, 0.49).sharedArtOpacity;
  const b = computePhoneArtworkOpacities(1, 0.5).sharedArtOpacity;
  const c = computePhoneArtworkOpacities(1, 0.51).sharedArtOpacity;
  assert.ok(Math.abs(b - a) < 0.02, `Expected smooth transition, got ${a} -> ${b}`);
  assert.ok(Math.abs(c - b) < 0.02, `Expected smooth transition, got ${b} -> ${c}`);

  // At p=0 (collapsed MiniPlayer), floating jacket is 100% opaque & full-bleed is hidden
  assert.deepEqual(computePhoneArtworkOpacities(0, 0), {
    fullBleedOpacity: 0,
    sharedArtOpacity: 1,
  });
  // At p=1, h=0 (Artwork open), full-bleed is 100% & floating jacket is completely dissolved
  assert.deepEqual(computePhoneArtworkOpacities(1, 0), {
    fullBleedOpacity: 1,
    sharedArtOpacity: 0,
  });
});

test('reconcileNativePlayingStatus blocks stale buffering/queued playing=true even after grace window expires', () => {
  // BaseAudioPlayer.kt freezes intendedPlayingState=true when paused during STATE_BUFFERING,
  // emitting statusPlaying=true even though live playlist.playing (ExoPlayer ref.isPlaying) is false!
  const bufferingStale = reconcileNativePlayingStatus({
    statusPlaying: true,
    liveNativePlaying: false,
    currentIsPlaying: false,
    nowMs: 3000,
    ignoreUntilMs: 0,
    expectedPlaying: false,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: false,
    isBuffering: true,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(bufferingStale.accept, true);
  assert.equal(bufferingStale.nextIsPlaying, false);

  // Queued stale event arriving right after ignoreWindow was cleared by first pause confirmation
  const queuedStale = reconcileNativePlayingStatus({
    statusPlaying: true,
    liveNativePlaying: false,
    currentIsPlaying: false,
    nowMs: 1250,
    ignoreUntilMs: 0,
    expectedPlaying: false,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(queuedStale.accept, true);
  assert.equal(queuedStale.nextIsPlaying, false);

  // Genuine external Bluetooth play where liveNativePlaying IS true still transitions to true immediately
  const externalPlay = reconcileNativePlayingStatus({
    statusPlaying: true,
    liveNativePlaying: true,
    currentIsPlaying: false,
    nowMs: 3000,
    ignoreUntilMs: 0,
    expectedPlaying: false,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(externalPlay.accept, true);
  assert.equal(externalPlay.nextIsPlaying, true);

  // Steady playback tick without calling synchronous liveNativePlaying getter stays playing
  const steadyTick = reconcileNativePlayingStatus({
    statusPlaying: true,
    liveNativePlaying: undefined,
    currentIsPlaying: true,
    nowMs: 5000,
    ignoreUntilMs: 0,
    expectedPlaying: true,
    isProgrammaticOp: false,
    autoPlayWanted: false,
    isLoaded: true,
    isBuffering: false,
    hasError: false,
    autoPlayRetryCount: 0,
  });
  assert.equal(steadyTick.accept, true);
  assert.equal(steadyTick.nextIsPlaying, true);
});

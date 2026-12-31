import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TOP_ANCHOR_RATIO } from '../src/lyrics/scrollGeometry.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.11 Kotlin LyricWaveKanaRevealView keeps RenderNode animations with ZERO LAYER_TYPE_HARDWARE', () => {
  const kt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveKanaRevealView.kt');
  assert.ok(!kt.includes('setLayerType('), 'Must not allocate per-word GPU hardware layers');
  assert.ok(kt.includes('ValueAnimator'));
  assert.ok(kt.includes('PathInterpolator(0.16f, 1f, 0.3f, 1f)'));
  assert.ok(kt.includes('translationY'));
  assert.ok(kt.includes('alpha = currentProgress'));
});

test('v1.0.11+ MetadataInjectingPlayer forwards ExoPlayer events cleanly with ZERO PlaybackParameters(0f) or virtual hold', () => {
  const metaKt = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/MetadataInjectingPlayer.kt'
  );
  assert.ok(metaKt.includes('lw-clean-metadata-player-v7'));
  assert.ok(!metaKt.includes('PlaybackParameters(0f)'));
  assert.ok(!metaKt.includes('transitionHoldActive'));
  assert.ok(!metaKt.includes('beginTrackTransitionReset'));
  assert.ok(!metaKt.includes('override fun onPositionDiscontinuity('));
  assert.ok(!metaKt.includes('override fun onPlaybackStateChanged('));
  assert.ok(metaKt.includes('MediaMetadata.PICTURE_TYPE_FRONT_COVER'));
  assert.ok(!metaKt.includes('setArtworkData(null'));
});

test('v1.0.11+ Confirmed Q1-Q4 typography, Line 1 anchor, narrow fadingEdgeLength, soft bezier scroll, and synced versions', () => {
  assert.equal(TOP_ANCHOR_RATIO, 0);

  const lyricsSrc = read('src/components/SyncedLyricsView.tsx');
  assert.ok(lyricsSrc.includes('fontSize: 42'), 'Katakana OFF keeps original 42px phone size');
  assert.ok(lyricsSrc.includes('fontSize: 38'), 'Katakana OFF keeps original 38px tablet size');
  assert.ok(lyricsSrc.includes('fontSize: 36'), 'Katakana ON uses 36px phone English size');
  assert.ok(lyricsSrc.includes('fontSize: 21'), 'Katakana ON uses 21px phone Katakana size');
  assert.ok(lyricsSrc.includes('fontSize: 34'), 'Katakana ON uses 34px tablet English size');
  assert.ok(lyricsSrc.includes('fontSize: 19'), 'Katakana ON uses 19px tablet Katakana size');
  assert.ok(lyricsSrc.includes('fadingEdgeLength='), 'Uses narrow native Android fadingEdgeLength');
  assert.ok(lyricsSrc.includes('UNIFORM_INACTIVE_LYRIC_ALPHA'), 'Uniform 0.21 inactive opacity');
  assert.ok(lyricsSrc.includes('scrollTo(animatedScrollRef, 0, uiScrollY.value, false)'), 'Uses smooth 120Hz UI-thread Reanimated scrollTo');
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_EASING = ReanimatedEasing.bezier(0.32, 0.72, 0.16, 1)'));
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_DURATION_MS = 360'));

  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.1[1-9]\d*$/);
  assert.equal(appJson.expo.runtimeVersion, appJson.expo.version);
  assert.ok(appJson.expo.android.versionCode >= 13);

  const gradle = read('android/app/build.gradle');
  const vcMatch = gradle.match(/versionCode\s+(\d+)\b/);
  assert.ok(vcMatch && Number(vcMatch[1]) === appJson.expo.android.versionCode);
  assert.ok(gradle.includes(`versionName "${appJson.expo.version}"`));

  const stringsXml = read('android/app/src/main/res/values/strings.xml');
  assert.ok(stringsXml.includes(`expo_runtime_version" translatable="false">${appJson.expo.version}<`));

  const settingsSrc = read('src/screens/SettingsScreen.tsx');
  assert.ok(settingsSrc.includes(`const DISPLAY_APP_VERSION = '${appJson.expo.version}'`));
});

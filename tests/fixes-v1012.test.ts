import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isPlayableLocalTrack } from '../src/services/playbackQueue.ts';
import type { Track } from '../src/types/music.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.12 Fix 1: AudioModule gates recording pause to Bluetooth + mic sources, adds comm device listener, and disables auto-resume', () => {
  const kt = read('node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioModule.kt');
  assert.ok(kt.includes('/* lw-bt-mic-guard-v2 */'));
  assert.ok(kt.includes('registerAudioRecordingCallback'));
  assert.ok(kt.includes('isBluetoothOutputActive() && isMicRecordingActive(configs)'));
  assert.ok(kt.includes('MediaRecorder.AudioSource.VOICE_COMMUNICATION'));
  assert.ok(kt.includes('MediaRecorder.AudioSource.VOICE_RECOGNITION'));
  assert.ok(kt.includes('MediaRecorder.AudioSource.MIC'));
  assert.ok(!kt.includes('REMOTE_SUBMIX'), 'Must not trigger on internal-audio screen recording');
  assert.ok(kt.includes('addOnCommunicationDeviceChangedListener'));
  assert.ok(kt.includes('AudioDeviceInfo.TYPE_BLUETOOTH_SCO'));
  assert.ok(kt.includes('AudioDeviceInfo.TYPE_BLE_HEADSET'));
  assert.ok(kt.includes('pauseAllWithoutAutoResume()'));
  assert.ok(
    !kt.includes('else if (mode == AudioManager.MODE_NORMAL)'),
    'Must not auto-resume on MODE_NORMAL'
  );
  assert.ok(kt.includes('Deferred playback while Bluetooth microphone/communication route is active'));
});

test('v1.0.12+ MediaSession uses clean passthrough, resized artworkData, removeSession->release, and clearArtwork', () => {
  const metaKt = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/MetadataInjectingPlayer.kt'
  );
  assert.ok(metaKt.includes('/* lw-clean-metadata-player-v7 */'));
  assert.ok(!metaKt.includes('watchdogRunnable'));
  assert.ok(!metaKt.includes('forceReleaseTransitionHold'));
  assert.ok(!metaKt.includes('PlaybackParameters(0f)'));
  assert.ok(metaKt.includes('decodeResizedArtworkJpeg'));
  assert.ok(metaKt.includes('MediaMetadata.PICTURE_TYPE_FRONT_COVER'));
  assert.ok(metaKt.includes('resolveEffectiveDurationMs()'));

  const svcKt = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/AudioControlsService.kt'
  );
  assert.ok(svcKt.includes('/* lw-transition-meta-v6 */'));
  assert.ok(svcKt.includes('/* lw-session-lifecycle-v6 */'));
  assert.ok(svcKt.includes('removeSession(session)'));
  assert.ok(svcKt.includes('MediaSession.Builder(this@AudioControlsService, sessionPlayer)'));
  assert.ok(svcKt.includes('setInitialMetadata(metadata)'));
  assert.ok(svcKt.includes('clearArtwork()'));
  assert.ok(!svcKt.includes('clearHoldOnError'));
  assert.ok(svcKt.includes('sessionMetadataPlayer?.releaseWrapper()'));

  const plKt = read('node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioPlaylist.kt');
  assert.ok(plKt.includes('/* lw-skip-clean-transition */'));
  assert.ok(!plKt.includes('previousMediaItemIndex = index\n    ref.seekTo(index, 0L)'));
});

test('v1.0.12 Fix 3: Kotlin LyricWaveSweepTextView + UI-thread Reanimated scroll + ProGuard keeps', () => {
  const sweepKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveSweepTextView.kt');
  assert.ok(sweepKt.includes('LinearGradient'));
  assert.ok(sweepKt.includes('Choreographer.FrameCallback'));
  assert.ok(!sweepKt.includes('setLayerType('));

  const mgrKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveSweepTextManager.kt');
  assert.ok(mgrKt.includes('REACT_CLASS = "LyricWaveSweepText"'));

  const pkgKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveNativePackage.kt');
  assert.ok(pkgKt.includes('LyricWaveSweepTextManager'));

  const proguard = read('android/app/proguard-rules.pro');
  assert.ok(proguard.includes('LyricWaveSweepTextView'));
  assert.ok(proguard.includes('LyricWaveSweepTextManager'));

  const lyricsSrc = read('src/components/SyncedLyricsView.tsx');
  assert.ok(lyricsSrc.includes('scrollTo(animatedScrollRef, 0, uiScrollY.value, false)'), 'Uses 120Hz UI-thread Reanimated scrollTo');
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_EASING = ReanimatedEasing.bezier(0.32, 0.72, 0.16, 1)'));
  assert.ok(!lyricsSrc.includes('onScroll={'), 'Zero JS bridge onScroll events during 120Hz lyric scroll');
  assert.ok(lyricsSrc.includes('LyricWaveSweepText'));
  assert.ok(!lyricsSrc.includes('sampleCubicBezier'));
});

test('v1.0.12 Fix 4: Zero demo:// test remnants anywhere in src/', () => {
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const hits: string[] = [];
  for (const file of walk(path.join(root, 'src'))) {
    const txt = fs.readFileSync(file, 'utf8');
    if (txt.includes('demo://')) {
      hits.push(path.relative(root, file));
    }
  }
  assert.deepEqual(hits, [], `Found demo:// remnants in: ${hits.join(', ')}`);
});

test('v1.0.12 Fix 5: Strict playable-only URI gate rejects unplayable/remote/demo/empty tracks', () => {
  const mk = (uri: string): Track => ({
    id: `t-${uri}`,
    title: 'Song',
    artist: 'Artist',
    album: '',
    durationSec: 180,
    uri,
    palette: ['#111111', '#222222', '#333333'],
    source: 'media_library',
    artworkUri: 'file:///cache/cover.jpg',
  });

  assert.equal(isPlayableLocalTrack(mk('file:///storage/emulated/0/Music/a.mp3')), true);
  assert.equal(isPlayableLocalTrack(mk('content://media/external/audio/media/42')), true);
  assert.equal(isPlayableLocalTrack(mk('https://example.com/a.mp3')), false);
  assert.equal(isPlayableLocalTrack(mk('demo://song')), false);
  assert.equal(isPlayableLocalTrack(mk('')), false);

  const localLibSrc = read('src/services/localLibrary.ts');
  assert.ok(localLibSrc.includes('export function isValidPlayableTrackUri'));
  assert.ok(localLibSrc.includes('mediaStorePermissionDenied'));
  assert.ok(localLibSrc.includes('if (typeof f.size === \'number\' && f.size <= 0) return false;'));
  assert.ok(localLibSrc.includes('verifyMediaStoreAvailabilitySilently'));

  const ctxSrc = read('src/context/PlayerContext.tsx');
  assert.ok(ctxSrc.includes('verifyMediaStoreAvailabilitySilently()'));
  assert.ok(ctxSrc.includes('mediaStorePermissionDenied: availability.status === \'permission_denied\''));

  const appJson = JSON.parse(read('app.json'));
  assert.ok(appJson.expo.android.versionCode >= 14);
  assert.equal(appJson.expo.runtimeVersion, appJson.expo.version);
});

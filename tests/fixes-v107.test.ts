import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

test('expo-audio Android patches enforce single AudioFocus, pause-on-duck, mode listener & full MediaItem metadata', () => {
  const audioBase = path.join(
    ROOT,
    'node_modules',
    'expo-audio',
    'android',
    'src',
    'main',
    'java',
    'expo',
    'modules',
    'audio'
  );

  const records = fs.readFileSync(path.join(audioBase, 'AudioRecords.kt'), 'utf8');
  assert.ok(records.includes('@Field val id: String? = null'), 'AudioSource should carry id');
  assert.ok(records.includes('@Field val durationMs: Long? = null'), 'AudioSource/Metadata should carry durationMs');
  assert.ok(records.includes('@Field val mediaId: String? = null'), 'Metadata should carry mediaId');

  const playlist = fs.readFileSync(path.join(audioBase, 'AudioPlaylist.kt'), 'utf8');
  assert.ok(playlist.includes('/* lw-single-focus */'), 'ExoPlayer handleAudioFocus must be disabled for single focus owner');
  assert.ok(
    playlist.includes('/* lw-skip-clean-transition */') || playlist.includes('/* lw-skip-sync */'),
    'skipTo must transition cleanly without masking trackChanged'
  );
  assert.ok(playlist.includes('/* lw-clear-sync */'), 'clear must reset previousMediaItemIndex');

  const moduleKt = fs.readFileSync(path.join(audioBase, 'AudioModule.kt'), 'utf8');
  assert.ok(
    moduleKt.includes('/* lw-focus-no-hfp-resume */') || moduleKt.includes('/* lw-pause-on-duck */'),
    'DO_NOT_MIX_PERSISTENT must pause on CAN_DUCK without HFP resume'
  );
  assert.ok(
    moduleKt.includes('setWillPauseWhenDucked(false) /* lw-no-pause-on-duck-v8 */') ||
      moduleKt.includes('setWillPauseWhenDucked(true)'),
    'AudioFocusRequest must explicitly configure setWillPauseWhenDucked'
  );
  assert.ok(moduleKt.includes('addOnModeChangedListener'), 'OnModeChangedListener must be registered on API 31+');
  assert.ok(moduleKt.includes('removeOnModeChangedListener'), 'OnModeChangedListener must be unregistered in OnDestroy');
  assert.ok(moduleKt.includes('/* lw-rich-mediaitem */'), 'setMediaItemCreator must build rich MediaItems');
  assert.ok(
    moduleKt.includes('if (!playThroughEarpiece && !earpieceRoutingActive)'),
    'updatePlaySoundThroughEarpiece must not stomp Bluetooth/headset routing'
  );

  const metaPlayer = fs.readFileSync(
    path.join(audioBase, 'service', 'MetadataInjectingPlayer.kt'),
    'utf8'
  );
  assert.ok(metaPlayer.includes('/* lw-clean-metadata-player-v7 */'), 'MetadataInjectingPlayer uses clean v7 passthrough');
  assert.ok(metaPlayer.includes('matchingInjectedMetadata()'), 'MetadataInjectingPlayer must scope overlay by mediaId');
  assert.ok(
    !metaPlayer.includes('DISCONTINUITY_REASON_AUTO_TRANSITION') &&
      !metaPlayer.includes('PlaybackParameters(0f)'),
    'Fake discontinuity / PlaybackParameters(0f) crash hack must be removed'
  );

  const serviceKt = fs.readFileSync(
    path.join(audioBase, 'service', 'AudioControlsService.kt'),
    'utf8'
  );
  assert.ok(
    serviceKt.includes('/* lw-transition-meta-v6 */'),
    'AudioControlsService must sync notification on onMediaItemTransition'
  );
  assert.ok(serviceKt.includes('ACTION_AUDIO_BECOMING_NOISY'), 'Becoming-noisy receiver must remain active');
});

test('app.json keeps LyricWave package, versionCode >= 9, and no RECORD_AUDIO permission', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.ok(appJson.expo.android.versionCode >= 9);
  assert.equal(appJson.expo.android.package, 'com.LyricWave.app');
  const perms: string[] = appJson.expo.android.permissions ?? [];
  assert.ok(!perms.includes('android.permission.RECORD_AUDIO'), 'RECORD_AUDIO must not be requested');
});

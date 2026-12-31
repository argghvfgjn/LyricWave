import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.18 Notification CAN_DUCK keeps playing at full volume while preserving Bluetooth mic/call guard', () => {
  const patch = read('scripts/patch-expo-audio.js');
  assert.ok(patch.includes('setWillPauseWhenDucked(false) /* lw-no-pause-on-duck-v8 */'));
  assert.ok(patch.includes('/* lw-keep-playing-on-duck-v8 */'));
  assert.ok(patch.includes('shouldBlockForBluetoothMicOrComm() || isRestrictedAudioMode(audioManager.mode)'));

  const audioMod = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioModule.kt'
  );
  assert.ok(audioMod.includes('setWillPauseWhenDucked(false) /* lw-no-pause-on-duck-v8 */'));
  assert.ok(audioMod.includes('/* lw-keep-playing-on-duck-v8 */'));
  assert.ok(!audioMod.includes('setWillPauseWhenDucked(true)'));
});

test('v1.0.18 Tablet left-bottom gap tightened and version 1.0.18 synced everywhere', () => {
  const modal = read('src/components/NowPlayingModal.tsx');
  assert.ok(modal.includes('splitBottomPad'));
  assert.ok(modal.includes('paddingBottom: splitBottomPad'));

  const appJson = JSON.parse(read('app.json'));
  assert.equal(appJson.expo.version, '1.0.18');
  assert.equal(appJson.expo.runtimeVersion, '1.0.18');
  assert.equal(appJson.expo.android.versionCode, 20);

  const gradle = read('android/app/build.gradle');
  assert.ok(gradle.includes('versionCode 20'));
  assert.ok(gradle.includes('versionName "1.0.18"'));

  const stringsXml = read('android/app/src/main/res/values/strings.xml');
  assert.ok(stringsXml.includes('>1.0.18<'));

  const settings = read('src/screens/SettingsScreen.tsx');
  assert.ok(settings.includes("const DISPLAY_APP_VERSION = '1.0.18'"));

  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '1.0.18');
});

test('v1.0.18 Public repository hygiene (.gitignore excludes binaries/keys/scratch, README present)', () => {
  const gi = read('.gitignore');
  assert.ok(gi.includes('*.aab'));
  assert.ok(gi.includes('*.apk'));
  assert.ok(gi.includes('*.jks'));
  assert.ok(gi.includes('MEDIASESSION_ALL_SOURCE.md'));
  assert.ok(fs.existsSync(path.join(root, 'README.md')));
  assert.ok(fs.existsSync(path.join(root, 'LICENSE')));
});

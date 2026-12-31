import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  formatAudioOutputLabel,
  getAudioOutputIconName,
  normalizeAudioOutput,
} from '../src/services/audioOutputUtils.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.17 AudioOutputModule registers natively and formats Bluetooth/wired/USB/speaker routes cleanly', () => {
  const kt = read('android/app/src/main/java/com/lyricwave/app/AudioOutputModule.kt');
  assert.ok(kt.includes('TYPE_BLUETOOTH_A2DP'));
  assert.ok(kt.includes('TYPE_BLE_HEADSET'));
  assert.ok(kt.includes('AudioDeviceCallback'));
  assert.ok(kt.includes('productName'));

  const pkg = read('android/app/src/main/java/com/lyricwave/app/LyricWaveNativePackage.kt');
  assert.ok(pkg.includes('AudioOutputModule(reactContext)'));

  const pg = read('android/app/proguard-rules.pro');
  assert.ok(pg.includes('com.LyricWave.app.AudioOutputModule'));

  assert.deepEqual(normalizeAudioOutput({ kind: 'bluetooth', name: 'Galaxy Buds3 Pro' }), {
    kind: 'bluetooth',
    name: 'Galaxy Buds3 Pro',
  });
  assert.equal(
    formatAudioOutputLabel({ kind: 'bluetooth', name: 'Galaxy Buds3 Pro' }, 'ja'),
    'Galaxy Buds3 Pro'
  );
  assert.equal(
    formatAudioOutputLabel({ kind: 'bluetooth', name: '' }, 'ja'),
    'Bluetooth オーディオ'
  );
  assert.equal(formatAudioOutputLabel({ kind: 'wired', name: '' }, 'ja'), '有線イヤホン');
  assert.equal(formatAudioOutputLabel({ kind: 'usb', name: '' }, 'ja'), 'USB オーディオ');
  assert.equal(formatAudioOutputLabel({ kind: 'speaker', name: '' }, 'ja'), 'このデバイス');
  assert.equal(formatAudioOutputLabel({ kind: 'speaker', name: '' }, 'en'), 'This device');
  assert.equal(getAudioOutputIconName('bluetooth'), 'bluetooth');
  assert.equal(getAudioOutputIconName('wired'), 'headset-outline');
  assert.equal(getAudioOutputIconName('speaker'), 'phone-portrait-outline');
});

test('v1.0.17 Beta Dynamic Gradient keeps distinct colors separated and defaults OFF with consistent blur rules', () => {
  const kt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveDynamicBackdropView.kt');
  assert.ok(kt.includes('hueDiffDeg'));
  assert.ok(kt.includes('satBoost'));
  assert.ok(kt.includes('val darkest ='));
  assert.ok(kt.includes('maxDim * 0.46f * weightScale'));

  const backdrop = read('src/components/AmbientBackdrop.tsx');
  assert.ok(backdrop.includes('dynamicBackdropBeta && getNativeDynamicBackdropComponent() !== null'));
  assert.ok(backdrop.includes('const useStrongTabletBlur = isTablet || cropCenterSquare;'));
  assert.ok(backdrop.includes('const androidBlur = frosted ? 36 : useStrongTabletBlur ? 58 : 24;'));

  const ctx = read('src/context/PlayerContext.tsx');
  assert.ok(ctx.includes("DYNAMIC_BACKDROP_BETA_KEY = 'lyricwave:dynamic_backdrop_beta:v1'"));
  assert.ok(ctx.includes('useState(false);'));

  const settings = read('src/screens/SettingsScreen.tsx');
  assert.ok(settings.includes('動的グラデーション'));
  assert.ok(settings.includes('>Beta<') || settings.includes('Beta'));
  assert.ok(settings.includes('dynamicBackdropBeta'));
});

test('v1.0.17 Cover-screen prioritizes full width with top/bottom overflow blur, shows audio output route, and syncs 1.0.17', () => {
  const modal = read('src/components/NowPlayingModal.tsx');
  assert.ok(modal.includes('safeSheetHeight > safeCanvasWidth'));
  assert.ok(modal.includes('coverContentWrap'));
  assert.ok(modal.includes('audioOutputLabel'));
  assert.ok(modal.includes('outputRouteRow'));
  assert.ok(modal.includes('dynamicBackdropBeta={dynamicBackdropBeta}'));
  assert.ok(modal.includes('isTablet={isTablet}'));
  assert.ok(modal.includes('useAudioOutputDevice()'));

  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.1[7-9]\d*$/);
  assert.match(appJson.expo.runtimeVersion, /^1\.0\.1[7-9]\d*$/);
  assert.ok(appJson.expo.android.versionCode >= 19);

  const gradle = read('android/app/build.gradle');
  assert.ok(gradle.includes('versionCode '));
  assert.ok(gradle.includes('versionName "1.0.1'));

  const stringsXml = read('android/app/src/main/res/values/strings.xml');
  assert.match(stringsXml, />1\.0\.1[7-9]\d*</);

  const settings = read('src/screens/SettingsScreen.tsx');
  assert.match(settings, /const DISPLAY_APP_VERSION = '1\.0\.1[7-9]\d*'/);
});

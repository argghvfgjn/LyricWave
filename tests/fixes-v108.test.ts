import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

test('app.json and eas.json configure version >= 1.0.9 (versionCode >= 11) and local-production channel', () => {
  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.(9|1\d+)$/);
  assert.equal(appJson.expo.runtimeVersion, appJson.expo.version);
  assert.ok(appJson.expo.android.versionCode >= 11);
  assert.equal(appJson.expo.android.adaptiveIcon.backgroundColor, '#000000');
  assert.equal(appJson.expo.updates.requestHeaders['expo-channel-name'], 'local-production');
  assert.ok(appJson.expo.plugins.includes('./plugins/withLyricWaveNative'));
  assert.ok(!JSON.stringify(appJson.expo.android.permissions || []).includes('RECORD_AUDIO'));

  const easJson = JSON.parse(read('eas.json'));
  assert.equal(easJson.build['production-local'].channel, 'local-production');
});

test('Android manifest, gradle, and strings mirror app.json version and local-production headers', () => {
  const appJson = JSON.parse(read('app.json'));
  const gradle = read('android/app/build.gradle');
  const vcMatch = gradle.match(/versionCode\s+(\d+)\b/);
  assert.ok(vcMatch && Number(vcMatch[1]) >= 11);
  assert.equal(Number(vcMatch[1]), appJson.expo.android.versionCode);
  assert.ok(gradle.includes(`versionName "${appJson.expo.version}"`));

  const stringsXml = read('android/app/src/main/res/values/strings.xml');
  assert.ok(stringsXml.includes(`expo_runtime_version" translatable="false">${appJson.expo.version}<`));

  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.ok(manifest.includes('expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY'));
  assert.ok(manifest.includes('local-production'));
  assert.ok(!manifest.includes('RECORD_AUDIO'));
});

test('Generated icons and splash glyph exist and legacy mipmap webps were replaced', () => {
  for (const rel of [
    'assets/icon.png',
    'assets/android-icon-foreground.png',
    'assets/android-icon-background.png',
    'assets/android-icon-monochrome.png',
    'assets/splash-icon.png',
    'assets/favicon.png',
    'android/app/src/main/res/drawable-nodpi/ic_splash_glyph.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png',
  ]) {
    const stat = fs.statSync(path.join(root, rel));
    assert.ok(stat.size > 100, `Expected non-empty asset: ${rel}`);
  }
  assert.equal(
    fs.existsSync(path.join(root, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.webp')),
    false
  );
});

test('Cold-launch theme sync prevents dark flash when Light Mode is saved', () => {
  const themeSrc = read('src/theme/theme.tsx');
  assert.ok(!themeSrc.includes("useState<ThemePreference>('dark')"));
  assert.ok(themeSrc.includes('getThemePreferenceSync'));
  assert.ok(themeSrc.includes('setThemePreference'));
  assert.ok(themeSrc.includes("return 'system'"));

  const appSrc = read('App.tsx');
  assert.ok(!appSrc.includes("{ backgroundColor: '#000000' }"));

  const prefsKt = read('android/app/src/main/java/com/lyricwave/app/ThemePrefsModule.kt');
  assert.ok(prefsKt.includes('isBlockingSynchronousMethod = true'));
  assert.ok(prefsKt.includes('resolveEffectiveIsDark'));

  const mainKt = read('android/app/src/main/java/com/lyricwave/app/MainActivity.kt');
  assert.ok(mainKt.includes('ThemePrefsModule.resolveEffectiveIsDark'));
  assert.ok(mainKt.includes('R.style.AppTheme_Light'));
  assert.ok(mainKt.includes('attachLaunchFadeOverlay'));
  assert.ok(mainKt.includes('R.drawable.ic_splash_glyph'));
});

test('Next-track forced 0:00 and foreground/background chaining split are wired', () => {
  const patchSrc = read('scripts/patch-expo-audio.js');
  assert.ok(patchSrc.includes('/* lw-force-zero-transition */'));
  assert.ok(patchSrc.includes('/* lw-atomic-zero-skip */'));
  assert.ok(patchSrc.includes('/* lw-transition-meta-v3 */'));
  assert.ok(patchSrc.includes('sessionMetadataPlayer?.updateMetadata(nextMeta)'));

  const ctxSrc = read('src/context/PlayerContext.tsx');
  assert.ok(ctxSrc.includes('AppState.addEventListener'));
  assert.ok(ctxSrc.includes('isAppForegroundRef'));
  assert.ok(ctxSrc.includes('scheduledAhead.length <= 2'));
});

test('Native package registers ThemePrefsModule and Fabric-safe LyricWaveKanaRevealManager', () => {
  const pkgKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveNativePackage.kt');
  assert.ok(pkgKt.includes('ThemePrefsModule'));
  assert.ok(pkgKt.includes('LyricWaveKanaRevealManager'));
  assert.ok(!pkgKt.includes('LyricWaveSheetModule'));

  const mainAppKt = read('android/app/src/main/java/com/lyricwave/app/MainApplication.kt');
  assert.ok(mainAppKt.includes('add(LyricWaveNativePackage())'));

  // Regression guard: legacy Fabric findNodeHandle sheet driver was permanently removed
  assert.equal(
    fs.existsSync(path.join(root, 'src/native/lyricWaveSheet.ts')),
    false
  );
  assert.equal(
    fs.existsSync(path.join(root, 'android/app/src/main/java/com/lyricwave/app/LyricWaveSheetModule.kt')),
    false
  );

  const appJson = JSON.parse(read('app.json'));
  const settingsSrc = read('src/screens/SettingsScreen.tsx');
  assert.ok(settingsSrc.includes(`const DISPLAY_APP_VERSION = '${appJson.expo.version}'`));
  assert.ok(settingsSrc.includes("Updates.channel || 'local-production'"));
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  convertEnglishLineToKatakana,
  convertEnglishWordToKatakana,
  getCachedWordGroupFuriganaForLyrics,
} from '../src/lyrics/katakana.ts';
import { TOP_ANCHOR_RATIO } from '../src/lyrics/scrollGeometry.ts';
import type { LyricsLine } from '../src/lyrics/types.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.10 Katakana Rule 1: context abbreviations St., Mr., Mrs., Ms., Dr., Mt.', () => {
  assert.equal(convertEnglishWordToKatakana('St.', { nextRaw: 'Peter' }), 'セイント');
  assert.equal(convertEnglishWordToKatakana('St.', { prevRaw: 'Main' }), 'ストリート');
  assert.equal(convertEnglishWordToKatakana('St.', { prevRaw: '5th' }), 'ストリート');
  assert.equal(convertEnglishWordToKatakana('Mr.'), 'ミスター');
  assert.equal(convertEnglishWordToKatakana('Mrs.'), 'ミセス');
  assert.equal(convertEnglishWordToKatakana('Ms.'), 'ミズ');
  assert.equal(convertEnglishWordToKatakana('Dr.'), 'ドクター');
  assert.equal(convertEnglishWordToKatakana('Mt.'), 'マウント');
  assert.ok(convertEnglishLineToKatakana('St. Peter walked down Main St.')!.includes('セイント'));
  assert.ok(convertEnglishLineToKatakana('St. Peter walked down Main St.')!.includes('ストリート'));
});

test('v1.0.10 Katakana Rule 2: slang table and -in\' -> ing drop グ', () => {
  assert.equal(convertEnglishWordToKatakana('gonna'), 'ゴナ');
  assert.equal(convertEnglishWordToKatakana('wanna'), 'ワナ');
  assert.equal(convertEnglishWordToKatakana('gotta'), 'ガタ');
  assert.equal(convertEnglishWordToKatakana('kinda'), 'カインダ');
  assert.equal(convertEnglishWordToKatakana('sorta'), 'ソータ');
  assert.equal(convertEnglishWordToKatakana("ain't"), 'エイント');
  assert.equal(convertEnglishWordToKatakana("'cause"), 'コズ');
  assert.equal(convertEnglishWordToKatakana('cuz'), 'コズ');
  assert.equal(convertEnglishWordToKatakana('ya'), 'ヤ');
  assert.equal(convertEnglishWordToKatakana("'em"), 'エム');
  assert.equal(convertEnglishWordToKatakana("y'all"), 'ヨール');
  assert.equal(convertEnglishWordToKatakana("runnin'"), 'ラニン');
  assert.equal(convertEnglishWordToKatakana("lovin'"), 'ラヴィン');
  assert.equal(convertEnglishWordToKatakana("nothin'"), 'ナッシン');
});

test('v1.0.10 Katakana Rule 3: the (vowel/consonant incl. silent h), a, and interjections', () => {
  assert.equal(convertEnglishWordToKatakana('the', { nextRaw: 'end' }), 'ジ');
  assert.equal(convertEnglishWordToKatakana('the', { nextRaw: 'hour' }), 'ジ');
  assert.equal(convertEnglishWordToKatakana('the', { nextRaw: 'honest' }), 'ジ');
  assert.equal(convertEnglishWordToKatakana('the', { nextRaw: 'night' }), 'ザ');
  assert.equal(convertEnglishWordToKatakana('a'), 'ア');
  assert.equal(convertEnglishWordToKatakana('oh'), 'オー');
  assert.equal(convertEnglishWordToKatakana('ooh'), 'ウー');
  assert.equal(convertEnglishWordToKatakana('yeah'), 'イェー');
  assert.equal(convertEnglishWordToKatakana('whoa'), 'ウォー');
  assert.equal(convertEnglishWordToKatakana('woah'), 'ウォー');
  assert.equal(convertEnglishWordToKatakana('uh'), 'アー');
  assert.equal(convertEnglishWordToKatakana('ah'), 'アー');
  assert.equal(convertEnglishWordToKatakana('hey'), 'ヘイ');
});

test('v1.0.10 Katakana Rule 4: natural Japanese override dictionary for CMU drift words', () => {
  assert.equal(convertEnglishWordToKatakana('honest'), 'オネスト');
  assert.equal(convertEnglishWordToKatakana('puppet'), 'パペット');
  assert.equal(convertEnglishWordToKatakana('water'), 'ウォーター');
  assert.equal(convertEnglishWordToKatakana('little'), 'リトル');
  assert.equal(convertEnglishWordToKatakana('better'), 'ベター');
  assert.equal(convertEnglishWordToKatakana('bottle'), 'ボトル');
  assert.equal(convertEnglishWordToKatakana('body'), 'ボディ');
  assert.equal(convertEnglishWordToKatakana('god'), 'ゴッド');
  assert.equal(convertEnglishWordToKatakana('not'), 'ノット');
  assert.equal(convertEnglishWordToKatakana('hot'), 'ホット');
  assert.equal(convertEnglishWordToKatakana('stop'), 'ストップ');
  assert.equal(convertEnglishWordToKatakana('heart'), 'ハート');
});

test('v1.0.10 Katakana Rule 5 & 6: homographs (live/wind/tear), hyphens, possessives, word-group context', () => {
  assert.equal(convertEnglishWordToKatakana('live', { prevRaw: 'I' }), 'リヴ');
  assert.equal(convertEnglishWordToKatakana('live', { prevRaw: 'a' }), 'ライヴ');
  assert.equal(convertEnglishWordToKatakana('wind', { nextRaw: 'up' }), 'ワインド');
  assert.equal(convertEnglishWordToKatakana('wind', { nextRaw: 'blows' }), 'ウィンド');
  assert.equal(
    convertEnglishWordToKatakana('tear', { lineTokensLower: new Set(['wipe', 'every', 'tear']) }),
    'ティア'
  );
  assert.equal(
    convertEnglishWordToKatakana('tear', { lineTokensLower: new Set(['tear', 'it', 'down']) }),
    'テア'
  );

  assert.equal(convertEnglishWordToKatakana('late-night'), 'レイト ナイト');
  assert.equal(convertEnglishWordToKatakana("world's"), 'ワールズ');
  assert.equal(convertEnglishWordToKatakana("night's"), 'ナイツ');
  // Unregistered possessive fallback (base stem + ス/ズ by final phoneme)
  const possVoiced = convertEnglishWordToKatakana("lyricwave's");
  assert.ok(possVoiced.endsWith('ズ'), `Expected trailing ズ, got ${possVoiced}`);
  const possVoiceless = convertEnglishWordToKatakana("starship's");
  assert.ok(possVoiceless.endsWith('ス'), `Expected trailing ス, got ${possVoiceless}`);

  const lines: LyricsLine[] = [
    {
      id: 'w1',
      startMs: 0,
      endMs: 4000,
      text: 'The honest man I live by the end',
      words: [
        { text: 'The', startMs: 0, endMs: 300, trailingSpace: true },
        { text: 'honest', startMs: 300, endMs: 800, trailingSpace: true },
        { text: 'man', startMs: 800, endMs: 1200, trailingSpace: true },
        { text: 'I', startMs: 1200, endMs: 1400, trailingSpace: true },
        { text: 'live', startMs: 1400, endMs: 1800, trailingSpace: true },
        { text: 'by', startMs: 1800, endMs: 2100, trailingSpace: true },
        { text: 'the', startMs: 2100, endMs: 2400, trailingSpace: true },
        { text: 'end', startMs: 2400, endMs: 3000, trailingSpace: false },
      ],
    },
  ];
  const wg = getCachedWordGroupFuriganaForLyrics('v1010-context-test', lines);
  assert.equal(wg[0][0], 'ジ');
  assert.equal(wg[0][1], 'オネスト');
  assert.equal(wg[0][4], 'リヴ');
  assert.equal(wg[0][6], 'ジ');
});

test('v1.0.10+ MediaSession clean v6 passthrough patch and mediaId race guard', () => {
  const patchSrc = read('scripts/patch-expo-audio.js');
  assert.ok(patchSrc.includes('lw-clean-metadata-player-v7'));
  assert.ok(patchSrc.includes('lw-ensure-seek-command'));
  assert.ok(patchSrc.includes('COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM'));
  assert.ok(patchSrc.includes('"mediaId" to ref.currentMediaItem?.mediaId'));
  const metaKt = read(
    'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/MetadataInjectingPlayer.kt'
  );
  assert.ok(!metaKt.includes('PlaybackParameters(0f)'));

  const ctxSrc = read('src/context/PlayerContext.tsx');
  assert.ok(ctxSrc.includes('statusMediaIdMismatch'));
  assert.ok(ctxSrc.includes('statusIndexMismatch'));
});

test('v1.0.10+ Lyrics anchor, uniform 0.21 opacity, 3s pause, and overlapping scroll', () => {
  assert.equal(TOP_ANCHOR_RATIO, 0);

  const lyricsSrc = read('src/components/SyncedLyricsView.tsx');
  assert.ok(lyricsSrc.includes('LYRIC_PAST_OPACITY = UNIFORM_INACTIVE_LYRIC_ALPHA'));
  assert.ok(lyricsSrc.includes('LYRIC_FUTURE_OPACITY = UNIFORM_INACTIVE_LYRIC_ALPHA'));
  assert.ok(lyricsSrc.includes('LYRIC_ACTIVE_UNLIT_OPACITY = UNIFORM_INACTIVE_LYRIC_ALPHA'));
  assert.ok(lyricsSrc.includes('USER_SCROLL_PAUSE_MS = 3000'));
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_DURATION_MS = 360'));
  assert.ok(lyricsSrc.includes('SCROLL_ANIM_EASING = ReanimatedEasing.bezier(0.32, 0.72, 0.16, 1)'));
  assert.ok(lyricsSrc.includes('scrollTo(animatedScrollRef, 0, uiScrollY.value, false)'));
  assert.ok(lyricsSrc.includes('fadingEdgeLength='));
  assert.ok(lyricsSrc.includes('maskImage:'));
  assert.ok(lyricsSrc.includes('LyricWaveKanaReveal'));
  // Overlapping lines pin from earliest active line up to 4 lines
  assert.ok(lyricsSrc.includes('computeOverlapPinAnchorIndex'));
  // Ensure lightweight slice counts & React.memo for 120Hz stability
  assert.ok(lyricsSrc.includes('const SLICE_BOUNDS_FULL = { min: 6, max: 8 }'));
  assert.ok(lyricsSrc.includes('React.memo(function SinglePassSweepText'));
});

test('v1.0.10 Fabric-safe Kotlin LyricWaveKanaReveal, ProGuard keeps, dead sheet removal, and version 1.0.10', () => {
  assert.equal(
    fs.existsSync(path.join(root, 'android/app/src/main/java/com/lyricwave/app/LyricWaveSheetModule.kt')),
    false
  );
  assert.equal(fs.existsSync(path.join(root, 'src/native/lyricWaveSheet.ts')), false);
  assert.ok(
    fs.existsSync(path.join(root, 'android/app/src/main/java/com/lyricwave/app/LyricWaveKanaRevealView.kt'))
  );
  assert.ok(
    fs.existsSync(path.join(root, 'android/app/src/main/java/com/lyricwave/app/LyricWaveKanaRevealManager.kt'))
  );

  const pkgKt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveNativePackage.kt');
  assert.ok(pkgKt.includes('LyricWaveKanaRevealManager'));
  assert.ok(!pkgKt.includes('LyricWaveSheetModule'));

  const proguard = read('android/app/proguard-rules.pro');
  assert.ok(proguard.includes('LyricWaveKanaRevealView'));
  assert.ok(proguard.includes('LyricWaveKanaRevealManager'));
  assert.ok(proguard.includes('ThemePrefsModule'));

  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.1\d+$/);
  assert.equal(appJson.expo.runtimeVersion, appJson.expo.version);
  assert.ok(appJson.expo.android.versionCode >= 12);
});

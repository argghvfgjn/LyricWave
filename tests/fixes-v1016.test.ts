import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildTrackBlacklistKey,
  isTrackBlacklisted,
} from '../src/services/blacklist.ts';
import type { Track } from '../src/types/music.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1.0.16 Kotlin LyricWaveDynamicBackdrop extracts proportional color clusters and registers in package + ProGuard', () => {
  const kt = read('android/app/src/main/java/com/lyricwave/app/LyricWaveDynamicBackdropView.kt');
  assert.ok(kt.includes('RadialGradient'));
  assert.ok(kt.includes('LruCache'));
  assert.ok(kt.includes('Choreographer.FrameCallback'));
  assert.ok(kt.includes('Paint.DITHER_FLAG'));
  assert.ok(kt.includes('extractPaletteFromBitmap'));

  const pkg = read('android/app/src/main/java/com/lyricwave/app/LyricWaveNativePackage.kt');
  assert.ok(pkg.includes('LyricWaveDynamicBackdropManager()'));

  const pg = read('android/app/proguard-rules.pro');
  assert.ok(pg.includes('LyricWaveDynamicBackdropView'));
  assert.ok(pg.includes('LyricWaveDynamicBackdropManager'));

  const backdrop = read('src/components/AmbientBackdrop.tsx');
  assert.ok(backdrop.includes('LyricWaveDynamicBackdrop'));
  assert.ok(backdrop.includes('androidBlur'));
  assert.ok(backdrop.includes('lightweightMode'));
});

test('v1.0.16 Japanese-mixed lyrics filter relaxed and cross-script artist matching enabled', () => {
  const qf = read('src/lyrics/qualityFilter.ts');
  assert.ok(!qf.includes("'据'"));
  assert.ok(qf.includes('simplifiedOnlyCount >= 2'));

  const eng = read('src/lyrics/engine.ts');
  assert.ok(eng.includes('tSim >= 0.85'));
  assert.ok(eng.includes('Math.abs(query.durationSec - candidate.reportedDurationSec) <= 4.0'));
});

test('v1.0.16 Track blacklist keys, Library long-press deletion, and DeletedTracks restore screen', () => {
  const track1: Track = {
    id: '1',
    title: 'U&I',
    artist: 'HTT',
    durationSec: 275,
    uri: 'file:///storage/emulated/0/Music/u_and_i.flac',
    fileName: 'u_and_i.flac',
    palette: ['#111111', '#222222', '#333333'],
    isLocal: true,
    addedAt: 1,
  };
  const track2: Track = {
    id: '2',
    title: 'Viva La Vida',
    artist: 'Coldplay',
    durationSec: 241,
    uri: 'demo:viva',
    palette: ['#111111', '#222222', '#333333'],
    isLocal: false,
    addedAt: 2,
  };
  const track3: Track = {
    id: '3',
    title: 'Other',
    artist: 'Artist',
    durationSec: 180,
    uri: 'file:///storage/emulated/0/Music/other.mp3',
    fileName: 'other.mp3',
    palette: ['#111111', '#222222', '#333333'],
    isLocal: true,
    addedAt: 3,
  };

  assert.equal(buildTrackBlacklistKey(track1), 'file:u_and_i.flac');
  assert.equal(buildTrackBlacklistKey(track2), 'meta:viva la vida|coldplay|241');
  assert.equal(isTrackBlacklisted(track1, [track1]), true);
  assert.equal(isTrackBlacklisted({ ...track1, id: '999' }, [track1]), true);
  assert.equal(isTrackBlacklisted(track3, [track1]), false);

  const lib = read('src/screens/LibraryScreen.tsx');
  assert.ok(lib.includes('onLongPress'));
  assert.ok(!lib.includes('name="trash'));

  const settings = read('src/screens/SettingsScreen.tsx');
  assert.ok(settings.includes('onOpenDeletedTracks'));
  assert.ok(settings.includes('削除した曲'));

  const delScreen = read('src/screens/DeletedTracksScreen.tsx');
  assert.ok(delScreen.includes('restoreDeletedTrack'));
  assert.ok(delScreen.includes('restoreAllDeletedTracks'));
});

test('v1.0.16 NowPlayingModal cover-screen UI, equalized tablet spacing, 180ms fade, AppState resume sync, and version 1.0.16', () => {
  const modal = read('src/components/NowPlayingModal.tsx');
  assert.ok(modal.includes('coverScreenRoot'));
  assert.ok(modal.includes('CoverProgressBar'));
  assert.ok(modal.includes('splitEqualGap'));
  assert.ok(modal.includes('trackFadeOpacity'));
  assert.ok(modal.includes('duration: 180'));
  assert.ok(modal.includes('staticMode={!dynamicBackdropBeta}'));
  assert.ok(!modal.includes('compactTwoPaneHost'));

  const ctx = read('src/context/PlayerContext.tsx');
  assert.ok(ctx.includes('AppState'));
  assert.ok(ctx.includes('DELETED_TRACKS_KEY'));

  const appJson = JSON.parse(read('app.json'));
  assert.match(appJson.expo.version, /^1\.0\.1[6-9]\d*$/);
  assert.match(appJson.expo.runtimeVersion, /^1\.0\.1[6-9]\d*$/);
  assert.ok(appJson.expo.android.versionCode >= 18);

  const gradle = read('android/app/build.gradle');
  assert.ok(gradle.includes('versionCode '));
  assert.ok(gradle.includes('versionName "1.0.1'));

  const stringsXml = read('android/app/src/main/res/values/strings.xml');
  assert.match(stringsXml, />1\.0\.1[6-9]\d*</);

  const settings = read('src/screens/SettingsScreen.tsx');
  assert.match(settings, /const DISPLAY_APP_VERSION = '1\.0\.1[6-9]\d*'/);
});

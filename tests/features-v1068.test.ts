import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getTrackLyricsOffsetMs,
  setLyricsStorageAdapter,
  setTrackLyricsOffsetMs,
} from '../src/lyrics/cache.ts';
import {
  computeLyricsFingerprint,
  parseCustomLyricsInput,
  selectBestLyricsCandidate,
} from '../src/lyrics/engine.ts';
import type { LyricsCandidate, LyricsTrackQuery } from '../src/lyrics/types.ts';
import {
  computeTargetFrameMs,
  resolveEffectiveRefreshRateHz,
  snapRefreshRateHz,
} from '../src/services/displayRefreshRate.ts';
import { convertEnglishWordToKatakana } from '../src/lyrics/katakana.ts';

const SAMPLE_QUERY: LyricsTrackQuery = {
  trackId: 'test-viva',
  title: 'Viva La Vida',
  artist: 'Coldplay',
  durationSec: 242,
};

function makeCandidate(
  source: LyricsCandidate['source'],
  providerDetail: string,
  syncType: LyricsCandidate['syncType'],
  lineTextPrefix: string
): LyricsCandidate {
  const lines = Array.from({ length: 16 }, (_, i) => ({
    id: `${providerDetail}-${i}`,
    text: `${lineTextPrefix} line number ${i + 1} singing tonight`,
    startMs: i * 12000 + 2000,
    endMs: i * 12000 + 10000,
    words:
      syncType === 'word'
        ? [
            { text: lineTextPrefix, startMs: i * 12000 + 2000, endMs: i * 12000 + 4000, trailingSpace: true },
            { text: 'line', startMs: i * 12000 + 4000, endMs: i * 12000 + 6000, trailingSpace: true },
            { text: 'number', startMs: i * 12000 + 6000, endMs: i * 12000 + 8000, trailingSpace: true },
            { text: `${i + 1}`, startMs: i * 12000 + 8000, endMs: i * 12000 + 10000 },
          ]
        : undefined,
  }));
  return {
    source,
    providerDetail,
    syncType,
    lines,
    reportedDurationSec: 242,
    matchedTitle: 'Viva La Vida',
    matchedArtist: 'Coldplay',
    rawFormat: syncType === 'word' ? 'ttml' : 'lrc',
  };
}

test('snapRefreshRateHz and computeTargetFrameMs handle 60/90/120/144Hz presets and auto mode', () => {
  assert.equal(snapRefreshRateHz(59.9), 60);
  assert.equal(snapRefreshRateHz(89.4), 90);
  assert.equal(snapRefreshRateHz(118.6), 120);
  assert.equal(snapRefreshRateHz(141.2), 144);
  assert.equal(resolveEffectiveRefreshRateHz('auto', 119.8), 120);
  assert.equal(resolveEffectiveRefreshRateHz(144, 60), 144);
  assert.equal(resolveEffectiveRefreshRateHz(90, 120), 90);
  assert.ok(Math.abs(computeTargetFrameMs(120, 60) - 1000 / 120) < 0.01);
  assert.ok(Math.abs(computeTargetFrameMs('auto', 143.5) - 1000 / 144) < 0.01);
});

test('selectBestLyricsCandidate skips excluded fingerprints and cycles to runner-up', () => {
  const c1 = makeCandidate('better_lyrics', 'Better Lyrics', 'word', 'First');
  const c2 = makeCandidate('lrclib', 'LRCLIB', 'line', 'Second');

  const initial = selectBestLyricsCandidate([c1, c2], SAMPLE_QUERY);
  assert.equal(initial.best?.candidate.source, 'better_lyrics');

  const fp1 = computeLyricsFingerprint({
    source: c1.source,
    providerDetail: c1.providerDetail,
    lines: c1.lines,
  });
  const second = selectBestLyricsCandidate([c1, c2], SAMPLE_QUERY, new Set([fp1]));
  assert.equal(second.best?.candidate.source, 'lrclib');

  const fp2 = computeLyricsFingerprint({
    source: c2.source,
    providerDetail: c2.providerDetail,
    lines: c2.lines,
  });
  const none = selectBestLyricsCandidate([c1, c2], SAMPLE_QUERY, new Set([fp1, fp2]));
  assert.equal(none.best, null);
});

test('parseCustomLyricsInput supports LRC, TTML, and plain text as custom source', () => {
  const lrc = parseCustomLyricsInput(
    '[00:05.00]I used to rule the world\n[00:10.00]Seas would rise when I gave the word',
    SAMPLE_QUERY,
    'viva.lrc'
  );
  assert.ok(lrc);
  assert.equal(lrc.source, 'custom');
  assert.equal(lrc.syncType, 'line');
  assert.equal(lrc.lines.length, 2);

  const plain = parseCustomLyricsInput(
    'I used to rule the world\nSeas would rise when I gave the word',
    SAMPLE_QUERY
  );
  assert.ok(plain);
  assert.equal(plain.source, 'custom');
  assert.equal(plain.syncType, 'plain');
  assert.equal(plain.lines.length, 2);

  const ttml = parseCustomLyricsInput(
    '<tt><body><div><p begin="00:00:05.000" end="00:00:09.000"><span>I used to rule</span></p></div></body></tt>',
    SAMPLE_QUERY,
    'viva.ttml'
  );
  assert.ok(ttml);
  assert.equal(ttml.source, 'custom');
  assert.equal(ttml.lines.length, 1);

  assert.equal(parseCustomLyricsInput('   ', SAMPLE_QUERY), null);
});

test('per-track lyrics offset persists ±0.1s, ±0.5s, ±1.0s adjustments and reset cleanly', async () => {
  const store = new Map<string, string>();
  setLyricsStorageAdapter({
    async getItem(k) {
      return store.get(k) ?? null;
    },
    async setItem(k, v) {
      store.set(k, v);
    },
    async removeItem(k) {
      store.delete(k);
    },
  });

  await setTrackLyricsOffsetMs('track-1', 100);
  assert.equal(await getTrackLyricsOffsetMs('track-1'), 100);
  await setTrackLyricsOffsetMs('track-1', 600);
  assert.equal(await getTrackLyricsOffsetMs('track-1'), 600);
  await setTrackLyricsOffsetMs('track-1', -1000);
  assert.equal(await getTrackLyricsOffsetMs('track-1'), -1000);
  await setTrackLyricsOffsetMs('track-1', 0);
  assert.equal(await getTrackLyricsOffsetMs('track-1'), 0);
  setLyricsStorageAdapter(null);
});

test('St. abbreviation converts to セイント rather than ストリート', () => {
  assert.equal(convertEnglishWordToKatakana('St.'), 'セイント');
});

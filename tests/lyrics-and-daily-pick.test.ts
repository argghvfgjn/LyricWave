import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearAllLyricsCache,
  getTrackLyricsOffsetMs,
  setLyricsStorageAdapter,
  setTrackLyricsOffsetMs,
} from '../src/lyrics/cache.ts';
import { fetchLyricsForTrack, selectBestLyricsCandidate } from '../src/lyrics/engine.ts';
import { checkCrossCandidateMissing, checkStandaloneSparse } from '../src/lyrics/missingDetection.ts';
import {
  isCreditMetadataLine,
  parseLRC,
  parseLyricsPlusV2,
  parsePlainLyrics,
  parseQRC,
  parseTTML,
  stripCreditLines,
} from '../src/lyrics/parsers.ts';
import { evaluateLyricsQuality } from '../src/lyrics/qualityFilter.ts';
import { isAllowedDynamicLyricsUrl } from '../src/lyrics/security.ts';
import type { LyricsCandidate, LyricsLine, LyricsTrackQuery } from '../src/lyrics/types.ts';
import {
  DAILY_PICK_WEIGHT_NORMAL,
  DAILY_PICK_WEIGHT_THREE_DAY_STREAK,
  DAILY_PICK_WEIGHT_TWO_DAY_STREAK,
  computeDailyTrackWeight,
  selectDailyPlaylist,
  shiftDateKey,
} from '../src/services/dailyPick.ts';
import {
  cleanMediaTitle,
  isPlaceholderArtist,
  parseMetadataFromFilename,
} from '../src/services/audioMetadata.ts';
import type { DailyPickRecord, Track } from '../src/types/music.ts';

function makeInMemoryStorage() {
  const map = new Map<string, string>();
  return {
    async getItem(k: string) {
      return map.get(k) ?? null;
    },
    async setItem(k: string, v: string) {
      map.set(k, v);
    },
    async removeItem(k: string) {
      map.delete(k);
    },
  };
}

function makeHealthySyncedLines(count: number, startSec = 10, stepSec = 6, withWords = false): LyricsLine[] {
  const verses = [
    'Seas would rise when I gave the word',
    'Now in the morning I sleep alone',
    'Sweep the streets I used to own',
    'I used to roll the dice and feel the fear',
    'Listen as the crowd would sing today',
    'One minute I held the key to dawn',
    'Next the walls were closed on me',
    'And I discovered that my castles stand',
    'Upon pillars of salt and pillars of sand',
    'I hear Jerusalem bells a ringing',
    'Roman cavalry choirs are singing',
    'Be my mirror my sword and shield',
    'My missionaries in a foreign field',
    'For some reason I cannot explain',
    'Once you go there was never a word',
    'Never an honest word in the night',
    'That was when I ruled the world',
    'It was the wicked and wild wind',
  ];
  const out: LyricsLine[] = [];
  for (let i = 0; i < count; i++) {
    const startMs = Math.round((startSec + i * stepSec) * 1000);
    const endMs = startMs + 4200;
    const text = verses[i % verses.length] + (i >= verses.length ? ` ${i}` : '');
    const tokens = text.split(' ');
    const words = withWords
      ? tokens.map((w, idx) => ({
          text: w,
          startMs: startMs + idx * 450,
          endMs: startMs + (idx + 1) * 450,
          trailingSpace: idx < tokens.length - 1,
        }))
      : undefined;
    out.push({ id: `l-${i}`, text, startMs, endMs, words });
  }
  return out;
}

const EN_QUERY: LyricsTrackQuery = {
  trackId: 't-en-1',
  title: 'Viva La Vida',
  artist: 'Coldplay',
  album: 'Viva La Vida',
  durationSec: 242,
};

const JP_QUERY: LyricsTrackQuery = {
  trackId: 't-jp-1',
  title: 'アイドル',
  artist: 'YOASOBI',
  album: 'THE BOOK 3',
  durationSec: 213,
};

// =========================================================================
// 1. Dynamic URL Security Allowlist
// =========================================================================
test('Security: allows HTTPS strictly on lrc.red, binimum.org, boidu.dev & subdomains', () => {
  assert.equal(isAllowedDynamicLyricsUrl('https://lrc.red/s/GBAYE0800265.ttml'), true);
  assert.equal(isAllowedDynamicLyricsUrl('https://sub.lrc.red/file.ttml'), true);
  assert.equal(isAllowedDynamicLyricsUrl('https://lyrics-storage.binimum.org/abc.ttml'), true);
  assert.equal(isAllowedDynamicLyricsUrl('https://binimum.org/test.ttml'), true);
  assert.equal(isAllowedDynamicLyricsUrl('https://lyrics-api.boidu.dev/getLyrics'), true);
  assert.equal(isAllowedDynamicLyricsUrl('https://boidu.dev/ttml'), true);

  // Reject HTTP, lookalike domains, suffix attacks, credentials, IPs, non-443 ports
  assert.equal(isAllowedDynamicLyricsUrl('http://lrc.red/s/GBAYE0800265.ttml'), false);
  assert.equal(isAllowedDynamicLyricsUrl('https://evil-lrc.red/a.ttml'), false);
  assert.equal(isAllowedDynamicLyricsUrl('https://lrc.red.evil.com/a.ttml'), false);
  assert.equal(isAllowedDynamicLyricsUrl('https://user:pass@lrc.red/a.ttml'), false);
  assert.equal(isAllowedDynamicLyricsUrl('https://127.0.0.1/a.ttml'), false);
  assert.equal(isAllowedDynamicLyricsUrl('https://binimum.org:8443/a.ttml'), false);
  assert.equal(isAllowedDynamicLyricsUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedDynamicLyricsUrl(''), false);
});

// =========================================================================
// 2. Parsers (TTML whitespace preservation, Enhanced LRC, LyricsPlus, QRC)
// =========================================================================
test('TTML parser preserves inter-span whitespace, background vocals, and word timing', () => {
  const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
  <body dur="04:02.000">
    <div>
      <p ttm:agent="v1" begin="00:00:13.500" end="00:00:17.200"><span begin="00:00:13.500" end="00:00:14.200">Seas</span> <span begin="00:00:14.200" end="00:00:14.900">would</span> <span begin="00:00:14.900" end="00:00:15.800">rise</span><span ttm:role="x-bg"><span begin="00:00:15.900" end="00:00:17.100">(ooh yeah)</span></span></p>
    </div>
  </body>
</tt>`;
  const parsed = parseTTML(ttml, 'better_lyrics', 'Better Lyrics');
  assert.ok(parsed);
  assert.equal(parsed.syncType, 'word');
  assert.equal(parsed.reportedDurationSec, 242);
  assert.equal(parsed.lines.length, 2);
  assert.equal(parsed.lines[0].text, 'Seas would rise');
  assert.equal(parsed.lines[0].words?.length, 3);
  assert.equal(parsed.lines[0].words?.[0].trailingSpace, true);
  assert.equal(parsed.lines[1].isBackground, true);
  assert.equal(parsed.lines[1].text, 'ooh yeah');

  // Verify intra-word syllables (<span ...>ca</span><span ...>stles</span>) do NOT get split by spaces
  const syllableTtml = `<tt><body><div><p begin="10s" end="13s"><span begin="10s" end="10.5s">ca</span><span begin="10.5s" end="11s">stles</span> <span begin="11s" end="12s">stand</span></p></div></body></tt>`;
  const parsedSyl = parseTTML(syllableTtml, 'better_lyrics', 'Better Lyrics');
  assert.ok(parsedSyl);
  assert.equal(parsedSyl.lines[0].text, 'castles stand');
  assert.equal(parsedSyl.lines[0].words?.[0].trailingSpace, false);
  assert.equal(parsedSyl.lines[0].words?.[1].trailingSpace, true);
});

test('Enhanced LRC, LyricsPlus V2, and QRC parsers produce accurate word sync', () => {
  const elrc = `[00:10.00]<00:10.00>Hello <00:10.50>beautiful <00:11.20>world\n[00:14.00]<00:14.00>Singing <00:14.60>in <00:15.10>the <00:15.60>rain`;
  const parsedLrc = parseLRC(elrc, 'lrclib', 'LRCLIB');
  assert.ok(parsedLrc);
  assert.equal(parsedLrc.syncType, 'word');
  assert.equal(parsedLrc.lines[0].text, 'Hello beautiful world');

  const lp = parseLyricsPlusV2({
    type: 'Word',
    metadata: { source: 'Catalog', totalDuration: '03:30.000' },
    lyrics: [
      {
        time: 10000,
        duration: 3000,
        text: 'Cause you are a sky',
        syllabus: [
          { time: 10000, duration: 500, text: 'Cause ' },
          { time: 10500, duration: 500, text: 'you ' },
          { time: 11000, duration: 500, text: 'are ' },
          { time: 11500, duration: 500, text: 'a ' },
          { time: 12000, duration: 1000, text: 'sky' },
        ],
        translation: '君は空だから',
      },
    ],
  });
  assert.ok(lp);
  assert.equal(lp.syncType, 'word');
  assert.equal(lp.lines[0].translation, '君は空だから');

  const qrc = `[5000,2000]Wander(5000,500) lust(5500,600) sky(6100,900)`;
  const parsedQrc = parseQRC(qrc, 'better_lyrics', 'QQ');
  assert.ok(parsedQrc);
  assert.equal(parsedQrc.syncType, 'word');
  assert.equal(parsedQrc.lines[0].words?.length, 3);
});

// =========================================================================
// 3. All 6 NG Quality Filter Categories
// =========================================================================
test('NG Filter 1: rejects empty, <4 chars, single line on >=45s track, and Whisper hallucinations', () => {
  const empty = evaluateLyricsQuality(
    { source: 'lrclib', providerDetail: 'test', syncType: 'plain', lines: [], rawFormat: 'plain' },
    EN_QUERY
  );
  assert.equal(empty.passed, false);

  const short = evaluateLyricsQuality(
    parsePlainLyrics('abc', 'lrclib', 'test')!,
    { ...EN_QUERY, durationSec: 20 }
  );
  assert.equal(short.passed, false);

  const oneLineLong = evaluateLyricsQuality(
    parsePlainLyrics('Just one single lonely line', 'lrclib', 'test')!,
    { ...EN_QUERY, durationSec: 90 }
  );
  assert.equal(oneLineLong.passed, false);

  const whisperJp = evaluateLyricsQuality(
    parsePlainLyrics('ご視聴ありがとうございました\nチャンネル登録お願いします', 'lrclib', 'test')!,
    JP_QUERY
  );
  assert.equal(whisperJp.passed, false);
  assert.ok(whisperJp.reasons.some((r) => r.includes('HALLUCINATION')));
});

test('NG Filter 2: rejects mojibake >= 2 and symbol junk ratio > 18% (>= 20 chars)', () => {
  const mojibake = evaluateLyricsQuality(
    parsePlainLyrics('Hello \uFFFD world\nAnother \uFFFD broken line\nNormal line here\nAnother line', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(mojibake.passed, false);
  assert.ok(mojibake.reasons.some((r) => r.includes('MOJIBAKE')));

  const junk = evaluateLyricsQuality(
    parsePlainLyrics('hello |||| ____ ^^^^ ~~~~ @@@@ {{{{ <<<< $$$$ %%%% ++++ ====', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(junk.passed, false);
  assert.ok(junk.reasons.some((r) => r.includes('SYMBOL_JUNK')));
});

test('NG Filter 3: rejects Chinese contamination on Japanese & Western tracks, accepts authentic Japanese lyrics', () => {
  // Japanese song with pure Chinese translation (Kanji >= 6, Kana === 0)
  const zhForJp = evaluateLyricsQuality(
    parsePlainLyrics('无敌的笑容让世界沦陷\n这是我们的故事与梦想', 'lrclib', 'test')!,
    JP_QUERY
  );
  assert.equal(zhForJp.passed, false);

  // Japanese song with Simplified Chinese > Kana
  const scMixForJp = evaluateLyricsQuality(
    parsePlainLyrics('这们说为给让对过还开关问の', 'lrclib', 'test')!,
    JP_QUERY
  );
  assert.equal(scMixForJp.passed, false);

  // Authentic Japanese lyrics pass!
  const goodJp = evaluateLyricsQuality(
    parsePlainLyrics(
      '無敵の笑顔で荒らすメディア\n知りたいその秘密ミステリアス\n抜けてるとこさえ彼女のエリア\n完璧で嘘つきな君は天才的なアイドル様',
      'lrclib',
      'test'
    )!,
    JP_QUERY
  );
  assert.equal(goodJp.passed, true);

  // Western song with English + Chinese mixed lines
  const enZhMix = evaluateLyricsQuality(
    parsePlainLyrics('Seas would rise when I gave the word\n语言无法形容的感受\nNow in the morning I sleep alone', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(enZhMix.passed, false);
});

test('NG Filter 4: rejects English OCR corruption (homoglyphs, 24+ concat, alnum >=14%, consonant clusters, vowelless >=32%)', () => {
  // Homoglyph Latin + Cyrillic (e.g., Cyrillic 'а' U+0430 inside Latin word)
  const homoglyph = evaluateLyricsQuality(
    parsePlainLyrics('H\u0435llo world\nW\u0435lcome back\nNormal lyrics line three\nNormal line four', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(homoglyph.passed, false);

  // 24+ char concatenated words >= 2
  const longConcat = evaluateLyricsQuality(
    parsePlainLyrics(
      'superlongconcatenatedbrokenwordhere\nanotherunnaturalconcatenatedstringword\nNormal line three\nNormal line four',
      'lrclib',
      'test'
    )!,
    EN_QUERY
  );
  assert.equal(longConcat.passed, false);

  // Alnum OCR >= 14% (>= 8 words)
  const alnum = evaluateLyricsQuality(
    parsePlainLyrics('h3llo w0rld this is a regular song line with normal words here', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(alnum.passed, false);

  // Consonant clusters >= 6 consecutive consonants, 3+ words
  const clusters = evaluateLyricsQuality(
    parsePlainLyrics('bstrkplm qwrtyplk zxcvbnmk normal song words flowing along', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(clusters.passed, false);

  // Vowelless >= 32% (when >= 10 English words)
  const vowelless = evaluateLyricsQuality(
    parsePlainLyrics('bcdf ghjk lmnp qrst love song heart mind soul night rain', 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(vowelless.passed, false);
});

test('NG Filter 5: rejects abnormal repetitive loops & non-lexical vocable loops', () => {
  const singleUnique = evaluateLyricsQuality(
    parsePlainLyrics(Array(6).fill('Same exact line forever').join('\n'), 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(singleUnique.passed, false);

  const highRatio = evaluateLyricsQuality(
    parsePlainLyrics(
      [...Array(7).fill('Chorus line A'), 'One verse B', 'One verse C', 'One verse D'].join('\n'),
      'lrclib',
      'test'
    )!,
    EN_QUERY
  );
  assert.equal(highRatio.passed, false);

  const nonLexical = evaluateLyricsQuality(
    parsePlainLyrics(['oh oh oh', 'yeah yeah', 'la la la', 'oh oh oh', 'yeah yeah', 'la la la'].join('\n'), 'lrclib', 'test')!,
    EN_QUERY
  );
  assert.equal(nonLexical.passed, false);
});

test('NG Filter 6 + Downgrade Rescue: rejects collapsed/overflowing timestamps and rescues broken word-sync into line-sync', () => {
  // Timestamp collapse >= 50% in same 50ms bucket
  const collapsedLines = makeHealthySyncedLines(10).map((l, i) => ({
    ...l,
    startMs: i < 6 ? 10010 : l.startMs,
  }));
  const collapsed = evaluateLyricsQuality(
    { source: 'lrclib', providerDetail: 'test', syncType: 'line', lines: collapsedLines, rawFormat: 'lrc' },
    EN_QUERY
  );
  assert.equal(collapsed.passed, false);

  // Overflow max timestamp > duration + 15s
  const overflowLines = makeHealthySyncedLines(10);
  overflowLines[9].startMs = (EN_QUERY.durationSec + 20) * 1000;
  const overflow = evaluateLyricsQuality(
    { source: 'lrclib', providerDetail: 'test', syncType: 'line', lines: overflowLines, rawFormat: 'lrc' },
    EN_QUERY
  );
  assert.equal(overflow.passed, false);

  // Downgrade Rescue: word-sync whose word timestamps do NOT advance (progression = 0.0),
  // but whose line timestamps are healthy -> should be rescued as line-sync!
  const stuckWordLines = makeHealthySyncedLines(18, 12, 10, true).map((line) => ({
    ...line,
    words: line.words?.map((w) => ({ ...w, startMs: line.startMs, endMs: line.endMs })),
  }));
  const brokenWordCand: LyricsCandidate = {
    source: 'better_lyrics',
    providerDetail: 'Better Lyrics (Broken Words)',
    syncType: 'word',
    lines: stuckWordLines,
    reportedDurationSec: EN_QUERY.durationSec,
    rawFormat: 'ttml',
  };

  const selection = selectBestLyricsCandidate([brokenWordCand], EN_QUERY);
  assert.ok(selection.best);
  assert.equal(selection.best.candidate.syncType, 'line');
  assert.equal(selection.best.candidate.downgradedFromWordSync, true);
  assert.equal(selection.best.candidate.lines[0].words, undefined);
});

// =========================================================================
// 4. Missing Detection, Standalone Sparse Trigger, Duration Tiebreaker & Cache
// =========================================================================
test('Missing detection rejects severely incomplete word-sync in favor of healthy line-sync', () => {
  const fullLineCand: LyricsCandidate = {
    source: 'lrclib',
    providerDetail: 'LRCLIB Full',
    syncType: 'line',
    lines: makeHealthySyncedLines(30, 12, 7, false),
    reportedDurationSec: 242,
    rawFormat: 'lrc',
  };
  // Only 12 lines vs 30 lines (lineRatio = 0.40 < 0.62 -> severe missing!)
  const partialWordCand: LyricsCandidate = {
    source: 'better_lyrics',
    providerDetail: 'Better Lyrics Partial',
    syncType: 'word',
    lines: makeHealthySyncedLines(12, 12, 7, true),
    reportedDurationSec: 242,
    rawFormat: 'ttml',
  };

  const fullEval = evaluateLyricsQuality(fullLineCand, EN_QUERY);
  const partialEval = evaluateLyricsQuality(partialWordCand, EN_QUERY);
  const missing = checkCrossCandidateMissing(
    { candidate: partialWordCand, metrics: partialEval.metrics },
    [
      { candidate: fullLineCand, metrics: fullEval.metrics },
      { candidate: partialWordCand, metrics: partialEval.metrics },
    ]
  );
  assert.equal(missing.severity, 'severe');

  const result = selectBestLyricsCandidate([partialWordCand, fullLineCand], EN_QUERY);
  assert.ok(result.best);
  assert.equal(result.best.candidate.source, 'lrclib');
});

test('Standalone sparse check flags <14 lines / <7.2 lpm / >=28s gap / <0.45 coverage on >=85s tracks', () => {
  const sparseCand: LyricsCandidate = {
    source: 'better_lyrics',
    providerDetail: 'Sparse',
    syncType: 'word',
    lines: makeHealthySyncedLines(10, 10, 6, true),
    reportedDurationSec: 200,
    rawFormat: 'ttml',
  };
  const q = evaluateLyricsQuality(sparseCand, { ...EN_QUERY, durationSec: 200 });
  const sparse = checkStandaloneSparse(sparseCand, q.metrics, { ...EN_QUERY, durationSec: 200 });
  assert.equal(sparse.isSparse, true);
  assert.ok(sparse.reasons.length >= 2);
});

test('Duration ±10s tolerance keeps word-sync and uses duration closeness as tiebreaker', () => {
  const candFarther: LyricsCandidate = {
    source: 'ttml_catalog',
    providerDetail: 'Catalog +8s',
    syncType: 'word',
    lines: makeHealthySyncedLines(28, 12, 7.5, true),
    reportedDurationSec: 250, // +8.0s within ±10s tolerance
    rawFormat: 'ttml',
  };
  const candCloser: LyricsCandidate = {
    source: 'ttml_catalog',
    providerDetail: 'Catalog +1s',
    syncType: 'word',
    lines: makeHealthySyncedLines(28, 12, 7.5, true),
    reportedDurationSec: 243, // +1.0s ideal
    rawFormat: 'ttml',
  };
  const sel = selectBestLyricsCandidate([candFarther, candCloser], EN_QUERY);
  assert.ok(sel.best);
  assert.equal(sel.best.candidate.providerDetail, 'Catalog +1s');
  assert.equal(sel.best.durationWithinTolerance, true);
});

test('Persistent cache returns 2nd fetch with zero network calls and persists per-track offset', async () => {
  setLyricsStorageAdapter(makeInMemoryStorage());
  await clearAllLyricsCache();

  let fetchCalls = 0;
  const mockFetch = (async (input: any) => {
    fetchCalls++;
    const url = String(input);
    if (url.includes('lyrics-api.boidu.dev/getLyrics')) {
      const lines = makeHealthySyncedLines(28, 12, 7.5, true);
      const bodyXml = lines
        .map(
          (l) =>
            `<p begin="${(l.startMs / 1000).toFixed(3)}s" end="${(l.endMs / 1000).toFixed(3)}s">${l.words!
              .map(
                (w) =>
                  `<span begin="${(w.startMs / 1000).toFixed(3)}s" end="${(w.endMs / 1000).toFixed(3)}s">${w.text}${w.trailingSpace ? ' ' : ''}</span>`
              )
              .join('')}</p>`
        )
        .join('');
      return new Response(
        JSON.stringify({ ttml: `<tt><body dur="04:02.000"><div>${bodyXml}</div></body></tt>` }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const first = await fetchLyricsForTrack(EN_QUERY, { fetchImpl: mockFetch });
  assert.ok(first.lyrics);
  assert.equal(first.fromCache, false);
  assert.equal(first.lyrics.syncType, 'word');
  const callsAfterFirst = fetchCalls;
  assert.ok(callsAfterFirst > 0);

  // 2nd fetch MUST perform ZERO network requests
  const second = await fetchLyricsForTrack(EN_QUERY, { fetchImpl: mockFetch });
  assert.ok(second.lyrics);
  assert.equal(second.fromCache, true);
  assert.equal(fetchCalls, callsAfterFirst);

  // Per-track offset persistence
  await setTrackLyricsOffsetMs(EN_QUERY.trackId, -1300);
  const loadedOffset = await getTrackLyricsOffsetMs(EN_QUERY.trackId);
  assert.equal(loadedOffset, -1300);
});

// =========================================================================
// 5. Daily Pick ("今日の3曲") Streak Suppression Verification
// =========================================================================
test('Daily Pick: strictly blocks 3-day consecutive picks (0%) and drastically reduces 2-day repeats across 3,000 simulated days', () => {
  // Deterministic PRNG (Mulberry32)
  let seed = 421337;
  const rng = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Exact unit weight verification
  const ySet = new Set(['a', 'b']);
  const dbSet = new Set(['b', 'c']);
  assert.equal(computeDailyTrackWeight('b', ySet, dbSet), DAILY_PICK_WEIGHT_THREE_DAY_STREAK); // 0
  assert.equal(computeDailyTrackWeight('a', ySet, dbSet), DAILY_PICK_WEIGHT_TWO_DAY_STREAK); // 0.08
  assert.equal(computeDailyTrackWeight('c', ySet, dbSet), DAILY_PICK_WEIGHT_NORMAL); // 1.0
  assert.equal(computeDailyTrackWeight('d', ySet, dbSet), DAILY_PICK_WEIGHT_NORMAL); // 1.0

  // 12-track library simulated over 3,000 consecutive days
  const tracks: Track[] = Array.from({ length: 12 }, (_, i) => ({
    id: `track-${i + 1}`,
    title: `Song ${i + 1}`,
    artist: 'Artist',
    album: 'Album',
    durationSec: 200,
    uri: `demo://track-${i + 1}`,
    palette: ['#111', '#222', '#333'],
    source: 'demo',
    addedAt: 1700000000000 + i,
  }));

  let history: DailyPickRecord[] = [];
  let dateKey = '2026-01-01';
  let threeDayViolations = 0;
  let twoDayRepeats = 0;
  let twoDayOpportunities = 0;
  let nonYesterdayPicks = 0;
  let nonYesterdayOpportunities = 0;

  let prev1 = new Set<string>();
  let prev2 = new Set<string>();

  const TOTAL_DAYS = 3000;
  for (let day = 0; day < TOTAL_DAYS; day++) {
    const res = selectDailyPlaylist(tracks, history, dateKey, 3, rng);
    history = res.history;
    const todaySet = new Set(res.tracks.map((t) => t.id));
    assert.equal(todaySet.size, 3);

    if (day >= 2) {
      for (const t of tracks) {
        const inToday = todaySet.has(t.id);
        const inPrev1 = prev1.has(t.id);
        const inPrev2 = prev2.has(t.id);

        if (inToday && inPrev1 && inPrev2) {
          threeDayViolations++;
        } else if (inPrev1 && !inPrev2) {
          twoDayOpportunities++;
          if (inToday) twoDayRepeats++;
        } else if (!inPrev1) {
          nonYesterdayOpportunities++;
          if (inToday) nonYesterdayPicks++;
        }
      }
    }

    prev2 = prev1;
    prev1 = todaySet;
    dateKey = shiftDateKey(dateKey, 1);
  }

  // HARD GUARANTEE: Zero 3-day consecutive picks in 3,000 days!
  assert.equal(threeDayViolations, 0);

  const twoDayRate = twoDayRepeats / twoDayOpportunities;
  const normalRate = nonYesterdayPicks / nonYesterdayOpportunities;
  // Day-2 rate must be dramatically lower (< 1/5th of normal rate; expected ~0.08x!)
  assert.ok(
    twoDayRate < normalRate * 0.2,
    `Expected Day-2 repeat rate (${(twoDayRate * 100).toFixed(2)}%) to be drastically below normal rate (${(normalRate * 100).toFixed(2)}%)`
  );
});

// =========================================================================
// 6. YouTube ID Stripping & Filename Metadata Cleaning
// =========================================================================
test('Filename cleaner strips YouTube IDs, noise tags, and detects placeholder artists', () => {
  assert.equal(cleanMediaTitle('A Sky Full of Stars [KWuyx6yZ21U]'), 'A Sky Full of Stars');
  assert.equal(cleanMediaTitle('Viva La Vida [ALsvdSA9tOU]'), 'Viva La Vida');
  assert.equal(cleanMediaTitle('Faded [f-Cgl5c2xyY]'), 'Faded');
  assert.equal(cleanMediaTitle('Bad Day [-reIEyYxgxA]'), 'Bad Day');
  assert.equal(cleanMediaTitle('Thunder [b_bEigUA1kk] (Official Video)'), 'Thunder');
  assert.equal(
    cleanMediaTitle('See You Again (feat. Charlie Puth) [Ss3yF8-4123]'),
    'See You Again (feat. Charlie Puth)'
  );
  assert.equal(parseMetadataFromFilename('01 - Viva La Vida [ALsvdSA9tOU].mp3').title, 'Viva La Vida');
  assert.equal(parseMetadataFromFilename('Coldplay - Yellow [9qnqYL0eNNI].m4a').artist, 'Coldplay');
  assert.equal(parseMetadataFromFilename('Coldplay - Yellow [9qnqYL0eNNI].m4a').title, 'Yellow');
  assert.equal(isPlaceholderArtist('Unknown Artist'), true);
  assert.equal(isPlaceholderArtist(''), true);
  assert.equal(isPlaceholderArtist('Coldplay'), false);
});

// =========================================================================
// 7. Strict Duration & Title/Artist/Composer Identity Verification
// =========================================================================
test('Strict verification rejects unrelated same-title songs and out-of-tolerance durations', () => {
  const wrongArtist: LyricsCandidate = {
    source: 'lrclib',
    providerDetail: 'Wrong Artist Thunder',
    syncType: 'line',
    lines: makeHealthySyncedLines(22, 10, 8, false),
    reportedDurationSec: 200,
    matchedTitle: 'Thunder',
    matchedArtist: 'Completely Different Band',
    rawFormat: 'lrc',
  };
  const rightArtist: LyricsCandidate = {
    source: 'lrclib',
    providerDetail: 'Imagine Dragons Thunder',
    syncType: 'line',
    lines: makeHealthySyncedLines(22, 10, 8, false),
    reportedDurationSec: 187,
    matchedTitle: 'Thunder',
    matchedArtist: 'Imagine Dragons',
    rawFormat: 'lrc',
  };
  const thunderQuery: LyricsTrackQuery = {
    trackId: 't-thunder',
    title: 'Thunder',
    artist: 'Imagine Dragons',
    composer: 'Dan Reynolds',
    durationSec: 187,
  };
  const selArtist = selectBestLyricsCandidate([wrongArtist, rightArtist], thunderQuery);
  assert.ok(selArtist.best);
  assert.equal(selArtist.best.candidate.providerDetail, 'Imagine Dragons Thunder');

  // Out-of-tolerance synced duration (> 10s diff) MUST be strictly rejected!
  const tooLongCand: LyricsCandidate = {
    source: 'better_lyrics',
    providerDetail: 'Wrong Edit +25s',
    syncType: 'word',
    lines: makeHealthySyncedLines(24, 10, 7, true),
    reportedDurationSec: 212, // +25s > 10s!
    matchedTitle: 'Thunder',
    matchedArtist: 'Imagine Dragons',
    rawFormat: 'ttml',
  };
  const selDur = selectBestLyricsCandidate([tooLongCand], thunderQuery);
  assert.equal(selDur.best, null);
  assert.ok(selDur.rejectedDiagnostics.some((d) => d.includes('NG:DURATION_DIFF')));

  // When artist is unknown, composer/songwriter mismatch MUST reject unrelated same-title song!
  const wrongComposer: LyricsCandidate = {
    source: 'lyrics_plus',
    providerDetail: 'Wrong Composer Yellow',
    syncType: 'word',
    lines: makeHealthySyncedLines(24, 10, 7, true),
    reportedDurationSec: 268,
    matchedTitle: 'Yellow',
    matchedSongWriters: ['Someone Else'],
    rawFormat: 'lyricsplus_v2',
  };
  const rightComposer: LyricsCandidate = {
    source: 'lyrics_plus',
    providerDetail: 'Coldplay Yellow',
    syncType: 'word',
    lines: makeHealthySyncedLines(24, 10, 7, true),
    reportedDurationSec: 268,
    matchedTitle: 'Yellow',
    matchedSongWriters: ['Chris Martin', 'Guy Berryman'],
    rawFormat: 'lyricsplus_v2',
  };
  const composerOnlyQuery: LyricsTrackQuery = {
    trackId: 't-yellow',
    title: 'Yellow',
    artist: '',
    composer: 'Chris Martin',
    durationSec: 268,
  };
  const selComp = selectBestLyricsCandidate([wrongComposer, rightComposer], composerOnlyQuery);
  assert.ok(selComp.best);
  assert.equal(selComp.best.candidate.providerDetail, 'Coldplay Yellow');

  // Exact regression test: LUM!X Thunder (159s) MUST strictly reject Imagine Dragons Thunder (187s)!
  const lumixQuery: LyricsTrackQuery = {
    trackId: 't-lumix-thunder',
    title: 'Thunder',
    artist: '',
    durationSec: 159,
  };
  const imagineDragonsCand: LyricsCandidate = {
    source: 'better_lyrics',
    providerDetail: 'Imagine Dragons - Thunder',
    syncType: 'word',
    lines: makeHealthySyncedLines(28, 8, 5.5, true),
    reportedDurationSec: 187, // +28s > ±10s!
    matchedTitle: 'Thunder',
    matchedArtist: 'Imagine Dragons',
    rawFormat: 'ttml',
  };
  const lumixCand: LyricsCandidate = {
    source: 'lrclib',
    providerDetail: 'LUM!X - Thunder',
    syncType: 'line',
    lines: makeHealthySyncedLines(28, 6, 5.0, false),
    reportedDurationSec: 160, // +1s ideal!
    matchedTitle: 'Thunder',
    matchedArtist: 'Gabry Ponte, LUM!X, Prezioso',
    rawFormat: 'lrc',
  };
  const selLumix = selectBestLyricsCandidate([imagineDragonsCand, lumixCand], lumixQuery);
  assert.ok(selLumix.best);
  assert.equal(selLumix.best.candidate.providerDetail, 'LUM!X - Thunder');
});

test('stripCreditLines automatically removes leading/trailing songwriter & staff credit lines', () => {
  // Exact Thunder slash-separated songwriter credit line
  assert.equal(
    isCreditMetadataLine(
      'Alessandro Hueber/Andrea di Gregorio/Cristiano Cesario/Daniele Mattioli/Gabry Ponte/Luca Michlmayr'
    ),
    true
  );
  assert.equal(isCreditMetadataLine('作詞：Ayase'), true);
  assert.equal(isCreditMetadataLine('作曲: Chris Martin'), true);
  assert.equal(isCreditMetadataLine('Written by: John Doe, Jane Smith'), true);
  assert.equal(isCreditMetadataLine('© 2026 Example Records'), true);
  assert.equal(isCreditMetadataLine('Do you hear the thunder?'), false);

  const rawLines: LyricsLine[] = [
    {
      id: 'c0',
      text: 'Alessandro Hueber/Andrea di Gregorio/Cristiano Cesario/Daniele Mattioli',
      startMs: 0,
      endMs: 4000,
    },
    { id: 'c1', text: 'Produced by: Gabry Ponte', startMs: 4000, endMs: 5000 },
    { id: 'l0', text: 'Do you hear the thunder?', startMs: 6000, endMs: 9000 },
    { id: 'l1', text: 'Every time we get together', startMs: 9500, endMs: 12500 },
    { id: 'l2', text: 'Lighting up the night sky', startMs: 13000, endMs: 16000 },
    { id: 'l3', text: 'We are never coming down', startMs: 16500, endMs: 19500 },
    { id: 'c2', text: '作詞：Test Writer', startMs: 20000, endMs: 21000 },
  ];
  const cleaned = stripCreditLines(rawLines);
  assert.equal(cleaned.length, 4);
  assert.equal(cleaned[0].text, 'Do you hear the thunder?');
  assert.equal(cleaned[3].text, 'We are never coming down');
});

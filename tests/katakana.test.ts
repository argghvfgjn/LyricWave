import assert from 'node:assert/strict';
import test from 'node:test';
import {
  arpabetToKatakana,
  clearFuriganaMemoryCache,
  convertEnglishLineToKatakana,
  convertEnglishWordToKatakana,
  getCachedFuriganaForLyrics,
  getCachedWordGroupFuriganaForLyrics,
  getCmuDictionary,
  groupWordsIntoUnbreakableTokens,
  lookupWordArpabet,
  shouldShowKatakanaForLine,
} from '../src/lyrics/katakana.ts';
import type { LyricsLine } from '../src/lyrics/types.ts';

test('CMU Pronouncing Dictionary is bundled locally offline with >120,000 entries', () => {
  const dict = getCmuDictionary();
  assert.ok(dict.size > 120000, `Expected >120,000 CMU entries, got ${dict.size}`);
  assert.equal(dict.get('night'), 'N AY1 T');
  assert.equal(dict.get('through'), 'TH R UW1');
  assert.equal(dict.get('world'), 'W ER1 L D');
});

test('Self-check required words convert naturally via CMU ARPAbet (no naive Romaji)', () => {
  assert.equal(convertEnglishWordToKatakana('night'), 'ナイト');
  assert.notEqual(convertEnglishWordToKatakana('night'), 'ニグト');

  assert.equal(convertEnglishWordToKatakana('through'), 'スルー');
  assert.equal(convertEnglishWordToKatakana("I'd"), 'アイド');
  assert.equal(convertEnglishWordToKatakana("don't"), 'ドント');
  assert.equal(convertEnglishWordToKatakana('wanna'), 'ワナ');
  assert.equal(convertEnglishWordToKatakana('world'), 'ワールド');
});

test('Contractions and pop/rock slang convert accurately before/via ARPAbet', () => {
  assert.equal(convertEnglishWordToKatakana("I'm"), 'アイム');
  assert.equal(convertEnglishWordToKatakana("you're"), 'ユアー');
  assert.equal(convertEnglishWordToKatakana("it's"), 'イッツ');
  assert.equal(convertEnglishWordToKatakana('gonna'), 'ゴナ');
  assert.equal(convertEnglishWordToKatakana('gotta'), 'ガタ');
  assert.equal(convertEnglishWordToKatakana("'cause"), 'コズ');
  assert.equal(convertEnglishWordToKatakana("ain't"), 'エイント');
  assert.equal(convertEnglishWordToKatakana('yeah'), 'イェー');
  assert.equal(convertEnglishWordToKatakana("singin'"), 'シンギン');
  assert.equal(convertEnglishWordToKatakana("dancin'"), 'ダンシン');
  assert.equal(convertEnglishWordToKatakana("couldn't"), 'クドゥント');
  assert.equal(convertEnglishWordToKatakana("didn't"), 'ディドゥント');
  assert.equal(convertEnglishWordToKatakana("they're"), 'ゼアー');
  assert.equal(convertEnglishWordToKatakana("c'mon"), 'カモン');
});

test('ARPAbet-to-Katakana preserves TH (サ/ザ), R vs L, V/F, and natural lengthening', () => {
  // TH: voiceless サ row vs voiced ザ row
  assert.equal(convertEnglishWordToKatakana('think'), 'スィンク');
  assert.equal(convertEnglishWordToKatakana('thunder'), 'サンダー');
  assert.equal(convertEnglishWordToKatakana('the'), 'ザ');
  assert.equal(convertEnglishWordToKatakana('that'), 'ザット');
  assert.equal(convertEnglishWordToKatakana('there'), 'ゼアー');
  assert.equal(convertEnglishWordToKatakana('together'), 'トゥゲザー');

  // R (rhotic elongation/アー) vs L (dark ル)
  assert.equal(convertEnglishWordToKatakana('feel'), 'フィール');
  assert.equal(convertEnglishWordToKatakana('fear'), 'フィアー');
  assert.equal(convertEnglishWordToKatakana('world'), 'ワールド');
  assert.equal(convertEnglishWordToKatakana('word'), 'ワード');
  assert.equal(convertEnglishWordToKatakana('hear'), 'ヒアー');
  assert.equal(convertEnglishWordToKatakana('here'), 'ヒアー');

  // V & F & natural fusions
  assert.equal(convertEnglishWordToKatakana('love'), 'ラヴ');
  assert.equal(convertEnglishWordToKatakana('gave'), 'ゲイヴ');
  assert.equal(convertEnglishWordToKatakana('streets'), 'ストリーツ');
  assert.equal(convertEnglishWordToKatakana('words'), 'ワーズ');

  // Direct Stage 2 ARPAbet verification
  assert.equal(arpabetToKatakana('N AY1 T'), 'ナイト');
  assert.equal(arpabetToKatakana('TH R UW1'), 'スルー');
  assert.equal(arpabetToKatakana('W ER1 L D'), 'ワールド');
});

test('Punctuation, smart quotes, parentheses, and hyphens never break conversion', () => {
  const line = `("Now," in the morning—I'd sleep alone!)`;
  const kana = convertEnglishLineToKatakana(line);
  assert.equal(kana, 'ナウ イン ザ モーニング アイド スリープ アローン');

  const smartApos = 'I don’t wanna lose you, ’cause you’re my world...';
  const smartKana = convertEnglishLineToKatakana(smartApos);
  assert.equal(smartKana, 'アイ ドント ワナ ルーズ ユー コズ ユアー マイ ワールド');

  const hyphenLine = 'I hear Jerusalem bells a-ringing';
  const hyphenKana = convertEnglishLineToKatakana(hyphenLine);
  assert.equal(hyphenKana, 'アイ ヒアー ジェルーサラム ベルズ ア リンギング');
});

test('Out-of-vocabulary proper nouns & coined words fall back cleanly to katakana (never blank/Latin)', () => {
  for (const word of ['Zeldrak', 'Valkyria', 'Lumivex', 'Nyxora', 'Xylophoneia']) {
    const res = lookupWordArpabet(word);
    assert.equal(res.source, 'oov', `Expected ${word} to use OOV fallback`);
    const kana = convertEnglishWordToKatakana(word);
    assert.ok(kana.length >= 2, `Expected non-empty katakana for ${word}, got "${kana}"`);
    assert.ok(/^[ァ-ヴー・]+$/.test(kana), `Expected pure katakana for ${word}, got "${kana}"`);
  }

  // Compound CMU lookup & stretched emotional lyric words resolve smoothly
  assert.equal(convertEnglishWordToKatakana('starlight'), 'スターライト');
  assert.equal(convertEnglishWordToKatakana('loooove'), 'ラヴ');
  assert.equal(convertEnglishWordToKatakana('nooooo'), 'ノー');
});

test('Japanese/CJK lines are skipped automatically; empty/symbol lines return undefined', () => {
  assert.equal(shouldShowKatakanaForLine('無敵の笑顔で荒らすメディア'), false);
  assert.equal(convertEnglishLineToKatakana('無敵の笑顔で荒らすメディア'), undefined);
  assert.equal(convertEnglishLineToKatakana('君の瞳に映る Forever'), undefined);
  assert.equal(convertEnglishLineToKatakana(''), undefined);
  assert.equal(convertEnglishLineToKatakana('   ... ♪ ♫ !!! ()  '), undefined);
  assert.equal(shouldShowKatakanaForLine('I used to rule the world'), true);
});

test('Song-level furigana cache computes once and returns cached array reference on repeat access', () => {
  clearFuriganaMemoryCache();
  const sampleLines: LyricsLine[] = [
    { id: '1', text: 'I used to rule the world', startMs: 1000, endMs: 4000 },
    { id: '2', text: 'Seas would rise when I gave the word', startMs: 4500, endMs: 8000 },
    { id: '3', text: '日本語の行はスキップ', startMs: 8500, endMs: 11000 },
  ];

  const first = getCachedFuriganaForLyrics('coldplay::viva la vida::242', sampleLines);
  const second = getCachedFuriganaForLyrics('coldplay::viva la vida::242', sampleLines);

  assert.equal(first, second, 'Expected identical cached array reference');
  assert.equal(first.length, 3);
  assert.equal(first[0], 'アイ ユーズド トゥ ルール ザ ワールド');
  assert.equal(first[1], 'シーズ ウッド ライズ ウェン アイ ゲイヴ ザ ワード');
  assert.equal(first[2], undefined);
});

test('ER+vowel, nasal -al/-el, AO+R+IY, and common prosody edge cases convert naturally', () => {
  // ER + Vowel should use central ア-row (not エ-row like ヒステリー/エラウンド!)
  assert.equal(convertEnglishWordToKatakana('around'), 'アラウンド');
  assert.equal(convertEnglishWordToKatakana('arrive'), 'アライヴ');
  assert.equal(convertEnglishWordToKatakana('worry'), 'ワリー');
  assert.equal(convertEnglishWordToKatakana('hurry'), 'ハリー');
  assert.equal(convertEnglishWordToKatakana('history'), 'ヒスタリー');
  assert.notEqual(convertEnglishWordToKatakana('history'), 'ヒステリー');
  assert.equal(convertEnglishWordToKatakana('memory'), 'メマリー');
  assert.equal(convertEnglishWordToKatakana('courage'), 'カラジ');
  assert.equal(convertEnglishWordToKatakana('different'), 'ディファラント');
  assert.equal(convertEnglishWordToKatakana('supernatural'), 'スーパーナチャラル');
  assert.notEqual(convertEnglishWordToKatakana('supernatural'), 'スーパーナチェラル');

  // Nasal N/M + AH0 + L must NOT become syllabic ンル/ムル
  assert.equal(convertEnglishWordToKatakana('final'), 'ファイナル');
  assert.equal(convertEnglishWordToKatakana('eternal'), 'イターナル');
  assert.equal(convertEnglishWordToKatakana('animal'), 'アナマル');
  assert.notEqual(convertEnglishWordToKatakana('animal'), 'アナムル');
  assert.equal(convertEnglishWordToKatakana('normal'), 'ノーマル');
  assert.equal(convertEnglishWordToKatakana('colonel'), 'カーナル');
  assert.equal(convertEnglishWordToKatakana('special'), 'スペシャル');
  assert.equal(convertEnglishWordToKatakana('social'), 'ソーシャル');

  // High-frequency prosody distinctions
  assert.equal(convertEnglishWordToKatakana('what'), 'ワット');
  assert.equal(convertEnglishWordToKatakana("won't"), 'ウォーント');
  assert.equal(convertEnglishWordToKatakana('story'), 'ストーリー');
  assert.equal(convertEnglishWordToKatakana('glory'), 'グローリー');
  assert.equal(convertEnglishWordToKatakana("rock'n'roll"), 'ロックンロール');
});

test('Per-word-group katakana aligns 1-to-1 with unbreakable English word tokens and caches cleanly', () => {
  clearFuriganaMemoryCache();
  const lines: LyricsLine[] = [
    {
      id: 'w1',
      text: "Oh, who would ever want to be king?",
      startMs: 1000,
      endMs: 5000,
      words: [
        { text: 'Oh,', startMs: 1000, endMs: 1400, trailingSpace: true },
        { text: 'who', startMs: 1400, endMs: 1800, trailingSpace: true },
        { text: 'would', startMs: 1800, endMs: 2200, trailingSpace: true },
        { text: 'e', startMs: 2200, endMs: 2450, trailingSpace: false },
        { text: 'ver', startMs: 2450, endMs: 2700, trailingSpace: true },
        { text: 'want', startMs: 2700, endMs: 3100, trailingSpace: true },
        { text: 'to', startMs: 3100, endMs: 3400, trailingSpace: true },
        { text: 'be', startMs: 3400, endMs: 3800, trailingSpace: true },
        { text: 'king?', startMs: 3800, endMs: 4900, trailingSpace: false },
      ],
    },
    {
      id: 'w2',
      text: '日本語の単語同期ライン',
      startMs: 5200,
      endMs: 8000,
      words: [{ text: '日本語', startMs: 5200, endMs: 8000, trailingSpace: false }],
    },
  ];

  const groups = groupWordsIntoUnbreakableTokens(lines[0].words!);
  assert.equal(groups.length, 8);
  assert.deepEqual(
    groups[3].map((w) => w.text),
    ['e', 'ver']
  );

  const first = getCachedWordGroupFuriganaForLyrics('coldplay::viva::wg', lines);
  const second = getCachedWordGroupFuriganaForLyrics('coldplay::viva::wg', lines);
  assert.equal(first, second, 'Expected cached per-word-group reference');
  assert.deepEqual(first[0], ['オー', 'フー', 'ウッド', 'エヴァー', 'ワント', 'トゥ', 'ビー', 'キング']);
  assert.equal(first[1], undefined);
});

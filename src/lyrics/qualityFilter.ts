import type {
  LyricsCandidate,
  LyricsLine,
  LyricsTrackQuery,
  QualityEvaluation,
  QualityMetrics,
} from './types';

/**
 * Curated set of strictly Simplified-Chinese-only characters (never used in Japanese Joyo/JIS writing).
 */
const SIMPLIFIED_ONLY_SET = new Set(
  Array.from(
    '这们说为给让对过还开关问听爱梦风电飞泪欢话请谢错觉现总经变动离伤拥阳蓝绿红谁吗俩个两见亲紧连边远轻车门闪闭长头脸气备带帮应张弹录怀战报换摆无时显树桥岁极构标样档东乐书买卖产亿仅从优伟传兴农凤务华协卫历厉厌发叹员响团园围图圆圣场坏块坚护择挥损摇敌晓暂归灵热环毕种积稳穷竞笔简类约级纯纸线练组细织终结绝统继续缘罗义习联聪胜脑艺节苏荣药获营虽补观规视计认讨议记讲许论设证评识诉词译试诗诚语误读调谈贝负财责败货质购贵费赛赞转轮软较输达运进违迟适选遗邻钟钢钱铁银锁镜间闹闻队阴际陆险隐难顺须顾预领题颜愿饭饮馆马验鱼鸟鸡鸣齐齿龙'
  )
);

/**
 * Whisper / AI automatic transcription hallucination boilerplate patterns.
 */
const AI_HALLUCINATION_PATTERNS: RegExp[] = [
  /ご視聴ありがとう/i,
  /チャンネル登録/i,
  /高評価.*お願い/i,
  /字幕(作成|提供|協力)/i,
  /最後までご覧/i,
  /次回もお楽しみに/i,
  /thanks?\s+for\s+watching/i,
  /thank\s+you\s+(so\s+much\s+)?for\s+watching/i,
  /please\s+subscribe/i,
  /like\s+and\s+subscribe/i,
  /subtitles?\s+by\b/i,
  /captions?\s+by\b/i,
  /transcribed\s+by\b/i,
  /translated\s+by\b/i,
  /\bamara\.org\b/i,
  /\bmbc\s*(뉴스|news)\b/i,
  /시청해\s*주셔서\s*감사합니다/i,
  /구독과\s*좋아요/i,
  /https?:\/\/\S+/i,
  /\bwww\.[a-z0-9-]+\.[a-z]{2,}/i,
];

/**
 * Common mojibake indicators (replacement char, UTF-8 misdecoded as Latin-1/CP1252, Shift-JIS garble).
 */
const MOJIBAKE_REGEX =
  /\uFFFD|Ã[\u0080-\u00BF]|â€[™œ”˜–—¢£]|ã[\u0080-\u00BF]|æ[\u0080-\u00BF]|ï¼|ÃÂ|[\x00-\x08\x0B\x0C\x0E-\x1F]|(?:繝[ｼｽｾｿﾀ-ﾝ]|繧[ｱ-ﾝ]|蜒|髫|驛)/g;

/**
 * Symbol junk characters explicitly targeted by noise ratio filter (> 18% when length >= 20).
 */
const SYMBOL_JUNK_REGEX = /[|_\\^`~@{}<>$%+=]/g;

const HIRAGANA_KATAKANA_REGEX = /[\u3040-\u309F\u30A0-\u30FF\uFF66-\uFF9F]/g;
const KANJI_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF]/g;
const HANGUL_REGEX = /[\uAC00-\uD7AF\u1100-\u11FF]/g;
const LATIN_REGEX = /[A-Za-z]/;
const CYRILLIC_REGEX = /[\u0400-\u04FF]/;

const NON_LEXICAL_TOKENS = new Set([
  'oh', 'ooh', 'oooh', 'ooooh', 'ah', 'aah', 'aaah', 'eh', 'uh', 'uhh', 'uhhh',
  'mm', 'mmm', 'mmmm', 'hm', 'hmm', 'hmmm', 'la', 'laa', 'na', 'naa', 'da', 'daa',
  'ba', 'pa', 'ra', 'ya', 'yah', 'yeah', 'yea', 'ye', 'yo', 'hey', 'ay', 'ayy',
  'woah', 'whoa', 'ha', 'hah', 'haha', 'he', 'heh', 'hoo', 'who', 'doo', 'shh',
  'ow', 'oohs', 'aahs', 'lalala', 'nanana', 'dadada', 'ohoh', 'ahah',
  'あ', 'ああ', 'あー', 'お', 'おお', 'おー', 'ら', 'らら', 'らー', 'る', 'るー',
  'な', 'なな', 'ん', 'んー', 'ふ', 'ふー', 'は', 'はー', 'へい', 'いぇい', 'いぇーい',
  'オー', 'アー', 'ラー', 'ララ', 'ナナ', 'ヘイ', 'イェイ', 'イェーイ', 'ウー', 'フー',
]);

const LEGIT_ALPHANUMERIC_WORDS = new Set([
  '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th',
  '20th', '21st', '90s', '80s', '70s', '60s', '50s', '00s',
  '1am', '2am', '3am', '4am', '5am', '6am', '7am', '8am', '9am', '10am', '11am', '12am',
  '1pm', '2pm', '3pm', '4pm', '5pm', '6pm', '7pm', '8pm', '9pm', '10pm', '11pm', '12pm',
  '24x7', '3d', '4k', '5g', 'mp3', 'v2', 'g6', 'a1', 'b2', 'f1', 'ak47',
]);

export function isJapaneseTrack(query: LyricsTrackQuery): boolean {
  const combined = `${query.title || ''} ${query.artist || ''} ${query.album || ''}`;
  return /[\u3040-\u309F\u30A0-\u30FF]/.test(combined);
}

export function isNonCjkTrack(query: LyricsTrackQuery): boolean {
  const titleArtist = `${query.title || ''} ${query.artist || ''}`;
  const hasCjk = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF\uAC00-\uD7AF]/.test(
    titleArtist
  );
  const hasLatin = /[A-Za-z]/.test(titleArtist);
  return !hasCjk && hasLatin;
}

function normalizeLineForRepeat(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();
}

function isNonLexicalLine(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[.,!?;:'"()\[\]{}\-~♪♫★☆♡♥]/g, ' ')
    .trim();
  if (!cleaned) return true;
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((tok) => {
    if (NON_LEXICAL_TOKENS.has(tok)) return true;
    // Repeated single vocal syllable like "la-la-la" or "oooooh"
    if (/^([oaehuy]|la|na|da|ra|ha|mm|hm|ah|oh|う|あ|お|ら|な|ー)+$/i.test(tok)) {
      return true;
    }
    return false;
  });
}

/**
 * Count meaningful words/tokens across both Latin and CJK scripts
 * so missing-detection word ratios work accurately for Japanese & English songs alike.
 */
export function countWordsMultilingual(lines: LyricsLine[]): number {
  let total = 0;
  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    // Latin / Cyrillic / numeric space-delimited tokens
    const latinWords = text.match(/[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF]+(?:'[A-Za-z]+)?/g);
    if (latinWords) total += latinWords.length;
    // CJK & Hangul characters (treat ~2 CJK chars ≈ 1 word equivalent for fair comparison)
    const cjkChars = text.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g);
    if (cjkChars) total += Math.ceil(cjkChars.length / 2);
  }
  return total;
}

function computeWordProgression(lines: LyricsLine[]): {
  overall: number;
  minSection: number;
} {
  const transitions: number[] = [];

  for (const line of lines) {
    if (!line.words || line.words.length < 2) continue;
    for (let i = 1; i < line.words.length; i++) {
      const prev = line.words[i - 1];
      const cur = line.words[i];
      // Strictly progressing word timestamp (> prev.startMs)
      transitions.push(cur.startMs > prev.startMs ? 1 : 0);
    }
  }

  if (transitions.length === 0) {
    return { overall: 0, minSection: 0 };
  }

  const sum = transitions.reduce((acc, v) => acc + v, 0);
  const overall = sum / transitions.length;

  // Split into 3 chronological sections if enough transitions exist
  if (transitions.length < 6) {
    return { overall, minSection: overall };
  }

  const third = Math.floor(transitions.length / 3);
  const sections = [
    transitions.slice(0, third),
    transitions.slice(third, third * 2),
    transitions.slice(third * 2),
  ];

  let minSection = 1;
  for (const sec of sections) {
    if (sec.length === 0) continue;
    const ratio = sec.reduce((a, b) => a + b, 0) / sec.length;
    if (ratio < minSection) minSection = ratio;
  }

  return { overall, minSection };
}

function computeTemporalMetrics(
  lines: LyricsLine[],
  durationSec: number,
  isSynced: boolean
): {
  maxTimestampBucketRatio: number;
  maxTimestampSec: number;
  exceed8SecRatio: number;
  maxInternalGapSec: number;
  lyricsCoverage: number;
} {
  if (!isSynced || lines.length === 0) {
    return {
      maxTimestampBucketRatio: 0,
      maxTimestampSec: 0,
      exceed8SecRatio: 0,
      maxInternalGapSec: 0,
      lyricsCoverage: 0,
    };
  }

  const buckets = new Map<number, number>();
  let maxBucketCount = 0;
  let maxTimestampMs = 0;
  let minTimestampMs = Number.POSITIVE_INFINITY;
  let exceed8Count = 0;

  for (const line of lines) {
    const startMs = Math.max(0, line.startMs);
    const endMs = Math.max(startMs, line.endMs || startMs);
    const bucket = Math.floor(startMs / 50);
    const nextCount = (buckets.get(bucket) || 0) + 1;
    buckets.set(bucket, nextCount);
    if (nextCount > maxBucketCount) maxBucketCount = nextCount;

    if (startMs < minTimestampMs) minTimestampMs = startMs;
    if (startMs > maxTimestampMs) maxTimestampMs = startMs;
    if (durationSec >= 25 && startMs / 1000 > durationSec + 8) {
      exceed8Count++;
    }
    if (endMs > maxTimestampMs && endMs - startMs <= 15000) {
      // Only consider reasonable line endMs for coverage (not bogus sentinel)
    }
  }

  const sorted = [...lines].sort((a, b) => a.startMs - b.startMs);
  let maxInternalGapSec = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const prevAnchorMs =
      prev.endMs > prev.startMs && prev.endMs <= cur.startMs ? prev.endMs : prev.startMs;
    const gapSec = Math.max(0, (cur.startMs - prevAnchorMs) / 1000);
    if (gapSec > maxInternalGapSec) maxInternalGapSec = gapSec;
  }

  const maxTimestampSec = maxTimestampMs / 1000;
  const firstSec = Number.isFinite(minTimestampMs) ? minTimestampMs / 1000 : 0;
  const effectiveDur = durationSec > 0 ? durationSec : Math.max(maxTimestampSec, 1);
  const lyricsCoverage = Math.max(
    0,
    Math.min(1, (maxTimestampSec - firstSec) / effectiveDur)
  );

  return {
    maxTimestampBucketRatio: maxBucketCount / lines.length,
    maxTimestampSec,
    exceed8SecRatio: exceed8Count / lines.length,
    maxInternalGapSec,
    lyricsCoverage,
  };
}

/**
 * Evaluate a LyricsCandidate against ALL 6 NG quality filter criteria.
 */
export function evaluateLyricsQuality(
  candidate: LyricsCandidate,
  query: LyricsTrackQuery
): QualityEvaluation {
  const reasons: string[] = [];
  const effectiveLines = candidate.lines.filter((l) => l.text.trim().length > 0);
  const effectiveLineCount = effectiveLines.length;
  const fullText = effectiveLines.map((l) => l.text).join('\n');
  const strippedText = fullText.replace(/\s+/g, '');
  const strippedCharCount = strippedText.length;
  const wordCount = countWordsMultilingual(effectiveLines);
  const durationSec = Math.max(0, query.durationSec || candidate.reportedDurationSec || 0);
  const isSynced = candidate.syncType === 'word' || candidate.syncType === 'line';

  // --- 1. 行数・文字数・AI幻覚除外 ---
  if (effectiveLineCount === 0) {
    reasons.push('NG:EMPTY_LINES');
  }
  if (strippedCharCount < 4) {
    reasons.push('NG:TOO_SHORT_UNDER_4_CHARS');
  }
  if (durationSec >= 45 && effectiveLineCount === 1) {
    reasons.push('NG:SINGLE_LINE_ON_LONG_TRACK');
  }

  let hallucinationLineCount = 0;
  for (const line of effectiveLines) {
    if (AI_HALLUCINATION_PATTERNS.some((re) => re.test(line.text))) {
      hallucinationLineCount++;
    }
  }
  if (
    hallucinationLineCount > 0 &&
    (hallucinationLineCount >= 2 ||
      hallucinationLineCount / Math.max(1, effectiveLineCount) >= 0.15 ||
      effectiveLineCount <= 6)
  ) {
    reasons.push('NG:AI_WHISPER_HALLUCINATION');
  }

  // --- 2. 文字化け・ノイズ除外 ---
  const mojibakeMatches = fullText.match(MOJIBAKE_REGEX);
  const mojibakeCount = mojibakeMatches ? mojibakeMatches.length : 0;
  if (mojibakeCount >= 2) {
    reasons.push(`NG:MOJIBAKE_COUNT_${mojibakeCount}`);
  }

  const symbolJunkMatches = strippedText.match(SYMBOL_JUNK_REGEX);
  const symbolJunkCount = symbolJunkMatches ? symbolJunkMatches.length : 0;
  const symbolJunkRatio = strippedCharCount > 0 ? symbolJunkCount / strippedCharCount : 0;
  if (strippedCharCount >= 20 && symbolJunkRatio > 0.18) {
    reasons.push(`NG:SYMBOL_JUNK_RATIO_${(symbolJunkRatio * 100).toFixed(1)}%`);
  }

  // --- 3. 言語汚染・中国語混入フィルタ ---
  const kanjiMatches = fullText.match(KANJI_REGEX);
  const kanaMatches = fullText.match(HIRAGANA_KATAKANA_REGEX);
  const hangulMatches = fullText.match(HANGUL_REGEX);
  const kanjiCount = kanjiMatches ? kanjiMatches.length : 0;
  const kanaCount = kanaMatches ? kanaMatches.length : 0;
  const hangulCount = hangulMatches ? hangulMatches.length : 0;

  let simplifiedOnlyCount = 0;
  for (const ch of strippedText) {
    if (SIMPLIFIED_ONLY_SET.has(ch)) simplifiedOnlyCount++;
  }

  if (isJapaneseTrack(query)) {
    // Allow mixed JP/EN lyrics whenever kana or kanji are legitimately Japanese;
    // reject only unmistakable Simplified-Chinese-dominated lyrics or zero-kana pure Chinese.
    if (kanjiCount >= 8 && kanaCount === 0 && simplifiedOnlyCount >= 2) {
      reasons.push('NG:JP_TRACK_CHINESE_NO_KANA');
    }
    if (simplifiedOnlyCount >= 3 && simplifiedOnlyCount > kanaCount) {
      reasons.push('NG:JP_TRACK_SIMPLIFIED_CHINESE_CONTAMINATION');
    }
  } else if (isNonCjkTrack(query)) {
    // Allow English-titled Japanese tracks (e.g. anime songs / J-rock) when lyrics contain kana
    // or standard Japanese kanji without Simplified-Chinese contamination!
    let hasLatinLine = false;
    let hasKanjiLine = false;
    for (const line of effectiveLines) {
      if (LATIN_REGEX.test(line.text)) hasLatinLine = true;
      if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(line.text)) hasKanjiLine = true;
    }
    const hasSimplifiedContamination = simplifiedOnlyCount >= 2;
    if (
      kanaCount === 0 &&
      hasLatinLine &&
      hasKanjiLine &&
      (hasSimplifiedContamination || kanjiCount >= 3)
    ) {
      // Keep rejecting unmistakable EN+ZH mixed contamination unless kana signals Japanese lyrics
      reasons.push('NG:WESTERN_TRACK_EN_ZH_MIXED_CONTAMINATION');
    } else if (
      kanaCount === 0 &&
      hangulCount === 0 &&
      (simplifiedOnlyCount >= 2 || kanjiCount >= 6)
    ) {
      reasons.push('NG:WESTERN_TRACK_UNEXPECTED_CHINESE');
    }
  }

  // --- 4. 英語OCR崩壊・無意味文字列除外 ---
  const rawTokens = fullText
    .split(/[\s,.;:!?()\[\]{}"'“”‘’/\\—–]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  let homoglyphWordCount = 0;
  let longConcatWordCount = 0;
  let alnumMixedTokenCount = 0;
  let consonantClusterWordCount = 0;
  let englishWordCount = 0;
  let vowellessEnglishWordCount = 0;

  for (const token of rawTokens) {
    const cleanAlphaNum = token.replace(/^[^A-Za-z0-9\u0400-\u04FF]+|[^A-Za-z0-9\u0400-\u04FF]+$/g, '');
    if (!cleanAlphaNum) continue;

    if (LATIN_REGEX.test(cleanAlphaNum) && CYRILLIC_REGEX.test(cleanAlphaNum)) {
      homoglyphWordCount++;
    }

    if (/^[A-Za-z]{24,}$/.test(cleanAlphaNum)) {
      longConcatWordCount++;
    }

    if (
      /(?:[A-Za-z]+\d+|\d+[A-Za-z]+)/.test(cleanAlphaNum) &&
      !LEGIT_ALPHANUMERIC_WORDS.has(cleanAlphaNum.toLowerCase())
    ) {
      alnumMixedTokenCount++;
    }

    if (/^[A-Za-z]+$/.test(cleanAlphaNum)) {
      englishWordCount++;
      if (/[bcdfghjklmnpqrstvwxz]{6,}/i.test(cleanAlphaNum)) {
        consonantClusterWordCount++;
      }
      if (cleanAlphaNum.length >= 4 && !/[aeiouy]/i.test(cleanAlphaNum)) {
        vowellessEnglishWordCount++;
      }
    }
  }

  if (homoglyphWordCount >= 2) {
    reasons.push(`NG:HOMOGLYPH_MIXED_${homoglyphWordCount}`);
  }
  if (longConcatWordCount >= 2) {
    reasons.push(`NG:LONG_CONCAT_WORDS_${longConcatWordCount}`);
  }
  if (rawTokens.length >= 8 && alnumMixedTokenCount / rawTokens.length >= 0.14) {
    reasons.push(
      `NG:ALPHANUMERIC_OCR_RATIO_${((alnumMixedTokenCount / rawTokens.length) * 100).toFixed(1)}%`
    );
  }
  if (consonantClusterWordCount >= 3) {
    reasons.push(`NG:CONSONANT_CLUSTER_WORDS_${consonantClusterWordCount}`);
  }
  if (englishWordCount >= 10 && vowellessEnglishWordCount / englishWordCount >= 0.32) {
    reasons.push(
      `NG:VOWELLESS_ENGLISH_RATIO_${((vowellessEnglishWordCount / englishWordCount) * 100).toFixed(1)}%`
    );
  }

  // --- 5. 異常な繰り返しループ除外 ---
  const lineFreq = new Map<string, number>();
  let nonLexicalLineCount = 0;
  for (const line of effectiveLines) {
    const norm = normalizeLineForRepeat(line.text);
    lineFreq.set(norm, (lineFreq.get(norm) || 0) + 1);
    if (isNonLexicalLine(line.text)) nonLexicalLineCount++;
  }
  const uniqueLineCount = lineFreq.size;
  let maxLineFreq = 0;
  for (const c of lineFreq.values()) {
    if (c > maxLineFreq) maxLineFreq = c;
  }
  const topLineRatio = effectiveLineCount > 0 ? maxLineFreq / effectiveLineCount : 0;
  const nonLexicalRatio = effectiveLineCount > 0 ? nonLexicalLineCount / effectiveLineCount : 0;

  if (effectiveLineCount >= 5 && uniqueLineCount === 1) {
    reasons.push('NG:LOOP_SINGLE_UNIQUE_LINE');
  }
  if (effectiveLineCount >= 8 && (uniqueLineCount <= 2 || topLineRatio >= 0.68)) {
    reasons.push(
      `NG:LOOP_EXCESSIVE_REPEAT_unique=${uniqueLineCount}_top=${(topLineRatio * 100).toFixed(0)}%`
    );
  }
  if (effectiveLineCount >= 6 && nonLexicalRatio >= 0.8 && uniqueLineCount <= 3) {
    reasons.push('NG:LOOP_NON_LEXICAL_DOMINATED');
  }

  // --- 6. タイムスタンプ異常・進行チェック ---
  const temporal = computeTemporalMetrics(effectiveLines, durationSec, isSynced);

  if (isSynced && effectiveLineCount >= 5 && temporal.maxTimestampBucketRatio >= 0.5) {
    reasons.push(
      `NG:TIMESTAMP_COLLAPSE_${(temporal.maxTimestampBucketRatio * 100).toFixed(0)}%`
    );
  }

  if (isSynced && durationSec >= 25) {
    if (temporal.maxTimestampSec > durationSec + 15) {
      reasons.push(
        `NG:TIMESTAMP_EXCEEDS_DURATION_15S_(${temporal.maxTimestampSec.toFixed(1)}s>${(durationSec + 15).toFixed(1)}s)`
      );
    }
    if (temporal.exceed8SecRatio > 0.15) {
      reasons.push(
        `NG:TIMESTAMP_EXCEEDS_8S_RATIO_${(temporal.exceed8SecRatio * 100).toFixed(1)}%`
      );
    }
  }

  const wordProg =
    candidate.syncType === 'word'
      ? computeWordProgression(effectiveLines)
      : { overall: 0, minSection: 0 };

  let wordSyncEligible = candidate.syncType === 'word';
  if (candidate.syncType === 'word') {
    if (wordProg.overall < 0.48 || wordProg.minSection < 0.32) {
      wordSyncEligible = false;
      reasons.push(
        `WARN:WORD_SYNC_LOW_PROGRESSION_overall=${wordProg.overall.toFixed(2)}_minSec=${wordProg.minSection.toFixed(2)}`
      );
    }
  }

  const hardFailures = reasons.filter((r) => r.startsWith('NG:'));
  const linesPerMinute =
    durationSec > 0 ? effectiveLineCount / (durationSec / 60) : effectiveLineCount;

  const metrics: QualityMetrics = {
    effectiveLineCount,
    strippedCharCount,
    wordCount,
    uniqueLineCount,
    topLineRatio,
    nonLexicalRatio,
    mojibakeCount,
    symbolJunkRatio,
    kanjiCount,
    kanaCount,
    hangulCount,
    simplifiedOnlyCount,
    maxTimestampBucketRatio: temporal.maxTimestampBucketRatio,
    maxTimestampSec: temporal.maxTimestampSec,
    exceed8SecRatio: temporal.exceed8SecRatio,
    overallWordProgression: wordProg.overall,
    minSectionWordProgression: wordProg.minSection,
    linesPerMinute,
    maxInternalGapSec: temporal.maxInternalGapSec,
    lyricsCoverage: temporal.lyricsCoverage,
  };

  return {
    passed: hardFailures.length === 0,
    wordSyncEligible,
    reasons,
    metrics,
  };
}

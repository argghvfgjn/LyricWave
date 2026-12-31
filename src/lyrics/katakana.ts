import { CMUDICT_TSV } from '../../data/cmudict.js';
import type { LyricsLine, LyricsWord } from './types';

/**
 * Offline Two-Stage English-to-Katakana Pronunciation Guide Engine
 *
 * Stage 1: Token normalization + Contraction/Slang table + Official CMU Pronouncing Dictionary
 *          (126,046 words bundled locally in `data/cmudict.js`) + Morphological CMU lookup +
 *          Grapheme-to-ARPAbet estimator strictly for out-of-vocabulary (OOV) words.
 * Stage 2: Phonologically informed ARPAbet -> Natural Katakana synthesizer distinguishing
 *          voiceless/voiced TH (サ/ザ rows), R vs L (rhotic elongation vs dark ル), V/F/W/Y,
 *          syllabic -le/-en, nasal assimilation, T+S/D+Z fusions, and checked-vowel gemination.
 */

// Lazy-initialized Map of the full 126,046-entry CMU Pronouncing Dictionary (0ms cold start)
let cmuDictMap: Map<string, string> | null = null;

export function getCmuDictionary(): Map<string, string> {
  if (cmuDictMap) return cmuDictMap;
  const map = new Map<string, string>();
  const raw = CMUDICT_TSV;
  let start = 0;
  const len = raw.length;
  while (start < len) {
    let end = raw.indexOf('\n', start);
    if (end === -1) end = len;
    const tab = raw.indexOf('\t', start);
    if (tab > start && tab < end) {
      map.set(raw.slice(start, tab), raw.slice(tab + 1, end));
    }
    start = end + 1;
  }
  cmuDictMap = map;
  return map;
}

/**
 * Curated ARPAbet pronunciations for high-frequency contractions, pop/rock slang,
 * and lyrics-dominant readings (checked before general CMU lookup so every token
 * still passes through the unified Stage 2 ARPAbet -> Katakana converter).
 */
const LYRICS_ARPABET_OVERRIDES: Record<string, string> = {
  // Common contractions
  "i'm": 'AY1 M',
  "i'd": 'AY1 D',
  "i'll": 'AY1 L',
  "i've": 'AY1 V',
  "you're": 'Y UH1 R',
  "you've": 'Y UW1 V',
  "you'd": 'Y UW1 D',
  "you'll": 'Y UW1 L',
  "he's": 'HH IY1 Z',
  "he'd": 'HH IY1 D',
  "he'll": 'HH IY1 L',
  "she's": 'SH IY1 Z',
  "she'd": 'SH IY1 D',
  "she'll": 'SH IY1 L',
  "it's": 'IH1 T S',
  "it'll": 'IH1 T AH0 L',
  "we're": 'W IH1 R',
  "we've": 'W IY1 V',
  "we'd": 'W IY1 D',
  "we'll": 'W IY1 L',
  "they're": 'DH EH1 R',
  "they've": 'DH EY1 V',
  "they'd": 'DH EY1 D',
  "they'll": 'DH EY1 L',
  "that's": 'DH AE1 T S',
  "what's": 'W AH1 T S',
  "who's": 'HH UW1 Z',
  "there's": 'DH EH1 R Z',
  "here's": 'HH IH1 R Z',
  "where's": 'W EH1 R Z',
  "let's": 'L EH1 T S',
  "don't": 'D OW0 N T',
  "won't": 'W OW1 N T',
  "can't": 'K AE1 N T',
  "ain't": 'EY1 N T',
  "isn't": 'IH1 Z AH0 N T',
  "aren't": 'AA1 R N T',
  "wasn't": 'W AA1 Z AH0 N T',
  "weren't": 'W ER1 N T',
  "didn't": 'D IH1 D AH0 N T',
  "doesn't": 'D AH1 Z AH0 N T',
  "haven't": 'HH AE1 V AH0 N T',
  "hasn't": 'HH AE1 Z AH0 N T',
  "hadn't": 'HH AE1 D AH0 N T',
  "couldn't": 'K UH1 D AH0 N T',
  "wouldn't": 'W UH1 D AH0 N T',
  "shouldn't": 'SH UH1 D AH0 N T',
  "mustn't": 'M AH1 S AH0 N T',
  "y'all": 'Y AO1 L',
  "ma'am": 'M AE1 M',
  "o'clock": 'AH0 K L AA1 K',

  // Pop / rock / R&B / hip-hop colloquialisms & slang
  wanna: 'W AA0 N AH0',
  gonna: 'G AH0 N AH0',
  gotta: 'G AA1 T AH0',
  "'cause": 'K AH0 Z',
  cause: 'K AO1 Z',
  cuz: 'K AH0 Z',
  cos: 'K AH0 Z',
  coz: 'K AH0 Z',
  yeah: 'Y EH1',
  yea: 'Y EH1',
  yah: 'Y AA1',
  ya: 'Y AH0',
  lemme: 'L EH1 M IY0',
  gimme: 'G IH1 M IY0',
  kinda: 'K AY1 N D AH0',
  sorta: 'S AO1 R T AH0',
  outta: 'AW1 T AH0',
  tryna: 'T R AY1 N AH0',
  dunno: 'D AH0 N OW1',
  "c'mon": 'K AH0 M AO0 N',
  cmon: 'K AH0 M AO0 N',
  imma: 'AY1 M AH0',
  ima: 'AY1 M AH0',
  finna: 'F IH1 N AH0',
  gotcha: 'G AA1 CH AH0',
  betcha: 'B EH1 CH AH0',
  whatcha: 'W AH1 CH AH0',
  dontcha: 'D OW0 N CH AH0',
  lotta: 'L AA1 T AH0',
  shoulda: 'SH UH1 D AH0',
  coulda: 'K UH1 D AH0',
  woulda: 'W UH1 D AH0',
  musta: 'M AH1 S T AH0',
  oughta: 'AO1 T AH0',
  "'bout": 'B AW1 T',
  bout: 'B AW1 T',
  "'round": 'R AW1 N D',
  "'til": 'T IH1 L',
  til: 'T IH1 L',
  "'em": 'EH0 M',
  "'n": 'AH0 N',
  "'n'": 'AH0 N',
  nothin: 'N AH1 TH IH0 N',
  "nothin'": 'N AH1 TH IH0 N',
  somethin: 'S AH1 M TH IH0 N',
  "somethin'": 'S AH1 M TH IH0 N',
  "goin'": 'G OW1 IH0 N',
  "doin'": 'D UW1 IH0 N',
  "comin'": 'K AH1 M IH0 N',
  "feelin'": 'F IY1 L IH0 N',
  "lovin'": 'L AH1 V IH0 N',
  "livin'": 'L IH1 V IH0 N',
  "runnin'": 'R AH1 N IH0 N',
  "singin'": 'S IH1 NG IH0 N',
  "dancin'": 'D AE1 N S IH0 N',
  "cryin'": 'K R AY1 IH0 N',
  "tryin'": 'T R AY1 IH0 N',
  "flyin'": 'F L AY1 IH0 N',
  "waitin'": 'W EY1 T IH0 N',
  "fallin'": 'F AO1 L IH0 N',
  "callin'": 'K AO1 L IH0 N',
  "walkin'": 'W AO1 K IH0 N',
  "talkin'": 'T AO1 K IH0 N',
  "lookin'": 'L UH1 K IH0 N',
  "thinkin'": 'TH IH1 NG K IH0 N',
  "dreamin'": 'D R IY1 M IH0 N',
  "shinin'": 'SH AY1 N IH0 N',
  "burnin'": 'B ER1 N IH0 N',
  "turnin'": 'T ER1 N IH0 N',
  "holdin'": 'HH OW1 L D IH0 N',
  "movin'": 'M UW1 V IH0 N',
  "chillin'": 'CH IH1 L IH0 N',
  "ballin'": 'B AO1 L IH0 N',
  "rollin'": 'R OW1 L IH0 N',
  "breakin'": 'B R EY1 K IH0 N',
  "makin'": 'M EY1 K IH0 N',
  "takin'": 'T EY1 K IH0 N',
  "wakin'": 'W EY1 K IH0 N',
  "shakin'": 'SH EY1 K IH0 N',

  // Vocables & interjections common in songs
  oh: 'OW1',
  ooh: 'UW1',
  oooh: 'UW1',
  ooooh: 'UW1',
  ah: 'AA1',
  aah: 'AA1',
  aaah: 'AA1',
  uh: 'AH0',
  uhh: 'AH1',
  huh: 'HH AH1',
  whoa: 'W OW1',
  woah: 'W OW1',
  nah: 'N AA1',
  ayy: 'EY1',
  ay: 'EY1',
  yo: 'Y OW1',
  hey: 'HH EY1',
  la: 'L AA0',
  na: 'N AA0',
  da: 'D AA0',
  mm: 'M',
  mmm: 'M',
  hm: 'HH M',
  hmm: 'HH M',

  // Lyrics-dominant heteronym/prosody refinements
  to: 'T UW0',
  the: 'DH AH0',
  a: 'AH0',
  an: 'AE0 N',
  and: 'AE0 N D',
  of: 'AH0 V',
  wind: 'W IH1 N D',
  live: 'L IH1 V',
  new: 'N Y UW1',
  knew: 'N Y UW1',
  read: 'R IY1 D',
  tear: 'T IH1 R',
  tears: 'T IH1 R Z',
  lead: 'L IY1 D',
  close: 'K L OW1 S',
  used: 'Y UW1 Z D',
  just: 'JH AH0 S T',
  must: 'M AH0 S T',
  what: 'W AH1 T',
  was: 'W AH0 Z',
  are: 'AA1 R',
  were: 'W ER1',
  your: 'Y UH1 R',
  you: 'Y UW1',
  for: 'F AO1 R',
  from: 'F R AH0 M',
  with: 'W IH0 DH',
  into: 'IH1 N T UW0',
  onto: 'AO0 N T UW0',
  on: 'AO0 N',
  until: 'AH0 N T IH1 L',
  tonight: 'T UW0 N AY1 T',
  today: 'T UW0 D EY1',
  tomorrow: 'T UW0 M AA1 R OW0',
  forever: 'F AO0 R EH1 V ER0',
  together: 'T UW0 G EH1 DH ER0',
  beautiful: 'B Y UW1 T IH0 F AH0 L',
  every: 'EH1 V R IY0',
  everything: 'EH1 V R IY0 TH IH2 NG',
  everyone: 'EH1 V R IY0 W AH2 N',
  everybody: 'EH1 V R IY0 B AA2 D IY0',
  someone: 'S AH1 M W AH2 N',
  somebody: 'S AH1 M B AA2 D IY0',
  nobody: 'N OW1 B AA2 D IY0',
  nothing: 'N AH1 TH IH0 NG',
  something: 'S AH1 M TH IH0 NG',
  anything: 'EH1 N IY0 TH IH2 NG',
  okay: 'OW2 K EY1',
  ok: 'OW2 K EY1',
};

/** Direct katakana overrides for ultra-short abbreviations/numbers */
const NUMBER_WORDS: Record<string, string> = {
  '0': 'Z IH1 R OW0',
  '1': 'W AH1 N',
  '2': 'T UW1',
  '3': 'TH R IY1',
  '4': 'F AO1 R',
  '5': 'F AY1 V',
  '6': 'S IH1 K S',
  '7': 'S EH1 V AH0 N',
  '8': 'EY1 T',
  '9': 'N AY1 N',
  '10': 'T EH1 N',
  '11': 'IH0 L EH1 V AH0 N',
  '12': 'T W EH1 L V',
  '24': 'T W EH1 N T IY0 F AO1 R',
  '100': 'W AH1 N HH AH1 N D R AH0 D',
};

const VOWEL_BASES = new Set([
  'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW',
]);

const SHORT_CHECKED_VOWELS = new Set(['AE', 'AH', 'EH', 'IH', 'UH', 'AA']);
const VOICELESS_CONSONANTS = new Set(['P', 'T', 'K', 'F', 'TH', 'S', 'SH', 'CH']);
const SIBILANT_CONSONANTS = new Set(['S', 'Z', 'SH', 'ZH', 'CH', 'JH']);

interface ParsedPhone {
  base: string;
  stress: number; // 0, 1, 2, or -1 for consonants
  isVowel: boolean;
}

function parseArpabet(arpabet: string): ParsedPhone[] {
  const tokens = arpabet.trim().split(/\s+/).filter(Boolean);
  const out: ParsedPhone[] = [];
  for (const tok of tokens) {
    const last = tok.charCodeAt(tok.length - 1);
    if (last >= 48 && last <= 50) {
      const base = tok.slice(0, -1);
      out.push({ base, stress: last - 48, isVowel: VOWEL_BASES.has(base) });
    } else {
      out.push({ base: tok, stress: -1, isVowel: VOWEL_BASES.has(tok) });
    }
  }
  return out;
}

function appendPluralArpabet(basePhones: string): string {
  const parsed = parseArpabet(basePhones);
  if (parsed.length === 0) return basePhones;
  const last = parsed[parsed.length - 1].base;
  if (SIBILANT_CONSONANTS.has(last)) return `${basePhones} IH0 Z`;
  if (VOICELESS_CONSONANTS.has(last)) return `${basePhones} S`;
  return `${basePhones} Z`;
}

function appendPastArpabet(basePhones: string): string {
  const parsed = parseArpabet(basePhones);
  if (parsed.length === 0) return basePhones;
  const last = parsed[parsed.length - 1].base;
  if (last === 'T' || last === 'D') return `${basePhones} IH0 D`;
  if (VOICELESS_CONSONANTS.has(last)) return `${basePhones} T`;
  return `${basePhones} D`;
}

/**
 * Fallback ONLY for true out-of-vocabulary (OOV) words absent from CMUdict
 * (e.g., proper nouns, brand-new slang, or coined words).
 * Estimates ARPAbet phonemes from English orthography rules so Stage 2 can still
 * synthesize natural katakana instead of naive Romaji or blank output.
 */
export function estimateOovArpabet(rawWord: string): string {
  const w = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';

  const phones: string[] = [];
  const hasSilentFinalE =
    w.length >= 4 &&
    w.endsWith('e') &&
    !w.endsWith('ee') &&
    !w.endsWith('ie') &&
    !w.endsWith('ye') &&
    !w.endsWith('le') &&
    /[bcdfghjklmnpqrstvwxz]e$/.test(w);

  const effectiveLen = hasSilentFinalE ? w.length - 1 : w.length;
  let i = 0;

  while (i < effectiveLen) {
    const rest = w.slice(i, effectiveLen);
    const fullRest = w.slice(i);

    // Multi-letter suffixes / patterns
    if (fullRest === 'tion' || fullRest === 'sion') {
      phones.push('SH', 'AH0', 'N');
      break;
    }
    if (fullRest === 'cious' || fullRest === 'tious') {
      phones.push('SH', 'AH0', 'S');
      break;
    }
    if (rest.startsWith('igh')) {
      phones.push('AY1');
      i += 3;
      continue;
    }
    if (rest.startsWith('ough')) {
      phones.push('OW1');
      i += 4;
      continue;
    }
    if (rest.startsWith('augh')) {
      phones.push('AO1');
      i += 4;
      continue;
    }
    if (rest.startsWith('tch')) {
      phones.push('CH');
      i += 3;
      continue;
    }
    if (rest.startsWith('dge')) {
      phones.push('JH');
      i += 3;
      continue;
    }
    if (fullRest === 'le' && i > 0) {
      phones.push('AH0', 'L');
      break;
    }

    // Consonant digraphs
    if (rest.startsWith('sh')) {
      phones.push('SH');
      i += 2;
      continue;
    }
    if (rest.startsWith('ch')) {
      phones.push('CH');
      i += 2;
      continue;
    }
    if (rest.startsWith('th')) {
      phones.push(i === 0 && /^(the|tha|thi|tho)/.test(w) ? 'DH' : 'TH');
      i += 2;
      continue;
    }
    if (rest.startsWith('ph')) {
      phones.push('F');
      i += 2;
      continue;
    }
    if (rest.startsWith('wh')) {
      phones.push('W');
      i += 2;
      continue;
    }
    if (rest.startsWith('ck')) {
      phones.push('K');
      i += 2;
      continue;
    }
    if (rest.startsWith('ng')) {
      phones.push('NG');
      i += 2;
      continue;
    }
    if (rest.startsWith('qu')) {
      phones.push('K', 'W');
      i += 2;
      continue;
    }
    if (i === 0 && rest.startsWith('kn')) {
      phones.push('N');
      i += 2;
      continue;
    }
    if (i === 0 && rest.startsWith('wr')) {
      phones.push('R');
      i += 2;
      continue;
    }
    if (rest.startsWith('gh')) {
      if (i === 0) phones.push('G');
      i += 2;
      continue;
    }

    // Vowel digraphs & r-controlled vowels
    if (rest.startsWith('ee') || rest.startsWith('ea')) {
      phones.push('IY1');
      i += 2;
      continue;
    }
    if (rest.startsWith('oo')) {
      phones.push('UW1');
      i += 2;
      continue;
    }
    if (rest.startsWith('ai') || rest.startsWith('ay') || rest.startsWith('ei') || rest.startsWith('ey')) {
      phones.push('EY1');
      i += 2;
      continue;
    }
    if (rest.startsWith('oa') || rest.startsWith('oe')) {
      phones.push('OW1');
      i += 2;
      continue;
    }
    if (rest.startsWith('ou') || rest.startsWith('ow')) {
      phones.push(rest.startsWith('ow') && i + 2 === effectiveLen ? 'OW1' : 'AW1');
      i += 2;
      continue;
    }
    if (rest.startsWith('oi') || rest.startsWith('oy')) {
      phones.push('OY1');
      i += 2;
      continue;
    }
    if (rest.startsWith('au') || rest.startsWith('aw')) {
      phones.push('AO1');
      i += 2;
      continue;
    }
    if (rest.startsWith('ie')) {
      phones.push(i + 2 === effectiveLen ? 'AY1' : 'IY1');
      i += 2;
      continue;
    }
    if (rest.startsWith('ue') || rest.startsWith('ew')) {
      phones.push('UW1');
      i += 2;
      continue;
    }
    if (rest.startsWith('ar') && (i + 2 === effectiveLen || !/[aeiouy]/.test(w[i + 2] || ''))) {
      phones.push('AA1', 'R');
      i += 2;
      continue;
    }
    if (rest.startsWith('or') && (i + 2 === effectiveLen || !/[aeiouy]/.test(w[i + 2] || ''))) {
      phones.push('AO1', 'R');
      i += 2;
      continue;
    }
    if ((rest.startsWith('er') || rest.startsWith('ir') || rest.startsWith('ur')) && (i + 2 === effectiveLen || !/[aeiouy]/.test(w[i + 2] || ''))) {
      phones.push('ER1');
      i += 2;
      continue;
    }

    const ch = w[i];
    const next = w[i + 1] || '';

    // Collapse double consonants (e.g. tt, ll, ss, nn, pp, rr)
    if (ch === next && /[bcdfghjklmnpqrstvwxz]/.test(ch)) {
      i += 1;
      continue;
    }

    // Check if silent final 'e' lengthens this last vowel (e.g. "kale", "vibe", "zune", "zote")
    const isLongByFinalE =
      hasSilentFinalE &&
      /[aeiou]/.test(ch) &&
      i === effectiveLen - 2 &&
      /[bcdfghjklmnpqrstvwxz]/.test(w[effectiveLen - 1]);

    switch (ch) {
      case 'a':
        phones.push(isLongByFinalE ? 'EY1' : 'AE1');
        break;
      case 'e':
        phones.push(isLongByFinalE ? 'IY1' : 'EH1');
        break;
      case 'i':
        phones.push(isLongByFinalE ? 'AY1' : 'IH1');
        break;
      case 'o':
        phones.push(isLongByFinalE || i === effectiveLen - 1 ? 'OW1' : 'AA1');
        break;
      case 'u':
        phones.push(isLongByFinalE ? 'UW1' : 'AH1');
        break;
      case 'y':
        if (i === 0) phones.push('Y');
        else if (i === effectiveLen - 1) phones.push(w.length <= 3 ? 'AY1' : 'IY0');
        else phones.push('IH1');
        break;
      case 'b': phones.push('B'); break;
      case 'c': phones.push(/[eiy]/.test(next) ? 'S' : 'K'); break;
      case 'd': phones.push('D'); break;
      case 'f': phones.push('F'); break;
      case 'g': phones.push(/[ei]/.test(next) ? 'JH' : 'G'); break;
      case 'h': phones.push('HH'); break;
      case 'j': phones.push('JH'); break;
      case 'k': phones.push('K'); break;
      case 'l': phones.push('L'); break;
      case 'm': phones.push('M'); break;
      case 'n': phones.push('N'); break;
      case 'p': phones.push('P'); break;
      case 'q': phones.push('K'); break;
      case 'r': phones.push('R'); break;
      case 's': phones.push('S'); break;
      case 't': phones.push('T'); break;
      case 'v': phones.push('V'); break;
      case 'w': phones.push('W'); break;
      case 'x':
        if (i === 0) phones.push('Z');
        else phones.push('K', 'S');
        break;
      case 'z': phones.push('Z'); break;
      default:
        break;
    }
    i++;
  }

  return phones.join(' ');
}

/**
 * Stage 1: Look up a single normalized English word in:
 * 1) Curated lyrics/slang/contraction table
 * 2) Official local CMU Pronouncing Dictionary (126,046 words)
 * 3) Morphological CMU resolution (-in', 's, 'll, 've, 'd, -s, -es, -ed, -ing, repeated vowels)
 * 4) OOV grapheme-to-ARPAbet estimator (fallback ONLY when absent from CMU)
 */
export function lookupWordArpabet(rawToken: string): { arpabet: string; source: 'override' | 'cmu' | 'oov' } {
  const rawLower = rawToken.replace(/[’‘`´]/g, "'").toLowerCase().trim();
  if (/^st\.+$/.test(rawLower)) {
    return { arpabet: 'S EY1 N T', source: 'override' };
  }
  const normalized = rawLower.replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');

  if (!normalized) return { arpabet: '', source: 'oov' };

  // Strip stray outer apostrophes unless token is a known leading-apostrophe word ('cause, 'bout, etc.)
  const trimmedOuterApos = normalized.replace(/^'+|'+$/g, '');

  // 1. Curated lyrics/contraction/slang overrides
  if (LYRICS_ARPABET_OVERRIDES[normalized]) {
    return { arpabet: LYRICS_ARPABET_OVERRIDES[normalized], source: 'override' };
  }
  if (trimmedOuterApos && LYRICS_ARPABET_OVERRIDES[trimmedOuterApos]) {
    return { arpabet: LYRICS_ARPABET_OVERRIDES[trimmedOuterApos], source: 'override' };
  }
  if (NUMBER_WORDS[trimmedOuterApos]) {
    return { arpabet: NUMBER_WORDS[trimmedOuterApos], source: 'override' };
  }

  // 2. Direct CMU Pronouncing Dictionary lookup
  const dict = getCmuDictionary();
  const direct = dict.get(normalized) ?? (trimmedOuterApos ? dict.get(trimmedOuterApos) : undefined);
  if (direct) {
    return { arpabet: direct, source: 'cmu' };
  }

  // 3. Morphological resolution against CMUdict
  // 3a. Clipped gerunds like "singin'", "feelin'", "dancin'" -> look up "<stem>ing"
  if (normalized.endsWith("in'") || (normalized.endsWith('in') && normalized.length >= 5)) {
    const ingForm = normalized.endsWith("in'")
      ? `${normalized.slice(0, -1)}g`
      : `${normalized}g`;
    const ingPhones = dict.get(ingForm);
    if (ingPhones) {
      return { arpabet: ingPhones.replace(/\bNG$/, 'N'), source: 'cmu' };
    }
  }

  // 3b. Possessive / contraction clitics ('s, 'll, 've, 'd, 're)
  const cliticMatch = normalized.match(/^([a-z]+)'(s|ll|ve|d|re)$/);
  if (cliticMatch) {
    const [, stem, clitic] = cliticMatch;
    const stemPhones = LYRICS_ARPABET_OVERRIDES[stem] ?? dict.get(stem);
    if (stemPhones) {
      if (clitic === 's') return { arpabet: appendPluralArpabet(stemPhones), source: 'cmu' };
      if (clitic === 'll') return { arpabet: `${stemPhones} AH0 L`, source: 'cmu' };
      if (clitic === 've') return { arpabet: `${stemPhones} V`, source: 'cmu' };
      if (clitic === 'd') return { arpabet: `${stemPhones} D`, source: 'cmu' };
      if (clitic === 're') return { arpabet: `${stemPhones} ER0`, source: 'cmu' };
    }
  }

  // 3c. Regular plural/3rd-person -s / -es / -ies
  if (trimmedOuterApos.length >= 4) {
    if (trimmedOuterApos.endsWith('ies')) {
      const yStem = `${trimmedOuterApos.slice(0, -3)}y`;
      const p = dict.get(yStem);
      if (p) return { arpabet: appendPluralArpabet(p), source: 'cmu' };
    }
    if (trimmedOuterApos.endsWith('es')) {
      const base = trimmedOuterApos.slice(0, -2);
      const p = dict.get(base) ?? dict.get(trimmedOuterApos.slice(0, -1));
      if (p) return { arpabet: appendPluralArpabet(p), source: 'cmu' };
    }
    if (trimmedOuterApos.endsWith('s')) {
      const base = trimmedOuterApos.slice(0, -1);
      const p = dict.get(base);
      if (p) return { arpabet: appendPluralArpabet(p), source: 'cmu' };
    }
    // Regular -ed
    if (trimmedOuterApos.endsWith('ed')) {
      const base1 = trimmedOuterApos.slice(0, -2);
      const base2 = trimmedOuterApos.slice(0, -1);
      const p = dict.get(base1) ?? dict.get(base2);
      if (p) return { arpabet: appendPastArpabet(p), source: 'cmu' };
    }
    // Regular -ing
    if (trimmedOuterApos.endsWith('ing') && trimmedOuterApos.length >= 5) {
      const base1 = trimmedOuterApos.slice(0, -3);
      const base2 = `${base1}e`;
      const p = dict.get(base1) ?? dict.get(base2);
      if (p) return { arpabet: `${p} IH0 NG`, source: 'cmu' };
    }
  }

  // 3d. Stretched lyric spellings like "loooove", "yeeeeah", "nooooo", "staaaay"
  if (/(.)\1{2,}/.test(trimmedOuterApos)) {
    const collapsed1 = trimmedOuterApos.replace(/(.)\1{2,}/g, '$1');
    const collapsed2 = trimmedOuterApos.replace(/(.)\1{2,}/g, '$1$1');
    const stretchHit =
      LYRICS_ARPABET_OVERRIDES[collapsed1] ??
      LYRICS_ARPABET_OVERRIDES[collapsed2] ??
      dict.get(collapsed1) ??
      dict.get(collapsed2);
    if (stretchHit) {
      return { arpabet: stretchHit, source: 'cmu' };
    }
  }

  // 3e. Compound word split (two valid >=4-letter CMU words joined together, e.g., "starlight", "heartbreak")
  if (trimmedOuterApos.length >= 8 && /^[a-z]+$/.test(trimmedOuterApos)) {
    for (let split = 4; split <= trimmedOuterApos.length - 4; split++) {
      const left = trimmedOuterApos.slice(0, split);
      const right = trimmedOuterApos.slice(split);
      const lp = dict.get(left);
      const rp = dict.get(right);
      if (lp && rp) {
        return { arpabet: `${lp} ${rp}`, source: 'cmu' };
      }
    }
  }

  // 4. OOV Fallback ONLY (unknown proper nouns / coined words)
  return { arpabet: estimateOovArpabet(trimmedOuterApos), source: 'oov' };
}

// =========================================================================
// Stage 2: ARPAbet Phonemes -> Natural Katakana Pronunciation Guide
// =========================================================================

// Consonant + 5-vowel syllable table: [a, i, u, e, o]
const CV_TABLE: Record<string, [string, string, string, string, string]> = {
  B: ['バ', 'ビ', 'ブ', 'ベ', 'ボ'],
  CH: ['チャ', 'チ', 'チュ', 'チェ', 'チョ'],
  D: ['ダ', 'ディ', 'ドゥ', 'デ', 'ド'],
  DH: ['ザ', 'ズィ', 'ズ', 'ゼ', 'ゾ'], // Voiced TH -> natural ザ/ズィ/ズ/ゼ/ゾ
  F: ['ファ', 'フィ', 'フ', 'フェ', 'フォ'],
  G: ['ガ', 'ギ', 'グ', 'ゲ', 'ゴ'],
  HH: ['ハ', 'ヒ', 'フ', 'ヘ', 'ホ'],
  JH: ['ジャ', 'ジ', 'ジュ', 'ジェ', 'ジョ'],
  K: ['カ', 'キ', 'ク', 'ケ', 'コ'],
  L: ['ラ', 'リ', 'ル', 'レ', 'ロ'],
  M: ['マ', 'ミ', 'ム', 'メ', 'モ'],
  N: ['ナ', 'ニ', 'ヌ', 'ネ', 'ノ'],
  P: ['パ', 'ピ', 'プ', 'ペ', 'ポ'],
  R: ['ラ', 'リ', 'ル', 'レ', 'ロ'],
  S: ['サ', 'シ', 'ス', 'セ', 'ソ'],
  SH: ['シャ', 'シ', 'シュ', 'シェ', 'ショ'],
  T: ['タ', 'ティ', 'トゥ', 'テ', 'ト'],
  TH: ['サ', 'スィ', 'ス', 'セ', 'ソ'], // Voiceless TH -> natural サ/スィ/ス/セ/ソ
  V: ['ヴァ', 'ヴィ', 'ヴ', 'ヴェ', 'ヴォ'],
  W: ['ワ', 'ウィ', 'ウ', 'ウェ', 'ウォ'],
  Y: ['ヤ', 'イ', 'ユ', 'イェ', 'ヨ'],
  Z: ['ザ', 'ジ', 'ズ', 'ゼ', 'ゾ'],
  ZH: ['ジャ', 'ジ', 'ジュ', 'ジェ', 'ジョ'],
};

// Palatalized consonant + Y + vowel (for words like music, beautiful, cute, human, future)
const CY_TABLE: Record<string, [string, string, string, string, string]> = {
  B: ['ビャ', 'ビ', 'ビュ', 'ビェ', 'ビョ'],
  F: ['フャ', 'フィ', 'フュ', 'フェ', 'フョ'],
  G: ['ギャ', 'ギ', 'ギュ', 'ギェ', 'ギョ'],
  HH: ['ヒャ', 'ヒ', 'ヒュ', 'ヒェ', 'ヒョ'],
  K: ['キャ', 'キ', 'キュ', 'キェ', 'キョ'],
  M: ['ミャ', 'ミ', 'ミュ', 'ミェ', 'ミョ'],
  N: ['ニャ', 'ニ', 'ニュ', 'ニェ', 'ニョ'],
  P: ['ピャ', 'ピ', 'ピュ', 'ピェ', 'ピョ'],
  R: ['リャ', 'リ', 'リュ', 'リェ', 'リョ'],
  L: ['リャ', 'リ', 'リュ', 'リェ', 'リョ'],
  V: ['ヴャ', 'ヴィ', 'ヴュ', 'ヴェ', 'ヴョ'],
};

const CODA_CONSONANT: Record<string, string> = {
  B: 'ブ',
  CH: 'チ',
  D: 'ド',
  DH: 'ズ',
  F: 'フ',
  G: 'グ',
  HH: 'ハ',
  JH: 'ジ',
  K: 'ク',
  L: 'ル', // Dark L -> ル (distinct from rhotic R!)
  M: 'ム',
  N: 'ン',
  NG: 'ング',
  P: 'プ',
  R: 'ー', // Post-vocalic R -> elongation (never ル!)
  S: 'ス',
  SH: 'シュ',
  T: 'ト',
  TH: 'ス',
  V: 'ヴ',
  W: 'ウ',
  Y: 'イ',
  Z: 'ズ',
  ZH: 'ジュ',
};

const STANDALONE_VOWEL = ['ア', 'イ', 'ウ', 'エ', 'オ'] as const;

type VowelSlot = 0 | 1 | 2 | 3 | 4; // a=0, i=1, u=2, e=3, o=4

function emitCv(consonant: string | null, slot: VowelSlot, palatal = false): string {
  if (!consonant) return STANDALONE_VOWEL[slot];
  if (palatal && CY_TABLE[consonant]) {
    return CY_TABLE[consonant][slot];
  }
  const row = CV_TABLE[consonant];
  return row ? row[slot] : STANDALONE_VOWEL[slot];
}

function shouldGeminateBefore(
  phones: ParsedPhone[],
  prevIdx: number,
  consIdx: number
): boolean {
  if (prevIdx < 0 || prevIdx >= consIdx) return false;
  const prev = phones[prevIdx];
  if (!prev.isVowel || prev.stress !== 1 || !SHORT_CHECKED_VOWELS.has(prev.base)) {
    return false;
  }
  const cons = phones[consIdx].base;
  const next = consIdx + 1 < phones.length ? phones[consIdx + 1] : null;
  const atEndOrStopTail =
    next === null ||
    (!next.isVowel && (next.base === 'S' || next.base === 'Z'));

  if (cons === 'P' || cons === 'T' || cons === 'K' || cons === 'CH') {
    if (atEndOrStopTail) return true;
    // Also geminate before syllabic / unstressed vowel in classic words like "happy", "gotta", "better", "little"
    if (next && next.isVowel && next.stress === 0 && (cons === 'P' || cons === 'T' || cons === 'K')) {
      // Avoid geminating long multi-syllable prefixes like "city" -> シティー or "wicked" -> ウィキッド
      // Only geminate on T/P/K before final IY0/AH0 when word is short (<= 5 phones) and consonant is P/T/K
      if (cons === 'P' && next.base === 'IY') return true; // happy -> ハッピー
      if (cons === 'T' && next.base === 'AH' && consIdx + 2 === phones.length) return true; // gotta -> ガッタ
    }
  }
  if ((cons === 'D' || cons === 'G' || cons === 'SH') && next === null) {
    // good -> グッド, bad -> バッド, head -> ヘッド, would -> ウッド, dog -> ドッグ, wish -> ウィッシュ
    return true;
  }
  return false;
}

/**
 * Stage 2: Convert an ARPAbet phoneme sequence (e.g. `"W ER1 L D"`) into
 * natural, authentic-sounding Japanese Katakana (`"ワールド"`).
 */
export function arpabetToKatakana(arpabet: string): string {
  const phones = parseArpabet(arpabet);
  if (phones.length === 0) return '';

  const out: string[] = [];
  let i = 0;

  while (i < phones.length) {
    const cur = phones[i];
    const next = i + 1 < phones.length ? phones[i + 1] : null;
    const next2 = i + 2 < phones.length ? phones[i + 2] : null;

    // ---------------------------------------------------------------
    // Case A: Consonant(s) followed by Vowel (or Consonant + Y + Vowel)
    // ---------------------------------------------------------------
    if (!cur.isVowel) {
      // Special coda/medial nasal assimilations BEFORE checking CV:
      // NG before vowel -> ン + G + vowel (e.g. singing -> シンギング, singer -> シンガー)
      if (cur.base === 'NG' && next && next.isVowel) {
        out.push('ン');
        // Synthesize G + next vowel directly by replacing cur with G in local handling
        const { rendered, consumed } = renderVowelWithOnset('G', false, phones, i + 1);
        out.push(rendered);
        i += 1 + consumed;
        continue;
      }

      // C + Y + Vowel (palatalized onset: music, beautiful, cute, new, human, future)
      if (
        next &&
        next.base === 'Y' &&
        next2 &&
        next2.isVowel &&
        CY_TABLE[cur.base]
      ) {
        const { rendered, consumed } = renderVowelWithOnset(cur.base, true, phones, i + 2);
        out.push(rendered);
        i += 2 + consumed;
        continue;
      }

      // Single Consonant + Vowel
      if (next && next.isVowel) {
        // Check gemination before this consonant if preceded by a short stressed vowel (e.g. happy -> ハッピー, gotta -> ガッタ)
        if (shouldGeminateBefore(phones, i - 1, i)) {
          out.push('ッ');
        }

        // Syllabic -le at word end: C + AH0 + L (people -> ピープル, castle -> キャスル, little -> リトル, angel -> エンジェル)
        // Exclude nasals N/M (final -> ファイナル, eternal -> イターナル, animal -> アニマル, colonel -> カーナル)
        if (
          next.base === 'AH' &&
          next.stress === 0 &&
          next2 &&
          next2.base === 'L' &&
          i + 3 === phones.length &&
          cur.base !== 'R' &&
          cur.base !== 'L' &&
          cur.base !== 'W' &&
          cur.base !== 'Y' &&
          cur.base !== 'N' &&
          cur.base !== 'M'
        ) {
          if (cur.base === 'SH') {
            out.push(emitCv(cur.base, 0), 'ル'); // special -> スペシャル, social -> ソーシャル
          } else if (cur.base === 'JH' || cur.base === 'CH') {
            out.push(emitCv(cur.base, 3), 'ル'); // angel -> エインジェル
          } else {
            out.push(CODA_CONSONANT[cur.base] || '', 'ル'); // people -> ピープル, little -> リトル, castle -> キャスル
          }
          i += 3;
          continue;
        }

        // Syllabic -en/-on at word end: C + AH0 + N (listen -> リスン, heaven -> ヘヴン, open -> オープン, reason -> リーズン, broken -> ブロークン)
        if (
          next.base === 'AH' &&
          next.stress === 0 &&
          next2 &&
          next2.base === 'N' &&
          i + 3 === phones.length &&
          (cur.base === 'S' ||
            cur.base === 'Z' ||
            cur.base === 'V' ||
            cur.base === 'P' ||
            cur.base === 'K' ||
            cur.base === 'T')
        ) {
          out.push(CODA_CONSONANT[cur.base] || '', 'ン');
          i += 3;
          continue;
        }

        // Syllabic -en + T at word end (isn't -> イズント, didn't -> ディドゥント, haven't -> ハヴント)
        if (
          next.base === 'AH' &&
          next.stress === 0 &&
          next2 &&
          next2.base === 'N' &&
          i + 3 < phones.length &&
          phones[i + 3].base === 'T' &&
          i + 4 === phones.length &&
          (cur.base === 'Z' || cur.base === 'D' || cur.base === 'V' || cur.base === 'S')
        ) {
          const baseSyl = cur.base === 'D' ? 'ドゥ' : CODA_CONSONANT[cur.base] || '';
          out.push(baseSyl, 'ント');
          i += 4;
          continue;
        }

        const { rendered, consumed } = renderVowelWithOnset(cur.base, false, phones, i + 1);
        out.push(rendered);
        i += 1 + consumed;
        continue;
      }

      // ---------------------------------------------------------------
      // Case B: Coda / Cluster Consonant (not immediately before a vowel)
      // ---------------------------------------------------------------

      // T + S coda fusion -> ツ (streets -> ストリーツ, it's -> イッツ, nights -> ナイツ)
      if (cur.base === 'T' && next && next.base === 'S') {
        if (shouldGeminateBefore(phones, i - 1, i)) {
          out.push('ッ');
        }
        out.push('ツ');
        i += 2;
        continue;
      }

      // D + Z coda fusion -> ズ (words -> ワーズ, worlds -> ワールズ, hands -> ハンズ)
      if (cur.base === 'D' && next && next.base === 'Z') {
        out.push('ズ');
        i += 2;
        continue;
      }

      // M before B or P -> ン (remember -> リメンバー, simple -> シンプル, jump -> ジャンプ)
      if (cur.base === 'M' && next && (next.base === 'B' || next.base === 'P')) {
        out.push('ン');
        i += 1;
        continue;
      }

      // NG before K or G -> ン (think -> スィンク, finger -> フィンガー, stronger -> ストロンガー)
      if (cur.base === 'NG' && next && (next.base === 'K' || next.base === 'G')) {
        out.push('ン');
        i += 1;
        continue;
      }

      // Coda R right after a vowel is handled inside renderVowelWithOnset,
      // but if a stray R remains, emit elongation rather than ル
      if (cur.base === 'R') {
        if (out.length > 0 && !out[out.length - 1].endsWith('ー')) {
          out.push('ー');
        }
        i += 1;
        continue;
      }

      // Gemination before final/coda stop after a short stressed vowel
      if (shouldGeminateBefore(phones, i - 1, i)) {
        out.push('ッ');
      }

      out.push(CODA_CONSONANT[cur.base] || '');
      i += 1;
      continue;
    }

    // ---------------------------------------------------------------
    // Case C: Bare Vowel (no preceding onset consonant)
    // ---------------------------------------------------------------
    const { rendered, consumed } = renderVowelWithOnset(null, false, phones, i);
    out.push(rendered);
    i += consumed;
  }

  return cleanupKatakana(out.join(''));
}

/**
 * Render a vowel phoneme (and optional post-vocalic rhotic `R` coda) combined
 * with an optional onset consonant.
 */
function renderVowelWithOnset(
  onset: string | null,
  palatal: boolean,
  phones: ParsedPhone[],
  vIdx: number
): { rendered: string; consumed: number } {
  const v = phones[vIdx];
  const next = vIdx + 1 < phones.length ? phones[vIdx + 1] : null;
  const next2 = vIdx + 2 < phones.length ? phones[vIdx + 2] : null;

  // Post-vocalic R is rhotic ONLY when NOT followed by another vowel!
  // (e.g. "fear" F IH1 R -> rhotic フィアー; "mirror" M IH1 R ER0 -> R is onset of ER0 -> ミラー)
  const followedByCodaR = Boolean(next && next.base === 'R' && (!next2 || !next2.isVowel));

  switch (v.base) {
    case 'AA': {
      if (followedByCodaR) {
        // car -> カー, heart -> ハート, star -> スター, dark -> ダーク
        return { rendered: `${emitCv(onset, 0, palatal)}ー`, consumed: 2 };
      }
      // Open vowel AA: W + AA -> ワ (wanna -> ワナ, watch -> ワッチ), otherwise ア (or アー at word end: ah -> アー)
      const base = emitCv(onset, 0, palatal);
      const isLongOpen = v.stress === 1 && !next;
      return { rendered: isLongOpen ? `${base}ー` : base, consumed: 1 };
    }

    case 'AE': {
      // Palatalize K/G + AE naturally (cat -> キャット, can't -> キャント, castle -> キャスル, gap -> ギャップ)
      const usePalatal = palatal || onset === 'K' || onset === 'G';
      return { rendered: emitCv(onset, 0, usePalatal), consumed: 1 };
    }

    case 'AH': {
      // Unstressed/stressed central vowel: love -> ラヴ, up -> アップ, the -> ザ, about -> アバウト
      return { rendered: emitCv(onset, 0, palatal), consumed: 1 };
    }

    case 'AO': {
      if (followedByCodaR) {
        // for -> フォー, more -> モー, morning -> モーニング, sword -> ソード
        return { rendered: `${emitCv(onset, 4, palatal)}ー`, consumed: 2 };
      }
      const base = emitCv(onset, 4, palatal);
      // Short オ before NG / R+non-IY vowel / S+T / F / G (song -> ソング, long -> ロング, foreign -> フォレン, lost -> ロスト, off -> オフ)
      // Keep long オー before R+IY (story -> ストーリー, glory -> グローリー)
      const shortBeforeR = next?.base === 'R' && next2?.base !== 'IY';
      const keepShort =
        v.stress === 0 ||
        (next &&
          (next.base === 'NG' ||
            shortBeforeR ||
            next.base === 'F' ||
            next.base === 'G' ||
            (next.base === 'S' && next2 && next2.base === 'T')));
      return { rendered: keepShort ? base : `${base}ー`, consumed: 1 };
    }

    case 'AW': {
      const base = emitCv(onset, 0, palatal);
      if (followedByCodaR) {
        return { rendered: `${base}ウアー`, consumed: 2 };
      }
      return { rendered: `${base}ウ`, consumed: 1 };
    }

    case 'AY': {
      const base = emitCv(onset, 0, palatal);
      if (followedByCodaR) {
        // choirs -> クワイアーズ, fire -> ファイアー
        return { rendered: `${base}イアー`, consumed: 2 };
      }
      return { rendered: `${base}イ`, consumed: 1 };
    }

    case 'EH': {
      if (followedByCodaR) {
        // there -> ゼアー, where -> ウェアー, care -> ケアー, air -> エアー
        return { rendered: `${emitCv(onset, 3, palatal)}アー`, consumed: 2 };
      }
      // Special: yeah -> イェー (stressed EH at word end after Y)
      if (onset === 'Y' && v.stress === 1 && !next) {
        return { rendered: 'イェー', consumed: 1 };
      }
      return { rendered: emitCv(onset, 3, palatal), consumed: 1 };
    }

    case 'ER': {
      // If ER is directly followed by a vowel (e.g. around, worry, hurry, history, memory, courage),
      // keep R as onset of the next vowel with central ア-row (except JH+ER0 like Jerusalem -> ジェ, N+ER0+EY -> ネ)
      if (next && next.isVowel) {
        const nextRender = renderVowelWithOnset('R', false, phones, vIdx + 1);
        const useE =
          (onset === 'JH' && v.stress === 0) ||
          (onset === 'N' && v.stress === 0 && next.base === 'EY');
        return {
          rendered: `${emitCv(onset, useE ? 3 : 0, palatal)}${nextRender.rendered}`,
          consumed: 1 + nextRender.consumed,
        };
      }
      // Natural rhotic ER: world -> ワールド, word -> ワード, bird -> バード, never -> ネヴァー, thunder -> サンダー
      return { rendered: `${emitCv(onset, 0, palatal)}ー`, consumed: 1 };
    }

    case 'EY': {
      // gave -> ゲイヴ, day -> デイ, rain -> レイン, explain -> イクスプレイン, ain't -> エイント
      return { rendered: `${emitCv(onset, 3, palatal)}イ`, consumed: 1 };
    }

    case 'IH': {
      if (followedByCodaR) {
        // fear -> フィアー, hear -> ヒアー, here -> ヒアー, clear -> クリアー, tear -> ティアー
        return { rendered: `${emitCv(onset, 1, palatal)}アー`, consumed: 2 };
      }
      return { rendered: emitCv(onset, 1, palatal), consumed: 1 };
    }

    case 'IY': {
      const base = emitCv(onset, 1, palatal);
      if (followedByCodaR) {
        // hear -> ヒアー, here -> ヒアー, near -> ニアー, dear -> ディアー, clear -> クリアー
        return { rendered: `${base}アー`, consumed: 2 };
      }
      // Keep short イ immediately before another vowel (create -> クリエイト, reality -> リアリティー)
      if (next && next.isVowel) {
        return { rendered: base, consumed: 1 };
      }
      // Stressed IY -> イー (sleep -> スリープ, feel -> フィール, seas -> シーズ, streets -> ストリーツ)
      // Final or pre-Z/D unstressed IY0 -> イー (happy -> ハッピー, baby -> ベイビー, enemy's -> エネミーズ)
      const isFinalish =
        !next ||
        (vIdx + 2 === phones.length && (next.base === 'Z' || next.base === 'D' || next.base === 'S'));
      const lengthen = v.stress >= 1 || isFinalish;
      return { rendered: lengthen ? `${base}ー` : base, consumed: 1 };
    }

    case 'OW': {
      const base = emitCv(onset, 4, palatal);
      if (followedByCodaR) {
        return { rendered: `${base}ー`, consumed: 2 };
      }
      // Unstressed OW0 mid-word stays short (don't -> ドント, won't -> ウォント)
      if (v.stress === 0 && next && !next.isVowel) {
        return { rendered: base, consumed: 1 };
      }
      // Word-initial OW before N (own -> オウン) or OW before vowel (going -> ゴウイング) -> オウ
      if ((!onset && next && next.base === 'N') || (next && next.isVowel)) {
        return { rendered: `${base}ウ`, consumed: 1 };
      }
      // Natural long オー (alone -> アローン, roll -> ロール, home -> ホーム, go -> ゴー, yellow -> イエロー, shadow -> シャドー)
      return { rendered: `${base}ー`, consumed: 1 };
    }

    case 'OY': {
      // boy -> ボーイ, voice -> ヴォイス, noise -> ノイズ
      return { rendered: `${emitCv(onset, 4, palatal)}イ`, consumed: 1 };
    }

    case 'UH': {
      if (followedByCodaR) {
        // you're -> ユアー, sure -> シュアー, pure -> ピュアー
        return { rendered: `${emitCv(onset, 2, palatal)}アー`, consumed: 2 };
      }
      // would -> ウッド, could -> クッド, good -> グッド, look -> ルック, full -> フル
      return { rendered: emitCv(onset, 2, palatal), consumed: 1 };
    }

    case 'UW': {
      const base = emitCv(onset, 2, palatal);
      if (followedByCodaR) {
        return { rendered: `${base}アー`, consumed: 2 };
      }
      if (next && next.isVowel) {
        return { rendered: base, consumed: 1 };
      }
      // Stressed UW -> ウー (through -> スルー, rule -> ルール, you -> ユー, blue -> ブルー, used -> ユーズド)
      // Unstressed UW0 -> ウ (to -> トゥ, into -> イントゥ)
      return { rendered: v.stress >= 1 ? `${base}ー` : base, consumed: 1 };
    }

    default:
      return { rendered: '', consumed: 1 };
  }
}

function cleanupKatakana(raw: string): string {
  return raw
    // Collapse redundant double elongation marks
    .replace(/ーー+/g, 'ー')
    // Clean up awkward "ウウ" -> "ウー" and "イイ" -> "イー"
    .replace(/ウウ/g, 'ウー')
    .replace(/イイ/g, 'イー')
    // Avoid double small tsu
    .replace(/ッッ+/g, 'ッ')
    // Avoid small tsu at start or before elongation/ン
    .replace(/^ッ+/, '')
    .replace(/ッ([ンー])/g, '$1');
}

/**
 * Context passed to token-level conversion so abbreviations, articles, and
 * homographs resolve naturally without leaving offline memory bounds.
 */
export interface TokenContext {
  prevRaw?: string;
  nextRaw?: string;
  lineTokensLower?: Set<string>;
}

const FIXED_TITLE_ABBR: Record<string, string> = {
  'mr.': 'ミスター',
  mr: 'ミスター',
  'mrs.': 'ミセス',
  mrs: 'ミセス',
  'ms.': 'ミズ',
  ms: 'ミズ',
  'dr.': 'ドクター',
  dr: 'ドクター',
  'mt.': 'マウント',
  mt: 'マウント',
};

/**
 * Direct Katakana overrides (slang, interjections, and high-frequency words where
 * US CMUdict vowel shifts sound unnatural in Japanese). Checked before CMUdict.
 */
const DIRECT_KATAKANA_OVERRIDES: Record<string, string> = {
  // Colloquialisms & slang
  gonna: 'ゴナ',
  wanna: 'ワナ',
  gotta: 'ガタ',
  kinda: 'カインダ',
  sorta: 'ソータ',
  "ain't": 'エイント',
  "'cause": 'コズ',
  cuz: 'コズ',
  cos: 'コズ',
  coz: 'コズ',
  ya: 'ヤ',
  "'em": 'エム',
  "y'all": 'ヨール',

  // Interjections & lyric vocables
  oh: 'オー',
  ooh: 'ウー',
  oooh: 'ウー',
  ooooh: 'ウー',
  yeah: 'イェー',
  yea: 'イェー',
  whoa: 'ウォー',
  woah: 'ウォー',
  uh: 'アー',
  uhh: 'アー',
  ah: 'アー',
  aah: 'アー',
  aaah: 'アー',
  hey: 'ヘイ',

  // Natural Japanese override dictionary for frequent US-CMU drift words
  honest: 'オネスト',
  puppet: 'パペット',
  water: 'ウォーター',
  little: 'リトル',
  better: 'ベター',
  bottle: 'ボトル',
  body: 'ボディ',
  god: 'ゴッド',
  not: 'ノット',
  hot: 'ホット',
  stop: 'ストップ',
  heart: 'ハート',
  got: 'ゴット',
  lot: 'ロット',
  shot: 'ショット',
  rock: 'ロック',
  clock: 'クロック',
  top: 'トップ',
  drop: 'ドロップ',
  box: 'ボックス',
  dog: 'ドッグ',
  job: 'ジョブ',
  song: 'ソング',
  long: 'ロング',
  strong: 'ストロング',
  wrong: 'ロング',
  lost: 'ロスト',
  cost: 'コスト',
  soft: 'ソフト',
  off: 'オフ',
  coffee: 'コーヒー',
  sorry: 'ソーリー',
  tomorrow: 'トゥモロー',
  follow: 'フォロー',
  hollow: 'ホロー',
  middle: 'ミドル',
  battle: 'バトル',
  matter: 'マター',
  butter: 'バター',
  letter: 'レター',
  never: 'ネヴァー',
  ever: 'エヴァー',
  forever: 'フォーエヴァー',
  together: 'トゥゲザー',
  pretty: 'プリティ',
  city: 'シティ',
  party: 'パーティ',
  dirty: 'ダーティ',
  beauty: 'ビューティ',
  beautiful: 'ビューティフル',
  people: 'ピープル',
  world: 'ワールド',
  word: 'ワード',
  girl: 'ガール',
  love: 'ラヴ',
  baby: 'ベイビー',
  tonight: 'トゥナイト',
  today: 'トゥデイ',
  nothing: 'ナッシング',
  something: 'サムシング',
  everything: 'エヴリシング',
  somebody: 'サムバディ',
  everybody: 'エヴリバディ',
  nobody: 'ノーバディ',
  anyone: 'エニワン',
  everyone: 'エヴリワン',
  someone: 'サムワン',
  mirror: 'ミラー',
  story: 'ストーリー',
  glory: 'グローリー',
  promise: 'プロミス',
  moment: 'モーメント',
  pocket: 'ポケット',
  rocket: 'ロケット',
  doctor: 'ドクター',
  daughter: 'ドーター',
  mother: 'マザー',
  father: 'ファーザー',
  brother: 'ブラザー',
  sister: 'シスター',
  monster: 'モンスター',
  thunder: 'サンダー',
  wonder: 'ワンダー',
  summer: 'サマー',
  winter: 'ウィンター',
  flower: 'フラワー',
  power: 'パワー',
  tower: 'タワー',
  shower: 'シャワー',
  hour: 'アワー',
  heaven: 'ヘヴン',
  angel: 'エンジェル',
  devil: 'デヴィル',
  music: 'ミュージック',
  magic: 'マジック',
  broken: 'ブロークン',
  open: 'オープン',
  ocean: 'オーシャン',
  mountain: 'マウンテン',
  fountain: 'ファウンテン',
  curtain: 'カーテン',
  window: 'ウィンドウ',
  shadow: 'シャドー',
  yellow: 'イエロー',
  pillow: 'ピロー',
  rainbow: 'レインボー',
  radio: 'ラジオ',
  video: 'ヴィデオ',
};

const LIVE_VERB_PRECEDERS = new Set([
  'i', 'you', 'we', 'they', 'to', 'will', 'would', 'can', 'could', 'should', 'must',
  'may', 'might', "don't", "didn't", "won't", "can't", "let's", 'wanna', 'gonna',
  'gotta', 'just', 'still', 'never', 'ever', 'always', "we'll", "i'll", "you'll",
  "they'll", "we'd", "i'd",
]);

const TEAR_CRY_CONTEXT_WORDS = new Set([
  'eye', 'eyes', 'cry', 'crying', 'cried', 'cries', 'shed', 'shedding',
  'wipe', 'wiping', 'wiped', 'fall', 'falling', 'fell', 'cheek', 'cheeks',
  'rain', 'pain', 'dry', 'weeping', 'weep', 'teardrop', 'teardrops',
]);

function normalizeSimpleToken(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
}

function startsWithVowelPhoneme(rawNext?: string): boolean {
  const norm = normalizeSimpleToken(rawNext);
  if (!norm) return false;
  const { arpabet } = lookupWordArpabet(norm);
  if (arpabet) {
    const first = arpabet.trim().split(/\s+/)[0]?.replace(/[0-2]$/, '') ?? '';
    return VOWEL_BASES.has(first);
  }
  return /^[aeiou]/i.test(norm);
}

/**
 * Resolve Priority 1 context/abbreviation rules, Priority 2 direct override/slang/interjection
 * tables, Priority 3 CMUdict, and Priority 4 morphological (-in', 's) & hyphen/OOV fallbacks.
 */
export function convertEnglishWordToKatakana(
  rawWord: string,
  ctx?: TokenContext
): string {
  const rawApos = rawWord.replace(/[’‘`´]/g, "'").trim();
  const rawLower = rawApos.toLowerCase();

  // Rule 1: Abbreviations & context (highest priority)
  const strippedAbbr = rawLower.replace(/^[^a-z]+|[^a-z.]+$/g, '');
  if (/^st\.+$/.test(strippedAbbr)) {
    const nextTrim = (ctx?.nextRaw ?? '').trim();
    const prevTrim = (ctx?.prevRaw ?? '').trim();
    // Uppercase name/word immediately after St. -> セイント (e.g. St. Peter)
    if (/^[A-Z]/.test(nextTrim)) {
      return 'セイント';
    }
    // Preceded by street number or capitalized street name without following person name -> ストリート
    if (/^\d+(?:st|nd|rd|th)?$/i.test(prevTrim) || /^[A-Z][a-z]+$/.test(prevTrim)) {
      return 'ストリート';
    }
    return 'セイント';
  }

  if (FIXED_TITLE_ABBR[strippedAbbr]) {
    return FIXED_TITLE_ABBR[strippedAbbr];
  }

  const cleaned = rawApos.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');
  if (!cleaned) return '';

  // Rule 6a: Hyphenated or slash-joined compounds -> split and join with space (e.g. late-night -> レイト ナイト)
  if (/[-/]/.test(cleaned)) {
    const parts = cleaned
      .split(/[-/]+/)
      .map((part) => convertEnglishWordToKatakana(part, ctx))
      .filter(Boolean);
    return parts.join(' ');
  }

  // Handle colloquial "'n'" compounds (e.g. "rock'n'roll", "hide'n'seek")
  const andCompound = cleaned.match(/^([A-Za-z]+)'n'([A-Za-z]+)$/i);
  if (andCompound) {
    const left = convertEnglishWordToKatakana(andCompound[1]);
    const right = convertEnglishWordToKatakana(andCompound[2]);
    if (left && right) {
      return `${left}ン${right}`;
    }
  }

  const lower = cleaned.toLowerCase();
  const trimmedOuterApos = lower.replace(/^'+|'+$/g, '');

  // Rule 3: Articles (context-aware "the", fixed "a")
  if (trimmedOuterApos === 'a') {
    return 'ア';
  }
  if (trimmedOuterApos === 'the') {
    return startsWithVowelPhoneme(ctx?.nextRaw) ? 'ジ' : 'ザ';
  }

  // Rule 5: Context-aware homographs (live, wind, tear)
  if (trimmedOuterApos === 'live') {
    const prevNorm = normalizeSimpleToken(ctx?.prevRaw);
    return LIVE_VERB_PRECEDERS.has(prevNorm) ? 'リヴ' : 'ライヴ';
  }
  if (trimmedOuterApos === 'wind') {
    const nextNorm = normalizeSimpleToken(ctx?.nextRaw);
    return nextNorm === 'up' ? 'ワインド' : 'ウィンド';
  }
  if (trimmedOuterApos === 'tear') {
    const lineSet = ctx?.lineTokensLower;
    if (lineSet) {
      for (const kw of TEAR_CRY_CONTEXT_WORDS) {
        if (lineSet.has(kw)) return 'ティア';
      }
    }
    return 'テア';
  }

  // Rule 2 & 3 & 4: Direct Override / Slang / Interjection table (before main CMU dict)
  if (DIRECT_KATAKANA_OVERRIDES[lower]) {
    return DIRECT_KATAKANA_OVERRIDES[lower];
  }
  if (trimmedOuterApos && DIRECT_KATAKANA_OVERRIDES[trimmedOuterApos]) {
    return DIRECT_KATAKANA_OVERRIDES[trimmedOuterApos];
  }

  // Rule 2b: Clipped gerunds ending in "in'" -> complete with "ing", convert, drop trailing "グ"
  if (lower.endsWith("in'") && lower.length >= 4) {
    const ingForm = `${lower.slice(0, -1)}g`;
    const ingKana = convertEnglishWordToKatakana(ingForm);
    if (ingKana.endsWith('グ')) {
      return ingKana.slice(0, -1);
    }
    return ingKana;
  }

  // Rule 6b: Unregistered "'s" possessive fallback -> convert base stem + ス/ズ by final phoneme
  const possMatch = lower.match(/^([a-z]+)'s$/);
  if (possMatch && !LYRICS_ARPABET_OVERRIDES[lower] && !getCmuDictionary().get(lower)) {
    const stem = possMatch[1];
    const stemKana = convertEnglishWordToKatakana(stem);
    if (stemKana) {
      const { arpabet } = lookupWordArpabet(stem);
      const parsed = arpabet ? parseArpabet(arpabet) : [];
      const lastPhone = parsed.length > 0 ? parsed[parsed.length - 1].base : '';
      const suffix = VOICELESS_CONSONANTS.has(lastPhone) ? 'ス' : 'ズ';
      return `${stemKana}${suffix}`;
    }
  }

  // Rule 3 (Main dictionary) & Rule 4 (Morphological / OOV fallback)
  const { arpabet } = lookupWordArpabet(cleaned);
  if (!arpabet) return '';
  return arpabetToKatakana(arpabet);
}

const HAS_JP_OR_CJK_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF\uAC00-\uD7AF]/;
const HAS_LATIN_REGEX = /[A-Za-z]/;

/**
 * Returns true if a lyric line is an English (Latin-script) line eligible for
 * offline katakana pronunciation guide, and false for Japanese/CJK/Hangul lines.
 */
export function shouldShowKatakanaForLine(text: string): boolean {
  if (!text) return false;
  if (HAS_JP_OR_CJK_REGEX.test(text)) return false;
  return HAS_LATIN_REGEX.test(text);
}

/**
 * Tokenize an English lyric line while preserving trailing periods on known
 * title/street abbreviations (`St.`, `Mr.`, `Mrs.`, `Ms.`, `Dr.`, `Mt.`).
 */
function tokenizeLinePreservingAbbr(lineText: string): string[] {
  const sanitized = lineText
    .replace(/[’‘`´]/g, "'")
    // Protect trailing periods on known abbreviations before punctuation cleanup
    .replace(/\b(St|Mr|Mrs|Ms|Dr|Mt)\./gi, '$1__DOT__')
    .replace(/[.,!?;:"“”()\[\]{}…—–~♪♫★☆♡♥\\|<>+=*^$#@]/g, ' ')
    .replace(/__DOT__/g, '.')
    .replace(/\s+/g, ' ')
    .trim();

  if (!sanitized) return [];
  return sanitized.split(' ').filter(Boolean);
}

function buildLineTokenSet(tokens: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of tokens) {
    const norm = normalizeSimpleToken(t);
    if (norm) set.add(norm);
  }
  return set;
}

/**
 * Convert a full English lyric line into space-separated natural Katakana furigana.
 * Returns undefined for Japanese/CJK lines or empty/symbol-only lines.
 */
export function convertEnglishLineToKatakana(lineText: string): string | undefined {
  if (!shouldShowKatakanaForLine(lineText)) return undefined;

  const tokens = tokenizeLinePreservingAbbr(lineText);
  if (tokens.length === 0) return undefined;

  const lineTokensLower = buildLineTokenSet(tokens);
  const katakanaTokens: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const kana = convertEnglishWordToKatakana(tokens[i], {
      prevRaw: i > 0 ? tokens[i - 1] : undefined,
      nextRaw: i + 1 < tokens.length ? tokens[i + 1] : undefined,
      lineTokensLower,
    });
    if (kana) {
      katakanaTokens.push(kana);
    }
  }

  if (katakanaTokens.length === 0) return undefined;
  return katakanaTokens.join(' ');
}

// Song-level LRU caches (max 40 tracks) so lyrics rendering & 120Hz scrolling NEVER recompute furigana
const songFuriganaCache = new Map<string, Array<string | undefined>>();
const songWordGroupFuriganaCache = new Map<
  string,
  Array<Array<string | undefined> | undefined>
>();
const MAX_CACHED_SONGS = 40;

/**
 * Group contiguous syllables (without trailing spaces) so a single English word
 * like `somebody` (`some` + `bo` + `dy`) NEVER wraps mid-word across lines and
 * aligns 1-to-1 with its per-word katakana pronunciation guide!
 */
export function groupWordsIntoUnbreakableTokens(words: LyricsWord[]): LyricsWord[][] {
  const groups: LyricsWord[][] = [];
  let current: LyricsWord[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    current.push(w);
    const hasSpace = Boolean(w.trailingSpace) || i === words.length - 1;
    // Also allow breaking after Japanese/CJK characters if a chunk gets very long
    const isCjkBreak = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]$/.test(w.text);
    if (hasSpace || isCjkBreak) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * Precompute and cache katakana furigana ONCE per loaded lyrics payload.
 * Guarantees 0ms computation per 90Hz/120Hz animation frame!
 */
export function getCachedFuriganaForLyrics(
  cacheKey: string | undefined,
  lines: LyricsLine[]
): Array<string | undefined> {
  if (lines.length === 0) return [];

  const key = cacheKey
    ? `${cacheKey}::${lines.length}`
    : `anon::${lines.length}::${lines[0]?.text ?? ''}`;

  const hit = songFuriganaCache.get(key);
  if (hit && hit.length === lines.length) {
    return hit;
  }

  const computed = lines.map((line) => convertEnglishLineToKatakana(line.text));

  if (songFuriganaCache.size >= MAX_CACHED_SONGS) {
    const oldestKey = songFuriganaCache.keys().next().value;
    if (oldestKey !== undefined) {
      songFuriganaCache.delete(oldestKey);
    }
  }
  songFuriganaCache.set(key, computed);
  return computed;
}

/**
 * Precompute and cache per-word-group katakana furigana matching `groupWordsIntoUnbreakableTokens`
 * ONCE per loaded lyrics payload. Guarantees 0ms computation per 90Hz/120Hz animation frame!
 */
export function getCachedWordGroupFuriganaForLyrics(
  cacheKey: string | undefined,
  lines: LyricsLine[]
): Array<Array<string | undefined> | undefined> {
  if (lines.length === 0) return [];

  const key = cacheKey
    ? `wg::${cacheKey}::${lines.length}`
    : `wg::anon::${lines.length}::${lines[0]?.text ?? ''}`;

  const hit = songWordGroupFuriganaCache.get(key);
  if (hit && hit.length === lines.length) {
    return hit;
  }

  const computed = lines.map((line) => {
    if (!shouldShowKatakanaForLine(line.text)) return undefined;
    if (!line.words || line.words.length === 0) return undefined;
    const groups = groupWordsIntoUnbreakableTokens(line.words);
    const rawTokens = groups.map((group) =>
      group
        .map((w) => w.text)
        .join('')
        .replace(/[’‘`´]/g, "'")
        .replace(/\b(St|Mr|Mrs|Ms|Dr|Mt)\./gi, '$1__DOT__')
        .replace(/[.,!?;:"“”()\[\]{}…—–~♪♫★☆♡♥\\|<>+=*^$#@]/g, ' ')
        .replace(/__DOT__/g, '.')
        .replace(/\s+/g, ' ')
        .trim()
    );
    const lineTokensLower = buildLineTokenSet(
      rawTokens.flatMap((t) => (t ? t.split(' ') : []))
    );
    return rawTokens.map((combined, gIdx) => {
      if (!combined) return undefined;
      const parts = combined.split(' ').filter(Boolean);
      const rendered = parts
        .map((part, pIdx) =>
          convertEnglishWordToKatakana(part, {
            prevRaw: pIdx > 0 ? parts[pIdx - 1] : gIdx > 0 ? rawTokens[gIdx - 1] : undefined,
            nextRaw:
              pIdx + 1 < parts.length
                ? parts[pIdx + 1]
                : gIdx + 1 < rawTokens.length
                  ? rawTokens[gIdx + 1]
                  : undefined,
            lineTokensLower,
          })
        )
        .filter(Boolean);
      return rendered.length > 0 ? rendered.join(' ') : undefined;
    });
  });

  if (songWordGroupFuriganaCache.size >= MAX_CACHED_SONGS) {
    const oldestKey = songWordGroupFuriganaCache.keys().next().value;
    if (oldestKey !== undefined) {
      songWordGroupFuriganaCache.delete(oldestKey);
    }
  }
  songWordGroupFuriganaCache.set(key, computed);
  return computed;
}

export function clearFuriganaMemoryCache(): void {
  songFuriganaCache.clear();
  songWordGroupFuriganaCache.clear();
}

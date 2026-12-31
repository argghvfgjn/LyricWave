import type { LyricsCandidate, LyricsLine, LyricsSource, LyricsWord, SyncType } from './types';

/**
 * Parse timestamps in multiple formats:
 * - HH:MM:SS.mmm (e.g., "00:01:30.500")
 * - M:SS.mmm / MM:SS.xx (e.g., "1:16.656", "00:17.12")
 * - SS.mmm / "12.345s" / "12345ms"
 */
export function parseTimeToMs(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  }
  if (!raw || typeof raw !== 'string') return 0;

  const trimmed = raw.trim();
  if (!trimmed) return 0;

  if (trimmed.endsWith('ms')) {
    const val = parseFloat(trimmed.slice(0, -2));
    return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  }
  if (trimmed.endsWith('s')) {
    const val = parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(val) ? Math.max(0, Math.round(val * 1000)) : 0;
  }

  const parts = trimmed.split(':');
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return Math.max(0, Math.round((h * 3600 + m * 60 + s) * 1000));
  }
  if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return Math.max(0, Math.round((m * 60 + s) * 1000));
  }
  const s = parseFloat(trimmed);
  return Number.isFinite(s) ? Math.max(0, Math.round(s * 1000)) : 0;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = parseInt(code, 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    });
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrString)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: Array<XmlNode | string>;
}

/**
 * Lightweight whitespace-preserving XML parser tailored for synced TTML lyrics.
 * Crucially preserves raw whitespace text nodes between <span> elements so word boundaries
 * are NEVER collapsed or lost.
 */
function parseXmlFragment(xml: string): XmlNode[] {
  const roots: XmlNode[] = [];
  const stack: XmlNode[] = [];
  const tokenRegex = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([\w:-]+)\s*>|<([\w:-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(xml)) !== null) {
    const [, closeTag, openTag, rawAttrs, selfClose, textNode] = match;

    if (textNode !== undefined) {
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(decodeXmlEntities(textNode));
      }
      continue;
    }

    if (closeTag) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (openTag) {
      const node: XmlNode = {
        tag: openTag,
        attrs: parseAttributes(rawAttrs || ''),
        children: [],
      };
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node);
      } else {
        roots.push(node);
      }
      if (!selfClose) {
        stack.push(node);
      }
    }
  }

  return roots;
}

function collectNodes(nodes: Array<XmlNode | string>, tagName: string, out: XmlNode[] = []): XmlNode[] {
  for (const child of nodes) {
    if (typeof child === 'string') continue;
    if (child.tag === tagName || child.tag.endsWith(`:${tagName}`)) {
      out.push(child);
    }
    collectNodes(child.children, tagName, out);
  }
  return out;
}

function nodePlainText(node: XmlNode): string {
  let acc = '';
  for (const child of node.children) {
    if (typeof child === 'string') {
      acc += child;
    } else {
      acc += nodePlainText(child);
    }
  }
  return acc;
}

function extractTtmlMetadataMaps(roots: XmlNode[]): {
  translations: Map<string, string>;
  transliterations: Map<string, string>;
} {
  const translations = new Map<string, string>();
  const transliterations = new Map<string, string>();

  const textNodes = collectNodes(roots, 'text');
  for (const t of textNodes) {
    const forKey = t.attrs['for'];
    if (!forKey) continue;
    const text = nodePlainText(t).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    // Detect parent context by presence of <span begin=...> or attribute hints
    const hasSpans = t.children.some((c) => typeof c !== 'string' && c.tag === 'span');
    if (hasSpans && !transliterations.has(forKey)) {
      transliterations.set(forKey, text);
    } else if (!translations.has(forKey)) {
      translations.set(forKey, text);
    }
  }

  return { translations, transliterations };
}

/**
 * Parse synced TTML XML (Better Lyrics / lrc.red) into structured lines + word timings.
 */
export function parseTTML(
  ttml: string,
  source: LyricsSource,
  providerDetail: string,
  meta?: {
    matchedTitle?: string;
    matchedArtist?: string;
    matchedAlbum?: string;
    reportedDurationSec?: number;
    isrc?: string;
    attributionUrl?: string;
  }
): LyricsCandidate | null {
  if (!ttml || !ttml.includes('<')) return null;

  const roots = parseXmlFragment(ttml);
  const bodyNodes = collectNodes(roots, 'body');
  let reportedDurationSec = meta?.reportedDurationSec;
  if (reportedDurationSec === undefined && bodyNodes[0]?.attrs['dur']) {
    const durMs = parseTimeToMs(bodyNodes[0].attrs['dur']);
    if (durMs > 0) reportedDurationSec = durMs / 1000;
  }

  // Extract songwriter/composer credits from TTML metadata
  const songwriterNodes = collectNodes(roots, 'songwriter');
  const songWriters: string[] = [];
  for (const sn of songwriterNodes) {
    const name = nodePlainText(sn).trim();
    if (name && !songWriters.includes(name)) songWriters.push(name);
  }

  const { translations, transliterations } = extractTtmlMetadataMaps(roots);
  const pNodes = collectNodes(roots, 'p');
  const lines: LyricsLine[] = [];
  let hasWordTimings = false;
  let lineIndex = 0;

  for (const p of pNodes) {
    const agent = p.attrs['ttm:agent'] || p.attrs['agent'];
    const lineKey =
      p.attrs['key'] ||
      Object.entries(p.attrs).find(([attrName]) => attrName.endsWith(':key'))?.[1];
    const pStartMs = p.attrs['begin'] ? parseTimeToMs(p.attrs['begin']) : -1;
    const pEndMs = p.attrs['end'] ? parseTimeToMs(p.attrs['end']) : -1;

    const leadWords: LyricsWord[] = [];
    const bgWords: LyricsWord[] = [];
    let leadRawText = '';
    let bgRawText = '';
    let inlineTranslation: string | undefined;
    let inlineTransliteration: string | undefined;

    const visitChildren = (children: Array<XmlNode | string>, inBg: boolean) => {
      for (let idx = 0; idx < children.length; idx++) {
        const child = children[idx];
        if (typeof child === 'string') {
          const isWhitespaceOnly = /^\s+$/.test(child);
          if (isWhitespaceOnly) {
            const targetWords = inBg ? bgWords : leadWords;
            if (targetWords.length > 0) {
              targetWords[targetWords.length - 1].trailingSpace = true;
            }
            if (inBg) {
              if (bgRawText && !bgRawText.endsWith(' ')) bgRawText += ' ';
            } else {
              if (leadRawText && !leadRawText.endsWith(' ')) leadRawText += ' ';
            }
          } else {
            const cleaned = child.replace(/\r?\n/g, ' ');
            if (inBg) bgRawText += cleaned;
            else leadRawText += cleaned;
          }
          continue;
        }

        if (child.tag === 'span') {
          const role = child.attrs['ttm:role'] || child.attrs['role'] || '';
          if (role === 'x-translation') {
            inlineTranslation = nodePlainText(child).trim();
            continue;
          }
          if (role === 'x-roman' || role === 'x-transliteration') {
            inlineTransliteration = nodePlainText(child).trim();
            continue;
          }
          if (role === 'x-bg') {
            visitChildren(child.children, true);
            continue;
          }

          const hasNestedSpans = child.children.some(
            (gc) => typeof gc !== 'string' && gc.tag === 'span'
          );
          if (hasNestedSpans) {
            visitChildren(child.children, inBg);
            continue;
          }

          const rawWordText = nodePlainText(child).replace(/\r?\n/g, ' ');
          const hasLeadingSpace = /^\s/.test(rawWordText);
          const hasTrailingSpace = /\s$/.test(rawWordText);
          const trimmedText = rawWordText.trim();
          const beginAttr = child.attrs['begin'];
          const endAttr = child.attrs['end'];

          if (hasLeadingSpace) {
            const targetWords = inBg ? bgWords : leadWords;
            if (targetWords.length > 0) {
              targetWords[targetWords.length - 1].trailingSpace = true;
            }
          }

          if (trimmedText) {
            if (beginAttr !== undefined) {
              const startMs = parseTimeToMs(beginAttr);
              const endMs = endAttr ? parseTimeToMs(endAttr) : startMs + 300;
              const word: LyricsWord = {
                text: trimmedText,
                startMs,
                endMs: Math.max(startMs, endMs),
                trailingSpace: hasTrailingSpace,
              };
              if (inBg) {
                bgWords.push(word);
                bgRawText += rawWordText;
              } else {
                leadWords.push(word);
                leadRawText += rawWordText;
              }
              hasWordTimings = true;
            } else {
              if (inBg) bgRawText += rawWordText;
              else leadRawText += rawWordText;
            }
          } else if (hasTrailingSpace) {
            const targetWords = inBg ? bgWords : leadWords;
            if (targetWords.length > 0) {
              targetWords[targetWords.length - 1].trailingSpace = true;
            }
          }
        }
      }
    };

    visitChildren(p.children, false);

    const buildLineText = (words: LyricsWord[], fallbackRaw: string): string => {
      if (words.length > 0) {
        return words
          .map((w, i) => w.text + (w.trailingSpace && i < words.length - 1 ? ' ' : ''))
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
      }
      return fallbackRaw.replace(/\s+/g, ' ').trim();
    };

    const leadText = buildLineText(leadWords, leadRawText);
    if (leadText) {
      const startMs =
        pStartMs >= 0 ? pStartMs : leadWords.length > 0 ? leadWords[0].startMs : 0;
      const endMs =
        pEndMs >= 0
          ? pEndMs
          : leadWords.length > 0
            ? leadWords[leadWords.length - 1].endMs
            : startMs + 3000;

      lines.push({
        id: `ttml-${lineIndex++}`,
        text: leadText,
        startMs,
        endMs: Math.max(startMs, endMs),
        words: leadWords.length > 0 ? leadWords : undefined,
        agent,
        isBackground: false,
        translation: inlineTranslation || (lineKey ? translations.get(lineKey) : undefined),
        transliteration:
          inlineTransliteration || (lineKey ? transliterations.get(lineKey) : undefined),
      });
    }

    const bgText = buildLineText(bgWords, bgRawText).replace(/^\((.*)\)$/, '$1').trim();
    if (bgText) {
      const startMs =
        bgWords.length > 0 ? bgWords[0].startMs : pStartMs >= 0 ? pStartMs : 0;
      const endMs =
        bgWords.length > 0
          ? bgWords[bgWords.length - 1].endMs
          : pEndMs >= 0
            ? pEndMs
            : startMs + 2000;
      lines.push({
        id: `ttml-bg-${lineIndex++}`,
        text: bgText,
        startMs,
        endMs: Math.max(startMs, endMs),
        words: bgWords.length > 0 ? bgWords : undefined,
        agent,
        isBackground: true,
      });
    }
  }

  if (lines.length === 0) return null;

  // Sort by start time while preserving original order for equal timestamps
  lines.sort((a, b) => a.startMs - b.startMs);

  // Fill missing end times sensibly
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].endMs <= lines[i].startMs) {
      const next = lines[i + 1];
      lines[i].endMs = next ? Math.max(lines[i].startMs + 500, next.startMs) : lines[i].startMs + 4000;
    }
  }

  const syncType: SyncType = hasWordTimings ? 'word' : 'line';

  return {
    source,
    providerDetail,
    syncType,
    lines,
    reportedDurationSec,
    matchedTitle: meta?.matchedTitle,
    matchedArtist: meta?.matchedArtist,
    matchedAlbum: meta?.matchedAlbum,
    matchedSongWriters: songWriters.length > 0 ? songWriters : undefined,
    isrc: meta?.isrc,
    attributionUrl: meta?.attributionUrl,
    rawFormat: 'ttml',
  };
}

/**
 * Parse LyricsPlus V2 JSON payload (from https://lyricsplus.binimum.org/v2/lyrics/get)
 */
export function parseLyricsPlusV2(
  payload: any,
  meta?: {
    matchedTitle?: string;
    matchedArtist?: string;
    matchedAlbum?: string;
    reportedDurationSec?: number;
  }
): LyricsCandidate | null {
  if (!payload || !Array.isArray(payload.lyrics) || payload.lyrics.length === 0) {
    return null;
  }

  const rawType = String(payload.type || '').toLowerCase();
  const lines: LyricsLine[] = [];
  let hasWordSync = false;

  for (let i = 0; i < payload.lyrics.length; i++) {
    const item = payload.lyrics[i];
    if (!item) continue;

    const startMs = Math.max(0, Math.round(Number(item.time) || 0));
    const durationMs = Math.max(0, Math.round(Number(item.duration) || 0));
    const endMs = durationMs > 0 ? startMs + durationMs : startMs + 3000;

    const rawSyllables: any[] = Array.isArray(item.syllabus)
      ? item.syllabus
      : Array.isArray(item.words)
        ? item.words
        : [];

    const words: LyricsWord[] = [];
    for (const syl of rawSyllables) {
      if (!syl || typeof syl.text !== 'string') continue;
      const rawText = syl.text;
      const trailingSpace = /\s$/.test(rawText);
      const trimmed = rawText.trim();
      if (!trimmed) {
        if (trailingSpace && words.length > 0) {
          words[words.length - 1].trailingSpace = true;
        }
        continue;
      }
      const wStart = Math.max(0, Math.round(Number(syl.time) || startMs));
      const wDur = Math.max(0, Math.round(Number(syl.duration) || 0));
      words.push({
        text: trimmed,
        startMs: wStart,
        endMs: Math.max(wStart, wStart + (wDur || 250)),
        trailingSpace,
      });
    }

    if (words.length >= 2) {
      hasWordSync = true;
    }

    const text =
      typeof item.text === 'string' && item.text.trim()
        ? item.text.trim()
        : words
            .map((w, idx) => w.text + (w.trailingSpace && idx < words.length - 1 ? ' ' : ''))
            .join('')
            .trim();

    if (!text) continue;

    const transliteration =
      typeof item.transliteration === 'string'
        ? item.transliteration.trim()
        : typeof item.transliteration?.text === 'string'
          ? item.transliteration.text.trim()
          : undefined;

    const translation =
      typeof item.translation === 'string'
        ? item.translation.trim()
        : typeof item.translation?.text === 'string'
          ? item.translation.text.trim()
          : undefined;

    lines.push({
      id: `lp-${i}`,
      text,
      startMs,
      endMs,
      words: words.length > 0 ? words : undefined,
      agent: item.element?.singer || item.element?.agent,
      isBackground: Boolean(item.isBackground || item.element?.isBackground),
      transliteration: transliteration || undefined,
      translation: translation || undefined,
    });
  }

  if (lines.length === 0) return null;

  let reportedDurationSec = meta?.reportedDurationSec;
  if (reportedDurationSec === undefined && payload.metadata?.totalDuration) {
    const durMs = parseTimeToMs(payload.metadata.totalDuration);
    if (durMs > 0) reportedDurationSec = durMs / 1000;
  }

  const selectedMeta =
    payload.processingTime?.selectedSongMetadata || payload.metadata || {};

  const syncType: SyncType =
    hasWordSync || rawType === 'word' || rawType === 'syllable'
      ? hasWordSync
        ? 'word'
        : 'line'
      : rawType === 'plain' || rawType === 'unsynced'
        ? 'plain'
        : 'line';

  const songWriters = Array.isArray(payload.metadata?.songWriters)
    ? payload.metadata.songWriters.filter((s: any) => typeof s === 'string' && s.trim())
    : undefined;

  return {
    source: 'lyrics_plus',
    providerDetail: `LyricsPlus (${payload.metadata?.source || selectedMeta.source || 'V2'})`,
    syncType,
    lines,
    reportedDurationSec,
    matchedTitle: selectedMeta.title || meta?.matchedTitle,
    matchedArtist: selectedMeta.artist || meta?.matchedArtist,
    matchedAlbum: selectedMeta.album || meta?.matchedAlbum,
    matchedSongWriters: songWriters && songWriters.length > 0 ? songWriters : undefined,
    rawFormat: 'lyricsplus_v2',
  };
}

/**
 * Parse Standard LRC and Enhanced LRC (with <mm:ss.xx> inline word tags).
 */
export function parseLRC(
  lrcText: string,
  source: LyricsSource,
  providerDetail: string,
  meta?: {
    matchedTitle?: string;
    matchedArtist?: string;
    matchedAlbum?: string;
    reportedDurationSec?: number;
    attributionUrl?: string;
  }
): LyricsCandidate | null {
  if (!lrcText || typeof lrcText !== 'string') return null;

  const rawLines = lrcText.split(/\r?\n/);
  let offsetMs = 0;
  const parsedLines: LyricsLine[] = [];
  let hasWordSync = false;
  let seq = 0;

  const lineTagRegex = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g;
  const wordTagRegex = /<(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)>/g;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Check [offset:±ms]
    const offsetMatch = trimmed.match(/^\[offset:([+-]?\d+)\]$/i);
    if (offsetMatch) {
      offsetMs = parseInt(offsetMatch[1], 10) || 0;
      continue;
    }

    // Skip metadata tags like [ar:...], [ti:...], [al:...], [by:...]
    if (/^\[[a-zA-Z]{2,}:[^\]]*\]$/.test(trimmed)) {
      continue;
    }

    const timestamps: number[] = [];
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    lineTagRegex.lastIndex = 0;
    while ((m = lineTagRegex.exec(trimmed)) !== null) {
      const normalizedTs = m[1].replace(/:(\d{1,3})$/, '.$1');
      timestamps.push(Math.max(0, parseTimeToMs(normalizedTs) - offsetMs));
      lastIndex = m.index + m[0].length;
    }

    if (timestamps.length === 0) continue;

    const content = trimmed.slice(lastIndex).trim();
    if (!content) continue;

    // Check for Enhanced LRC inline word timestamps: <00:12.34> word <00:12.80> next
    wordTagRegex.lastIndex = 0;
    const inlineMatches: Array<{ startMs: number; index: number; endIndex: number }> = [];
    let wm: RegExpExecArray | null;
    while ((wm = wordTagRegex.exec(content)) !== null) {
      const normalizedTs = wm[1].replace(/:(\d{1,3})$/, '.$1');
      inlineMatches.push({
        startMs: Math.max(0, parseTimeToMs(normalizedTs) - offsetMs),
        index: wm.index,
        endIndex: wm.index + wm[0].length,
      });
    }

    for (const lineStartMs of timestamps) {
      if (inlineMatches.length >= 2) {
        const words: LyricsWord[] = [];
        for (let i = 0; i < inlineMatches.length; i++) {
          const cur = inlineMatches[i];
          const next = inlineMatches[i + 1];
          const rawChunk = content.slice(cur.endIndex, next ? next.index : content.length);
          const trailingSpace = /\s$/.test(rawChunk);
          const wordText = rawChunk.trim();
          if (!wordText) continue;
          const wStart = cur.startMs;
          const wEnd = next ? Math.max(wStart, next.startMs) : wStart + 400;
          words.push({
            text: wordText,
            startMs: wStart,
            endMs: wEnd,
            trailingSpace,
          });
        }
        if (words.length >= 2) {
          hasWordSync = true;
          const fullText = words
            .map((w, idx) => w.text + (w.trailingSpace && idx < words.length - 1 ? ' ' : ''))
            .join('')
            .trim();
          parsedLines.push({
            id: `lrc-${seq++}`,
            text: fullText,
            startMs: lineStartMs,
            endMs: words[words.length - 1].endMs,
            words,
          });
          continue;
        }
      }

      const cleanText = content.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim();
      if (!cleanText) continue;

      parsedLines.push({
        id: `lrc-${seq++}`,
        text: cleanText,
        startMs: lineStartMs,
        endMs: lineStartMs + 3000,
      });
    }
  }

  if (parsedLines.length === 0) return null;

  parsedLines.sort((a, b) => a.startMs - b.startMs);
  for (let i = 0; i < parsedLines.length; i++) {
    const next = parsedLines[i + 1];
    if (next && next.startMs > parsedLines[i].startMs) {
      if (!parsedLines[i].words) {
        parsedLines[i].endMs = next.startMs;
      } else {
        parsedLines[i].endMs = Math.max(parsedLines[i].endMs, parsedLines[i].startMs + 400);
      }
    }
  }

  return {
    source,
    providerDetail,
    syncType: hasWordSync ? 'word' : 'line',
    lines: parsedLines,
    reportedDurationSec: meta?.reportedDurationSec,
    matchedTitle: meta?.matchedTitle,
    matchedArtist: meta?.matchedArtist,
    matchedAlbum: meta?.matchedAlbum,
    attributionUrl: meta?.attributionUrl,
    rawFormat: hasWordSync ? 'elrc' : 'lrc',
  };
}

/**
 * Parse LRCLIB plain (unsynced) lyrics into LyricsCandidate.
 */
export function parsePlainLyrics(
  plainText: string,
  source: LyricsSource,
  providerDetail: string,
  meta?: {
    matchedTitle?: string;
    matchedArtist?: string;
    matchedAlbum?: string;
    reportedDurationSec?: number;
  }
): LyricsCandidate | null {
  if (!plainText || typeof plainText !== 'string') return null;

  const lines: LyricsLine[] = plainText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((text, idx) => ({
      id: `plain-${idx}`,
      text,
      startMs: 0,
      endMs: 0,
    }));

  if (lines.length === 0) return null;

  return {
    source,
    providerDetail,
    syncType: 'plain',
    lines,
    reportedDurationSec: meta?.reportedDurationSec,
    matchedTitle: meta?.matchedTitle,
    matchedArtist: meta?.matchedArtist,
    matchedAlbum: meta?.matchedAlbum,
    rawFormat: 'plain',
  };
}

/**
 * Parse QQ QRC word-timed lyrics (e.g., [5767,324]Wanderlust(5767,109) ...)
 */
export function parseQRC(
  qrcText: string,
  source: LyricsSource,
  providerDetail: string,
  meta?: {
    matchedTitle?: string;
    matchedArtist?: string;
    matchedAlbum?: string;
    reportedDurationSec?: number;
  }
): LyricsCandidate | null {
  if (!qrcText || typeof qrcText !== 'string') return null;

  // Unwrap XML LyricContent attribute if embedded in QrcInfos XML
  const contentMatch = qrcText.match(/LyricContent="([^"]+)"/);
  const body = contentMatch ? decodeXmlEntities(contentMatch[1]) : qrcText;

  const rawLines = body.split(/\r?\n/);
  const lines: LyricsLine[] = [];
  let hasWordSync = false;
  let seq = 0;

  for (const rawLine of rawLines) {
    const lineMatch = rawLine.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!lineMatch) continue;

    const lineStartMs = parseInt(lineMatch[1], 10);
    const lineDurMs = parseInt(lineMatch[2], 10);
    const rest = lineMatch[3];

    const wordRegex = /([^\(\)]+?)\((\d+),(\d+)\)/g;
    const words: LyricsWord[] = [];
    let wm: RegExpExecArray | null;
    while ((wm = wordRegex.exec(rest)) !== null) {
      const rawChunk = wm[1];
      const trailingSpace = /\s$/.test(rawChunk);
      const text = rawChunk.trim();
      if (!text) continue;
      const wStart = parseInt(wm[2], 10);
      const wDur = parseInt(wm[3], 10);
      words.push({
        text,
        startMs: wStart,
        endMs: wStart + Math.max(0, wDur),
        trailingSpace,
      });
    }

    if (words.length >= 2) hasWordSync = true;
    const fullText =
      words.length > 0
        ? words
            .map((w, i) => w.text + (w.trailingSpace && i < words.length - 1 ? ' ' : ''))
            .join('')
            .trim()
        : rest.replace(/\(\d+,\d+\)/g, '').trim();

    if (!fullText) continue;

    lines.push({
      id: `qrc-${seq++}`,
      text: fullText,
      startMs: lineStartMs,
      endMs: lineStartMs + Math.max(lineDurMs, 500),
      words: words.length > 0 ? words : undefined,
    });
  }

  if (lines.length === 0) return null;

  return {
    source,
    providerDetail,
    syncType: hasWordSync ? 'word' : 'line',
    lines,
    reportedDurationSec: meta?.reportedDurationSec,
    matchedTitle: meta?.matchedTitle,
    matchedArtist: meta?.matchedArtist,
    matchedAlbum: meta?.matchedAlbum,
    rawFormat: 'qrc',
  };
}

/**
 * Downgrade rescue: strip word-level timestamps from an ineligible word-sync candidate
 * so it can be re-evaluated as a clean line-sync candidate.
 */
export function downgradeWordSyncToLineSync(candidate: LyricsCandidate): LyricsCandidate {
  return {
    ...candidate,
    syncType: 'line',
    downgradedFromWordSync: true,
    lines: candidate.lines.map((line) => ({
      ...line,
      words: undefined,
    })),
  };
}

const CREDIT_PREFIX_REGEX =
  /^(?:作[詞曲]|編曲|補作曲|訳詞|歌|唄|詞|曲|演奏|制作|製作|収録|監修|mixed\s*by|mastered\s*by|produced\s*by|producer|arranged\s*by|written\s*by|composed\s*by|lyrics\s*by|music\s*by|performed\s*by|vocals?\s*by|feat\.?\s*by|credits?|staff|all\s*rights\s*reserved|title|artist|album)\s*[:：\-]?\s*/i;

const COPYRIGHT_LINE_REGEX = /(?:©|℗|all\s+rights\s+reserved|copyright\s+\d{4})/i;

/**
 * Detect songwriter / composer / staff credit lines commonly embedded at the
 * start (or end) of LRC/QQ/Kugou/TTML files, e.g.:
 * - "Alessandro Hueber/Andrea di Gregorio/Cristiano Cesario/..."
 * - "作詞：〇〇 / 作曲：〇〇"
 * - "Written by John Doe, Jane Doe"
 */
export function isCreditMetadataLine(rawText: string): boolean {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (!text) return false;

  if (COPYRIGHT_LINE_REGEX.test(text)) return true;

  // Explicit credit header prefix (when line isn't just a normal lyric like "Title of the book")
  if (
    /^(?:作[詞曲]|編曲|補作曲|訳詞|歌|唄|詞|曲|演奏|制作|製作|収録|監修)\s*[:：]/.test(text) ||
    /^(?:written|composed|lyrics|music|arranged|produced|mixed|mastered|performed|vocals?)\s+by\b/i.test(
      text
    ) ||
    /^(?:producer|credits?|title|artist|album)\s*[:：]/i.test(text)
  ) {
    return true;
  }

  // Slash-separated roster of 3+ names (e.g. "Alessandro Hueber/Andrea di Gregorio/Cristiano Cesario/...")
  const slashParts = text.split('/').map((s) => s.trim()).filter(Boolean);
  if (slashParts.length >= 3) {
    const nameLikeCount = slashParts.filter(
      (part) =>
        part.length >= 2 &&
        part.length <= 40 &&
        /^[A-Za-z\u00C0-\u024F\u3040-\u30FF\u4E00-\u9FFF\s.'-]+$/.test(part)
    ).length;
    if (nameLikeCount >= 3 && nameLikeCount / slashParts.length >= 0.75) {
      return true;
    }
  }

  // Guard: ignore unused reference lint
  void CREDIT_PREFIX_REGEX;
  return false;
}

/**
 * Automatically strip leading (first 5) and trailing (last 3) credit/metadata lines
 * while keeping real lyric lines untouched.
 */
export function stripCreditLines(lines: LyricsLine[]): LyricsLine[] {
  if (lines.length <= 5) return lines;

  let start = 0;
  const maxLeadingCheck = Math.min(5, lines.length - 4);
  while (start < maxLeadingCheck && isCreditMetadataLine(lines[start].text)) {
    start++;
  }

  let end = lines.length;
  const minEnd = Math.max(start + 4, lines.length - 3);
  while (end > minEnd && isCreditMetadataLine(lines[end - 1].text)) {
    end--;
  }

  if (start === 0 && end === lines.length) return lines;
  return lines.slice(start, end);
}

import type { AppLanguage } from '../i18n/strings';

export type AudioCodecKind = 'flac' | 'alac' | 'wav' | 'aiff' | 'aac' | 'mp3' | 'opus' | 'ogg' | 'unknown';

export interface AudioQualityInfo {
  codec: AudioCodecKind;
  isLossless: boolean;
  sampleRateHz?: number;
  bitDepth?: number;
}

function readAscii(bytes: Uint8Array, offset: number, len: number): string {
  if (offset < 0 || offset + len > bytes.length) return '';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function readU16BE(b: Uint8Array, o: number): number {
  if (o < 0 || o + 2 > b.length) return 0;
  return ((b[o] << 8) | b[o + 1]) >>> 0;
}

function readU16LE(b: Uint8Array, o: number): number {
  if (o < 0 || o + 2 > b.length) return 0;
  return (b[o] | (b[o + 1] << 8)) >>> 0;
}

function readU32BE(b: Uint8Array, o: number): number {
  if (o < 0 || o + 4 > b.length) return 0;
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function readU32LE(b: Uint8Array, o: number): number {
  if (o < 0 || o + 4 > b.length) return 0;
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

/** Decode 80-bit IEEE 754 extended float (used by AIFF COMM chunk sample rate). */
function readExtended80BE(b: Uint8Array, o: number): number {
  if (o < 0 || o + 10 > b.length) return 0;
  const exp = (((b[o] & 0x7f) << 8) | b[o + 1]) - 16383;
  const hiMant = readU32BE(b, o + 2);
  const loMant = readU32BE(b, o + 6);
  if (exp < -31 || exp > 31 || hiMant === 0) return 0;
  const val = hiMant * Math.pow(2, exp - 31) + loMant * Math.pow(2, exp - 63);
  return Math.round(val);
}

function inferFromExtension(hint: string): AudioQualityInfo | null {
  const lower = hint.toLowerCase().split(/[?#]/)[0];
  if (lower.endsWith('.flac')) return { codec: 'flac', isLossless: true };
  if (lower.endsWith('.alac')) return { codec: 'alac', isLossless: true };
  if (lower.endsWith('.wav') || lower.endsWith('.wave')) return { codec: 'wav', isLossless: true };
  if (lower.endsWith('.aiff') || lower.endsWith('.aif')) return { codec: 'aiff', isLossless: true };
  if (lower.endsWith('.m4a') || lower.endsWith('.aac') || lower.endsWith('.mp4')) {
    return { codec: 'aac', isLossless: false };
  }
  if (lower.endsWith('.mp3')) return { codec: 'mp3', isLossless: false };
  if (lower.endsWith('.opus')) return { codec: 'opus', isLossless: false };
  if (lower.endsWith('.ogg') || lower.endsWith('.oga')) return { codec: 'ogg', isLossless: false };
  return null;
}

function parseFlacInfo(bytes: Uint8Array): AudioQualityInfo | null {
  if (bytes.length < 42 || readAscii(bytes, 0, 4) !== 'fLaC') return null;
  const blockType = bytes[4] & 0x7f;
  const blockLen = ((bytes[5] << 16) | (bytes[6] << 8) | bytes[7]) >>> 0;
  if (blockType !== 0 || blockLen < 34 || 8 + 18 > bytes.length) {
    return { codec: 'flac', isLossless: true };
  }
  const s = 8;
  const b10 = bytes[s + 10];
  const b11 = bytes[s + 11];
  const b12 = bytes[s + 12];
  const b13 = bytes[s + 13];
  const sampleRateHz = ((b10 << 12) | (b11 << 4) | ((b12 & 0xf0) >>> 4)) >>> 0;
  const bitDepth = (((b12 & 0x01) << 4) | ((b13 & 0xf0) >>> 4)) + 1;
  return {
    codec: 'flac',
    isLossless: true,
    ...(sampleRateHz > 0 ? { sampleRateHz } : {}),
    ...(bitDepth > 0 && bitDepth <= 64 ? { bitDepth } : {}),
  };
}

function parseWavInfo(bytes: Uint8Array): AudioQualityInfo | null {
  if (bytes.length < 44 || readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    return null;
  }
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const id = readAscii(bytes, pos, 4);
    const size = readU32LE(bytes, pos + 4);
    pos += 8;
    if (id === 'fmt ' && pos + 16 <= bytes.length) {
      const audioFormat = readU16LE(bytes, pos);
      const sampleRateHz = readU32LE(bytes, pos + 4);
      const bitDepth = readU16LE(bytes, pos + 14);
      const isLossless = audioFormat === 1 || audioFormat === 3 || audioFormat === 0xfffe;
      return {
        codec: 'wav',
        isLossless,
        ...(sampleRateHz > 0 ? { sampleRateHz } : {}),
        ...(bitDepth > 0 && bitDepth <= 64 ? { bitDepth } : {}),
      };
    }
    if (size === 0 || pos + size > bytes.length) break;
    pos += size + (size & 1);
  }
  return { codec: 'wav', isLossless: true };
}

function parseAiffInfo(bytes: Uint8Array): AudioQualityInfo | null {
  if (bytes.length < 32 || readAscii(bytes, 0, 4) !== 'FORM') return null;
  const formType = readAscii(bytes, 8, 4);
  if (formType !== 'AIFF' && formType !== 'AIFC') return null;
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const id = readAscii(bytes, pos, 4);
    const size = readU32BE(bytes, pos + 4);
    pos += 8;
    if (id === 'COMM' && pos + 18 <= bytes.length) {
      const bitDepth = readU16BE(bytes, pos + 6);
      const sampleRateHz = readExtended80BE(bytes, pos + 8);
      return {
        codec: 'aiff',
        isLossless: true,
        ...(sampleRateHz > 0 ? { sampleRateHz } : {}),
        ...(bitDepth > 0 && bitDepth <= 64 ? { bitDepth } : {}),
      };
    }
    if (size === 0 || pos + size > bytes.length) break;
    pos += size + (size & 1);
  }
  return { codec: 'aiff', isLossless: true };
}

function parseMp4OrM4aInfo(bytes: Uint8Array): AudioQualityInfo | null {
  if (bytes.length < 12 || readAscii(bytes, 4, 4) !== 'ftyp') return null;
  const len = bytes.length;
  for (let i = 0; i + 40 <= len; i++) {
    if (
      bytes[i] === 0x73 &&
      bytes[i + 1] === 0x74 &&
      bytes[i + 2] === 0x73 &&
      bytes[i + 3] === 0x64
    ) {
      const entryFmtOff = i + 16;
      if (entryFmtOff + 28 <= len) {
        const fmt = readAscii(bytes, entryFmtOff, 4);
        if (fmt === 'alac') {
          let bitDepth = readU16BE(bytes, entryFmtOff + 16);
          let sampleRateHz = readU32BE(bytes, entryFmtOff + 24) >>> 16;
          for (let j = entryFmtOff + 28; j + 32 <= Math.min(len, entryFmtOff + 128); j++) {
            if (
              bytes[j] === 0x61 &&
              bytes[j + 1] === 0x6c &&
              bytes[j + 2] === 0x61 &&
              bytes[j + 3] === 0x63
            ) {
              const cookieStart = j + 4;
              if (cookieStart + 28 <= len) {
                const cBit = bytes[cookieStart + 9];
                const cSr = readU32BE(bytes, cookieStart + 24);
                if (cBit === 16 || cBit === 24 || cBit === 32) bitDepth = cBit;
                if (cSr >= 8000 && cSr <= 768000) sampleRateHz = cSr;
              }
              break;
            }
          }
          return {
            codec: 'alac',
            isLossless: true,
            ...(sampleRateHz > 0 ? { sampleRateHz } : {}),
            ...(bitDepth > 0 && bitDepth <= 64 ? { bitDepth } : {}),
          };
        }
        if (fmt === 'mp4a') {
          const sampleRateHz = readU32BE(bytes, entryFmtOff + 24) >>> 16;
          return {
            codec: 'aac',
            isLossless: false,
            ...(sampleRateHz > 0 ? { sampleRateHz } : {}),
          };
        }
      }
    }
  }
  return { codec: 'aac', isLossless: false };
}

function parseOggInfo(bytes: Uint8Array): AudioQualityInfo | null {
  if (bytes.length < 36 || readAscii(bytes, 0, 4) !== 'OggS') return null;
  const maxScan = Math.min(bytes.length, 512);
  for (let i = 0; i + 8 <= maxScan; i++) {
    if (readAscii(bytes, i, 8) === 'OpusHead') {
      return { codec: 'opus', isLossless: false };
    }
    if (bytes[i] === 0x01 && readAscii(bytes, i + 1, 6) === 'vorbis') {
      return { codec: 'ogg', isLossless: false };
    }
  }
  return { codec: 'ogg', isLossless: false };
}

function hasMp3FrameHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (readAscii(bytes, 0, 3) === 'ID3') return true;
  const maxScan = Math.min(bytes.length - 3, 2048);
  for (let i = 0; i < maxScan; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const layer = (bytes[i + 1] >>> 1) & 0x03;
      const bitrateIdx = (bytes[i + 2] >>> 4) & 0x0f;
      const srIdx = (bytes[i + 2] >>> 2) & 0x03;
      if (layer !== 0 && bitrateIdx !== 0 && bitrateIdx !== 0x0f && srIdx !== 0x03) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure TypeScript offline audio container/codec detector (zero React Native imports).
 */
export function detectAudioQualityFromBytes(
  bytes: Uint8Array | null,
  fileNameOrUri?: string
): AudioQualityInfo {
  if (bytes && bytes.length >= 12) {
    const flac = parseFlacInfo(bytes);
    if (flac) return flac;
    const wav = parseWavInfo(bytes);
    if (wav) return wav;
    const aiff = parseAiffInfo(bytes);
    if (aiff) return aiff;
    const mp4 = parseMp4OrM4aInfo(bytes);
    if (mp4) return mp4;
    const ogg = parseOggInfo(bytes);
    if (ogg) return ogg;
    if (hasMp3FrameHeader(bytes)) {
      return { codec: 'mp3', isLossless: false };
    }
  }

  if (fileNameOrUri) {
    const fromExt = inferFromExtension(fileNameOrUri);
    if (fromExt) return fromExt;
  }

  return { codec: 'unknown', isLossless: false };
}

/**
 * Formats detected audio quality as plain text ONLY (no icons/badges):
 * - Lossless with `sampleRateHz > 48000` OR `bitDepth >= 24 && sampleRateHz >= 48000`
 *   -> `ハイレゾロスレス` (en: `Hi-Res Lossless`)
 * - Other lossless (FLAC / ALAC / WAV / AIFF)
 *   -> `ロスレス` (en: `Lossless`)
 * - AAC / MP3 / OPUS / OGG -> uppercase codec text
 */
export function classifyAudioQualityLabel(
  info: AudioQualityInfo | null | undefined,
  language: AppLanguage = 'ja'
): string | null {
  if (!info || info.codec === 'unknown') return null;

  if (info.isLossless) {
    const sr = info.sampleRateHz ?? 0;
    const bd = info.bitDepth ?? 0;
    const isHiRes = sr > 48000 || (bd >= 24 && sr >= 48000);
    if (isHiRes) {
      return language === 'en' ? 'Hi-Res Lossless' : 'ハイレゾロスレス';
    }
    return language === 'en' ? 'Lossless' : 'ロスレス';
  }

  switch (info.codec) {
    case 'aac':
      return 'AAC';
    case 'mp3':
      return 'MP3';
    case 'opus':
      return 'OPUS';
    case 'ogg':
      return 'OGG';
    default:
      return null;
  }
}

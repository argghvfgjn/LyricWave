/**
 * Pure TypeScript ID3v2.3 / ID3v2.4 tag & artwork extractor + filename fallback parser +
 * deterministic ambient color palette generator for local music files.
 */

export interface ExtractedAudioMetadata {
  title?: string;
  artist?: string;
  composer?: string;
  album?: string;
  embeddedLyrics?: string;
  artworkDataUri?: string;
  isrc?: string;
  /** Duration in seconds if present in container metadata (TLEN / mvhd / STREAMINFO) */
  durationSec?: number;
}

const CURATED_AMBIENT_PALETTES: Array<[string, string, string]> = [
  ['#1a3a5c', '#0d213d', '#06101f'], // Deep Midnight Sky (Coldplay Ghost Stories)
  ['#6e3221', '#3f1c14', '#180b08'], // Warm Crimson Velvet (Viva La Vida)
  ['#4e2768', '#2a1640', '#11091d'], // Neon Violet Haze
  ['#1b4d4a', '#102f30', '#071718'], // Emerald Deep Sea
  ['#633d1a', '#3c240f', '#170e06'], // Golden Amber Vinyl
  ['#233863', '#152242', '#0a1021'], // Indigo Twilight
  ['#61233f', '#3b1427', '#17070f'], // Rose Noir
  ['#264a32', '#152d1e', '#09140d'], // Forest Acoustic
];

export function deriveAmbientPalette(seed: string): [string, string, string] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = Math.abs(hash) % CURATED_AMBIENT_PALETTES.length;
  return CURATED_AMBIENT_PALETTES[idx];
}

export function isPlaceholderArtist(artist: string | undefined | null): boolean {
  if (!artist) return true;
  const norm = artist.trim().toLowerCase();
  return (
    norm === '' ||
    norm === 'unknown' ||
    norm === 'unknown artist' ||
    norm === '<unknown>' ||
    norm === 'various artists' ||
    norm === '不明' ||
    norm === '不明なアーティスト'
  );
}

/**
 * Clean noisy download suffixes from local filenames:
 * - YouTube / yt-dlp video IDs: `[KWuyx6yZ21U]`, `[-reIEyYxgxA]`, `(xTvyyoF_LZY)`
 * - Noise tags: `(Official Video)`, `[Official Audio]`, `(Lyrics)`, `(MV)`, `(HD)`, `(4K)`
 * - Leading track numbers: `01 - `, `02. `
 */
export function cleanMediaTitle(rawTitle: string): string {
  return rawTitle
    // Remove bracketed YouTube/yt-dlp IDs (8-15 URL-safe chars inside [...])
    .replace(/\s*\[[A-Za-z0-9_-]{8,15}\]\s*/g, ' ')
    // Remove trailing parenthetical YouTube IDs if present
    .replace(/\s*\([A-Za-z0-9_-]{11}\)\s*$/g, ' ')
    // Remove common MV/audio/lyric noise tags in () or []
    .replace(
      /\s*[\[(]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s|\s*video)?|mv|visualizer|hd|4k)|music\s*video|lyric(?:s|\s*video)?|audio(?:\s*only)?|hd|hq|4k|mv|pv|topic|remaster(?:ed)?(?:\s*\d{4})?|m\/v|full\s*ver\.?)\s*[\])]/gi,
      ' '
    )
    // Remove stray empty brackets/parens left behind
    .replace(/\s*[\[(]\s*[\])]\s*/g, ' ')
    // Replace underscores with spaces when filename had no spaces
    .replace(/([A-Za-z0-9])_([A-Za-z0-9])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseMetadataFromFilename(fileName: string): {
  title: string;
  artist: string;
} {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '').trim();
  // Strip leading track numbers like "01 - ", "01. ", "01 "
  const noTrackNum = withoutExt.replace(/^\d{1,3}[\s._-]+/, '').trim();
  const cleaned = cleanMediaTitle(noTrackNum);

  const sepMatch = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (sepMatch) {
    const candArtist = cleanMediaTitle(sepMatch[1]);
    const candTitle = cleanMediaTitle(sepMatch[2]);
    return {
      artist: candArtist || 'Unknown Artist',
      title: candTitle || cleaned || 'Unknown Track',
    };
  }
  return {
    title: cleaned || 'Unknown Track',
    artist: 'Unknown Artist',
  };
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  try {
    if (encoding === 0) {
      // ISO-8859-1
      let out = '';
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0) break;
        out += String.fromCharCode(bytes[i]);
      }
      return out.trim();
    }
    if (encoding === 1 || encoding === 2) {
      // UTF-16 with or without BOM
      let offset = 0;
      let littleEndian = false;
      if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        littleEndian = true;
        offset = 2;
      } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        littleEndian = false;
        offset = 2;
      }
      let out = '';
      for (let i = offset; i + 1 < bytes.length; i += 2) {
        const code = littleEndian
          ? bytes[i] | (bytes[i + 1] << 8)
          : (bytes[i] << 8) | bytes[i + 1];
        if (code === 0) break;
        out += String.fromCharCode(code);
      }
      return out.trim();
    }
    if (encoding === 3 && typeof TextDecoder !== 'undefined') {
      const zeroIdx = bytes.indexOf(0);
      const slice = zeroIdx >= 0 ? bytes.subarray(0, zeroIdx) : bytes;
      return new TextDecoder('utf-8').decode(slice).trim();
    }
  } catch {
    // Fallback
  }
  return '';
}

function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    result += alphabet[(triple >> 18) & 0x3f];
    result += alphabet[(triple >> 12) & 0x3f];
    result += i + 1 < len ? alphabet[(triple >> 6) & 0x3f] : '=';
    result += i + 2 < len ? alphabet[triple & 0x3f] : '=';
  }
  return result;
}

/**
 * Parse ID3v2 header + frames (TIT2, TPE1, TCOM, TALB, TSRC, USLT, APIC) from raw audio bytes.
 */
export function parseId3v2Bytes(buffer: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = {};
  if (
    buffer.length < 10 ||
    buffer[0] !== 0x49 || // 'I'
    buffer[1] !== 0x44 || // 'D'
    buffer[2] !== 0x33 // '3'
  ) {
    return result;
  }

  const version = buffer[3];
  const tagSize =
    ((buffer[6] & 0x7f) << 21) |
    ((buffer[7] & 0x7f) << 14) |
    ((buffer[8] & 0x7f) << 7) |
    (buffer[9] & 0x7f);

  const end = Math.min(buffer.length, 10 + tagSize);
  let pos = 10;

  // Skip extended header if present
  if ((buffer[5] & 0x40) !== 0 && pos + 4 <= end) {
    const extSize =
      (buffer[pos] << 24) |
      (buffer[pos + 1] << 16) |
      (buffer[pos + 2] << 8) |
      buffer[pos + 3];
    pos += 4 + Math.max(0, extSize);
  }

  while (pos + 10 <= end) {
    const frameId = String.fromCharCode(
      buffer[pos],
      buffer[pos + 1],
      buffer[pos + 2],
      buffer[pos + 3]
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      version === 4
        ? ((buffer[pos + 4] & 0x7f) << 21) |
          ((buffer[pos + 5] & 0x7f) << 14) |
          ((buffer[pos + 6] & 0x7f) << 7) |
          (buffer[pos + 7] & 0x7f)
        : ((buffer[pos + 4] << 24) |
            (buffer[pos + 5] << 16) |
            (buffer[pos + 6] << 8) |
            buffer[pos + 7]) >>>
          0;

    pos += 10;
    if (frameSize <= 0 || pos + frameSize > end) break;

    const payload = buffer.subarray(pos, pos + frameSize);
    pos += frameSize;

    if (frameId === 'TIT2' && payload.length > 1) {
      result.title = decodeId3Text(payload.subarray(1), payload[0]);
    } else if (frameId === 'TPE1' && payload.length > 1) {
      result.artist = decodeId3Text(payload.subarray(1), payload[0]);
    } else if (frameId === 'TCOM' && payload.length > 1) {
      result.composer = decodeId3Text(payload.subarray(1), payload[0]);
    } else if (frameId === 'TALB' && payload.length > 1) {
      result.album = decodeId3Text(payload.subarray(1), payload[0]);
    } else if (frameId === 'TSRC' && payload.length > 1) {
      result.isrc = decodeId3Text(payload.subarray(1), payload[0]);
    } else if (frameId === 'TLEN' && payload.length > 1) {
      const msStr = decodeId3Text(payload.subarray(1), payload[0]);
      const ms = parseInt(msStr, 10);
      if (Number.isFinite(ms) && ms > 0) {
        result.durationSec = Math.round(ms / 1000);
      }
    } else if (frameId === 'USLT' && payload.length > 5) {
      const enc = payload[0];
      // Skip 3-byte language code + null-terminated content descriptor
      let idx = 4;
      if (enc === 1 || enc === 2) {
        while (idx + 1 < payload.length && !(payload[idx] === 0 && payload[idx + 1] === 0)) {
          idx += 2;
        }
        idx += 2;
      } else {
        while (idx < payload.length && payload[idx] !== 0) idx++;
        idx += 1;
      }
      if (idx < payload.length) {
        result.embeddedLyrics = decodeId3Text(payload.subarray(idx), enc);
      }
    } else if (frameId === 'APIC' && payload.length > 10 && !result.artworkDataUri) {
      const enc = payload[0];
      let idx = 1;
      let mime = '';
      while (idx < payload.length && payload[idx] !== 0) {
        mime += String.fromCharCode(payload[idx++]);
      }
      idx += 2; // null byte + picture type byte
      // Skip description
      if (enc === 1 || enc === 2) {
        while (idx + 1 < payload.length && !(payload[idx] === 0 && payload[idx + 1] === 0)) {
          idx += 2;
        }
        idx += 2;
      } else {
        while (idx < payload.length && payload[idx] !== 0) idx++;
        idx += 1;
      }
      if (idx < payload.length && payload.length - idx < 2_500_000) {
        const imgBytes = payload.subarray(idx);
        const safeMime = mime.startsWith('image/') ? mime : 'image/jpeg';
        result.artworkDataUri = `data:${safeMime};base64,${bytesToBase64(imgBytes)}`;
      }
    }
  }

  return result;
}

/**
 * Pure TypeScript MP4 / M4A metadata atom scanner (`ilst` -> `©nam`, `©ART`, `©alb`, `©wrt`, `covr`).
 * Supports extracting embedded cover artwork & composer tags from yt-dlp / M4A local files!
 */
export function parseMp4MetadataBytes(buffer: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = {};
  if (buffer.length < 32) return result;

  const readU32 = (off: number) =>
    ((buffer[off] << 24) |
      (buffer[off + 1] << 16) |
      (buffer[off + 2] << 8) |
      buffer[off + 3]) >>>
    0;

  const readTag = (off: number) =>
    String.fromCharCode(buffer[off], buffer[off + 1], buffer[off + 2], buffer[off + 3]);

  const decodeUtf8 = (slice: Uint8Array): string => {
    try {
      if (typeof TextDecoder !== 'undefined') {
        return new TextDecoder('utf-8').decode(slice).trim();
      }
    } catch {
      // Fallback
    }
    let out = '';
    for (let i = 0; i < slice.length; i++) out += String.fromCharCode(slice[i]);
    return out.trim();
  };

  // Scan atoms recursively inside known container boxes
  const scanRange = (start: number, end: number) => {
    let pos = start;
    while (pos + 8 <= end) {
      let size = readU32(pos);
      const name = readTag(pos + 4);
      let headerSize = 8;
      if (size === 0) {
        size = end - pos;
      } else if (size === 1) {
        if (pos + 16 > end) break;
        const hi = readU32(pos + 8);
        const lo = readU32(pos + 12);
        size = hi * 4294967296 + lo;
        headerSize = 16;
      }
      if (size < headerSize || pos + size > end) break;

      const bodyStart = pos + headerSize;
      const bodyEnd = pos + size;

      if (name === 'moov' || name === 'udta' || name === 'ilst') {
        scanRange(bodyStart, bodyEnd);
      } else if (name === 'mvhd') {
        // Parse movie header duration (version 0: 32-bit timescale/dur; version 1: 64-bit)
        if (bodyStart + 20 <= bodyEnd) {
          const ver = buffer[bodyStart];
          if (ver === 0 && bodyStart + 20 <= bodyEnd) {
            const timescale = readU32(bodyStart + 12);
            const dur = readU32(bodyStart + 16);
            if (timescale > 0 && dur > 0) {
              result.durationSec = Math.round(dur / timescale);
            }
          } else if (ver === 1 && bodyStart + 32 <= bodyEnd) {
            const timescale = readU32(bodyStart + 20);
            const durHi = readU32(bodyStart + 24);
            const durLo = readU32(bodyStart + 28);
            const dur = durHi * 4294967296 + durLo;
            if (timescale > 0 && dur > 0) {
              result.durationSec = Math.round(dur / timescale);
            }
          }
        }
      } else if (name === 'meta') {
        // `meta` has a 4-byte version/flags header before child boxes
        if (bodyStart + 4 < bodyEnd) scanRange(bodyStart + 4, bodyEnd);
      } else if (
        name === '\u00a9nam' ||
        name === '\u00a9ART' ||
        name === '\u00a9alb' ||
        name === '\u00a9wrt' ||
        name === '\u00a9lyr' ||
        name === 'covr'
      ) {
        // Find nested `data` atom
        let dPos = bodyStart;
        while (dPos + 16 <= bodyEnd) {
          const dSize = readU32(dPos);
          const dName = readTag(dPos + 4);
          if (dSize < 16 || dPos + dSize > bodyEnd) break;
          if (dName === 'data') {
            const typeIndicator = readU32(dPos + 8);
            const payload = buffer.subarray(dPos + 16, dPos + dSize);
            if (name === 'covr' && !result.artworkDataUri && payload.length < 2_500_000) {
              const isPng =
                typeIndicator === 14 ||
                (payload[0] === 0x89 && payload[1] === 0x50 && payload[2] === 0x4e);
              const mime = isPng ? 'image/png' : 'image/jpeg';
              result.artworkDataUri = `data:${mime};base64,${bytesToBase64(payload)}`;
            } else if (typeIndicator === 1) {
              const txt = decodeUtf8(payload);
              if (name === '\u00a9nam' && txt) result.title = txt;
              else if (name === '\u00a9ART' && txt) result.artist = txt;
              else if (name === '\u00a9alb' && txt) result.album = txt;
              else if (name === '\u00a9wrt' && txt) result.composer = txt;
              else if (name === '\u00a9lyr' && txt) result.embeddedLyrics = txt;
            }
            break;
          }
          dPos += dSize;
        }
      }

      pos += size;
    }
  };

  scanRange(0, buffer.length);
  return result;
}

/**
 * Pure TypeScript FLAC metadata block parser (STREAMINFO duration, VORBIS_COMMENT tags, PICTURE artwork).
 */
export function parseFlacMetadataBytes(buffer: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = {};
  if (
    buffer.length < 8 ||
    buffer[0] !== 0x66 || // 'f'
    buffer[1] !== 0x4c || // 'L'
    buffer[2] !== 0x61 || // 'a'
    buffer[3] !== 0x43 // 'C'
  ) {
    return result;
  }

  const readU32 = (off: number) =>
    ((buffer[off] << 24) | (buffer[off + 1] << 16) | (buffer[off + 2] << 8) | buffer[off + 3]) >>> 0;
  const readU32LE = (off: number) =>
    (buffer[off] | (buffer[off + 1] << 8) | (buffer[off + 2] << 16) | (buffer[off + 3] << 24)) >>> 0;

  const decodeUtf8 = (slice: Uint8Array): string => {
    try {
      if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(slice).trim();
    } catch {
      // ignore
    }
    let s = '';
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    return s.trim();
  };

  let pos = 4;
  while (pos + 4 <= buffer.length) {
    const header = buffer[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const len = (buffer[pos + 1] << 16) | (buffer[pos + 2] << 8) | buffer[pos + 3];
    pos += 4;
    if (pos + len > buffer.length) break;

    if (blockType === 0 && len >= 18) {
      // STREAMINFO: sample rate (20 bits) & total samples (36 bits)
      const sr = (buffer[pos + 10] << 12) | (buffer[pos + 11] << 4) | (buffer[pos + 12] >> 4);
      const totalHi = buffer[pos + 13] & 0x0f;
      const totalLo = readU32(pos + 14);
      const totalSamples = totalHi * 4294967296 + totalLo;
      if (sr > 0 && totalSamples > 0) {
        result.durationSec = Math.round(totalSamples / sr);
      }
    } else if (blockType === 4 && len >= 8) {
      // VORBIS_COMMENT
      let cPos = pos;
      const vendorLen = readU32LE(cPos);
      cPos += 4 + vendorLen;
      if (cPos + 4 <= pos + len) {
        const count = readU32LE(cPos);
        cPos += 4;
        for (let i = 0; i < count && cPos + 4 <= pos + len; i++) {
          const itemLen = readU32LE(cPos);
          cPos += 4;
          if (cPos + itemLen > pos + len) break;
          const entry = decodeUtf8(buffer.subarray(cPos, cPos + itemLen));
          cPos += itemLen;
          const eq = entry.indexOf('=');
          if (eq <= 0) continue;
          const key = entry.slice(0, eq).toUpperCase();
          const val = entry.slice(eq + 1).trim();
          if (!val) continue;
          if (key === 'TITLE') result.title = val;
          else if (key === 'ARTIST') result.artist = val;
          else if (key === 'COMPOSER' || key === 'WRITER' || key === 'SONGWRITER') result.composer = val;
          else if (key === 'ALBUM') result.album = val;
          else if (key === 'ISRC') result.isrc = val;
          else if (key === 'LYRICS' || key === 'UNSYNCEDLYRICS') result.embeddedLyrics = val;
        }
      }
    } else if (blockType === 6 && len >= 32 && !result.artworkDataUri) {
      // PICTURE block
      let pPos = pos + 4; // skip picture type
      const mimeLen = readU32(pPos);
      pPos += 4;
      if (pPos + mimeLen + 4 <= pos + len) {
        const mime = decodeUtf8(buffer.subarray(pPos, pPos + mimeLen)) || 'image/jpeg';
        pPos += mimeLen;
        const descLen = readU32(pPos);
        pPos += 4 + descLen + 16; // skip width, height, depth, colors
        if (pPos + 4 <= pos + len) {
          const dataLen = readU32(pPos);
          pPos += 4;
          if (dataLen > 0 && pPos + dataLen <= pos + len && dataLen < 3_000_000) {
            const safeMime = mime.startsWith('image/') ? mime : 'image/jpeg';
            result.artworkDataUri = `data:${safeMime};base64,${bytesToBase64(
              buffer.subarray(pPos, pPos + dataLen)
            )}`;
          }
        }
      }
    }

    pos += len;
    if (isLast) break;
  }

  return result;
}

/**
 * Pure TypeScript OGG / Opus (`OggS`) metadata parser for `VORBIS_COMMENT` & `METADATA_BLOCK_PICTURE`.
 */
export function parseOggMetadataBytes(buffer: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = {};
  if (
    buffer.length < 32 ||
    buffer[0] !== 0x4f || // 'O'
    buffer[1] !== 0x67 || // 'g'
    buffer[2] !== 0x67 || // 'g'
    buffer[3] !== 0x53 // 'S'
  ) {
    return result;
  }

  const decodeUtf8 = (slice: Uint8Array): string => {
    try {
      if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(slice).trim();
    } catch {
      // ignore
    }
    let s = '';
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    return s.trim();
  };

  const readU32LE = (off: number) =>
    (buffer[off] | (buffer[off + 1] << 8) | (buffer[off + 2] << 16) | (buffer[off + 3] << 24)) >>> 0;

  // Concatenate up to first 64KB of Ogg page payloads to inspect OpusTags / VorbisComment
  const maxScan = Math.min(buffer.length, 262144);
  let pos = 0;
  const payloadParts: Uint8Array[] = [];
  let totalPayload = 0;
  while (pos + 27 <= maxScan && totalPayload < 196608) {
    if (
      buffer[pos] !== 0x4f ||
      buffer[pos + 1] !== 0x67 ||
      buffer[pos + 2] !== 0x67 ||
      buffer[pos + 3] !== 0x53
    ) {
      break;
    }
    const segCount = buffer[pos + 26];
    if (pos + 27 + segCount > maxScan) break;
    let pageBodyLen = 0;
    for (let s = 0; s < segCount; s++) pageBodyLen += buffer[pos + 27 + s];
    const bodyStart = pos + 27 + segCount;
    if (bodyStart + pageBodyLen > buffer.length) break;
    payloadParts.push(buffer.subarray(bodyStart, bodyStart + pageBodyLen));
    totalPayload += pageBodyLen;
    pos = bodyStart + pageBodyLen;
  }

  const joined = new Uint8Array(totalPayload);
  let off = 0;
  for (const p of payloadParts) {
    joined.set(p, off);
    off += p.byteLength;
  }

  // Locate `OpusTags` (8 bytes) or `\x03vorbis` (7 bytes)
  let tagStart = -1;
  for (let i = 0; i + 8 < joined.length; i++) {
    if (
      joined[i] === 0x4f &&
      joined[i + 1] === 0x70 &&
      joined[i + 2] === 0x75 &&
      joined[i + 3] === 0x73 &&
      joined[i + 4] === 0x54 &&
      joined[i + 5] === 0x61 &&
      joined[i + 6] === 0x67 &&
      joined[i + 7] === 0x73
    ) {
      tagStart = i + 8;
      break;
    }
    if (
      joined[i] === 0x03 &&
      joined[i + 1] === 0x76 &&
      joined[i + 2] === 0x6f &&
      joined[i + 3] === 0x72 &&
      joined[i + 4] === 0x62 &&
      joined[i + 5] === 0x69 &&
      joined[i + 6] === 0x73
    ) {
      tagStart = i + 7;
      break;
    }
  }

  if (tagStart >= 0 && tagStart + 8 <= joined.length) {
    const readLE = (o: number) =>
      (joined[o] | (joined[o + 1] << 8) | (joined[o + 2] << 16) | (joined[o + 3] << 24)) >>> 0;
    const vendorLen = readLE(tagStart);
    let cPos = tagStart + 4 + vendorLen;
    if (cPos + 4 <= joined.length) {
      const count = readLE(cPos);
      cPos += 4;
      for (let i = 0; i < count && cPos + 4 <= joined.length; i++) {
        const len = readLE(cPos);
        cPos += 4;
        if (cPos + len > joined.length) break;
        const entry = decodeUtf8(joined.subarray(cPos, cPos + len));
        cPos += len;
        const eq = entry.indexOf('=');
        if (eq <= 0) continue;
        const key = entry.slice(0, eq).toUpperCase();
        const val = entry.slice(eq + 1).trim();
        if (!val) continue;
        if (key === 'TITLE') result.title = val;
        else if (key === 'ARTIST') result.artist = val;
        else if (key === 'COMPOSER' || key === 'WRITER' || key === 'SONGWRITER') result.composer = val;
        else if (key === 'ALBUM') result.album = val;
        else if (key === 'ISRC') result.isrc = val;
        else if (key === 'LYRICS' || key === 'UNSYNCEDLYRICS') result.embeddedLyrics = val;
      }
    }
  }

  void readU32LE;
  return result;
}

/**
 * Fallback ID3v1 (last 128 bytes starting with "TAG") reader.
 */
export function parseId3v1Bytes(buffer: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = {};
  if (buffer.length < 128) return result;
  const start = buffer.length - 128;
  if (buffer[start] !== 0x54 || buffer[start + 1] !== 0x41 || buffer[start + 2] !== 0x47) {
    return result;
  }
  const readAscii = (off: number, len: number) => {
    let s = '';
    for (let i = off; i < off + len; i++) {
      const b = buffer[i];
      if (b === 0) break;
      s += String.fromCharCode(b);
    }
    return s.trim();
  };
  const title = readAscii(start + 3, 30);
  const artist = readAscii(start + 33, 30);
  const album = readAscii(start + 63, 30);
  if (title) result.title = title;
  if (artist) result.artist = artist;
  if (album) result.album = album;
  return result;
}

/**
 * Pure TypeScript MP3/ID3v2 + ID3v1 + M4A/MP4 + FLAC + OGG/Opus metadata & embedded artwork extractor.
 */
export function parseEmbeddedAudioMetadata(buffer: Uint8Array): ExtractedAudioMetadata {
  if (buffer.length >= 10 && buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) {
    const v2 = parseId3v2Bytes(buffer);
    if (!v2.title || !v2.artist) {
      const v1 = parseId3v1Bytes(buffer);
      return {
        ...v1,
        ...Object.fromEntries(Object.entries(v2).filter(([, v]) => v !== undefined)),
      };
    }
    return v2;
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x66 &&
    buffer[1] === 0x4c &&
    buffer[2] === 0x61 &&
    buffer[3] === 0x43
  ) {
    return parseFlacMetadataBytes(buffer);
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x4f &&
    buffer[1] === 0x67 &&
    buffer[2] === 0x67 &&
    buffer[3] === 0x53
  ) {
    return parseOggMetadataBytes(buffer);
  }
  const mp4 = parseMp4MetadataBytes(buffer);
  if (mp4.title || mp4.artist || mp4.artworkDataUri || mp4.album) {
    return mp4;
  }
  return parseId3v1Bytes(buffer);
}

import {
  cleanMediaTitle,
  isPlaceholderArtist,
} from '../services/audioMetadata';
import {
  parseLRC,
  parseLyricsPlusV2,
  parsePlainLyrics,
  parseQRC,
  parseTTML,
} from './parsers';
import { fetchAllowedDynamicText, isAllowedDynamicLyricsUrl } from './security';
import type { LyricsCandidate, LyricsTrackQuery } from './types';

const CLIENT_ID = 'LyricWave/1.0.0 (https://lyricwave.app; support@lyricwave.app)';

export interface ProviderOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function normalizeMetaText(str: string | undefined | null): string {
  if (!str) return '';
  return str
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\((feat\.?|ft\.?|official.*|remaster.*|live.*|audio|mv|music video|lyric.*|ver\.?|version.*)\)/gi, '')
    .replace(/\[(feat\.?|ft\.?|official.*|remaster.*|live.*|audio|mv|music video|lyric.*|ver\.?|version.*)\]/gi, '')
    .replace(/\b(feat\.?|ft\.?)\s+.+$/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeMetadataSimilarity(
  query: LyricsTrackQuery,
  candTitle?: string,
  candArtist?: string,
  candAlbum?: string
): number {
  const qTitle = normalizeMetaText(cleanMediaTitle(query.title));
  const qArtist = isPlaceholderArtist(query.artist) ? '' : normalizeMetaText(query.artist);
  const cTitle = normalizeMetaText(candTitle);
  const cArtist = normalizeMetaText(candArtist);

  if (!qTitle || !cTitle) return 0;

  let titleScore = 0;
  if (qTitle === cTitle) {
    titleScore = 1.0;
  } else if (cTitle.includes(qTitle) || qTitle.includes(cTitle)) {
    const lenRatio = Math.min(qTitle.length, cTitle.length) / Math.max(qTitle.length, cTitle.length);
    titleScore = 0.72 + lenRatio * 0.25;
  } else {
    const qTokens = new Set(qTitle.split(' ').filter(Boolean));
    const cTokens = new Set(cTitle.split(' ').filter(Boolean));
    let inter = 0;
    for (const t of qTokens) if (cTokens.has(t)) inter++;
    const union = new Set([...qTokens, ...cTokens]).size;
    titleScore = union > 0 ? inter / union : 0;
  }

  let artistScore = 0.5;
  if (qArtist && cArtist) {
    if (qArtist === cArtist) {
      artistScore = 1.0;
    } else if (cArtist.includes(qArtist) || qArtist.includes(cArtist)) {
      artistScore = 0.85;
    } else {
      const qTokens = new Set(qArtist.split(' ').filter(Boolean));
      const cTokens = new Set(cArtist.split(' ').filter(Boolean));
      let inter = 0;
      for (const t of qTokens) if (cTokens.has(t)) inter++;
      artistScore = qTokens.size > 0 ? inter / qTokens.size : 0;
    }
  }

  let albumBonus = 0;
  const qAlbum = normalizeMetaText(query.album);
  const cAlbum = normalizeMetaText(candAlbum);
  if (qAlbum && cAlbum && (qAlbum === cAlbum || cAlbum.includes(qAlbum) || qAlbum.includes(cAlbum))) {
    albumBonus = 0.08;
  }

  return Math.min(1, titleScore * 0.62 + artistScore * 0.38 + albumBonus);
}

async function fetchJsonWithTimeout<T = any>(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 1. Better Lyrics API (https://lyrics-api.boidu.dev)
 * Priority 1 source: syllable/word-synced TTML.
 */
export async function fetchBetterLyrics(
  query: LyricsTrackQuery,
  options: ProviderOptions = {}
): Promise<LyricsCandidate[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const candidates: LyricsCandidate[] = [];

  const cleanTitle = cleanMediaTitle(query.title);
  const cleanArtist = isPlaceholderArtist(query.artist) ? '' : query.artist.trim();
  const params = new URLSearchParams();
  params.set('s', cleanTitle);
  if (cleanArtist) params.set('a', cleanArtist);
  if (query.album?.trim()) params.set('al', query.album.trim());
  if (query.durationSec > 0) params.set('d', String(Math.round(query.durationSec)));

  const url = `https://lyrics-api.boidu.dev/getLyrics?${params.toString()}`;
  const data = await fetchJsonWithTimeout<any>(url, {}, timeoutMs, fetchImpl);

  if (data) {
    if (typeof data.ttml === 'string' && data.ttml.trim()) {
      const parsed = parseTTML(data.ttml, 'better_lyrics', 'Better Lyrics (TTML)', {
        matchedTitle: query.title,
        matchedArtist: query.artist,
        matchedAlbum: query.album,
        reportedDurationSec: query.durationSec,
      });
      if (parsed) candidates.push(parsed);
    } else if (typeof data.lyrics === 'string' && data.lyrics.trim()) {
      const parsed = data.lyrics.includes('<tt')
        ? parseTTML(data.lyrics, 'better_lyrics', 'Better Lyrics (TTML)')
        : parseLRC(data.lyrics, 'better_lyrics', 'Better Lyrics');
      if (parsed) candidates.push(parsed);
    }
  }

  return candidates;
}

/**
 * Supplementary Better Lyrics providers (QQ word-sync / Kugou line-sync) used only if Phase 2 triggers.
 */
export async function fetchBetterLyricsSupplementary(
  query: LyricsTrackQuery,
  options: ProviderOptions = {}
): Promise<LyricsCandidate[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 7000;
  const cleanTitle = cleanMediaTitle(query.title);
  const cleanArtist = isPlaceholderArtist(query.artist) ? '' : query.artist.trim();
  const params = new URLSearchParams();
  params.set('s', cleanTitle);
  if (cleanArtist) params.set('a', cleanArtist);
  if (query.album?.trim()) params.set('al', query.album.trim());
  if (query.durationSec > 0) params.set('d', String(Math.round(query.durationSec)));

  const [qqData, kugouData] = await Promise.all([
    fetchJsonWithTimeout<any>(
      `https://lyrics-api.boidu.dev/qq/getLyrics?${params.toString()}`,
      {},
      timeoutMs,
      fetchImpl
    ),
    fetchJsonWithTimeout<any>(
      `https://lyrics-api.boidu.dev/kugou/getLyrics?${params.toString()}`,
      {},
      timeoutMs,
      fetchImpl
    ),
  ]);

  const out: LyricsCandidate[] = [];
  if (qqData && typeof qqData.lyrics === 'string') {
    const parsed = parseQRC(qqData.lyrics, 'better_lyrics', 'Better Lyrics (QQ)', {
      matchedTitle: query.title,
      matchedArtist: query.artist,
    });
    if (parsed) out.push(parsed);
  }
  if (kugouData && typeof kugouData.lyrics === 'string') {
    const parsed = parseLRC(kugouData.lyrics, 'better_lyrics', 'Better Lyrics (Kugou)', {
      matchedTitle: query.title,
      matchedArtist: query.artist,
    });
    if (parsed) out.push(parsed);
  }
  return out;
}

/**
 * 2. TTML Catalog (BiniLyrics on binimum.org + lrc.red)
 * Enforces strict dynamic URL allowlist (HTTPS + lrc.red / binimum.org / boidu.dev only).
 */
export async function fetchTtmlCatalog(
  query: LyricsTrackQuery,
  options: ProviderOptions = {}
): Promise<LyricsCandidate[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const candidates: LyricsCandidate[] = [];

  const cleanTitle = cleanMediaTitle(query.title);
  const cleanArtist = isPlaceholderArtist(query.artist) ? '' : query.artist.trim();
  const biniParams = new URLSearchParams();
  if (query.isrc?.trim()) {
    biniParams.set('isrc', query.isrc.trim());
  } else if (cleanArtist) {
    biniParams.set('track', cleanTitle);
    biniParams.set('artist', cleanArtist);
    if (query.album?.trim()) biniParams.set('album', query.album.trim());
    if (query.durationSec > 0) biniParams.set('duration', String(Math.round(query.durationSec)));
  } else {
    biniParams.set('q', cleanTitle);
  }

  const lrcRedQuery = cleanArtist ? `${cleanTitle} ${cleanArtist}` : cleanTitle;
  const lrcRedSearchUrl = `https://lrc.red/search.json?q=${encodeURIComponent(lrcRedQuery)}`;
  const biniUrl = `https://lyrics-api.binimum.org/?${biniParams.toString()}`;

  const [biniJson, lrcRedJson] = await Promise.all([
    fetchJsonWithTimeout<any>(biniUrl, {}, timeoutMs, fetchImpl),
    fetchJsonWithTimeout<any>(lrcRedSearchUrl, { 'X-Client-ID': CLIENT_ID }, timeoutMs, fetchImpl),
  ]);

  const dynamicDownloads: Array<{
    url: string;
    label: string;
    title?: string;
    artist?: string;
    album?: string;
    duration?: number;
    isrc?: string;
    attributionUrl: string;
    rankScore: number;
  }> = [];

  // Process BiniLyrics catalog results (dynamic lyricsUrl strictly validated)
  if (biniJson && Array.isArray(biniJson.results)) {
    for (const item of biniJson.results) {
      const dynamicUrl = typeof item.lyricsUrl === 'string' ? item.lyricsUrl : '';
      if (!isAllowedDynamicLyricsUrl(dynamicUrl)) continue;

      const sim = computeMetadataSimilarity(
        query,
        item.track_name || item.title,
        item.artist_name || item.artist,
        item.album_name || item.album
      );
      if (sim < 0.48 && !query.isrc) continue;

      const dur = typeof item.duration === 'number' ? item.duration : undefined;
      const durDiff =
        dur !== undefined && query.durationSec > 0 ? Math.abs(dur - query.durationSec) : 0;
      const wordBonus = String(item.timing_type || '').toLowerCase() === 'word' ? 0.25 : 0;
      const rankScore = sim + wordBonus - Math.min(durDiff, 20) * 0.01;

      dynamicDownloads.push({
        url: dynamicUrl,
        label: 'TTML Catalog (BiniLyrics)',
        title: item.track_name || item.title,
        artist: item.artist_name || item.artist,
        album: item.album_name || item.album,
        duration: dur,
        isrc: item.isrc,
        attributionUrl: 'https://lrc.red',
        rankScore,
      });
    }
  }

  // Process lrc.red search hits -> https://lrc.red/s/{ISRC}.ttml
  if (lrcRedJson && Array.isArray(lrcRedJson.hits)) {
    for (const hit of lrcRedJson.hits) {
      const isrc = typeof hit.isrc === 'string' ? hit.isrc.trim() : '';
      if (!isrc || !/^[A-Za-z0-9]{8,20}$/.test(isrc)) continue;

      const sim = computeMetadataSimilarity(query, hit.title, hit.artist, hit.album);
      if (sim < 0.5) continue;

      const dur = typeof hit.duration === 'number' ? hit.duration : undefined;
      const durDiff =
        dur !== undefined && query.durationSec > 0 ? Math.abs(dur - query.durationSec) : 0;
      if (dur !== undefined && query.durationSec > 0 && durDiff > 15) continue;

      const ttmlUrl = `https://lrc.red/s/${encodeURIComponent(isrc)}.ttml`;
      if (!isAllowedDynamicLyricsUrl(ttmlUrl)) continue;

      dynamicDownloads.push({
        url: ttmlUrl,
        label: 'TTML Catalog (lrc.red)',
        title: hit.title,
        artist: hit.artist,
        album: hit.album,
        duration: dur,
        isrc,
        attributionUrl: 'https://lrc.red',
        rankScore: sim - Math.min(durDiff, 20) * 0.01,
      });
    }
  }

  // Deduplicate by URL/ISRC and fetch top 2 dynamic TTML documents in parallel
  dynamicDownloads.sort((a, b) => b.rankScore - a.rankScore);
  const seen = new Set<string>();
  const topTargets = dynamicDownloads
    .filter((d) => {
      const key = d.isrc || d.url;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 2);

  const fetchedTexts = await Promise.all(
    topTargets.map((target) =>
      fetchAllowedDynamicText(
        target.url,
        { 'X-Client-ID': CLIENT_ID, Accept: 'application/xml, text/xml, text/plain, */*' },
        timeoutMs,
        fetchImpl
      )
    )
  );

  for (let i = 0; i < topTargets.length; i++) {
    const text = fetchedTexts[i];
    const target = topTargets[i];
    if (!text) continue;

    const parsed = text.includes('<p')
      ? parseTTML(text, 'ttml_catalog', target.label, {
          matchedTitle: target.title,
          matchedArtist: target.artist,
          matchedAlbum: target.album,
          reportedDurationSec: target.duration,
          isrc: target.isrc,
          attributionUrl: target.attributionUrl,
        })
      : parseLRC(text, 'ttml_catalog', target.label, {
          matchedTitle: target.title,
          matchedArtist: target.artist,
          matchedAlbum: target.album,
          reportedDurationSec: target.duration,
          attributionUrl: target.attributionUrl,
        });

    if (parsed) candidates.push(parsed);
  }

  return candidates;
}

/**
 * 3. LyricsPlus (https://lyricsplus.binimum.org)
 */
export async function fetchLyricsPlus(
  query: LyricsTrackQuery,
  options: ProviderOptions = {}
): Promise<LyricsCandidate[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const candidates: LyricsCandidate[] = [];

  const cleanTitle = cleanMediaTitle(query.title);
  const cleanArtist = isPlaceholderArtist(query.artist) ? '' : query.artist.trim();
  if (!cleanArtist && !query.isrc?.trim()) {
    return candidates;
  }

  const params = new URLSearchParams();
  params.set('title', cleanTitle);
  if (cleanArtist) params.set('artist', cleanArtist);
  if (query.album?.trim()) params.set('album', query.album.trim());
  if (query.durationSec > 0) params.set('duration', String(Math.round(query.durationSec)));
  if (query.isrc?.trim()) params.set('isrc', query.isrc.trim());

  const v2Url = `https://lyricsplus.binimum.org/v2/lyrics/get?${params.toString()}`;
  const v2Data = await fetchJsonWithTimeout<any>(v2Url, {}, timeoutMs, fetchImpl);

  if (v2Data) {
    // Some LyricsPlus endpoints return TTML envelope or canonical V2 JSON
    if (typeof v2Data.ttml === 'string' && v2Data.ttml.trim()) {
      const parsed = parseTTML(v2Data.ttml, 'lyrics_plus', 'LyricsPlus (TTML)', {
        matchedTitle: query.title,
        matchedArtist: query.artist,
        reportedDurationSec: query.durationSec,
      });
      if (parsed) candidates.push(parsed);
    } else {
      const parsed = parseLyricsPlusV2(v2Data, {
        matchedTitle: query.title,
        matchedArtist: query.artist,
        matchedAlbum: query.album,
      });
      if (parsed) candidates.push(parsed);
    }
  }

  if (candidates.length === 0) {
    const ttmlUrl = `https://lyricsplus.binimum.org/v1/ttml/get?${params.toString()}`;
    const ttmlData = await fetchJsonWithTimeout<any>(ttmlUrl, {}, timeoutMs, fetchImpl);
    if (ttmlData && typeof ttmlData.ttml === 'string' && ttmlData.ttml.trim()) {
      const parsed = parseTTML(ttmlData.ttml, 'lyrics_plus', 'LyricsPlus (TTML V1)', {
        matchedTitle: query.title,
        matchedArtist: query.artist,
        reportedDurationSec: query.durationSec,
      });
      if (parsed) candidates.push(parsed);
    }
  }

  return candidates;
}

function parseLrclibRecordToCandidates(record: any, detailSuffix: string): LyricsCandidate[] {
  if (!record || record.instrumental) return [];
  const out: LyricsCandidate[] = [];
  const meta = {
    matchedTitle: record.trackName || record.name,
    matchedArtist: record.artistName,
    matchedAlbum: record.albumName,
    reportedDurationSec: typeof record.duration === 'number' ? record.duration : undefined,
  };

  if (typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim()) {
    const parsed = parseLRC(record.syncedLyrics, 'lrclib', `LRCLIB (${detailSuffix})`, meta);
    if (parsed) out.push(parsed);
  }
  if (typeof record.plainLyrics === 'string' && record.plainLyrics.trim()) {
    const parsed = parsePlainLyrics(
      record.plainLyrics,
      'lrclib',
      `LRCLIB Plain (${detailSuffix})`,
      meta
    );
    if (parsed) out.push(parsed);
  }
  return out;
}

/**
 * 4. LRCLIB (https://lrclib.net)
 * Exact match via /api/get; fallback search via /api/v2/search + /api/search,
 * then detail fetch of top metadata matches via /api/get/{id}.
 */
export async function fetchLrclib(
  query: LyricsTrackQuery,
  options: ProviderOptions = {}
): Promise<LyricsCandidate[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const headers = { 'Lrclib-Client': CLIENT_ID };
  const candidates: LyricsCandidate[] = [];

  const cleanTitle = cleanMediaTitle(query.title);
  const cleanArtist = isPlaceholderArtist(query.artist) ? '' : query.artist.trim();
  let exactRecord: any = null;

  // Step A: Exact signature match /api/get (only when artist is known)
  if (cleanArtist) {
    const exactParams = new URLSearchParams();
    exactParams.set('track_name', cleanTitle);
    exactParams.set('artist_name', cleanArtist);
    if (query.album?.trim()) exactParams.set('album_name', query.album.trim());
    if (query.durationSec > 0) exactParams.set('duration', String(Math.round(query.durationSec)));

    exactRecord = await fetchJsonWithTimeout<any>(
      `https://lrclib.net/api/get?${exactParams.toString()}`,
      headers,
      timeoutMs,
      fetchImpl
    );
    if (exactRecord && exactRecord.id) {
      candidates.push(...parseLrclibRecordToCandidates(exactRecord, 'exact'));
    }
  }

  // Step B: Search fallback via /api/v2/search and /api/search
  const searchParams = new URLSearchParams();
  searchParams.set('track_name', cleanTitle);
  if (cleanArtist) searchParams.set('artist_name', cleanArtist);

  const [v2Results, v1Results] = await Promise.all([
    fetchJsonWithTimeout<any[]>(
      `https://lrclib.net/api/v2/search?${searchParams.toString()}`,
      headers,
      timeoutMs,
      fetchImpl
    ),
    fetchJsonWithTimeout<any[]>(
      `https://lrclib.net/api/search?${searchParams.toString()}`,
      headers,
      timeoutMs,
      fetchImpl
    ),
  ]);

  let combinedSummaries: any[] = [];
  if (Array.isArray(v2Results)) combinedSummaries.push(...v2Results);
  if (Array.isArray(v1Results)) combinedSummaries.push(...v1Results);

  // If structured search returned empty, try free-text q search with normalized title + artist
  if (combinedSummaries.length === 0) {
    const qStr = `${normalizeMetaText(query.title)} ${normalizeMetaText(query.artist)}`.trim();
    if (qStr) {
      const qResults = await fetchJsonWithTimeout<any[]>(
        `https://lrclib.net/api/search?q=${encodeURIComponent(qStr)}`,
        headers,
        timeoutMs,
        fetchImpl
      );
      if (Array.isArray(qResults)) combinedSummaries.push(...qResults);
    }
  }

  // Deduplicate by ID and rank by metadata similarity + sync capability + duration closeness
  const byId = new Map<number, any>();
  for (const item of combinedSummaries) {
    if (!item || typeof item.id !== 'number' || item.instrumental) continue;
    const existing = byId.get(item.id);
    // Prefer entry with fuller fields if duplicate
    if (!existing || (item.syncedLyrics && !existing.syncedLyrics)) {
      byId.set(item.id, item);
    }
  }

  const ranked = Array.from(byId.values())
    .map((item) => {
      const sim = computeMetadataSimilarity(
        query,
        item.trackName || item.name,
        item.artistName,
        item.albumName
      );
      const dur = typeof item.duration === 'number' ? item.duration : undefined;
      const durDiff =
        dur !== undefined && query.durationSec > 0 ? Math.abs(dur - query.durationSec) : 0;
      const syncBonus = item.hasWordSync
        ? 0.35
        : item.hasSyncedLyrics || item.syncedLyrics
          ? 0.25
          : 0;
      const rankScore = sim + syncBonus - Math.min(durDiff, 20) * 0.015;
      return { item, sim, durDiff, rankScore };
    })
    .filter((entry) => entry.sim >= 0.45 && entry.durDiff <= 18)
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, 3);

  // Fetch full records for top ranked IDs via /api/get/{id}
  const detailResults = await Promise.all(
    ranked.map(async ({ item }) => {
      // If v1 search already returned syncedLyrics, we still verify via /api/get/{id} when from v2
      if (item.syncedLyrics || item.plainLyrics) {
        return item;
      }
      return fetchJsonWithTimeout<any>(
        `https://lrclib.net/api/get/${item.id}`,
        headers,
        timeoutMs,
        fetchImpl
      );
    })
  );

  for (const record of detailResults) {
    if (!record || (exactRecord && record.id === exactRecord.id)) continue;
    candidates.push(...parseLrclibRecordToCandidates(record, `id:${record.id}`));
  }

  return candidates;
}

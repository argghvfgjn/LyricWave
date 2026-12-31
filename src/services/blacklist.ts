import type { Track } from '../types/music';

function normalizeKeyPart(val?: string): string {
  return (val || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build a stable canonical blacklist key for a track so rescans never re-add it
 * even if MediaStore assigns a new row ID or URI alias.
 */
export function buildTrackBlacklistKey(track: Pick<Track, 'uri' | 'fileName' | 'title' | 'artist' | 'durationSec'>): string {
  if (track.fileName) {
    return `file:${normalizeKeyPart(track.fileName)}`;
  }
  const uri = (track.uri || '').trim();
  if (uri && !uri.startsWith('demo:')) {
    return `uri:${uri}`;
  }
  const title = normalizeKeyPart(track.title);
  const artist = normalizeKeyPart(track.artist);
  const dur = Math.round(track.durationSec || 0);
  return `meta:${title}|${artist}|${dur}`;
}

export function isTrackBlacklisted(
  track: Pick<Track, 'id' | 'uri' | 'fileName' | 'title' | 'artist' | 'durationSec'>,
  deletedTracks: Track[]
): boolean {
  if (deletedTracks.length === 0) return false;
  const targetKey = buildTrackBlacklistKey(track);
  const targetUri = (track.uri || '').trim();
  for (const d of deletedTracks) {
    if (d.id === track.id) return true;
    if (targetUri && d.uri && d.uri.trim() === targetUri) return true;
    if (buildTrackBlacklistKey(d) === targetKey) return true;
  }
  return false;
}

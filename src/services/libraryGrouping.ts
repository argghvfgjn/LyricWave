import type { Track } from '../types/music';

export interface ArtistGroup {
  key: string;
  name: string;
  tracks: Track[];
}

export interface FolderGroup {
  key: string;
  name: string;
  pathLabel: string;
  tracks: Track[];
}

/**
 * Derive a clean folder name and display path from a track's local URI.
 * Works cleanly with `file://`, decoded Android paths, and `content://` fallback URIs.
 */
export function extractFolderInfoFromUri(
  uri: string | undefined,
  fallbackLabel: string
): { key: string; name: string; pathLabel: string } {
  if (!uri) {
    return { key: 'local::root', name: fallbackLabel, pathLabel: fallbackLabel };
  }

  let decoded = uri;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    decoded = uri;
  }

  // Strip query string / fragment
  decoded = decoded.split('?')[0].split('#')[0];

  // For content:// URIs with encoded document paths (e.g. primary:Music/Rock/song.mp3)
  const colonIdx = decoded.lastIndexOf(':');
  if (/^content:\/\//i.test(decoded) && colonIdx >= 0 && decoded.indexOf('/', colonIdx) >= 0) {
    decoded = decoded.slice(colonIdx + 1);
  } else if (/^file:\/\//i.test(decoded)) {
    decoded = decoded.replace(/^file:\/\//i, '');
  }

  // Strip trailing filename if it looks like a file path
  const clean = decoded.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length <= 1) {
    return { key: 'local::root', name: fallbackLabel, pathLabel: fallbackLabel };
  }

  const dirParts = parts.slice(0, -1);
  const folderName = dirParts[dirParts.length - 1] || fallbackLabel;
  // Ignore generic numeric MediaStore buckets like "media" / "audio"
  if (/^(media|audio|external|0|emulated)$/i.test(folderName)) {
    return { key: 'local::root', name: fallbackLabel, pathLabel: fallbackLabel };
  }

  const shortPath = dirParts.slice(-2).join('/');
  return {
    key: `folder::${dirParts.join('/').toLowerCase()}`,
    name: folderName,
    pathLabel: shortPath || folderName,
  };
}

export function groupTracksByArtist(
  tracks: Track[],
  unknownArtistLabel: string
): ArtistGroup[] {
  const map = new Map<string, ArtistGroup>();
  for (const track of tracks) {
    const name = track.artist?.trim() || unknownArtistLabel;
    const key = name.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(track);
    } else {
      map.set(key, { key, name, tracks: [track] });
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.tracks.length !== a.tracks.length) return b.tracks.length - a.tracks.length;
    return a.name.localeCompare(b.name);
  });
}

export function groupTracksByFolder(
  tracks: Track[],
  fallbackLabel: string
): FolderGroup[] {
  const map = new Map<string, FolderGroup>();
  for (const track of tracks) {
    const info = extractFolderInfoFromUri(track.uri, fallbackLabel);
    const existing = map.get(info.key);
    if (existing) {
      existing.tracks.push(track);
    } else {
      map.set(info.key, {
        key: info.key,
        name: info.name,
        pathLabel: info.pathLabel,
        tracks: [track],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.tracks.length !== a.tracks.length) return b.tracks.length - a.tracks.length;
    return a.name.localeCompare(b.name);
  });
}

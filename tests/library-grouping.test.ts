import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractFolderInfoFromUri,
  groupTracksByArtist,
  groupTracksByFolder,
} from '../src/services/libraryGrouping.ts';
import type { Track } from '../src/types/music.ts';

function makeTrack(id: string, artist: string, uri: string): Track {
  return {
    id,
    title: `Song ${id}`,
    artist,
    album: 'Album',
    durationSec: 180,
    uri,
    palette: ['#111111', '#222222', '#333333'],
    source: 'media_library',
    addedAt: 0,
  };
}

test('extractFolderInfoFromUri decodes file and content URIs cleanly', () => {
  const f1 = extractFolderInfoFromUri(
    'file:///storage/emulated/0/Music/EDM%20Mix/Faded.mp3',
    'Local Files'
  );
  assert.equal(f1.name, 'EDM Mix');
  assert.equal(f1.pathLabel, 'Music/EDM Mix');

  const f2 = extractFolderInfoFromUri(
    'content://com.android.externalstorage.documents/document/primary%3AMusic%2FRock%2FViva.mp3',
    'Local Files'
  );
  assert.equal(f2.name, 'Rock');
  assert.equal(f2.pathLabel, 'Music/Rock');

  const f3 = extractFolderInfoFromUri('content://media/external/audio/media/42', 'Local Files');
  assert.equal(f3.name, 'Local Files');
});

test('groupTracksByArtist and groupTracksByFolder sort by descending count', () => {
  const tracks = [
    makeTrack('1', 'Coldplay', 'file:///storage/emulated/0/Music/Pop/a.mp3'),
    makeTrack('2', 'Alan Walker', 'file:///storage/emulated/0/Music/EDM/b.mp3'),
    makeTrack('3', 'Coldplay', 'file:///storage/emulated/0/Music/Pop/c.mp3'),
    makeTrack('4', '', 'file:///storage/emulated/0/Music/EDM/d.mp3'),
    makeTrack('5', 'Coldplay', 'file:///storage/emulated/0/Music/Pop/e.mp3'),
  ];

  const artists = groupTracksByArtist(tracks, 'Unknown');
  assert.equal(artists.length, 3);
  assert.equal(artists[0].name, 'Coldplay');
  assert.equal(artists[0].tracks.length, 3);
  assert.equal(artists[2].name, 'Unknown');

  const folders = groupTracksByFolder(tracks, 'Local');
  assert.equal(folders.length, 2);
  assert.equal(folders[0].name, 'Pop');
  assert.equal(folders[0].tracks.length, 3);
  assert.equal(folders[1].name, 'EDM');
  assert.equal(folders[1].tracks.length, 2);
});

import assert from 'node:assert/strict';
import test from 'node:test';

// Re-export pure recording filter pattern test without importing React Native / AsyncStorage
const EXCLUDED_RECORDING_PATH_RE =
  /(?:^|[\\/])(?:calls?|call[_\s-]*recordings?|call[_\s-]*rec|recordings?[\\/]calls?|voice[_\s-]*recorder|sound[_\s-]*recorder|miui[\\/]sound_recorder|acr|cubecall|callrecorder|通話録音|通話|ボイスレコーダー|音声録音|録音)(?:[\\/]|$)/i;

const EXCLUDED_RECORDING_NAME_RE =
  /^(?:call[_\s-]*rec(?:ording)?|voice[_\s-]*rec(?:ording)?|call\s+recording|通話録音|通話[_\s-]|ボイスレコーダー|新規録音|音声録音|録音[_\s-\d])/i;

const EXCLUDED_RECORDING_ANYWHERE_RE =
  /(?:call[_\s-]*recording|通話録音|ボイスレコーダー|cubecall|\bacr[_\s-]*\d{4})/i;

function matchesRecording(track: { uri?: string; fileName?: string; title?: string; album?: string }): boolean {
  let decodedUri = '';
  if (track.uri) {
    try {
      decodedUri = decodeURIComponent(track.uri);
    } catch {
      decodedUri = track.uri;
    }
  }
  const fileName = (track.fileName || '').trim();
  const title = (track.title || '').trim();
  const album = (track.album || '').trim();

  if (decodedUri && EXCLUDED_RECORDING_PATH_RE.test(decodedUri)) return true;
  if (album && EXCLUDED_RECORDING_PATH_RE.test(`/${album}/`)) return true;
  if (fileName && (EXCLUDED_RECORDING_NAME_RE.test(fileName) || EXCLUDED_RECORDING_ANYWHERE_RE.test(fileName))) {
    return true;
  }
  if (title && (EXCLUDED_RECORDING_NAME_RE.test(title) || EXCLUDED_RECORDING_ANYWHERE_RE.test(title))) {
    return true;
  }
  return false;
}

test('Call & voice recording filter excludes recordings while keeping real songs', () => {
  // Should EXCLUDE
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Recordings/Call/Call%20recording%20090.m4a', fileName: 'Call recording 090.m4a' }), true);
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Voice%20Recorder/memo01.m4a', fileName: 'memo01.m4a' }), true);
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Music/通話録音_20261223.mp3', fileName: '通話録音_20261223.mp3' }), true);
  assert.equal(matchesRecording({ uri: 'content://media/external/audio/media/42', fileName: 'ACR_20261223.m4a' }), true);
  assert.equal(matchesRecording({ uri: 'content://media/external/audio/media/43', fileName: '録音_001.m4a' }), true);
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Calls/friend.m4a', fileName: 'friend.m4a' }), true);

  // Should KEEP real songs
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Music/Call Me Maybe.mp3', fileName: 'Call Me Maybe.mp3', title: 'Call Me Maybe' }), false);
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Music/Calling.mp3', fileName: 'Calling.mp3', title: 'Calling' }), false);
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Music/Viva La Vida.mp3', fileName: 'Viva La Vida.mp3', title: 'Viva La Vida' }), false);
  assert.equal(matchesRecording({ uri: 'file:///storage/emulated/0/Music/Recall.flac', fileName: 'Recall.flac', title: 'Recall' }), false);
});

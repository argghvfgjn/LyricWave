import { setLyricsStorageAdapter } from '../src/lyrics/cache.ts';
import { fetchLyricsForTrack } from '../src/lyrics/engine.ts';

const mem = new Map<string, string>();
setLyricsStorageAdapter({
  async getItem(k) { return mem.get(k) ?? null; },
  async setItem(k, v) { mem.set(k, v); },
  async removeItem(k) { mem.delete(k); },
});

const samples = [
  { trackId: 'live-1', title: 'A Sky Full of Stars', artist: 'Coldplay', album: 'Ghost Stories', durationSec: 268, isrc: 'GBAYE1400217' },
  { trackId: 'live-2', title: 'Viva La Vida', artist: 'Coldplay', album: 'Viva La Vida or Death and All His Friends', durationSec: 242, isrc: 'GBAYE0800265' },
  { trackId: 'live-3', title: 'アイドル', artist: 'YOASOBI', album: 'THE BOOK 3', durationSec: 213, isrc: 'JPU902300881' },
];

for (const q of samples) {
  const t0 = Date.now();
  const res = await fetchLyricsForTrack(q);
  const dt = Date.now() - t0;
  console.log(`\n=== ${q.artist} - ${q.title} (${dt}ms) ===`);
  console.log('Winner:', res.lyrics ? `${res.lyrics.syncType} | ${res.lyrics.providerDetail} | lines=${res.lyrics.lines.length} | score=${res.lyrics.qualitySummary.score}` : 'NONE');
  console.log('Phase2:', res.phase2Triggered, 'Evaluated:', res.evaluatedCount, 'Rejected:', res.rejectedCount);
  if (res.lyrics?.lines[0]) {
    console.log('Line 0:', res.lyrics.lines[0].text, 'words:', res.lyrics.lines[0].words?.length ?? 0);
  }
  console.log('Diagnostics:', res.diagnostics.slice(0, 5));
}

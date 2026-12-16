import { test, expect } from 'bun:test';
import { SectionAudition, groupBySection } from './section-audition';

class FakeAudio {
  currentTime = 0; paused = true; src: string; listeners: Record<string, () => void> = {};
  constructor(src: string) { this.src = src; }
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  addEventListener(name: string, fn: () => void) { this.listeners[name] = fn; }
  removeEventListener(name: string) { delete this.listeners[name]; }
}

test('plays one range of one file and stops at its end', async () => {
  const made: FakeAudio[] = [];
  const changes: (string | null)[] = [];
  const a = new SectionAudition((url) => { const f = new FakeAudio(url); made.push(f); return f; }, (key) => changes.push(key));
  await a.play('song:verse', 'song.wav', 16_360, 39_590);
  expect(made[0].currentTime).toBeCloseTo(16.36);
  expect(made[0].paused).toBe(false);
  made[0].currentTime = 39.6; made[0].listeners.timeupdate();
  expect(made[0].paused).toBe(true);
  expect(changes).toEqual(['song:verse', null]);
});

test('starting another clip stops the first; pressing the same one stops it', async () => {
  const made: FakeAudio[] = [];
  const a = new SectionAudition((url) => { const f = new FakeAudio(url); made.push(f); return f; }, () => {});
  await a.play('song:a', 'song.wav', 0, 1000);
  await a.play('vocal:b', 'vocal.wav', 1000, 2000);
  expect(made[0].paused).toBe(true);
  expect(a.current).toBe('vocal:b');
  await a.play('vocal:b', 'vocal.wav', 1000, 2000);
  expect(made[1].paused).toBe(true);
  expect(a.current).toBeNull();
});

test('lyric lines sit under the section where they start', () => {
  const sections = [{ id: 's1', startMs: 0, endMs: 1000 }, { id: 's2', startMs: 1000, endMs: 2000 }];
  const lines = [{ startMs: 200, endMs: 1200, text: 'a' }, { startMs: 1000, endMs: 1500, text: 'b' }, { startMs: 2500, endMs: 2600, text: 'late' }];
  const groups = groupBySection(sections, lines);
  expect(groups.map((g) => [g.section?.id ?? null, g.lines.map((l) => l.text)])).toEqual([['s1', ['a']], ['s2', ['b']], [null, ['late']]]);
  expect(groupBySection([], lines)).toEqual([{ section: null, lines }]);
});

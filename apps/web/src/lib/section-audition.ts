type Clip = {
  currentTime: number;
  play(): Promise<void>;
  pause(): void;
  addEventListener(name: 'timeupdate' | 'ended', fn: () => void): void;
  removeEventListener(name: 'timeupdate' | 'ended', fn: () => void): void;
};

/** Plays one range of one audio file (a section of the song or the vocal) and stops at its end. One clip at a time. */
export class SectionAudition {
  current: string | null = null;
  private clip: Clip | null = null;
  private stopAt = () => {};
  constructor(private make: (url: string) => Clip, private changed: (key: string | null) => void) {}

  async play(key: string, url: string, startMs: number, endMs: number) {
    const same = this.current === key;
    this.stop();
    if (same) return;
    const clip = this.make(url);
    this.clip = clip;
    this.current = key;
    this.stopAt = () => { if (clip.currentTime * 1000 >= endMs) this.stop(); };
    clip.addEventListener('timeupdate', this.stopAt);
    clip.addEventListener('ended', this.stopAt);
    clip.currentTime = startMs / 1000;
    this.changed(key);
    try { await clip.play(); } catch (error) { if (this.clip === clip) this.stop(); throw error; }
  }

  stop() {
    if (!this.clip) return;
    this.clip.removeEventListener('timeupdate', this.stopAt);
    this.clip.removeEventListener('ended', this.stopAt);
    this.clip.pause();
    this.clip = null;
    this.current = null;
    this.changed(null);
  }
}

type Span = { startMs: number; endMs: number };

/** Lyric lines grouped under the section they start in; lines outside every section come last. */
export function groupBySection<S extends Span, L extends Span>(sections: S[], lines: L[]) {
  if (!sections.length) return [{ section: null as S | null, lines }];
  const groups = sections.map((section) => ({ section: section as S | null, lines: lines.filter((l) => l.startMs >= section.startMs && l.startMs < section.endMs) }));
  const rest = lines.filter((l) => !sections.some((s) => l.startMs >= s.startMs && l.startMs < s.endMs));
  return rest.length ? [...groups, { section: null, lines: rest }] : groups;
}

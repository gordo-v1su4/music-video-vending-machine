import type { Section, TranscriptionJob } from './api';

type Transcript = NonNullable<TranscriptionJob['result']>;

/** Half-open song ranges: a word belongs to exactly one section, by its onset. */
export function sectionLyrics(section: Pick<Section, 'startMs' | 'endMs'>, transcript: Transcript | null | undefined) {
  const words = (transcript?.words ?? []).filter(w => w.startMs >= section.startMs && w.startMs < section.endMs);
  return {
    text: words.map(w => w.text).join(' '),
    startMs: words[0]?.startMs,
    endMs: words.at(-1)?.endMs,
    needsReview: words.some(w => w.confidence == null || w.confidence < 0.75),
  };
}

/** Some lyric exports include service metadata and old audio URLs. Import wording only. */
export function extractLyricReference(text: string) {
  const marker = '--- Lyrics ---';
  const lyrics = text.includes(marker) ? text.slice(text.indexOf(marker) + marker.length).split('Cover Art URL:')[0] : text;
  return lyrics.trim();
}

type LyricFix = { startMs: number; text: string; assetId?: string };

/** The transcript with the owner's fixes: each fixed line's text, and its words spread evenly over the line's time. */
export function applyLyricEdits(transcript: Transcript | null | undefined, edits: LyricFix[]): Transcript | null {
  if (!transcript) return null;
  if (!edits.length) return transcript;
  const byStart = new Map(edits.map((e) => [e.startMs, e.text]));
  let words = transcript.words ?? [];
  const chunks = transcript.chunks.map((chunk) => {
    const text = byStart.get(chunk.startMs);
    if (text === undefined) return chunk;
    const tokens = text.split(/\s+/).filter(Boolean);
    const span = Math.max(1, chunk.endMs - chunk.startMs);
    const step = span / Math.max(1, tokens.length);
    const fixed = tokens.map((token, i) => ({
      startMs: Math.round(chunk.startMs + i * step),
      endMs: Math.round(chunk.startMs + (i + 1) * step) - 1,
      text: token,
      confidence: 1,
    }));
    words = [...words.filter((w) => w.startMs < chunk.startMs || w.startMs >= chunk.endMs), ...fixed];
    return { ...chunk, text, confidence: 1 };
  });
  words = [...words].sort((a, b) => a.startMs - b.startMs);
  return { ...transcript, chunks, words, transcript: chunks.map((c) => c.text).join(" "), wordCount: words.length };
}

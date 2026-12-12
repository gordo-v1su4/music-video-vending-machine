// A synthesized sample song and its analysis, for checking the studio without the coordinator,
// Convex or RustFS. Development only: loaded with ?sample on the dev server (see install.ts).
// The music is generated here, so the sample carries no third-party audio.
import type { SongAnalysis } from '../api';

export const SAMPLE_RATE = 22_050;
export const BPM = 132;
const BEAT_S = 60 / BPM;
const BAR_S = BEAT_S * 4;

type Part = { label: string; bars: number; kick: boolean; hats: boolean; bass: boolean; pad: boolean; riser: boolean; snareRoll: boolean };
export const PARTS: Part[] = [
  { label: 'intro', bars: 8, kick: true, hats: false, bass: false, pad: true, riser: false, snareRoll: false },
  { label: 'verse', bars: 16, kick: true, hats: true, bass: true, pad: false, riser: false, snareRoll: false },
  { label: 'build', bars: 8, kick: true, hats: true, bass: true, pad: false, riser: true, snareRoll: true },
  { label: 'chorus', bars: 16, kick: true, hats: true, bass: true, pad: true, riser: false, snareRoll: false },
  { label: 'break', bars: 8, kick: false, hats: false, bass: false, pad: true, riser: false, snareRoll: false },
  { label: 'build', bars: 4, kick: true, hats: true, bass: false, pad: true, riser: true, snareRoll: true },
  { label: 'chorus', bars: 16, kick: true, hats: true, bass: true, pad: true, riser: false, snareRoll: false },
  { label: 'outro', bars: 8, kick: true, hats: false, bass: false, pad: true, riser: false, snareRoll: false },
];
export const TOTAL_BARS = PARTS.reduce((n, p) => n + p.bars, 0);
export const DURATION_MS = Math.round(TOTAL_BARS * BAR_S * 1000);

// Small deterministic noise source so every run makes the same song.
function noise(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/** Mono samples in -1..1. */
export function synthesize(sampleRate = SAMPLE_RATE): Float32Array {
  const out = new Float32Array(Math.ceil((DURATION_MS / 1000) * sampleRate));
  const rand = noise(7);
  const chord = [[110, 130.81, 164.81], [87.31, 110, 130.81], [98, 123.47, 146.83], [82.41, 103.83, 123.47]];
  let barIndex = 0;
  for (const part of PARTS) {
    for (let bar = 0; bar < part.bars; bar++, barIndex++) {
      const barStart = barIndex * BAR_S;
      const roots = chord[barIndex % 4];
      for (let step = 0; step < 16; step++) {
        const t0 = barStart + (step * BEAT_S) / 4;
        const at = Math.floor(t0 * sampleRate);
        const progress = (bar + step / 16) / part.bars;
        if (part.kick && step % 4 === 0) addVoice(out, at, 0.32 * sampleRate, (t) => Math.sin(2 * Math.PI * (48 + 90 * Math.exp(-t * 28)) * t) * Math.exp(-t * 7) * 0.85, sampleRate);
        if (part.hats && step % 2 === 1) addVoice(out, at, 0.05 * sampleRate, (t) => rand() * Math.exp(-t * 70) * 0.18, sampleRate);
        if (part.snareRoll && (step % 4 === 2 || (progress > 0.5 && step % 2 === 0) || (progress > 0.8))) addVoice(out, at, 0.12 * sampleRate, (t) => (rand() * 0.7 + Math.sin(2 * Math.PI * 190 * t) * 0.3) * Math.exp(-t * 30) * (0.12 + progress * 0.25), sampleRate);
        else if (part.hats && step % 8 === 4) addVoice(out, at, 0.14 * sampleRate, (t) => (rand() * 0.7 + Math.sin(2 * Math.PI * 190 * t) * 0.3) * Math.exp(-t * 24) * 0.3, sampleRate);
        if (part.bass && step % 2 === 0) {
          const f = roots[0] / 2;
          addVoice(out, at, (BEAT_S / 2) * sampleRate, (t) => saw(f * t) * Math.min(1, t * 200) * Math.exp(-t * 5) * 0.22, sampleRate);
        }
      }
      if (part.pad) {
        const at = Math.floor(barStart * sampleRate);
        addVoice(out, at, BAR_S * sampleRate, (t) => roots.reduce((sum, f) => sum + Math.sin(2 * Math.PI * f * 2 * t) + 0.3 * Math.sin(2 * Math.PI * f * 4.01 * t), 0) * Math.min(1, t * 4, (BAR_S - t) * 6) * 0.045, sampleRate);
      }
      if (part.riser) {
        const at = Math.floor(barStart * sampleRate);
        addVoice(out, at, BAR_S * sampleRate, (t) => rand() * 0.16 * ((bar + t / BAR_S) / part.bars) ** 2, sampleRate);
      }
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * gain * 1.1);
  return out;
}

function saw(phase: number) {
  return 2 * (phase - Math.floor(phase + 0.5));
}
function addVoice(out: Float32Array, at: number, length: number, voice: (t: number) => number, sampleRate: number) {
  const end = Math.min(out.length, at + Math.floor(length));
  for (let i = Math.max(0, at); i < end; i++) out[i] += voice((i - at) / sampleRate);
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate = SAMPLE_RATE): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return buffer;
}

/** The analysis the coordinator would return, measured from the synthesized samples where it can be. */
export function analyze(samples: Float32Array, sampleRate = SAMPLE_RATE): SongAnalysis {
  const beatsMs: number[] = [];
  const onsetsMs: number[] = [];
  const sections: SongAnalysis['sections'] = [];
  let barIndex = 0;
  for (const part of PARTS) {
    const startMs = Math.round(barIndex * BAR_S * 1000);
    for (let bar = 0; bar < part.bars; bar++, barIndex++) {
      for (let step = 0; step < 16; step++) {
        const ms = Math.round((barIndex * BAR_S + (step * BEAT_S) / 4) * 1000);
        if (step % 4 === 0) beatsMs.push(ms);
        const hit = (part.kick && step % 4 === 0) || (part.hats && step % 2 === 1) || (part.snareRoll && step % 4 === 2) || (part.pad && !part.kick && step === 0);
        if (hit) onsetsMs.push(ms);
      }
    }
    sections.push({ startMs, endMs: Math.round(barIndex * BAR_S * 1000), label: part.label, originalLabel: part.label, energy: 0 });
  }
  // Energy: RMS at 10 Hz, normalized to the loudest window.
  const rate = 10;
  const window = Math.floor(sampleRate / rate);
  const values: number[] = [];
  for (let start = 0; start < samples.length; start += window) {
    let sum = 0;
    const end = Math.min(samples.length, start + window);
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    values.push(Math.sqrt(sum / Math.max(1, end - start)));
  }
  // Smooth over half a second, as an energy curve should read as builds and drops rather than single drum hits.
  const smoothed = values.map((_, i) => {
    const from = Math.max(0, i - 2), to = Math.min(values.length, i + 3);
    return values.slice(from, to).reduce((a, b) => a + b, 0) / (to - from);
  });
  values.splice(0, values.length, ...smoothed);
  const loudest = Math.max(...values, 1e-9);
  const energy = { values: values.map((v) => Number((v / loudest).toFixed(4))), sampleRateHz: rate, startMs: 0 };
  for (const section of sections) {
    const slice = energy.values.slice(Math.floor((section.startMs / 1000) * rate), Math.ceil((section.endMs / 1000) * rate));
    section.energy = slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
  }
  return {
    beatsMs, bpm: BPM, durationMs: DURATION_MS, energy, method: 'sample-studio synthesis (not Essentia)',
    nativeConfidence: 3.5, onsetsMs, sections, warnings: ['This is the built-in sample song. Its analysis comes from how it was generated, not from Essentia.'],
  };
}

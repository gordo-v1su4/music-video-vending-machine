// Song map geometry for the GPU renderer (and its Canvas 2D fallback).
//
// Everything is built once, in song time (ms) across and map units (0 top .. 100 bottom) down, when the
// analysis, cut density or lyrics change. Zoom, pan and the playhead then only change a few numbers per
// frame, so playing a zoomed-in song no longer rebuilds or repaints thousands of elements.
//
// Instances are 12 floats:
//   rect:    x0Ms, x1Ms, y0, y1,  minWidthPx, mode, 0, 0,  r, g, b, a
//   segment: xaMs, ya, xbMs, yb,  widthPx,    mode, 0, 0,  r, g, b, a
// minWidthPx keeps hairlines (beats, cuts, playhead) visible at any zoom; widths are CSS pixels.
// mode: 0 solid, 1 energy gradient (line), 2 energy gradient fill under a slanted top (rect slots 6 and 7 hold the
// top's y at the left and right edges), 3 ramp (filled under the diagonal).
import { energyAt, type CutMap, type CutSource, type EnergyCurve } from '../cut-map';
import type { Impact, PromptChunk, Stutter } from '../edit-plan';

export const FLOATS = 12;
export const MODE = { solid: 0, gradientLine: 1, gradientFill: 2, ramp: 3 } as const;
export type Rgba = readonly [number, number, number, number];

export function rgba(hex: string, alpha = 1): Rgba {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255, alpha];
}

export class InstanceList {
  private data: number[] = [];
  get count() { return this.data.length / FLOATS; }
  rect(x0: number, x1: number, y0: number, y1: number, color: Rgba, minWidthPx = 0, mode: number = MODE.solid, topLeft = 0, topRight = 0) {
    this.data.push(x0, x1, y0, y1, minWidthPx, mode, topLeft, topRight, color[0], color[1], color[2], color[3]);
    return this;
  }
  /** A vertical hairline at one moment. */
  tick(ms: number, y0: number, y1: number, color: Rgba, widthPx = 1) {
    return this.rect(ms, ms, y0, y1, color, widthPx);
  }
  segment(xa: number, ya: number, xb: number, yb: number, color: Rgba, widthPx: number, mode: number = MODE.solid) {
    this.data.push(xa, ya, xb, yb, widthPx, mode, 0, 0, color[0], color[1], color[2], color[3]);
    return this;
  }
  toArray() { return new Float32Array(this.data); }
}

export type LayerKind = 'rect' | 'segment';
/** stride: for level-of-detail layers, the energy samples per point; the renderer draws one stride per frame. */
export type Layer = { name: string; kind: LayerKind; instances: Float32Array<ArrayBuffer>; stride?: number };
export type SongMapScene = { durationMs: number; layers: Layer[]; strides: number[]; energyRateHz: number };

export type SceneInput = {
  /** Overview: sections and the energy curve only, for the small strip in the player bar. */
  compact?: boolean;
  durationMs: number;
  sections: { startMs: number; endMs: number }[];
  energy: EnergyCurve;
  onsetsMs: number[];
  beatsMs: number[];
  lyrics?: { startMs: number; endMs: number }[];
  /** Waveform peaks (0..1) spread evenly across the song. */
  waveform?: ArrayLike<number> | null;
  cutMap?: CutMap | null;
  editPlan?: { chunks: PromptChunk[]; impacts: Impact[]; stutters: Stutter[] } | null;
};

export const sectionTint = (lengthMs: number) => (lengthMs < 16000 ? '#60a5fa' : lengthMs < 28000 ? '#818cf8' : '#a78bfa');
const cutColor: Record<CutSource, string> = { section: '#ececef', onset: '#c4b5fd', energy: '#f0abfc', lyric: '#c4b5fd', split: '#71717a' };
const MAX_STRIDE = 64;

/** Max-pooled energy at one stride, as [ms, y] points; same envelope the SVG map drew from up to 500 points. */
export function energyPoints(energy: EnergyCurve, durationMs: number, stride: number): number[] {
  const { values, sampleRateHz, startMs } = energy;
  const points: number[] = [];
  for (let i = 0; i < values.length; i += stride) {
    const ms = startMs + (i * 1000) / sampleRateHz;
    if (ms > durationMs) break;
    let peak = 0;
    for (let j = i; j < Math.min(values.length, i + stride); j++) peak = Math.max(peak, values[j]);
    points.push(ms, 90 - Math.min(1, Math.max(0, peak)) * 80);
  }
  return points;
}

/** Strides whose point count stays near 500 across the zoom range: 1, 2, 4 … up to what the whole song needs. */
export function energyStrides(sampleCount: number): number[] {
  const strides = [1];
  while (strides.at(-1)! < MAX_STRIDE && sampleCount / strides.at(-1)! > 500) strides.push(strides.at(-1)! * 2);
  return strides;
}

/** The stride to draw for a view of spanMs: the smallest one that keeps the line near 500 points. */
export function strideFor(scene: Pick<SongMapScene, 'strides' | 'energyRateHz'>, spanMs: number): number {
  const inView = (spanMs / 1000) * scene.energyRateHz;
  return scene.strides.find((s) => inView / s <= 500) ?? scene.strides.at(-1) ?? 1;
}

export function buildScene(input: SceneInput): SongMapScene {
  const { durationMs } = input;
  const layers: Layer[] = [];
  const add = (name: string, kind: LayerKind, list: InstanceList, stride?: number) => {
    if (list.count) layers.push({ name, kind, instances: list.toArray(), stride });
  };

  const bands = new InstanceList();
  input.sections.forEach((s) => bands.rect(s.startMs, s.endMs, 0, 100, rgba(sectionTint(s.endMs - s.startMs), 0.08)));
  input.sections.slice(1).forEach((s) => bands.tick(s.startMs, 0, 100, rgba('#0b0b0d', 1)));
  add('sections', 'rect', bands);
  layers.push({ name: 'under', kind: 'rect', instances: new Float32Array(0) }); // played region and current section go here

  if (input.waveform?.length) {
    const wave = new InstanceList();
    const step = durationMs / input.waveform.length;
    const color = rgba('#b4b4be', 0.09);
    for (let i = 0; i < input.waveform.length; i++) {
      const peak = Math.min(1, Math.max(0, input.waveform[i]));
      wave.rect(i * step, (i + 1) * step, 57 - peak * 28, 57 + peak * 28, color);
    }
    add('waveform', 'rect', wave);
  }

  const strides = energyStrides(input.energy.values.length);
  for (const stride of strides) {
    const points = energyPoints(input.energy, durationMs, stride);
    const fill = new InstanceList();
    const glow = new InstanceList();
    const halo = new InstanceList();
    const line = new InstanceList();
    for (let k = 0; k + 3 < points.length; k += 2) {
      const [xa, ya, xb, yb] = [points[k], points[k + 1], points[k + 2], points[k + 3]];
      fill.rect(xa, xb, Math.min(ya, yb), 90, rgba('#ffffff', 1), 0, MODE.gradientFill, ya, yb);
      halo.segment(xa, ya, xb, yb, rgba('#ffffff', 0.14), 7, MODE.gradientLine);
      glow.segment(xa, ya, xb, yb, rgba('#ffffff', 0.3), 3, MODE.gradientLine);
      line.segment(xa, ya, xb, yb, rgba('#ffffff', 1), 1.5, MODE.gradientLine);
    }
    add('energy-fill', 'rect', fill, stride);
    add('energy-halo', 'segment', halo, stride);
    add('energy-glow', 'segment', glow, stride);
    add('energy-line', 'segment', line, stride);
  }

  if (input.compact) {
    layers.push({ name: 'over', kind: 'rect', instances: new Float32Array(0) });
    return { durationMs, layers: layers.filter((l) => l.name !== 'energy-halo'), strides, energyRateHz: input.energy.sampleRateHz };
  }

  const ticks = new InstanceList();
  input.onsetsMs.forEach((ms) => ticks.tick(ms, 88, 93, rgba('#a1a1aa', 0.4)));
  input.lyrics?.forEach((c) => ticks.rect(c.startMs, c.endMs, 4, 10, rgba('#c4b5fd', 0.7), 1));
  input.beatsMs.forEach((ms) => ticks.tick(ms, 94, 100, rgba('#d4d4d8', 0.55)));
  add('ticks', 'rect', ticks);

  if (input.editPlan) {
    const plan = new InstanceList();
    input.editPlan.chunks.forEach((c, i) => plan.rect(c.startMs, c.endMs, 0, 3.5, rgba(i % 2 ? '#a78bfa' : '#6366f1', 0.75)));
    input.editPlan.impacts.forEach((x) => plan.tick(x.ms, 5, 10, rgba('#ece8fb', 0.85), 1.5));
    input.editPlan.stutters.forEach((s) => s.onsetsMs.forEach((ms) => plan.tick(ms, 11, 19, rgba('#a6cbbb', 1), 1.5)));
    add('edit-plan', 'rect', plan);
  }

  if (input.cutMap) {
    const builds = new InstanceList();
    const edges = new InstanceList();
    for (const b of input.cutMap.builds) {
      const top = 90 - b.rise * 60;
      builds.rect(b.startMs, b.endMs, top, 90, rgba('#f59e0b', 0.16), 0, MODE.ramp);
      edges.segment(b.startMs, 90, b.endMs, top, rgba('#f59e0b', 0.5), 1).segment(b.endMs, top, b.endMs, 90, rgba('#f59e0b', 0.5), 1);
    }
    add('builds', 'rect', builds);
    add('build-edges', 'segment', edges);
    const cuts = new InstanceList();
    for (const cut of input.cutMap.cuts) {
      const section = cut.source === 'section';
      const peak = Math.min(1, energyAt(input.energy, cut.ms));
      cuts.tick(cut.ms, section ? 12 : 88 - peak * 80, section ? 92 : 90, rgba(cutColor[cut.source], section ? 0.55 : cut.source === 'split' ? 0.35 : 0.45 + cut.score * 0.45));
    }
    add('cuts', 'rect', cuts);
  }
  layers.push({ name: 'over', kind: 'rect', instances: new Float32Array(0) }); // playhead goes here

  return { durationMs, layers, strides, energyRateHz: input.energy.sampleRateHz };
}

/** Per-frame instances: under the waveform (played region, lifted current section) and over everything (playhead). */
export function frameInstances(positionMs: number, current: { startMs: number; endMs: number } | null) {
  const under = new InstanceList().rect(0, Math.max(0, positionMs), 0, 100, rgba('#a78bfa', 0.055));
  if (current) under.rect(current.startMs, current.endMs, 0, 100, rgba(sectionTint(current.endMs - current.startMs), 0.14));
  const over = new InstanceList()
    .tick(positionMs, 0, 100, rgba('#a78bfa', 0.35), 6)
    .tick(positionMs, 0, 100, rgba('#ece8fb', 1), 1.5);
  return { under: under.toArray(), over: over.toArray() };
}

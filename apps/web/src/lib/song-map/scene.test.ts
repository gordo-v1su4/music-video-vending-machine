import { expect, test } from 'bun:test';
import { buildScene, energyPoints, energyStrides, FLOATS, frameInstances, MODE, rgba, strideFor } from './scene';

const energy = { values: Array.from({ length: 3600 }, (_, i) => (i % 10) / 10), sampleRateHz: 10, startMs: 0 };
const input = {
  durationMs: 360_000,
  sections: [{ startMs: 0, endMs: 10_000 }, { startMs: 10_000, endMs: 40_000 }, { startMs: 40_000, endMs: 360_000 }],
  energy,
  onsetsMs: [1000, 2000, 3000],
  beatsMs: Array.from({ length: 800 }, (_, i) => i * 450),
};

test('colors parse to 0..1 channels', () => {
  expect(rgba('#ff8000', 0.5)).toEqual([1, 128 / 255, 0, 0.5]);
});

test('energy strides keep the whole song near 500 points and stop at 64', () => {
  expect(energyStrides(3600)).toEqual([1, 2, 4, 8]);
  expect(energyStrides(400)).toEqual([1]);
  expect(energyStrides(10_000_000).at(-1)).toBe(64);
});

test('the drawn stride follows the zoom', () => {
  const scene = buildScene(input);
  expect(strideFor(scene, 360_000)).toBe(8);
  expect(strideFor(scene, 30_000)).toBe(1);
});

test('pooled energy keeps the peak and maps it to map units', () => {
  const points = energyPoints({ values: [0.1, 1, 0.2, 0.3], sampleRateHz: 1, startMs: 0 }, 10_000, 2);
  expect(points).toEqual([0, 10, 2000, 90 - 0.3 * 80]);
});

test('the scene is built once with placeholders for per-frame layers in drawing order', () => {
  const scene = buildScene(input);
  const names = scene.layers.map((l) => l.name);
  expect(names[0]).toBe('sections');
  expect(names[1]).toBe('under');
  expect(names.at(-1)).toBe('over');
  for (const layer of scene.layers) expect(layer.instances.length % FLOATS).toBe(0);
  const ticks = scene.layers.find((l) => l.name === 'ticks')!;
  expect(ticks.instances.length / FLOATS).toBe(3 + 800);
  // Three section bands and two dividers.
  expect(scene.layers[0].instances.length / FLOATS).toBe(5);
  // One line layer per stride, each with a gradient mode.
  const lines = scene.layers.filter((l) => l.name === 'energy-line');
  expect(lines.map((l) => l.stride)).toEqual([1, 2, 4, 8]);
  expect(lines[0].instances[5]).toBe(MODE.gradientLine);
});

test('frame instances put the playhead over everything and lift the current section', () => {
  const { under, over } = frameInstances(12_000, { startMs: 10_000, endMs: 40_000 });
  expect(under.length / FLOATS).toBe(2);
  expect(under[1]).toBe(12_000); // played region ends at the playhead
  expect(over.length / FLOATS).toBe(2);
  expect(over[0]).toBe(12_000);
  expect(over[4]).toBe(6); // glow width
  expect(frameInstances(0, null).under.length / FLOATS).toBe(1);
});

test('the compact overview keeps sections and the energy curve only', () => {
  const scene = buildScene({ ...input, compact: true });
  const names = new Set(scene.layers.map((l) => l.name));
  expect(names.has('ticks')).toBe(false);
  expect(names.has('energy-halo')).toBe(false);
  expect(names.has('energy-line')).toBe(true);
  expect(scene.layers.at(-1)!.name).toBe('over');
});

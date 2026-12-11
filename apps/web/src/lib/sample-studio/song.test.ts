import { expect, test } from 'bun:test';
import { analyze, BPM, DURATION_MS, encodeWav, PARTS, synthesize } from './song';

const samples = synthesize(8000);

test('the sample song is deterministic, finite and in range', () => {
  expect(samples.length).toBe(Math.ceil((DURATION_MS / 1000) * 8000));
  const again = synthesize(8000);
  expect(again[12345]).toBe(samples[12345]);
  let peak = 0;
  let finite = true;
  for (const v of samples) { finite &&= Number.isFinite(v); peak = Math.max(peak, Math.abs(v)); }
  expect(finite).toBe(true);
  expect(peak).toBeLessThanOrEqual(1);
  expect(peak).toBeGreaterThan(0.5);
});

test('its analysis lines up with how it was made', () => {
  const result = analyze(samples, 8000);
  expect(result.bpm).toBe(BPM);
  expect(result.sections.map((s) => s.label)).toEqual(PARTS.map((p) => p.label));
  expect(result.sections[0].startMs).toBe(0);
  expect(result.sections.at(-1)!.endMs).toBe(DURATION_MS);
  expect(result.beatsMs.length).toBe(PARTS.reduce((n, p) => n + p.bars, 0) * 4);
  expect(Math.max(...result.energy.values)).toBe(1);
  const chorus = result.sections.find((s) => s.label === 'chorus')!;
  const pause = result.sections.find((s) => s.label === 'break')!;
  expect(chorus.energy).toBeGreaterThan(pause.energy);
});

test('the WAV header describes 16-bit mono PCM', () => {
  const wav = new DataView(encodeWav(new Float32Array([0, 1, -1]), 8000));
  expect(String.fromCharCode(wav.getUint8(0), wav.getUint8(1), wav.getUint8(2), wav.getUint8(3))).toBe('RIFF');
  expect(wav.getUint16(22, true)).toBe(1);
  expect(wav.getUint32(24, true)).toBe(8000);
  expect(wav.getUint16(34, true)).toBe(16);
  expect(wav.getInt16(46, true)).toBe(0x7fff);
  expect(wav.byteLength).toBe(44 + 6);
});

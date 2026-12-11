// Fixed-work visual approximation, not a peak meter or analysis input.
export const WAVEFORM_BINS = 1200;

/** Peak per bin (0..1), at most WAVEFORM_BINS bins and 64 reads per bin per channel (two channels at most). */
export function waveformPeaks(channels: ArrayLike<number>[]): Float32Array {
  const length = channels[0]?.length ?? 0;
  if (!length) return new Float32Array(0);
  const bins = Math.min(WAVEFORM_BINS, length);
  const peaks = new Float32Array(bins);
  for (let bin = 0; bin < bins; bin++) {
    const start = Math.floor(bin * length / bins);
    const end = Math.floor((bin + 1) * length / bins);
    const count = Math.min(64, end - start);
    let peak = 0;
    for (const channel of channels.slice(0, 2)) {
      for (let sample = 0; sample < count; sample++) {
        const value = channel[start + Math.floor(sample * (end - start) / count)];
        if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value));
      }
    }
    peaks[bin] = Math.min(1, peak);
  }
  return peaks;
}

export function sampledWaveform(channels: ArrayLike<number>[]): string {
  const peaks = waveformPeaks(channels);
  const bins = peaks.length;
  if (!bins) return '';
  const upper: string[] = [], lower: string[] = [];
  for (let bin = 0; bin < bins; bin++) {
    const x = (bin / bins * 1000).toFixed(2), height = peaks[bin] * 28;
    upper.push(`${x},${(57 - height).toFixed(2)}`);
    lower.push(`${x},${(57 + height).toFixed(2)}`);
  }
  return [...upper, ...lower.reverse()].join(' ');
}

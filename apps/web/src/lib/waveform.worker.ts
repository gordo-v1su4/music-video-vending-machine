/// <reference lib="webworker" />
// Samples decoded audio into waveform peaks off the main thread. Channels arrive as transferred buffers.
import { waveformPeaks } from './waveform';

self.onmessage = (event: MessageEvent<{ id: number; channels: Float32Array[] }>) => {
  const { id, channels } = event.data;
  const peaks = waveformPeaks(channels);
  (self as unknown as Worker).postMessage({ id, peaks }, [peaks.buffer]);
};

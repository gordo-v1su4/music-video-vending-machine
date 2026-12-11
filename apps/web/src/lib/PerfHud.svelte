<script lang="ts">
  // Frame-time readout, shown only with ?perf in the address. Use it to compare before and after a change:
  // play the song zoomed in, scrub, switch views. Numbers cover the last two seconds of frames.
  import { onMount } from 'svelte';
  let fps = $state(0);
  let p50 = $state(0);
  let p95 = $state(0);
  let worst = $state(0);
  let longTasks = $state(0);
  let dropped = $state(0);
  onMount(() => {
    const frames: number[] = [];
    let last = performance.now();
    let raf = 0;
    let shown = last;
    const tick = (now: number) => {
      frames.push(now - last);
      last = now;
      if (frames.length > 120) frames.shift();
      if (now - shown > 250 && frames.length > 10) {
        shown = now;
        const sorted = [...frames].sort((a, b) => a - b);
        const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
        p50 = at(0.5);
        p95 = at(0.95);
        worst = sorted.at(-1) ?? 0;
        fps = 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length);
        dropped = frames.filter((f) => f > 1000 / 60 * 1.5).length;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    let observer: PerformanceObserver | undefined;
    try {
      observer = new PerformanceObserver((list) => (longTasks += list.getEntries().length));
      observer.observe({ type: 'longtask', buffered: false });
    } catch { /* long task timing unavailable in this browser */ }
    return () => { cancelAnimationFrame(raf); observer?.disconnect(); };
  });
  const fmt = (n: number) => n.toFixed(1);
</script>

<aside class="perf-hud" aria-label="Frame timing" role="status">
  <span><b>{Math.round(fps)}</b> fps</span>
  <span>p50 <b>{fmt(p50)}</b> ms</span>
  <span class:warn={p95 > 20}>p95 <b>{fmt(p95)}</b> ms</span>
  <span class:warn={worst > 50}>worst <b>{fmt(worst)}</b> ms</span>
  <span class:warn={dropped > 0}>slow frames <b>{dropped}</b>/120</span>
  <span class:warn={longTasks > 0}>long tasks <b>{longTasks}</b></span>
</aside>

<style>
  .perf-hud { position: fixed; right: 12px; bottom: 12px; z-index: 50; display: grid; gap: 2px; padding: 8px 10px; border-radius: 10px; border: 1px solid rgb(255 255 255 / 13%); background: rgb(11 11 13 / 88%); font-family: var(--mono, ui-monospace, monospace); font-size: 11px; color: #c9c9cf; pointer-events: none; font-feature-settings: "tnum" 1; }
  b { font-weight: 500; color: #ececef; }
  .warn b { color: #d6be91; }
</style>

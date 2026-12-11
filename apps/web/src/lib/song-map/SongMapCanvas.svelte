<script lang="ts">
  // One canvas for the whole song map. The scene uploads when the analysis changes; zoom, pan and the
  // playhead only redraw (one uniform write and a few instances), at most once per animation frame.
  import { onMount, tick } from 'svelte';
  import type { HTMLCanvasAttributes } from 'svelte/elements';
  import { createRenderer, type RendererKind, type SongMapRenderer } from './renderer';
  import { frameInstances, type SongMapScene } from './scene';

  let {
    scene,
    viewStartMs,
    spanMs,
    positionMs,
    current,
    canvas = $bindable(),
    onrenderer,
    ...rest
  }: {
    scene: SongMapScene;
    viewStartMs: number;
    spanMs: number;
    positionMs: number;
    current: { startMs: number; endMs: number } | null;
    canvas?: HTMLCanvasElement;
    onrenderer?: (kind: RendererKind) => void;
  } & Omit<HTMLCanvasAttributes, 'children'> = $props();

  let renderer = $state.raw<SongMapRenderer | null>(null);
  let frame = 0;
  let size = { width: 0, height: 0, dpr: 1 };

  function draw() {
    frame = 0;
    if (!renderer || !size.width) return;
    const { under, over } = frameInstances(positionMs, current);
    renderer.draw({ viewStartMs, spanMs, under, over });
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  // `?renderer=2d` forces the Canvas 2D fallback, to compare the two.
  const prefer: RendererKind = (() => {
    try { return new URLSearchParams(location.search).get('renderer') === '2d' ? 'canvas2d' : 'webgpu'; } catch { return 'webgpu'; }
  })();

  async function start(kind: RendererKind) {
    if (!canvas) return;
    const next = await createRenderer(canvas, kind, () => {
      // The GPU was lost (driver reset, sleep): redraw on a fresh canvas with Canvas 2D.
      renderer?.destroy();
      renderer = null;
      void restart();
    });
    renderer?.destroy();
    renderer = next;
    renderer.resize(size.width, size.height, size.dpr);
    renderer.setScene(scene);
    onrenderer?.(renderer.kind);
    schedule();
  }
  // A canvas that held a WebGPU context cannot switch to 2D, so a fresh element replaces it.
  let generation = $state(0);
  async function restart() {
    generation++;
    await tick();
    observer?.disconnect();
    if (canvas) observer?.observe(canvas);
    await start('canvas2d');
  }

  let observer: ResizeObserver | undefined;
  onMount(() => {
    observer = new ResizeObserver(([entry]) => {
      const box = entry.contentRect;
      size = { width: box.width, height: box.height, dpr: Math.min(2, window.devicePixelRatio || 1) };
      renderer?.resize(size.width, size.height, size.dpr);
      schedule();
    });
    if (canvas) observer.observe(canvas);
    void start(prefer);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      renderer?.destroy();
      renderer = null;
    };
  });

  $effect(() => {
    renderer?.setScene(scene);
    schedule();
  });
  $effect(() => {
    void viewStartMs; void spanMs; void positionMs; void current;
    schedule();
  });
</script>

{#key generation}<canvas bind:this={canvas} {...rest}></canvas>{/key}

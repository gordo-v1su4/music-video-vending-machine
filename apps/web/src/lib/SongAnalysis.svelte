<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Autosave, type AutosaveStatus } from './autosave';
  import Icon from './Icon.svelte';
  import { type AnalysisJob, type Asset, type SongAnalysis, type StudioApi, type TranscriptionJob } from './api';
  import { time } from './timing';
  import { sampledWaveform } from './waveform';
  import { studioClock } from './studio-clock.svelte';
  import { buildCutMap, energyAt, hitCurve, type CutSource } from './cut-map';
  import { beatMsFrom, findImpacts, findStutters, planChunks } from './edit-plan';
  import { cutPlanFrom, type CutPlan } from './cut-plan';

  let { client, projectId, asset, source, lyrics = [], available, locked, hasSections, focus, onUse, onError, savedCutPlan = null, onSaveCutPlan, replaceWarning = '' }: {
    client: StudioApi; projectId: string; asset: Asset; source?: string;
    /** Open zoomed to this song window once the analysis loads (e.g. a production passage). */
    focus?: { startMs: number; endMs: number };
    available: boolean; locked: boolean; hasSections: boolean;
    lyrics?: NonNullable<TranscriptionJob['result']>['chunks'];
    onUse: (result: SongAnalysis) => void; onError: (error: unknown) => void;
    /** The project's saved cut timing; the slider starts from its density. */
    savedCutPlan?: CutPlan | null;
    /** What replacing the story sections would throw away; asks for a second click when set. */
    replaceWarning?: string;
    /** Saves the cut timing; autosaved after the owner moves the density slider. Throws when refused. */
    onSaveCutPlan?: (plan: CutPlan) => Promise<void>;
  } = $props();
  let job = $state<AnalysisJob | null>(null);
  let problem = $state('');
  let loading = $state(true);
  let starting = $state(false);
  let refresh = $state(0);
  // The studio Transport is the only player; this map shows its playhead and seeks through it.
  const playing = $derived(studioClock.playing);
  const positionMs = $derived(studioClock.songMs);
  let waveform = $state('');
  let waveformProblem = $state('');
  $effect(() => {
    const url = source, ready = job?.status === 'completed', durationMs = asset.durationMs ?? 0, sizeBytes = asset.sizeBytes;
    let disposed = false;
    const abort = new AbortController();
    let context: AudioContext | undefined;
    async function decode() {
      waveform = ''; waveformProblem = '';
      if (!url || !ready) return;
      // Bound decoded memory; measured energy remains available for larger media.
      if (durationMs <= 0 || durationMs > 600_000 || sizeBytes > 32 * 1024 * 1024) {
        waveformProblem = 'Showing measured energy. Waveform sampling is limited to files up to 10 minutes and 32 MiB.';
        return;
      }
      try {
        const response = await fetch(url, { signal: abort.signal });
        if (!response.ok) throw new Error('Waveform source unavailable');
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > 32 * 1024 * 1024) throw new Error('Waveform source too large');
        if (disposed) return;
        context = new AudioContext({ sampleRate: 8000 });
        const buffer = await context.decodeAudioData(bytes);
        if (disposed) return;
        const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i));
        waveform = sampledWaveform(channels);
      } catch { if (!disposed) waveformProblem = 'Waveform could not load. The measured energy and section timing are still available.'; }
      finally { if (context?.state !== 'closed') await context?.close(); }
    }
    void decode();
    return () => { disposed = true; abort.abort(); };
  });
  const result = $derived(job?.status === 'completed' && job.sha256 === asset.sha256 ? job.result : null);
  const currentCue = $derived(result?.sections.findIndex(s => positionMs >= s.startMs && positionMs < s.endMs) ?? -1);
  const stage = $derived(({ queued: 'Waiting for analysis', submitting: 'Sending audio', running: 'Analyzing song', completed: 'Analysis ready', failed: 'Analysis failed', reconciliation_required: 'Analysis needs recovery' } as Record<string, string>)[job?.status ?? ''] ?? 'Song analysis');
  const uid = $props.id();

  // Music-driven cut map (cut-map.ts): where the edit should cut, from onsets, energy jumps and sections.
  // The project's saved density wins; the browser only remembers it for projects without one.
  let density = $state((() => { try { return Number(localStorage.getItem('mvvm.cutDensity')) || 0.45; } catch { return 0.45; } })());
  const savedDensity = $derived(savedCutPlan?.densityPercent);
  $effect(() => { if (savedDensity != null) density = savedDensity / 100; });
  function setDensity(value: number) {
    density = value;
    densityTouched = true;
    try { localStorage.setItem('mvvm.cutDensity', String(value)); } catch { /* storage unavailable */ }
  }
  const cutMap = $derived(result ? buildCutMap({
    durationMs: result.durationMs,
    sections: result.sections.map((s) => ({ startMs: s.startMs, endMs: s.endMs, label: s.originalLabel, energy: s.energy })),
    onsetsMs: result.onsetsMs, beatsMs: result.beatsMs, energy: result.energy, density,
  }) : null);
  // Edit effects and prompt chunks on top of the cut map (edit-plan.ts).
  const editPlan = $derived.by(() => {
    if (!result || !cutMap) return null;
    const beatMs = beatMsFrom(result.beatsMs, result.bpm);
    const hits = hitCurve(result.energy);
    const stutters = findStutters(result.onsetsMs, result.energy, beatMs, hits);
    const impacts = findImpacts(result.energy, beatMs, hits);
    return { beatMs, stutters, impacts, chunks: planChunks(cutMap, result.energy, { stutters, impacts }) };
  });
  const cutPlan = $derived(cutMap && result ? cutPlanFrom(cutMap, density, result.durationMs) : null);
  // Cut timing saves itself once the owner moves the slider; an untouched slider never overwrites it.
  let densityTouched = false;
  let cutSave = $state<{ status: AutosaveStatus; message: string }>({ status: 'saved', message: '' });
  const cutSaver = new Autosave(async (key) => { await onSaveCutPlan?.(JSON.parse(key) as CutPlan); }, { onchange: (st) => (cutSave = st) });
  $effect(() => {
    const key = cutPlan ? JSON.stringify(cutPlan) : null;
    const saved = savedCutPlan ? JSON.stringify(savedCutPlan) : null;
    untrack(() => {
      if (saved) cutSaver.reset(saved);
      if (key && densityTouched && !locked && onSaveCutPlan) cutSaver.change(key);
    });
  });
  const cutPlanSaved = $derived(!!cutPlan && !!savedCutPlan && JSON.stringify(cutPlan) === JSON.stringify(savedCutPlan));
  let confirmReplace = $state(false);
  let exportState = $state('');
  async function exportEditPlan() {
    if (!result || !editPlan) return;
    exportState = 'Saving…';
    try {
      const res = await fetch('/pilot-api/edit-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: 1, createdAt: new Date().toISOString(), source: asset.name, bpm: result.bpm, beatMs: editPlan.beatMs,
          durationMs: result.durationMs, density, chunks: editPlan.chunks, stutters: editPlan.stutters, impacts: editPlan.impacts,
          builds: cutMap?.builds ?? [],
        }),
      });
      const data = await res.json();
      exportState = res.ok ? `Saved ${data.chunks} chunks for the pipeline` : (data.error ?? 'Could not save');
    } catch { exportState = 'Review server not running'; }
  }
  const cutColor: Record<CutSource, string> = { section: '#f4f4f5', onset: '#c4b5fd', energy: '#f0abfc', lyric: '#c4b5fd', split: '#71717a' };
  const cutStats = $derived.by(() => {
    if (!cutMap) return null;
    const inView = cutMap.slots.filter((x) => x.startMs < viewStart + span && x.endMs > viewStart);
    const avg = inView.reduce((sum, x) => sum + x.endMs - x.startMs, 0) / Math.max(1, inView.length);
    return { total: cutMap.slots.length, inView: inView.length, avgS: avg / 1000 };
  });

  // Zoomable song map: a window [viewStart, viewStart + span] over the song, in milliseconds.
  const MIN_SPAN_MS = 4000;
  let viewStart = $state(0);
  let viewSpan = $state(0); // 0 = whole song
  let mapEl = $state<SVGSVGElement>();
  let drag: { x: number; start: number; moved: boolean } | null = null;
  const durationMs = $derived(result?.durationMs ?? 1);
  const span = $derived(viewSpan ? Math.min(viewSpan, durationMs) : durationMs);
  const zoomed = $derived(span < durationMs);
  const viewBox = $derived(`${(viewStart / durationMs) * 1000} 0 ${(span / durationMs) * 1000} 100`);
  function setView(start: number, nextSpan: number) {
    const width = Math.max(MIN_SPAN_MS, Math.min(durationMs, nextSpan));
    viewSpan = width >= durationMs ? 0 : width;
    viewStart = Math.max(0, Math.min(durationMs - width, start));
  }
  let focused = false;
  $effect(() => {
    if (focus && result && !focused) {
      focused = true;
      setView(focus.startMs, focus.endMs - focus.startMs);
    }
  });
  function zoomBy(factor: number, anchorMs = viewStart + span / 2) {
    const next = Math.max(MIN_SPAN_MS, Math.min(durationMs, span * factor));
    setView(anchorMs - ((anchorMs - viewStart) * next) / span, next);
  }
  function msAt(clientX: number) {
    const box = mapEl!.getBoundingClientRect();
    return viewStart + ((clientX - box.left) / box.width) * span;
  }
  function seek(ms: number) {
    studioClock.seek(Math.min(durationMs, ms));
  }
  function onMapWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      zoomBy(Math.exp(e.deltaY * 0.002), msAt(e.clientX));
    } else if (zoomed && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
      e.preventDefault();
      const px = e.shiftKey ? e.deltaY : e.deltaX;
      setView(viewStart + (px / mapEl!.getBoundingClientRect().width) * span, span);
    }
  }
  function onMapDown(e: PointerEvent) {
    drag = { x: e.clientX, start: viewStart, moved: false };
    mapEl?.setPointerCapture(e.pointerId);
  }
  function onMapMove(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 4) drag.moved = true;
    if (drag.moved && zoomed) setView(drag.start - (dx / mapEl!.getBoundingClientRect().width) * span, span);
  }
  function onMapUp(e: PointerEvent) {
    if (drag && !drag.moved) seek(msAt(e.clientX));
    drag = null;
  }
  function onMapKey(e: KeyboardEvent) {
    const step = span / 10;
    const keys: Record<string, () => void> = {
      "+": () => zoomBy(0.5, positionMs),
      "=": () => zoomBy(0.5, positionMs),
      "-": () => zoomBy(2, positionMs),
      "0": () => setView(0, durationMs),
      ArrowLeft: () => seek(positionMs - step),
      ArrowRight: () => seek(positionMs + step),
    };
    const run = keys[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  }
  // While playing, the zoomed view scrolls with the Transport's playhead (updated every frame), holding it a
  // third of the way in; dragging the map pauses the follow.
  $effect(() => {
    if (playing && zoomed && !drag) setView(positionMs - span / 3, span);
  });
  const visibleSections = $derived(
    (result?.sections ?? [])
      .map((section) => ({
        section,
        left: ((section.startMs - viewStart) / span) * 100,
        width: ((section.endMs - section.startMs) / span) * 100,
      }))
      .filter((v) => v.left < 100 && v.left + v.width > 0 && v.width > 4),
  );
  // The energy curve leads: at whole-song scale it shows builds and drops; the waveform is faint texture behind it.
  const energyArea = $derived.by(() => {
    const points = energyPath.split(' ').filter(Boolean);
    if (!points.length) return '';
    return `${points[0].split(',')[0]},90 ${energyPath} ${points.at(-1)!.split(',')[0]},90`;
  });
  const energyPath = $derived.by(() => {
    if (!result) return '';
    const { values, sampleRateHz, startMs } = result.energy;
    const first = Math.max(0, Math.floor(((viewStart - startMs) * sampleRateHz) / 1000) - 1);
    const last = Math.min(values.length, Math.ceil(((viewStart + span - startMs) * sampleRateHz) / 1000) + 2);
    const stride = Math.max(1, Math.ceil((last - first) / 500));
    const points: string[] = [];
    for (let i = first; i < last; i += stride) {
      const x = (startMs + i * 1000 / sampleRateHz) / result.durationMs * 1000;
      if (x > 1000) break;
      let peak = 0;
      for (let j = i; j < Math.min(values.length, i + stride); j++) peak = Math.max(peak, values[j]);
      points.push(`${x.toFixed(2)},${(90 - Math.min(1, peak) * 80).toFixed(2)}`);
    }
    return points.join(' ');
  });

  $effect(() => {
    const currentClient = client;
    const id = projectId;
    const selected = asset;
    const enabled = available;
    void refresh;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const next = await currentClient.analysis(id, selected.id);
        if (disposed) return;
        if (next && (next.assetId !== selected.id || next.sha256 !== selected.sha256)) throw new Error('Analysis does not belong to this audio file.');
        job = next;
        loading = false;
        problem = '';
        if (next && ['queued', 'submitting', 'running'].includes(next.status)) timer = setTimeout(poll, 3000);
      } catch (error) {
        if (disposed) return;
        loading = false;
        problem = error instanceof Error ? error.message : 'Analysis progress is unavailable.';
        onError(error);
        timer = setTimeout(poll, 5000);
      }
    }
    if (enabled) void poll();
    return () => { disposed = true; clearTimeout(timer); };
  });

  async function start() {
    if (starting || !available) return;
    starting = true;
    problem = '';
    try { await client.analysis(projectId, asset.id, true); refresh++; }
    catch (error) { problem = error instanceof Error ? error.message : 'Could not start analysis.'; onError(error); }
    finally { starting = false; }
  }
  function audition(startMs: number) {
    studioClock.playFrom(startMs);
  }
</script>

<section class="song-analysis" aria-labelledby="analysis-heading">
  <div class="analysis-heading"><h2 id="analysis-heading">Song analysis</h2><span class="subtle" role="status">{!available ? 'Connection paused' : loading ? 'Loading analysis…' : stage}</span></div>
  <p class="source-name">{asset.name}</p>
  {#if problem}<p class="analysis-error" role="alert">{problem}</p>{/if}
  {#if !loading && !job}
    <p>Find beats, energy changes, and musical sections in this recording.</p>
    <button class="primary" disabled={!available || starting} onclick={start}>{starting ? 'Starting…' : 'Analyze song'}</button>
  {:else if job && !result}
    <p>{job.message ?? (job.status === 'queued' ? 'Your audio is saved. Analysis will begin when the worker is ready.' : job.status === 'running' || job.status === 'submitting' ? `Current stage: ${job.stage.replaceAll('_', ' ')}. You can leave and return; this job is saved.` : 'The analysis did not produce usable sections.')}</p>
  {/if}
  {#if result}
    <dl class="analysis-facts">
      <div class="fact lead"><dt>Tempo</dt><dd title={`Measured ${result.bpm.toFixed(2)} BPM`}>{Math.round(result.bpm)}<small>BPM</small></dd></div>
      <div class="fact"><dt>Beats</dt><dd>{result.beatsMs.length}</dd></div>
      <div class="fact"><dt>Musical sections</dt><dd>{result.sections.length}</dd></div>
      <div class="fact"><dt>Length</dt><dd>{time(result.durationMs)}</dd></div>
    </dl>
    {#if cutStats}
      <div class="cut-controls">
        <label for="cut-density-{uid}">Cut density <strong>{Math.round(density * 100)}%</strong></label>
        <input id="cut-density-{uid}" class="playhead density" type="range" min="0.1" max="1" step="0.05" value={density}
          style:--pct={`${((density - 0.1) / 0.9) * 100}%`}
          aria-valuetext={`${Math.round(density * 100)} percent, ${cutStats.total} cuts`}
          oninput={(e) => setDensity(Number(e.currentTarget.value))} />
        <span class="cut-summary">{cutStats.total} shots across the song · {zoomed ? `${cutStats.inView} in view · ` : ''}average {cutStats.avgS.toFixed(1)} s{#if editPlan}{' · '}{editPlan.chunks.length} prompt chunks · {editPlan.stutters.length} stutters · {editPlan.impacts.length} impacts · {cutMap?.builds.length ?? 0} builds{/if}</span>
        {#if onSaveCutPlan}<button class="quiet export" onclick={() => cutPlan && cutSaver.flush(JSON.stringify(cutPlan))} disabled={!cutPlan || cutPlanSaved || locked || cutSave.status === 'saving'}
          aria-live="polite"
          title={cutSave.message || "Video prompts and the edit take their shot timings from the saved cut timing. It saves itself when you move the slider."}>{cutSave.status === 'saving' ? 'Saving cut timing…' : cutSave.status === 'pending' ? 'Saving soon…' : cutSave.status === 'failed' ? 'Not saved: try again' : cutPlanSaved ? 'Cut timing saved' : savedCutPlan ? 'Save new cut timing' : 'Save cut timing'}</button>{/if}
        <button class="quiet export" onclick={exportEditPlan} disabled={!editPlan}>Export edit plan</button>
        {#if exportState}<span class="cut-summary" role="status">{exportState}</span>{/if}
      </div>
    {/if}
    <div class="map-tools">
      <span class="map-hint">{zoomed ? `Showing ${time(viewStart)}–${time(viewStart + span)}` : 'Whole song'} · Ctrl + scroll to zoom · drag to move · click to jump</span>
      <div class="map-buttons">
        <button class="quiet" onclick={() => zoomBy(2)} disabled={!zoomed} aria-label="Zoom out">−</button>
        <button class="quiet" onclick={() => zoomBy(0.5, positionMs > 0 ? positionMs : undefined)} disabled={span <= MIN_SPAN_MS} aria-label="Zoom in">+</button>
        <button class="quiet" onclick={() => setView(0, durationMs)} disabled={!zoomed}>Fit song</button>
      </div>
    </div>
    <div class="map">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg bind:this={mapEl} {viewBox} preserveAspectRatio="none" role="img" tabindex="0"
      aria-label="Song energy curve and waveform with detected sections shaded by duration. Plus and minus zoom; arrow keys move the playhead."
      class="energy-curve" class:zoomed onwheel={onMapWheel} onpointerdown={onMapDown} onpointermove={onMapMove} onpointerup={onMapUp} onpointercancel={() => (drag = null)} onkeydown={onMapKey}>
      {#each result.sections as section, i (i)}
        <!-- Sections tile edge to edge; boundaries are a 1px divider that stays thin at any zoom. -->
        <rect x={section.startMs / result.durationMs * 1000} y="0" width={Math.max(0, (section.endMs - section.startMs) / result.durationMs * 1000)} height="100" fill={section.endMs-section.startMs < 16000 ? '#60a5fa' : section.endMs-section.startMs < 28000 ? '#818cf8' : '#a78bfa'} fill-opacity={currentCue === i ? 0.22 : 0.08} class="section-band" />
        {#if i > 0}<line x1={section.startMs / result.durationMs * 1000} x2={section.startMs / result.durationMs * 1000} y1="0" y2="100" stroke="#0b0b0d" stroke-width="1" vector-effect="non-scaling-stroke" />{/if}
      {/each}
      <defs>
        <linearGradient id="energy-line-{uid}" gradientUnits="userSpaceOnUse" x1="0" y1="90" x2="0" y2="10">
          <stop offset="0" stop-color="#6366f1" /><stop offset="0.55" stop-color="#a78bfa" /><stop offset="1" stop-color="#f0abfc" />
        </linearGradient>
        <linearGradient id="energy-fill-{uid}" gradientUnits="userSpaceOnUse" x1="0" y1="90" x2="0" y2="10">
          <stop offset="0" stop-color="#6366f1" stop-opacity="0.02" /><stop offset="0.55" stop-color="#a78bfa" stop-opacity="0.2" /><stop offset="1" stop-color="#f0abfc" stop-opacity="0.42" />
        </linearGradient>
        <linearGradient id="played-{uid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#a78bfa" stop-opacity="0.09" /><stop offset="1" stop-color="#a78bfa" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width={Math.max(0, positionMs / result.durationMs * 1000)} height="100" fill="url(#played-{uid})" />
      {#if waveform}<polygon points={waveform} fill="#b4b4be" fill-opacity="0.09" />{/if}
      <polygon points={energyArea} fill="url(#energy-fill-{uid})" />
      <!-- Two soft strokes under the line give it a glow that stays the same width at every zoom. -->
      <polyline points={energyPath} fill="none" stroke="url(#energy-line-{uid})" stroke-opacity="0.14" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      <polyline points={energyPath} fill="none" stroke="url(#energy-line-{uid})" stroke-opacity="0.3" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      <polyline points={energyPath} fill="none" stroke="url(#energy-line-{uid})" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      {#each result.onsetsMs as onset,i(i)}<line x1={onset / result.durationMs * 1000} x2={onset / result.durationMs * 1000} y1="88" y2="93" stroke="#a1a1aa" stroke-opacity={zoomed ? 0.6 : 0.3} stroke-width="1" vector-effect="non-scaling-stroke"/>{/each}
      {#each lyrics as chunk,i(i)}<rect x={chunk.startMs / result.durationMs * 1000} width={Math.max(1,(chunk.endMs-chunk.startMs)/result.durationMs*1000)} y="4" height="6" fill="#c4b5fd" fill-opacity="0.7" />{/each}
      {#each result.beatsMs as beat, i (i)}<line x1={beat / result.durationMs * 1000} x2={beat / result.durationMs * 1000} y1="94" y2="100" stroke="#d4d4d8" stroke-opacity="0.55" stroke-width="1" vector-effect="non-scaling-stroke" />{/each}
      {#if editPlan}
        {#each editPlan.chunks as chunk, i (chunk.index)}<rect x={chunk.startMs / result.durationMs * 1000} y="0" width={(chunk.endMs - chunk.startMs) / result.durationMs * 1000} height="3.5" fill={i % 2 ? '#a78bfa' : '#6366f1'} fill-opacity="0.75" />{/each}
        {#each editPlan.impacts as impact, i (i)}<line x1={impact.ms / result.durationMs * 1000} x2={impact.ms / result.durationMs * 1000} y1="5" y2="10" stroke="#fafafa" stroke-opacity="0.85" stroke-width="1.5" vector-effect="non-scaling-stroke" />{/each}
        {#each editPlan.stutters as stutter, i (i)}{#each stutter.onsetsMs as ms, j (j)}<line x1={ms / result.durationMs * 1000} x2={ms / result.durationMs * 1000} y1="11" y2="19" stroke="#a6cbbb" stroke-width="1.5" vector-effect="non-scaling-stroke" />{/each}{/each}
      {/if}
      {#if cutMap}
        {#each cutMap.builds as build, i (i)}<polygon points="{build.startMs / result.durationMs * 1000},90 {build.endMs / result.durationMs * 1000},90 {build.endMs / result.durationMs * 1000},{90 - build.rise * 60}" fill="#f59e0b" fill-opacity="0.16" stroke="#f59e0b" stroke-opacity="0.5" stroke-width="1" vector-effect="non-scaling-stroke" />{/each}
        {#each cutMap.cuts as cut, i (i)}<line x1={cut.ms / result.durationMs * 1000} x2={cut.ms / result.durationMs * 1000} y1={cut.source === 'section' ? 12 : 90} y2={cut.source === 'section' ? 92 : 88 - Math.min(1, energyAt(result.energy, cut.ms)) * 80} stroke={cutColor[cut.source]} stroke-opacity={cut.source === 'section' ? 0.55 : 0.45 + cut.score * 0.45} stroke-width="1" stroke-dasharray={cut.source === 'split' ? '3 3' : undefined} vector-effect="non-scaling-stroke" />{/each}
      {/if}
      <line x1={positionMs/result.durationMs*1000} x2={positionMs/result.durationMs*1000} y1="0" y2="100" stroke="#a78bfa" stroke-opacity="0.35" stroke-width="6" vector-effect="non-scaling-stroke"/>
      <line x1={positionMs/result.durationMs*1000} x2={positionMs/result.durationMs*1000} y1="0" y2="100" stroke="#ece8fb" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
    </svg>
    <div class="map-labels" aria-hidden="true">
      {#each visibleSections as v (v.section.startMs)}<span class:current={result.sections[currentCue] === v.section} style="left: {Math.max(0, v.left)}%">{v.section.originalLabel}</span>{/each}
    </div>
    {#if positionMs >= viewStart && positionMs <= viewStart + span}<span class="playhead-cap" aria-hidden="true" style="left: clamp(30px, {((positionMs - viewStart) / span) * 100}%, calc(100% - 30px))">{time(positionMs)}</span>{/if}
    </div>
    <div class="time-axis"><span>{time(viewStart)}</span><span>Energy{waveform ? ' · waveform' : ''} · onsets · beats{lyrics.length ? ' · lyric phrases' : ''}</span><span>{time(viewStart + span)}</span></div>
    {#if waveformProblem}<p class="small-note">{waveformProblem}</p>{/if}
    <div class="map-legend" aria-label="Section duration color legend"><span><i class="short"></i>Under 16s</span><span><i class="medium"></i>16–28s</span><span><i class="long"></i>28s and longer</span>{#if lyrics.length}<span><i class="lyrics"></i>Lyric phrases</span>{/if}<span><i class="cut-onset"></i>Cut on an onset</span><span><i class="cut-energy"></i>Cut on an energy jump</span><span><i class="cut-section"></i>Cut at a section change</span><span><i class="build"></i>Build (speed-ramp candidate)</span><span><i class="chunk-band"></i>Prompt chunk (one generation)</span><span><i class="stutter-mark"></i>Stutter (roll / triplet)</span><span><i class="impact-mark"></i>Impact (flash / pulse)</span><span><i class="tick-onset"></i>Onsets (grey row)</span><span><i class="tick-beat"></i>Beats (bottom row)</span></div>
    <div class="detected-sections" aria-label="Detected musical sections">
      {#each result.sections as section, i (`${section.startMs}:${section.endMs}`)}
        <button class="section-cue" class:current={currentCue === i} aria-current={currentCue === i ? 'true' : undefined} disabled={!studioClock.available} onclick={() => audition(section.startMs)} aria-label={`Play from ${section.originalLabel}, ${time(section.startMs)} to ${time(section.endMs)}`}>
          <span class="cue-number">{i + 1}</span><strong>{section.originalLabel}</strong><span>{time(section.startMs)}–{time(section.endMs)}</span>
        </button>
      {/each}
    </div>
    <details class="analysis-notes"><summary>How to read these suggestions</summary>
      <p>These are measured musical parts, not story decisions. Listen and adjust their names and boundaries. Tempo is an estimate; it does not override a known locked tempo.</p>
      {#each result.warnings as warning, i (i)}<p>{warning}</p>{/each}
      <p>Structure model: {result.method}. Native beat confidence: {result.nativeConfidence.toFixed(2)} (not a percentage).</p>
    </details>
    {#if confirmReplace}
      <p class="replace-warning" role="alert">{replaceWarning} Replace them with the detected sections?</p>
      <button class="danger" disabled={!available || locked} onclick={() => { confirmReplace = false; if (result) onUse(result); }}>Yes, replace</button>
      <button class="quiet" onclick={() => (confirmReplace = false)}>Keep my sections</button>
    {:else}
      <button class="primary" disabled={!available || locked || !result.sections.length} onclick={() => { if (!result) return; if (replaceWarning) confirmReplace = true; else onUse(result); }}>{hasSections ? 'Replace draft with detected sections' : 'Use as editable story sections'}</button>
    {/if}
    {#if locked}<p class="small-note">Save your current edits first. Sections cannot be replaced after shots or edit revisions exist.</p>{:else}<p class="small-note">Creates an editable draft below. Save it when the boundaries look right.</p>{/if}
  {/if}
</section>

<style>
  .song-analysis { margin: 28px 0; padding: 24px 0; border-block: 1px solid var(--hairline, var(--line)); min-width: 0; }
  .analysis-heading, .time-axis { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  h2 { margin: 0; }
  p { line-height: 1.6; }
  .source-name { overflow-wrap: anywhere; color: var(--muted); margin: 8px 0 20px; }
  .analysis-facts { display: grid; grid-template-columns: 1.4fr repeat(3, minmax(0, 1fr)); gap: 10px; margin: 0 0 18px; }
  .fact { padding: 12px 14px 13px; border: 1px solid var(--hairline-strong, #3f3f46); border-radius: 10px; background: linear-gradient(180deg, rgb(255 255 255 / 2.5%), transparent), var(--panel); min-width: 0; }
  .fact dt { font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-3, #a1a1aa); }
  .fact dd { margin: 6px 0 0; font-family: var(--mono, inherit); font-feature-settings: "tnum" 1; font-size: 22px; font-weight: 500; letter-spacing: -0.03em; color: var(--text, #f4f4f5); line-height: 1.1; }
  .fact dd small { margin-left: 6px; font-size: 11px; letter-spacing: 0.04em; color: var(--text-3, #a1a1aa); }
  .fact.lead { border-color: rgb(167 139 250 / 30%); background: radial-gradient(120% 140% at 0% 0%, rgb(167 139 250 / 16%), transparent 60%), var(--panel); }
  .fact.lead dd { color: var(--accent-strong, #c4b5fd); }
  @media (max-width: 720px) { .analysis-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .cut-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 10px; }
  .cut-controls .density { width: min(320px, 100%); }
  .replace-warning { margin: 0 0 8px; color: #fcd34d; font-size: 12px; }
  .cut-controls label { font-size: 12px; color: var(--muted); white-space: nowrap; }
  .cut-controls label strong { color: var(--accent-strong, #f4f4f5); font-weight: 500; font-family: var(--mono, inherit); font-variant-numeric: tabular-nums; margin-left: 4px; }
  .cut-controls .density { margin: 0; height: 24px; }
  .cut-summary { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .chunk-band { background: linear-gradient(90deg, #6366f1 50%, #a78bfa 50%); height: 4px !important; } .stutter-mark { background: #a6cbbb; width: 2px !important; } .impact-mark { background: #fafafa; width: 2px !important; height: 6px !important; }
  .cut-controls .export { padding: 6px 10px; }
  .build { background: rgb(245 158 11 / 45%); } .tick-onset { background: #a1a1aa; width: 2px !important; } .tick-beat { background: #d4d4d8; width: 2px !important; height: 6px !important; }
  .cut-onset { background: #c4b5fd; width: 2px !important; } .cut-energy { background: #f0abfc; width: 2px !important; } .cut-section { background: #f4f4f5; width: 2px !important; }
  .map-tools { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
  .map-hint { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .map-buttons { display: flex; gap: 6px; }
  .map-buttons button { min-width: 34px; }
  .map { position: relative; border: 1px solid var(--hairline-strong, #3f3f46); border-radius: 12px; overflow: hidden; background: radial-gradient(90% 120% at 50% 110%, rgb(167 139 250 / 10%), transparent 60%), #0a0a0c; box-shadow: 0 1px 0 rgb(255 255 255 / 3%) inset; }
  .map::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, rgb(10 10 12 / 28%), transparent 18%, transparent 82%, rgb(10 10 12 / 30%)); }
  .energy-curve { display: block; width: 100%; height: 168px; background: transparent; cursor: crosshair; touch-action: pan-y; }
  .section-band { transition: fill-opacity 0.35s cubic-bezier(0.16, 1, 0.3, 1); }
  .playhead-cap { position: absolute; bottom: 6px; z-index: 1; transform: translateX(-50%); padding: 2px 6px; border-radius: 999px; font-family: var(--mono, inherit); font-size: 10.5px; font-feature-settings: "tnum" 1; color: #ece8fb; background: rgb(24 18 40 / 88%); border: 1px solid rgb(167 139 250 / 45%); box-shadow: 0 0 14px rgb(167 139 250 / 35%); pointer-events: none; white-space: nowrap; }
  .energy-curve.zoomed { cursor: grab; }
  .energy-curve.zoomed:active { cursor: grabbing; }
  .energy-curve:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .map-labels { position: absolute; inset: 22px 0 auto 0; z-index: 1; pointer-events: none; }
  .map-labels span { position: absolute; margin-left: 4px; padding: 1px 6px; border-radius: 5px; font-size: 11px; color: var(--text-2, #d4d4d8); background: rgb(10 10 12 / 55%); white-space: nowrap; text-transform: capitalize; transition: color 0.3s, background-color 0.3s, box-shadow 0.3s; }
  .map-labels span.current { color: #ece8fb; background: rgb(167 139 250 / 24%); box-shadow: inset 0 0 0 1px rgb(167 139 250 / 45%); }
  .map-legend { display:flex; gap:16px; flex-wrap:wrap; margin-bottom:20px; color:var(--muted); font-size:12px; }
  .map-legend span { display:flex; gap:6px; align-items:center; } .map-legend i { width:14px; height:10px; display:inline-block; }
  .map-legend i { border-radius: 2px; }
  .short { background:rgb(96 165 250 / 28%); } .medium { background:rgb(129 140 248 / 28%); } .long { background:rgb(167 139 250 / 30%); } .lyrics { background:#a69bb8; }
  .time-axis { margin: 8px 0 20px; color: var(--text-3, var(--muted)); font-size: 12px; font-variant-numeric: tabular-nums; }
  .time-axis > span:first-child, .time-axis > span:last-child { font-family: var(--mono, inherit); }
  .section-cue { position: relative; border-radius: 6px 6px 0 0; transition: background-color 0.2s; }
  .section-cue.current { background: linear-gradient(90deg, rgb(167 139 250 / 16%), transparent); }
  .section-cue.current::before { content: ""; position: absolute; left: 0; top: 8px; bottom: 8px; width: 2px; border-radius: 2px; background: var(--accent, #a78bfa); box-shadow: 0 0 10px rgb(167 139 250 / 70%); }
  .section-cue.current .cue-number { color: var(--accent-strong, #c4b5fd); }
  .detected-sections { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 1px 18px; margin-block: 16px 24px; }
  .section-cue { display: flex; align-items: center; gap: 12px; text-align: left; padding: 12px 10px; border-bottom: 1px solid var(--hairline-strong, var(--line)); min-width: 0; font-variant-numeric: tabular-nums; }
  .section-cue > span:last-child, .cue-number { font-family: var(--mono, inherit); font-size: 12px; }
  .section-cue:hover:not(:disabled) { background: var(--panel); }
  .section-cue strong { flex: 1; text-transform: capitalize; overflow-wrap: anywhere; }
  .section-cue > span:last-child { white-space: nowrap; color: var(--muted); }
  .cue-number { color: var(--text-3, var(--muted)); min-width: 20px; }
  .analysis-notes { margin-block: 20px; }
  summary { cursor: pointer; padding-block: 8px; }
  summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
  .analysis-error { color: var(--amber); }
  @media (max-width: 520px) { .detected-sections { grid-template-columns: 1fr; } }
</style>

<script lang="ts">
  import type { Asset, StudioApi, TranscriptionJob } from './api';
  import { time } from './timing';
  import Icon from './Icon.svelte';
  import { applyLyricEdits } from './section-lyrics';
  import { SectionAudition, groupBySection } from './section-audition';
  import { onDestroy } from 'svelte';
  type Fix = { startMs:number; text:string };
  type Cue = 'summary' | 'topics' | 'intent' | 'sentiment';
  function toggleCue(cue:Cue) { onCrossOut?.(cue, !crossed.includes(cue)).catch(onError); }
  let { client, projectId, asset, available, edits = [], crossed = [], sections = [], songUrl = '', vocalUrl = '', onEditLine, onCrossOut, onError, onResult }: { client:StudioApi; projectId:string; asset:Asset; available:boolean; edits?:Fix[]; crossed?:Cue[]; sections?:{ id:string; name:string; startMs:number; endMs:number }[]; songUrl?:string; vocalUrl?:string; onEditLine?:(startMs:number, text:string)=>Promise<void>; onCrossOut?:(cue:Cue, crossed:boolean)=>Promise<void>; onError:(e:unknown)=>void; onResult:(result:TranscriptionJob['result'])=>void } = $props();
  // Click a line to fix a misheard word; Enter or leaving the line saves, Escape cancels.
  let editing = $state<number | null>(null), draft = $state(''), saving = $state(false);
  const fixed = $derived(new Set(edits.map((e) => e.startMs)));
  function begin(startMs:number, text:string) { editing = startMs; draft = text; }
  async function commit(startMs:number, heard:string, shown:string) {
    if (editing !== startMs) return;
    editing = null;
    const next = draft.trim();
    if (!onEditLine || next === shown.trim()) return;
    saving = true;
    try { await onEditLine(startMs, next === heard.trim() ? '' : next); } catch (e) { onError(e); } finally { saving = false; }
  }
  function focusField(node: HTMLInputElement) { node.focus(); node.select(); }
  // Click a time to hear that part: the whole song, or the vocal on its own.
  let source = $state<'song' | 'vocal'>('song'), playingKey = $state<string | null>(null), playProblem = $state('');
  const audition = new SectionAudition((url) => new Audio(url), (key) => { playingKey = key; });
  const clipUrl = $derived(source === 'song' ? songUrl || vocalUrl : vocalUrl || songUrl);
  async function hear(key:string, startMs:number, endMs:number) {
    if (!clipUrl) return;
    playProblem = '';
    window.dispatchEvent(new CustomEvent('studio-playback', { detail: 'audition' }));
    try { await audition.play(source + ':' + key, clipUrl, startMs, endMs); } catch { playProblem = 'This audio could not play. Check the file and try again.'; }
  }
  onDestroy(() => audition.stop());
  $effect(() => { const pauseForPreview = (e: Event) => { if ((e as CustomEvent).detail === 'preview') audition.stop(); }; window.addEventListener('studio-playback', pauseForPreview); return () => window.removeEventListener('studio-playback', pauseForPreview); });
  let job = $state<TranscriptionJob | null>(null), loading = $state(true), starting = $state(false), problem = $state(''), refresh = $state(0);
  let recovering = $state(false);
  let recoveryFile = $state<File | null>(null), confirmedSource = $state(false);
  const result = $derived(job?.status === 'completed' && job.sha256 === asset.sha256 ? job.result : null);
  const shown = $derived(applyLyricEdits(result, edits));
  const rows = $derived((shown?.chunks ?? []).map((chunk, i) => ({ ...chunk, heard: result?.chunks[i]?.text ?? '', unsure: (result?.chunks[i]?.confidence ?? 1) < 0.75 })));
  const groups = $derived(groupBySection(sections, rows));
  const active = $derived(starting || job?.status === 'queued' || job?.status === 'running');
  $effect(() => {
    const api=client, id=projectId, selected=asset, enabled=available; void refresh;
    let disposed=false, timer:ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const next=await api.transcription(id,selected.id);
        if(disposed)return;
        if(next && (next.assetId!==selected.id || next.sha256!==selected.sha256))throw new Error('Transcript does not match this audio source.');
        job=next;loading=false;problem='';
        onResult(next?.status === 'completed' ? next.result : null);
        if(next && ['queued','running'].includes(next.status))timer=setTimeout(poll,2000);
      } catch(e){if(disposed)return;loading=false;problem=e instanceof Error?e.message:'Transcription status unavailable.';onError(e);timer=setTimeout(poll,5000);}
    }
    if(enabled)void poll();
    return()=>{disposed=true;clearTimeout(timer);};
  });
  async function start() {
    if(starting || recovering || !available)return;
    starting=true;problem='';
    try {job=await client.transcription(projectId,asset.id,true);refresh++;}
    catch(e){problem=e instanceof Error?e.message:'Could not queue transcription.';onError(e);}
    finally{starting=false;}
  }
  async function recover() {
    if (!job || starting || recovering || !available || (recoveryFile && !confirmedSource)) return;
    const current = job;
    recovering = true; problem = '';
    try {
      let providerResponse = null;
      if (recoveryFile) {
        if (recoveryFile.size > 2 * 1024 * 1024) throw new Error('Provider response must be at most 2 MiB.');
        try { providerResponse = JSON.parse(await recoveryFile.text()); }
        catch { throw new Error('Choose a valid provider JSON response.'); }
      }
      job = await client.recoverTranscription(projectId, asset.id, {
        jobId: current.id, expectedUpdatedAt: current.updatedAt, sourceSha256: asset.sha256,
        providerResponse, confirmedSource,
      });
      recoveryFile = null; confirmedSource = false; refresh++;
    } catch (error) {
      problem = error instanceof Error ? error.message : 'Recovery could not finish.';
      onError(error);
    } finally { recovering = false; }
  }
</script>

<section class="lyrics-analysis" aria-labelledby="lyrics-title">
  <div class="heading"><h2 id="lyrics-title">Lyrics &amp; story context</h2><span role="status">{!available?'Connection paused':loading?'Checking transcript…':starting?'Queuing transcription…':job?.status==='queued'?'Queued for Deepgram':job?.status==='running'?'Transcribing & analyzing language':result?.wordCount?'Transcript ready':result?'No lyrics detected':job?'Needs attention':'Not started'}</span></div>
  <p class="small-note">{asset.name} · {result?.model ?? 'Deepgram Nova-3 / Whisper'} · English</p>
  {#if problem}<p role="alert">{problem}</p>{/if}
  {#if active}<progress aria-label="Deepgram transcription in progress"></progress><p>Extracting timed lyrics and checking for early dropout. Sentiment is disabled. Each completed pass is saved with your project.</p>{/if}
  {#if job?.message}<p role="status">{job.message}</p>{/if}
  {#if job && ['failed','reconciliation_required'].includes(job.status)}
    <div class="recovery">
      <h3>Recover an interrupted transcript</h3>
      <p>Use responses already saved on the server. If none are usable, obtain the completed JSON response from the provider and select it below. Recovery makes no new paid call and retains the original receipts.</p>
      <label>Completed provider response (optional)<input type="file" accept=".json,application/json" disabled={!available || starting || recovering} onchange={(event) => { recoveryFile = event.currentTarget.files?.[0] ?? null; confirmedSource = false; }} /></label>
      {#if recoveryFile}<label><input type="checkbox" bind:checked={confirmedSource} disabled={!available || starting || recovering} />I verified this response belongs to {asset.name}.</label>{/if}
      <button disabled={!available || starting || recovering || (!!recoveryFile && !confirmedSource)} onclick={recover}>{starting ? 'Recovering saved responses…' : recoveryFile ? 'Recover from provider response' : 'Recover saved responses'}</button>
      <p class="small-note">If the provider has no completed response, leave the request unresolved. A new paid attempt requires a separate approved quote.</p>
    </div>
  {/if}
  {#if !loading && (!job || job.profile === 'legacy-nova-3')}<p>Use Project Stack Structure’s full-song flow: Nova-3 with sentiment off, a Whisper pass if words stop early, then one remaining-audio pass if needed. Up to three billable requests for this {time(asset.durationMs ?? 0)} source; no automatic replay after an interrupted call.</p><button class="primary" disabled={!available || active || recovering} onclick={start}>{job ? 'Run full-song lyric recovery' : 'Extract lyrics & context'}</button>{/if}
  {#if result}
    {#if !result.wordCount}<p role="status">Deepgram returned no words from this source. Use an aligned isolated vocal stem and review the result before using it for your story.</p>{/if}
    <p><strong>{result.wordCount} words · {result.chunks.length} timed lyric chunks</strong></p>
    <p class="small-note">These are Deepgram's guesses from the words it heard. Click a row that is wrong to cross it out; click again to bring it back.</p>
    <dl class="cues">
      <div class="cue" class:crossed={crossed.includes('summary')}><dt>Deepgram summary</dt><dd>{#if onCrossOut}<button type="button" class="cue-text" aria-pressed={crossed.includes('summary')} title={crossed.includes('summary') ? 'Crossed out, not used. Click to bring it back.' : 'Click to cross this out.'} disabled={!available} onclick={() => toggleCue('summary')}>{result.summary || (result.model.includes('whisper') ? 'The recovery pass returned words without a story summary. Develop the interpretation in Treatment above.' : 'No summary returned. Develop the interpretation in Treatment above.')}</button>{:else}{result.summary || (result.model.includes('whisper') ? 'The recovery pass returned words without a story summary. Develop the interpretation in Treatment above.' : 'No summary returned. Develop the interpretation in Treatment above.')}{/if}</dd></div>
      <div class="cue" class:crossed={crossed.includes('topics')}><dt>Topics</dt><dd>{#if onCrossOut}<button type="button" class="cue-text" aria-pressed={crossed.includes('topics')} title={crossed.includes('topics') ? 'Crossed out, not used. Click to bring it back.' : 'Click to cross this out.'} disabled={!available} onclick={() => toggleCue('topics')}>{result.topics.join(' · ') || 'No topics returned.'}</button>{:else}{result.topics.join(' · ') || 'No topics returned.'}{/if}</dd></div>
      <div class="cue" class:crossed={crossed.includes('intent')}><dt>Intent</dt><dd>{#if onCrossOut}<button type="button" class="cue-text" aria-pressed={crossed.includes('intent')} title={crossed.includes('intent') ? 'Crossed out, not used. Click to bring it back.' : 'Click to cross this out.'} disabled={!available} onclick={() => toggleCue('intent')}>{result.intents.join(' · ') || 'No intent labels returned.'}</button>{:else}{result.intents.join(' · ') || 'No intent labels returned.'}{/if}</dd></div>
      <div class="cue" class:crossed={crossed.includes('sentiment')}><dt>Sentiment</dt><dd>{#if onCrossOut}<button type="button" class="cue-text" aria-pressed={crossed.includes('sentiment')} title={crossed.includes('sentiment') ? 'Crossed out, not used. Click to bring it back.' : 'Click to cross this out.'} disabled={!available} onclick={() => toggleCue('sentiment')}>{job?.profile === 'stack-structure-v1' ? 'Disabled for sung-lyric extraction' : result.sentiment || 'No sentiment returned.'}</button>{:else}{job?.profile === 'stack-structure-v1' ? 'Disabled for sung-lyric extraction' : result.sentiment || 'No sentiment returned.'}{/if}</dd></div>
    </dl>
    <p class="small-note">These are language cues for your story, not a finished treatment or an approval.</p>
    <details open><summary>Timed lyrics</summary>
      <div class="lyric-tools">
        {#if songUrl && vocalUrl}<div class="source" role="group" aria-label="Play from"><button type="button" aria-pressed={source === 'song'} onclick={() => { audition.stop(); source = 'song'; }}>Song</button><button type="button" aria-pressed={source === 'vocal'} onclick={() => { audition.stop(); source = 'vocal'; }}>Vocal</button></div>{/if}
        <p class="small-note">Click a time to hear that part. Click a line to fix a misheard word.</p>
      </div>
      {#if playProblem}<p role="alert" class="small-note">{playProblem}</p>{/if}
      <div class="lyric-lines">{#each groups as group, g (group.section?.id ?? 'rest')}
        <section class="lyric-group">
          {#if group.section}{@const key = 'section:' + group.section.id}<h3><button type="button" class="time" class:on={playingKey === source + ':' + key} disabled={!clipUrl} aria-label="Play {group.section.name}, {time(group.section.startMs)} to {time(group.section.endMs)}" onclick={() => hear(key, group.section!.startMs, group.section!.endMs)}><Icon name={playingKey === source + ':' + key ? 'pause' : 'play'} size={12} />{time(group.section.startMs)}–{time(group.section.endMs)}</button><span>{group.section.name}</span></h3>
          {:else if sections.length}<h3><span>Outside the sections</span></h3>{/if}
          <ol>{#each group.lines as chunk (chunk.startMs)}{@const key = 'line:' + chunk.startMs}<li>
            <button type="button" class="time" class:on={playingKey === source + ':' + key} disabled={!clipUrl} aria-label="Play line at {time(chunk.startMs)}" onclick={() => hear(key, chunk.startMs, chunk.endMs)}>{time(chunk.startMs)}–{time(chunk.endMs)}</button>
            {#if editing === chunk.startMs}<input class="line-edit" aria-label="Lyric line at {time(chunk.startMs)}" bind:value={draft} maxlength="500" use:focusField
                onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void commit(chunk.startMs, chunk.heard, chunk.text); } if (e.key === 'Escape') { e.preventDefault(); editing = null; } }}
                onblur={() => void commit(chunk.startMs, chunk.heard, chunk.text)} />
            {:else}<button type="button" class="line" disabled={!onEditLine || saving} onclick={() => begin(chunk.startMs, chunk.text)}>{chunk.text}</button>{/if}
            {#if fixed.has(chunk.startMs)}<small class="fixed">Fixed · heard “{chunk.heard}” <button type="button" class="link" disabled={saving} onclick={() => onEditLine?.(chunk.startMs, '').catch(onError)}>Undo fix</button></small>
            {:else if chunk.heard && chunk.unsure}<small>Check wording</small>{/if}
          </li>{:else}<li class="empty"><span></span><p class="small-note">No words here.</p></li>{/each}</ol>
        </section>{/each}</div></details>
    <details><summary>Transcription notes</summary>{#each result.warnings as warning,i(i)}<p>{warning}</p>{/each}</details>
  {/if}
</section>

<style>
  .lyrics-analysis { padding-block:24px; border-bottom:1px solid var(--line); margin-bottom:24px; min-width:0; }
  .heading { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; gap:12px; } h2 { margin:0; } .heading span { color:var(--muted); font-size:13px; }
  p,dd { line-height:1.6; overflow-wrap:anywhere; } dl { display:grid; grid-template-columns:140px 1fr; gap:10px 16px; } dt { color:var(--muted); } dd { margin:0; }
  progress { width:100%; height:6px; accent-color:var(--accent); } summary { cursor:pointer; padding:12px 0; } summary:focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
  .lyric-lines ol { list-style:none; padding:0; margin:0; } .lyric-lines { padding:0 4px; max-height:360px; overflow-x:hidden; overflow-y:auto; overscroll-behavior-x:none; } li { display:grid; grid-template-columns:120px minmax(0,1fr); gap:8px; border-bottom:1px solid var(--hairline-strong, var(--line)); padding:12px 0; } li small { color:var(--text-3, var(--muted)); font-size:12px; font-variant-numeric:tabular-nums; } li span { font-family:var(--mono, inherit); } li small { grid-column:2; }
  .cues { display:block; } .cue { display:grid; grid-template-columns:140px minmax(0,1fr); gap:16px; padding:5px 0; }
  .cue-text { all:unset; cursor:pointer; line-height:1.6; overflow-wrap:anywhere; text-decoration-line:line-through; text-decoration-thickness:1px; text-decoration-color:transparent; transition:text-decoration-color .15s; }
  .cue-text:hover:not(:disabled) { text-decoration-color:color-mix(in srgb, var(--accent) 55%, transparent); }
  .cue.crossed .cue-text { text-decoration-color:var(--accent); }
  .cue.crossed dt { color:var(--accent); }
  .cue-text:focus-visible { outline:2px solid var(--accent); outline-offset:3px; border-radius:4px; }
  .line { all:unset; display:block; cursor:text; line-height:1.6; border-radius:6px; padding:2px 6px; margin:-2px 0; max-width:100%; box-sizing:border-box; overflow-wrap:anywhere; }
  .line:hover:not(:disabled) { background:var(--raised, rgba(255,255,255,.05)); box-shadow:inset 0 0 0 1px var(--hairline-strong, var(--line)); }
  .line:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .line-edit { width:100%; box-sizing:border-box; min-width:0; font:inherit; line-height:1.6; padding:2px 6px; margin:-2px 0; border-radius:6px; }
  .lyric-tools { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; } .lyric-tools p { margin:0; }
  .source { display:inline-flex; border:1px solid var(--hairline-strong, var(--line)); border-radius:8px; overflow:hidden; }
  .source button { all:unset; cursor:pointer; padding:4px 12px; font-size:13px; color:var(--text-2, var(--muted)); }
  .source button[aria-pressed="true"] { background:color-mix(in srgb, var(--accent) 22%, transparent); color:var(--text, inherit); }
  .source button:focus-visible, .time:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .lyric-group h3 { display:flex; align-items:baseline; gap:12px; margin:16px 0 4px; font-size:13px; font-weight:600; }
  .lyric-group h3 span { color:var(--text-2, var(--muted)); overflow-wrap:anywhere; min-width:0; }
  .time { all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:5px; color:var(--text-3, var(--muted)); font-size:12px; font-family:var(--mono, inherit); font-variant-numeric:tabular-nums; border-radius:4px; }
  .time:hover:not(:disabled), .time.on { color:var(--accent); } .time:disabled { cursor:default; }
  li.empty p { margin:0; }
  small.fixed { color:var(--accent); } .link { all:unset; cursor:pointer; text-decoration:underline; margin-left:6px; color:var(--text-2, var(--muted)); } .link:focus-visible { outline:2px solid var(--accent); }
  @media(max-width:520px){dl{grid-template-columns:1fr;gap:6px;}.cue{grid-template-columns:1fr;gap:2px;}dd{margin-bottom:12px;}li{grid-template-columns:90px 1fr;}}
</style>

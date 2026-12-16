<script lang="ts">
  import type { components } from "./generated/api";
  import type { Project } from "./api";
  import Icon from "./Icon.svelte";
  import { time } from "./timing";
  import {
    boardFor,
    moveFrame,
    storyboardPlanProblems,
    withBoardEdit,
    type Storyboard,
  } from "./storyboards";
  import { sectionShots, shotTimeline } from "./cut-plan";
  import { Autosave, rebase, type AutosaveStatus } from "./autosave";
  import { untrack } from "svelte";

  type ProjectAction = components["schemas"]["Action"];
  type Asset = components["schemas"]["Asset"];
  let {
    project,
    urls,
    images,
    disabled,
    act,
    autosave,
  }: {
    project: Project;
    urls: Record<string, string>;
    images: Asset[];
    disabled: boolean;
    act: (value: ProjectAction, message: string) => Promise<void>;
    /** Saves without blocking the board; throws when the change is refused. */
    autosave: (value: ProjectAction) => Promise<void>;
  } = $props();

  let sectionId = $state<string | null>(null);
  const section = $derived(
    project.sections.find((s) => s.id === sectionId) ?? project.sections[0],
  );
  // The draft follows the saved board and saves itself shortly after each change; the saved key
  // carries the board itself, so switching sections never saves one board into another.
  let draft = $state<Storyboard | null>(null);
  let draftBase: Storyboard | null = null;
  let boardSave = $state<{ status: AutosaveStatus; message: string }>({ status: "saved", message: "" });
  const boardSaver = new Autosave((key) => autosave({ type: "setStoryboard", storyboard: JSON.parse(key) as Storyboard }), {
    onchange: (st) => (boardSave = st),
  });
  $effect(() => {
    const s = section;
    if (!s) return;
    const next = structuredClone($state.snapshot(boardFor(project, s.id)) as Storyboard);
    untrack(() => {
      const current = draft && draft.sectionId === s.id ? ($state.snapshot(draft) as Storyboard) : null;
      draft = current && draftBase?.sectionId === s.id ? rebase(current, draftBase, next) : next;
      draftBase = next;
      boardSaver.reset(JSON.stringify(next));
      if (JSON.stringify(draft) !== JSON.stringify(next)) boardSaver.change(JSON.stringify(draft));
    });
  });
  $effect(() => {
    const key = JSON.stringify(draft);
    untrack(() => {
      if (draft) boardSaver.change(key);
    });
  });
  function choose(id: string) {
    void boardSaver.flush();
    sectionId = id;
  }
  const saved = $derived(section ? boardFor(project, section.id) : null);
  const dirty = $derived(
    !!draft && JSON.stringify(draft) !== JSON.stringify(saved),
  );
  const locked = $derived(!!saved?.approved && !dirty);
  const lockedCount = $derived(
    project.sections.filter((s) => boardFor(project, s.id).approved).length,
  );
  const problems = $derived(storyboardPlanProblems(project));

  const shots = $derived(project.cutPlan && section ? sectionShots(project.cutPlan, section) : []);
  let copied = $state(false);
  async function copyTimeline() {
    await navigator.clipboard.writeText(shotTimeline(shots));
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  let trayOpen = $state(false);
  let trayLimit = $state(48);
  const tray = $derived(
    images
      .filter((a) => !draft?.frames.some((f) => f.assetId === a.id))
      .toReversed(),
  );

  let dragFrom = $state<number | null>(null);
  let dragAsset = $state<string | null>(null);
  let dropAt = $state<number | null>(null);

  function edit(change: Partial<Omit<Storyboard, "sectionId" | "approved">>) {
    if (draft) draft = withBoardEdit(draft, change);
  }
  function editFrame(i: number, change: { caption?: string; comment?: string }) {
    if (!draft) return;
    edit({ frames: draft.frames.map((f, j) => (j === i ? { ...f, ...change } : f)) });
  }
  function addFrame(assetId: string, at = draft?.frames.length ?? 0) {
    if (!draft || draft.frames.length >= 16) return;
    const frames = [...draft.frames];
    frames.splice(at, 0, { id: crypto.randomUUID(), assetId, caption: "", comment: "" });
    edit({ frames });
  }
  function drop(at: number) {
    if (!draft || locked) return;
    if (dragFrom !== null) edit({ frames: moveFrame(draft.frames, dragFrom, at) });
    else if (dragAsset) addFrame(dragAsset, at);
    dragFrom = dragAsset = dropAt = null;
  }
  async function lock() {
    if (section) await act({ type: "approveStoryboard", sectionId: section.id }, "Storyboard locked.");
  }
  async function unlock() {
    if (saved) await act({ type: "setStoryboard", storyboard: { ...saved, approved: false } }, "Storyboard unlocked for changes.");
  }
</script>

<div class="boards">
  <p class="board-note">
    <Icon name="review" size={16} /> Storyboards are for your check only. They are never sent to a video model.
  </p>
  <div class="board-summary">
    <span>{lockedCount} of {project.sections.length} sections locked</span>
    {#each problems as problem}<span class="subtle">{problem}</span>{/each}
  </div>

  <div class="section-strip" role="tablist" aria-label="Story sections">
    {#each project.sections as s, i (s.id)}
      {@const b = boardFor(project, s.id)}
      <button
        role="tab"
        aria-selected={s.id === section?.id}
        class:active={s.id === section?.id}
        onclick={() => choose(s.id)}
      >
        <span class="strip-index">{i + 1}</span>
        <span class="strip-name">{s.name}</span>
        <span class="strip-state" class:locked={b.approved}
          >{b.approved ? "Locked" : b.frames.length ? `${b.frames.length} frames` : "Empty"}</span
        >
      </button>
    {/each}
  </div>

  {#if section && draft}
    <div class="board-head">
      <div>
        <h2>{section.name}</h2>
        <p class="subtle">{time(section.startMs)}–{time(section.endMs)} · {section.intent}</p>
      </div>
      <div class="board-controls">
        <div class="layout-pick" role="radiogroup" aria-label="Board layout">
          {#each [2, 3, 4] as cols}
            <button
              role="radio"
              aria-checked={draft.columns === cols}
              class:active={draft.columns === cols}
              disabled={disabled || locked}
              onclick={() => edit({ columns: cols })}>{cols} across</button
            >
          {/each}
        </div>
        {#if locked}
          <span class="tag lock-tag"><Icon name="check" size={14} /> Locked</span>
          <button class="quiet" {disabled} onclick={unlock}>Unlock to change</button>
        {:else}
          <span class="save-state {boardSave.status}" role="status" aria-live="polite" title={boardSave.message || undefined}
            >{boardSave.status === "saving" ? "Saving…" : boardSave.status === "pending" ? "Unsaved changes…" : boardSave.status === "failed" ? `Not saved: ${boardSave.message}` : "Board saved"}</span
          >
          {#if boardSave.status === "failed"}<button class="quiet" {disabled} onclick={() => boardSaver.flush(JSON.stringify(draft))}>Try again</button>{/if}
          <button
            class="primary"
            disabled={disabled || dirty || !draft.frames.length}
            title={dirty ? "Locks once your changes are saved." : undefined}
            onclick={lock}>Lock board</button
          >
        {/if}
      </div>
    </div>

    <div class="cut-timing">
      {#if project.cutPlan}
        <span class="cut-label">Cut timing · {shots.length} shots · {project.cutPlan.densityPercent}% density</span>
        <div class="cut-bar" aria-label={`Shot lengths: ${shots.map((x) => (x.endS - x.startS).toFixed(1) + " s").join(", ")}`}>
          {#each shots as shot, i}<span style:flex-grow={shot.endS - shot.startS} title={`Shot ${i + 1}: ${shot.startS.toFixed(2)}–${shot.endS.toFixed(2)} s`}
              >{(shot.endS - shot.startS).toFixed(1)}</span
            >{/each}
        </div>
        <button class="quiet" onclick={copyTimeline}>{copied ? "Copied" : "Copy shot timing for the prompt"}</button>
      {:else}
        <span class="subtle">No cut timing saved yet. Set the cut density on the Story screen and save it; video prompts take their shot timings from it.</span>
      {/if}
    </div>

    <ol class="board-grid" style:--cols={draft.columns} aria-label={`${section.name} storyboard`}>
      {#each draft.frames as frame, i (frame.id)}
        <li
          class="frame"
          class:drop-target={dropAt === i}
          draggable={!locked && !disabled}
          ondragstart={() => (dragFrom = i)}
          ondragover={(e) => {
            e.preventDefault();
            dropAt = i;
          }}
          ondragleave={() => (dropAt = null)}
          ondrop={(e) => {
            e.preventDefault();
            drop(i);
          }}
          ondragend={() => (dragFrom = dropAt = null)}
        >
          <div class="frame-media">
            {#if urls[frame.assetId]}<img src={urls[frame.assetId]} alt={frame.caption || `Frame ${i + 1}`} loading="lazy" />{:else}<div
                class="frame-missing">Loading still…</div>{/if}
            <span class="frame-number">{i + 1}</span>
            {#if !locked}
              <div class="frame-tools">
                <button class="icon-btn" aria-label={`Move frame ${i + 1} earlier`} disabled={disabled || i === 0}
                  onclick={() => edit({ frames: moveFrame(draft!.frames, i, i - 1) })}>←</button
                >
                <button
                  class="icon-btn"
                  aria-label={`Move frame ${i + 1} later`}
                  disabled={disabled || i === draft.frames.length - 1}
                  onclick={() => edit({ frames: moveFrame(draft!.frames, i, i + 1) })}>→</button
                >
                <button
                  class="icon-btn"
                  aria-label={`Remove frame ${i + 1}`}
                  {disabled}
                  onclick={() => edit({ frames: draft!.frames.filter((f) => f.id !== frame.id) })}
                  ><Icon name="close" size={14} /></button
                >
              </div>
            {/if}
          </div>
          <label class="sr-only" for={`cap-${frame.id}`}>Frame {i + 1} action</label>
          <input
            id={`cap-${frame.id}`}
            class="board-caption"
            placeholder="What happens"
            value={frame.caption}
            disabled={disabled || locked}
            oninput={(e) => editFrame(i, { caption: e.currentTarget.value })}
          />
          <label class="sr-only" for={`note-${frame.id}`}>Your note on frame {i + 1}</label>
          <textarea
            id={`note-${frame.id}`}
            class="board-note"
            class:has-note={!!frame.comment}
            rows="2"
            placeholder="Add a note"
            value={frame.comment}
            disabled={disabled || locked}
            oninput={(e) => editFrame(i, { comment: e.currentTarget.value })}
          ></textarea>
        </li>
      {/each}
      {#if !locked && draft.frames.length < 16}
        <li
          class="frame drop-slot"
          class:drop-target={dropAt === draft.frames.length}
          ondragover={(e) => {
            e.preventDefault();
            dropAt = draft!.frames.length;
          }}
          ondragleave={() => (dropAt = null)}
          ondrop={(e) => {
            e.preventDefault();
            drop(draft!.frames.length);
          }}
        >
          <button class="quiet" {disabled} onclick={() => (trayOpen = true)}>+ Add stills</button>
          <span class="subtle">or drag one here</span>
        </li>
      {/if}
    </ol>

    {#if !locked}
      <details class="tray panel" bind:open={trayOpen}>
        <summary>Stills you can add ({tray.length})</summary>
        <p class="subtle">Click a still to add it at the end, or drag it onto a frame to place it there.</p>
        <div class="tray-grid">
          {#each tray.slice(0, trayLimit) as a (a.id)}
            <button
              class="tray-item"
              draggable="true"
              ondragstart={() => (dragAsset = a.id)}
              ondragend={() => (dragAsset = dropAt = null)}
              disabled={disabled || draft.frames.length >= 16}
              aria-label={`Add ${a.name}`}
              onclick={() => addFrame(a.id)}
              >{#if urls[a.id]}<img src={urls[a.id]} alt="" loading="lazy" />{/if}<span>{a.name}</span></button
            >
          {/each}
        </div>
        {#if tray.length > trayLimit}<button class="quiet" onclick={() => (trayLimit += 48)}>Show more</button>{/if}
      </details>
    {/if}
  {:else}
    <p class="subtle">Add story sections first; each section gets its own board.</p>
  {/if}
</div>

<style>
  .boards { display: grid; gap: 16px; }
  .board-note {
    display: flex; align-items: center; gap: 8px; margin: 0;
    padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px;
    font-size: 12px; color: var(--muted); background: #18181b;
  }
  .board-summary { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; }
  .section-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  @media (max-width: 720px) { .section-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .section-strip button {
    display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; min-width: 0; text-align: left;
    padding: 9px 11px; border: 1px solid var(--line); border-radius: 8px; background: #18181b; color: #f4f4f5;
  }
  .section-strip button.active { border-color: #a78bfa; background: #221d33; }
  .strip-index { grid-row: span 2; font-weight: 700; color: var(--muted); }
  .strip-name { font-size: 12px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .strip-state { font-size: 11px; color: var(--muted); }
  .strip-state.locked { color: #86efac; }
  .board-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; }
  .board-head h2 { margin: 0 0 4px; }
  .board-head p { margin: 0; }
  .board-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .layout-pick { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .layout-pick button { padding: 7px 10px; font-size: 12px; background: #18181b; color: #d4d4d8; border: 0; }
  .layout-pick button.active { background: #3b2f5c; color: #fff; }
  .lock-tag { display: inline-flex; align-items: center; gap: 4px; color: #86efac; }
  .cut-timing { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12px; }
  .cut-label { color: var(--muted); white-space: nowrap; }
  .cut-bar { display: flex; flex: 1 1 320px; min-width: 240px; height: 22px; gap: 2px; }
  .cut-bar span {
    display: grid; place-items: center; min-width: 0; overflow: hidden; border-radius: 2px;
    background: #2e2547; color: #c4b5fd; font-size: 10px; font-variant-numeric: tabular-nums;
  }
  .cut-bar span:nth-child(even) { background: #3b2f5c; }
  .board-grid {
    list-style: none; margin: 0; padding: 0; display: grid; gap: 12px;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
  }
  .frame {
    display: grid; gap: 6px; padding: 8px; border: 1px solid #3f3f46; border-radius: 8px; background: #202023;
  }
  .frame[draggable="true"] { cursor: grab; }
  .frame.drop-target { border-color: #a78bfa; box-shadow: 0 0 0 2px #a78bfa55; }
  .frame-media { position: relative; aspect-ratio: 16 / 9; background: #141416; border-radius: 5px; overflow: hidden; }
  .frame-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .frame-missing { display: grid; place-items: center; height: 100%; font-size: 11px; color: var(--muted); }
  .frame-number {
    position: absolute; left: 6px; top: 6px; min-width: 20px; padding: 1px 6px; border-radius: 4px;
    font-size: 11px; font-weight: 700; background: #000000b3; color: #fff; text-align: center;
  }
  .frame-tools { position: absolute; right: 6px; top: 6px; display: flex; gap: 4px; }
  .icon-btn {
    display: grid; place-items: center; width: 26px; height: 26px; border-radius: 5px; border: 0;
    background: #000000b3; color: #fff; font-size: 13px;
  }
  .icon-btn:hover:not(:disabled) { background: #000; }
  .icon-btn:disabled { opacity: 0.35; }
  .board-caption, .board-note {
    width: 100%; font-size: 12px; padding: 6px 8px; border: 1px solid var(--line); border-radius: 5px;
    background: #18181b; color: #f4f4f5; resize: vertical;
  }
  .board-note { color: #d4d4d8; }
  .board-note.has-note { border-color: #a78bfa88; }
  .drop-slot { place-items: center; align-content: center; min-height: 140px; border-style: dashed; text-align: center; }
  .tray summary { cursor: pointer; font-weight: 650; }
  .tray-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin: 10px 0; }
  .tray-item {
    display: grid; gap: 4px; padding: 4px; border: 1px solid var(--line); border-radius: 6px;
    background: #18181b; color: #d4d4d8; font-size: 10px; text-align: left; cursor: grab;
  }
  .tray-item img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 4px; }
  .tray-item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid #a78bfa; outline-offset: 2px; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  @media (max-width: 900px) { .board-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>

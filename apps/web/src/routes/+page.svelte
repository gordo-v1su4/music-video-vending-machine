<script lang="ts">
  import Icon, { type IconName } from "$lib/Icon.svelte";
  import { onMount, onDestroy } from "svelte";
  import {
    StudioApi,
    ApiError,
    type SessionInfo,
    type Project,
    type ProjectAction,
    type Asset,
    type Section,
    type AudioBreak,
    type TranscriptionJob,
  } from "$lib/api";
  import Transport from "$lib/Transport.svelte";
  import TakeReview from "$lib/TakeReview.svelte";
  import ProductionStudio from "$lib/ProductionStudio.svelte";
  import FirstCut from "$lib/FirstCut.svelte";
  import CutVideo from "$lib/CutVideo.svelte";
  import { pilotCut } from "$lib/pilot-cut.svelte";
  import SongAnalysis from "$lib/SongAnalysis.svelte";
  import ProcessingStack from "$lib/ProcessingStack.svelte";
  import LyricsAnalysis from "$lib/LyricsAnalysis.svelte";
  import { sectionLyrics, applyLyricEdits, extractLyricReference } from "$lib/section-lyrics";
  import CastLocations from "$lib/CastLocations.svelte";
  import ReferenceLibrary from "$lib/ReferenceLibrary.svelte";
  import SectionImpactMap from "$lib/SectionImpactMap.svelte";
  import { Autosave, rebase, type AutosaveStatus } from "$lib/autosave";
  import { sectionChangeImpact } from "$lib/section-impact";
  import Storyboards from "$lib/Storyboards.svelte";
  import { time, videoPosition } from "$lib/timing";
  import { playbackIdentity } from "$lib/playback-identity";
  import "../app.css";
  import "../polish.css";

  type View = "Story" | "References" | "Storyboard" | "Production" | "Review";
  let view = $state<View>("Story");
  const defaultOrigin =
    import.meta.env.VITE_API_ORIGIN || "http://127.0.0.1:5199";
  let origin = $state(defaultOrigin);
  let token = $state("");
  let api = $state.raw(new StudioApi(defaultOrigin));
  let connected = $state(false);
  let session = $state<SessionInfo | null>(null);
  let sessionCheck = false;
  let sessionUnverified = $state(false);
  const serverAvailable = $derived(connected && !sessionUnverified);
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let connectionEpoch = 0;
  let connecting = $state(false);
  let settingsOpen = $state(false);
  let projects = $state<Project[]>([]);
  let project = $state<Project | null>(null);
  let assets = $state<Asset[]>([]);
  let urls = $state<Record<string, string>>({});
  let name = $state("");
  let busy = $state(false);
  let upload = $state<{ name: string; index: number; total: number; phase: string; failed: boolean } | null>(null);
  let transcriptSource = $state('');
  let transcript = $state<TranscriptionJob['result']>(null);
  let vocalSourceId = $state('');
  let error = $state("");
  let sessionError = $state("");
  let notice = $state("");
  let treatment = $state("");
  let logline = $state("");
  let treatmentOpen = $state(false);
  let lyrics = $state<Project['lyrics']>(null);
  let sections = $state<Section[]>([]);
  let audioBreaks = $state<AudioBreak[]>([]);
  let videoMs = $state(0);
  let conflict = $state(false);
  const position = $derived(videoPosition(videoMs, project?.breaks ?? []));
  const currentSection = $derived(
    project?.sections.find(
      (s) => position.songMs >= s.startMs && position.songMs < s.endMs,
    ),
  );
  // Review opens on the first cut; the pilot cut also feeds the Preview panel.
  let reviewTab = $state<"cut" | "takes" | "revisions">("cut");
  $effect(() => {
    // The local review server is optional: try it once, and again only when Review opens.
    if (project && (view === "Review" || (!pilotCut.info && !pilotCut.unavailable && !pilotCut.loading))) void pilotCut.load();
  });
  // Collapsible right inspector; remembered per browser.
  let sidebarCollapsed = $state(
    (() => { try { return localStorage.getItem("mvvm.sidebarCollapsed") === "1"; } catch { return false; } })(),
  );
  function toggleSidebar() {
    sidebarCollapsed = !sidebarCollapsed;
    try { localStorage.setItem("mvvm.sidebarCollapsed", sidebarCollapsed ? "1" : "0"); } catch { /* storage unavailable */ }
  }
  let inspectorCollapsed = $state(
    (() => { try { return localStorage.getItem("mvvm.inspectorCollapsed") === "1"; } catch { return false; } })(),
  );
  function toggleInspector() {
    inspectorCollapsed = !inspectorCollapsed;
    try { localStorage.setItem("mvvm.inspectorCollapsed", inspectorCollapsed ? "1" : "0"); } catch { /* storage unavailable */ }
  }
  const masterAsset = $derived(
    assets.find((a) => a.id === project?.master?.assetId),
  );
  const imageAssets = $derived(
    assets.filter((a) => a.mediaType.startsWith("image/")),
  );
  const songAssets = $derived(
    assets.filter((a) => a.mediaType.startsWith("audio/")),
  );
  const candidateCount = $derived(
    project?.revisions.filter((r) => r.status === "candidate").length ?? 0,
  );
  const lyricAsset = $derived(songAssets.find(a => a.id === vocalSourceId) ?? masterAsset);
  // The owner's fixes to misheard lines, for the audio the transcript came from.
  const lyricFixes = $derived((project?.lyricEdits ?? []).filter((e) => e.assetId === transcriptSource));
  const alignedTranscript = $derived(transcriptSource === lyricAsset?.id &&
    (transcriptSource === masterAsset?.id || lyrics?.alignedAssetId === transcriptSource) &&
    transcript?.durationMs === project?.master?.durationMs ? applyLyricEdits(transcript, lyricFixes) : null);
  const dirty = $derived(
    !!project &&
      (treatment !== project.treatment ||
        logline !== (project.logline ?? "") ||
        JSON.stringify(lyrics ?? null) !== JSON.stringify(project.lyrics ?? null) ||
        JSON.stringify(sections) !== JSON.stringify(project.sections) ||
        JSON.stringify(audioBreaks) !== JSON.stringify(project.breaks)),
  );
  const approved = $derived(!!project?.productionApproval);
  const sectionLocked = $derived(
    !!project && (project.shots.length > 0 || project.revisions.length > 0),
  );

  // The last opened project reopens after a reload or reconnect; per browser, cleared on returning to the library.
  const LAST_PROJECT = "mvvm.lastProject";
  function rememberProject(id: string | null) {
    try {
      if (id) localStorage.setItem(LAST_PROJECT, id);
      else localStorage.removeItem(LAST_PROJECT);
    } catch { /* storage unavailable */ }
  }
  function showLibrary() {
    if (dirty || busy) return;
    rememberProject(null);
    project = null;
    assets = [];
    videoMs = 0;
    releaseUrls();
    view = "Story";
  }

  function report(e: unknown) {
    error = e instanceof Error ? e.message : "The request failed.";
    if (e instanceof ApiError && e.status === 409) conflict = true;
    if (e instanceof ApiError && e.status === 401) disconnect();
  }
  async function perform(work: () => Promise<void>) {
    if (busy || connecting) return;
    if (!serverAvailable) { error = "Sign in before saving. Your unsaved story stays in this window."; return; }
    busy = true;
    error = "";
    notice = "";
    try {
      await work();
    } catch (e) {
      report(e);
    } finally {
      busy = false;
    }
  }
  function disconnect() {
    clearTimeout(expiryTimer);
    sessionError = "";
    sessionUnverified = false;
    connectionEpoch++;
    api.close();
    session = null;
    connected = false;
    settingsOpen = true;
    releaseUrls();
  }
  async function signOut(all = false) {
    if (busy || connecting) return;
    busy = true;
    error = "";
    try {
      await api.signOut(all);
      disconnect();
      notice = "Signed out. Unsaved work stays in this window until you close it.";
    } catch (e) { report(e); }
    finally { busy = false; }
  }
  async function checkSession() {
    if (!connected || !session) return;
    if (api.sessionRemainingMs() <= 0) {
      sessionUnverified = true;
      settingsOpen = true;
      sessionError = "Your session needs verification. Reconnect to sign in again; unsaved work stays in this window.";
    }
    if (sessionCheck) return;
    const client = api;
    const startedAfterDeadline = client.sessionRemainingMs() <= 0;
    let crossedDeadline = false;
    sessionCheck = true;
    try {
      await client.currentSession();
      if (client === api) {
        crossedDeadline = !startedAfterDeadline && client.sessionRemainingMs() <= 0;
        if (!crossedDeadline) { sessionError = ""; sessionUnverified = false; }
        else sessionUnverified = true;
      }
    }
    catch (e) {
      if (client === api && connected) {
        if (e instanceof ApiError && e.status === 401) report(e);
        else if (!sessionUnverified) sessionError = e instanceof Error ? e.message : "Session check failed. Retrying shortly.";
      }
    }
    finally {
      sessionCheck = false;
      if (crossedDeadline && client === api) void checkSession();
    }
  }
  async function connect() {
    if (connecting || busy) return;
    const address = origin.replace(/\/+$/, "");
    if (dirty && address !== api.origin) {
      error = "Save or discard your story before changing studio servers.";
      return;
    }
    connecting = true;
    error = "";
    const epoch = ++connectionEpoch;
    const bootstrap = token;
    token = "";
    let next: StudioApi | undefined;
    try {
      next = await StudioApi.connect(address, bootstrap);
      const list = await next.projects();
      if (epoch !== connectionEpoch) { next.close(); return; }
      const sameStudio = address === api.origin;
      api.close();
      releaseUrls();
      if (!sameStudio) { project = null; assets = []; videoMs = 0; }
      api = next;
      session = next.session;
      clearTimeout(expiryTimer);
      if (session) expiryTimer = setTimeout(() => void checkSession(), next.sessionRemainingMs());
      projects = list;
      connected = true;
      sessionUnverified = false;
      sessionError = "";
      settingsOpen = false;
      notice = "Connected to your studio.";
      // Preserve the old revision and local draft; stale saves still conflict.
      if (project) await loadMedia(assets);
    } catch (e) {
      next?.close();
      if (epoch === connectionEpoch) {
        if (!connected || next === api) { disconnect(); report(e); }
        else error = e instanceof Error ? e.message : "Could not connect to the proposed studio. Your existing connection is still available.";
      }
    } finally {
      connecting = false;
    }
    if (connected && !project && epoch === connectionEpoch) {
      let last: string | null = null;
      try { last = localStorage.getItem(LAST_PROJECT); } catch { /* storage unavailable */ }
      if (last && projects.some((p) => p.id === last)) await openProject(last);
    }
  }
  function releaseUrls() {
    Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
    urls = {};
  }
  function replaceProject(saved: Project) {
    if (!project || playbackIdentity(project) !== playbackIdentity(saved))
      videoMs = 0;
    project = saved;
  }
  function adopt(saved: Project) {
    replaceProject(saved);
    treatment = saved.treatment;
    logline = saved.logline ?? "";
    treatmentOpen = !saved.treatment.trim();
    lyrics = saved.lyrics ? { ...saved.lyrics } : null;
    sections = saved.sections.map((s) => ({ ...s }));
    audioBreaks = saved.breaks.map((b) => ({ ...b }));
    projects = [...projects.filter((p) => p.id !== saved.id), saved];
    conflict = false;
  }
  async function loadMedia(list: Asset[]) {
    const client = api;
    const epoch = connectionEpoch;
    const results = await Promise.allSettled(
      list
        .filter(
          (a) =>
            !urls[a.id] &&
            (a.mediaType.startsWith("audio/") ||
              a.mediaType.startsWith("image/")),
        )
        .map(async (a) => ({ id: a.id, url: await client.blob(a) })),
    );
    for (const result of results) {
      if (epoch !== connectionEpoch || !connected) {
        if (result.status === "fulfilled") URL.revokeObjectURL(result.value.url);
        continue;
      }
      if (result.status === "fulfilled")
        urls = { ...urls, [result.value.id]: result.value.url };
      else if (result.reason instanceof ApiError && result.reason.status === 401) report(result.reason);
      else error = "Some imported media could not be previewed. Reload the project to retry.";
    }
  }
  async function openProject(id: string) {
    await perform(async () => {
      const [saved, list] = await Promise.all([
        api.project(id),
        api.assets(id),
      ]);
      if (project?.id !== saved.id) releaseUrls();
      transcript = null;
      transcriptSource = '';
      adopt(saved);
      rememberProject(saved.id);
      assets = list;
      upload = null;
      // Restore the best persisted lyric result without changing the production master.
      const transcripts = await Promise.allSettled(list.filter(a => a.mediaType.startsWith('audio/')).map(a => api.transcription(id, a.id)));
      const recovered = transcripts.flatMap(r => r.status === 'fulfilled' && r.value ? [r.value] : []).sort((a,b) => (b.result?.wordCount ?? 0) - (a.result?.wordCount ?? 0) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      vocalSourceId = saved.lyrics?.alignedAssetId ?? recovered[0]?.assetId ?? '';
      for (const result of transcripts) if (result.status === 'rejected' && result.reason instanceof ApiError && result.reason.status === 401) report(result.reason);
      await loadMedia(list);
    });
  }
  async function createProject() {
    if (!name.trim()) return;
    await perform(async () => {
      const saved = await api.create(name.trim());
      releaseUrls();
      assets = [];
      adopt(saved);
      name = "";
    });
  }
  async function action(
    value: ProjectAction,
    message = "Saved to your project.",
  ) {
    if (!project) return;
    // Through the same queue as autosave, keeping any story draft that is still being saved.
    await perform(async () => {
      await autosaveAction(value);
      notice = message;
    });
  }
  /**
   * Autosave path: no busy flag (fields stay usable), one save at a time across the app,
   * and edits typed while a save is in flight survive it. Errors are thrown to the caller.
   */
  let saveChain: Promise<unknown> = Promise.resolve();
  function quietly<T>(work: () => Promise<T>): Promise<T> {
    const run = saveChain.then(async () => {
      if (!serverAvailable || connecting) throw new Error("Not connected. Your changes stay in this window until the studio reconnects.");
      try {
        return await work();
      } catch (e) {
        report(e);
        throw e;
      }
    });
    saveChain = run.catch(() => {});
    return run;
  }
  function rebaseStory(before: Project, saved: Project) {
    replaceProject(saved);
    treatment = rebase(treatment, before.treatment, saved.treatment);
    logline = rebase(logline, before.logline ?? "", saved.logline ?? "");
    lyrics = rebase(lyrics ?? null, before.lyrics ?? null, saved.lyrics ?? null);
    sections = rebase(sections, before.sections, saved.sections).map((s) => ({ ...s }));
    audioBreaks = rebase(audioBreaks, before.breaks, saved.breaks).map((b) => ({ ...b }));
    projects = [...projects.filter((p) => p.id !== saved.id), saved];
  }
  async function autosaveAction(value: ProjectAction) {
    await quietly(async () => {
      if (!project) return;
      const before = project;
      rebaseStory(before, await api.action(before, value));
    });
  }
  async function saveStory() {
    await quietly(async () => {
      if (!project) return;
      // Sequential revision-aware saves; each one keeps drafts typed in the meantime.
      const draft = { logline, treatment, lyrics: lyrics ?? null, sections: $state.snapshot(sections), breaks: $state.snapshot(audioBreaks) };
      const steps: ProjectAction[] = [];
      if (JSON.stringify(draft.lyrics) !== JSON.stringify(project.lyrics ?? null)) steps.push({ type: "setLyrics", lyrics: draft.lyrics });
      if (draft.logline !== (project.logline ?? "")) steps.push({ type: "setLogline", text: draft.logline });
      if (draft.treatment !== project.treatment) steps.push({ type: "setTreatment", text: draft.treatment });
      if (JSON.stringify(draft.sections) !== JSON.stringify(project.sections)) steps.push({ type: "setSections", sections: draft.sections });
      if (JSON.stringify(draft.breaks) !== JSON.stringify(project.breaks)) steps.push({ type: "setBreaks", breaks: draft.breaks });
      for (const step of steps) {
        const before: Project = project!;
        rebaseStory(before, await api.action(before, step));
      }
    });
  }
  const storyKey = $derived(JSON.stringify([logline, treatment, lyrics ?? null, sections, audioBreaks]));
  let storySave = $state<{ status: AutosaveStatus; message: string }>({ status: "saved", message: "" });
  const storyAutosave = new Autosave(() => saveStory(), { onchange: (s) => (storySave = s) });
  // What the drafted sections would do downstream; a change that deletes work waits for the owner.
  const impact = $derived(
    project && JSON.stringify(sections) !== JSON.stringify(project.sections)
      ? sectionChangeImpact({ ...project, durationMs: project.master?.durationMs ?? 0 }, sections)
      : null,
  );
  const impactHeld = $derived(!!impact && (impact.blocked || impact.losses.length > 0));
  $effect(() => {
    const key = storyKey;
    if (!project) return;
    if (!dirty) storyAutosave.reset(key);
    else if (impactHeld)
      storyAutosave.hold(key, impact?.blocked ? "Not saved: this would delete a locked storyboard." : "Waiting for you to confirm the section change.");
    else storyAutosave.change(key);
  });
  function undoSections() {
    if (project) sections = project.sections.map((s) => ({ ...s }));
  }
  async function importLyricReference(file?: File) {
    if (!file || !project || busy) return;
    const projectId = project.id;
    try {
      if (file.size > 1_000_000) throw new Error('Choose a lyric text file smaller than 1 MB.');
      const text = extractLyricReference(await file.text());
      if (new TextEncoder().encode(text).length > 100_000) throw new Error('Lyric wording must be under 100 KB.');
      if (project?.id !== projectId) return;
      lyrics = { text, sourceName: file.name, alignedAssetId: lyrics?.alignedAssetId ?? null };
      notice = 'Wording added to your draft. Its export timestamps are not used. It saves with your story.';
    } catch (e) { report(e); }
  }
  async function importFiles(files: FileList | null) {
    if (!files || !project) return;
    const selected = Array.from(files);
    await perform(async () => {
      try {
        for (const [index, file] of selected.entries()) {
          upload = { name: file.name, index: index + 1, total: selected.length, phase: 'Uploading and validating audio / media', failed: false };
          const asset = await api.upload(project!.id, file);
          assets = [...assets, asset];
          upload = { ...upload, phase: 'Saved · preparing playback' };
          await loadMedia([asset]);
        }
        upload = null;
        notice = 'Files saved. Follow each audio file in Processing for analysis progress.';
      } catch (e) {
        if (upload) upload = { ...upload, failed: true };
        throw e;
      }
    });
  }
  function addSection() {
    if (!project?.master || sectionLocked) return;
    const startMs = sections.at(-1)?.endMs ?? 0;
    const endMs = project?.master?.durationMs ?? startMs + 30000;
    sections = [
      ...sections,
      {
        id: crypto.randomUUID(),
        name: `Section ${sections.length + 1}`,
        startMs,
        endMs: Math.max(startMs + 1000, endMs),
        intent: "",
      },
    ];
  }
  function addBreak() {
    audioBreaks = [
      ...audioBreaks,
      {
        id: crypto.randomUUID(),
        kind: "insertion",
        songStartMs: 0,
        durationMs: 3000,
        assetId: null,
      },
    ];
  }
  onMount(() => {
    void connect();
    const timer = setInterval(() => void checkSession(), 15000);
    return () => clearInterval(timer);
  });
  onDestroy(() => { clearTimeout(expiryTimer); connectionEpoch++; api.close(); releaseUrls(); });
</script>

<svelte:head
  ><title>{project ? `${project.name} — ` : ""}Music Video Vending Machine</title
  ><meta
    name="description"
    content="A private studio for turning a song and a story into a narrative music video."
  /></svelte:head
>

<a class="skip-link" href="#studio-content">Skip to workspace</a>
<div class="studio-shell" class:sidebar-collapsed={sidebarCollapsed}>
  <aside class="sidebar">
    <button
      class="sidebar-toggle"
      aria-expanded={!sidebarCollapsed}
      title={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
      onclick={toggleSidebar}
      ><Icon name="chevron" size={16} /><span class="sr-only">{sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}</span></button
    >
    <button
      onclick={showLibrary}
      disabled={dirty || busy}
      class="brand"
      aria-label="Music Video Vending Machine project library"
      ><span class="brand-icon" aria-hidden="true">m<span>vv</span>m</span><span
        >Music Video<br />Vending Machine</span
      ></button
    >
    <div class="project-switcher">
      <label for="project-select">Your studio</label>
      <select
        id="project-select"
        value={project?.id ?? ""}
        disabled={!serverAvailable || busy || dirty}
        onchange={(e) => {
          if (e.currentTarget.value) void openProject(e.currentTarget.value);
        }}
      >
        <option value="">Choose a project</option>
        {#each projects as item (item.id)}<option value={item.id}
            >{item.name}</option
          >{/each}
      </select>
      {#if dirty}<small>{impactHeld ? "Confirm or undo the section change before switching." : "Saving your story before switching…"}</small>{/if}
      {#if project}<button
          class="quiet full"
          disabled={dirty || busy}
          onclick={showLibrary}>+ New project</button
        >{/if}
    </div>
    <nav aria-label="Studio views">
      {#each ["Story", "References", "Storyboard", "Production", "Review"] as item, i (item)}
        <button
          class:active={view === item}
          aria-current={view === item ? "page" : undefined}
          onclick={() => (view = item as View)}
          title={sidebarCollapsed ? item : undefined}
          ><span class="nav-glyph" aria-hidden="true"
            ><Icon
              name={(["story", "image", "board", "production", "review"] as IconName[])[
                i
              ]}
            /></span
          ><span class="nav-label">{item}</span>{#if item === "Review" && candidateCount}<span
              class="nav-count">{candidateCount}</span
            >{/if}</button
        >
      {/each}
    </nav>
    <div class="sidebar-note">
      <span class="little-orbit" aria-hidden="true"></span>
      <p>A song is the beginning.<br />The story is yours.</p>
    </div>
    <button
      class="connection"
      aria-expanded={settingsOpen || !connected}
      aria-controls="connection-settings"
      onclick={() => (settingsOpen = !settingsOpen)}
      ><span class:connected={serverAvailable} class="dot"></span>{sessionUnverified
        ? "Verify your session"
        : connected
        ? "Studio connected"
        : "Connect your studio"}<span aria-hidden="true"
        ><Icon name="settings" /></span
      ></button
    >
  </aside>

  <main id="studio-content" tabindex="-1">
    <header class="topbar">
      <div>
        <span class="breadcrumb"
          >{project?.name ?? "Your next music video"}</span
        ><span class="crumb-slash">/</span><strong>{view}</strong>
      </div>
      <div class="topbar-actions">
        {#if project}<span class="revision">Revision {project.revision}</span
          ><button
            class="quiet"
            disabled={!serverAvailable || connecting || busy || dirty}
            onclick={() => openProject(project!.id)}>Reload saved</button
          >{/if}<span class="private-badge">Private studio</span>
      </div>
    </header>
    {#if error || sessionError}<div class="banner error" role="alert">
        <span>{error || sessionError}</span>{#if conflict && project}<button
            onclick={() => openProject(project!.id)}
            >Discard drafts & reload</button
          >{/if}<button
          class="dismiss"
          aria-label="Dismiss error"
          onclick={() => { error = ""; sessionError = ""; }}><Icon name="close" size={18} /></button
        >
      </div>{/if}
    {#if notice}<div class="banner success" role="status">
        {notice}<button
          class="dismiss"
          aria-label="Dismiss notification"
          onclick={() => (notice = "")}><Icon name="close" size={18} /></button
        >
      </div>{/if}

    {#if settingsOpen || !connected}
      <section class="connection-panel" id="connection-settings">
        <div>
          <h2>Connect to your studio</h2>
          <p>Use the address of your private music-video server.</p>
        </div>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <label
            >Server address<input
              type="url"
              bind:value={origin}
              required
            /></label
          ><label
            >Studio access key<input
              type="password"
              bind:value={token}
              autocomplete="off"
              placeholder="Required outside local development"
            /></label
          ><button class="primary" disabled={connecting || busy}
            >{connecting ? "Connecting…" : "Connect studio"}</button
          >
        </form>
        <small>Your access key creates a 12-hour session. Credentials stay in memory and are cleared when you close this window.</small>
        {#if connected}
          <div class="session-controls">
            <p>{session ? `Signed in until ${new Date(session.expiresAt).toLocaleString()}.` : "Connected to local development."}</p>
            <button disabled={busy || connecting} onclick={() => void signOut()}>Sign out</button>
            {#if session}<button disabled={busy || connecting} onclick={() => void signOut(true)}>Sign out all devices</button>{/if}
          </div>
        {/if}
      </section>
    {/if}

    {#if !project}
      <div class="welcome">
        <div class="welcome-copy">
          <h1>Let your song<br />become a story.</h1>
          <p>
            Bring in a track. Find its characters, places, and moments. Shape a
            film around what you hear.
          </p>
          <form
            class="create-form"
            onsubmit={(e) => {
              e.preventDefault();
              void createProject();
            }}
          >
            <label for="project-name">Start a new film</label>
            <div>
              <input
                id="project-name"
                bind:value={name}
                placeholder="Give your project a name"
                required
                maxlength="160"
                disabled={!serverAvailable || busy}
              /><button
                class="primary"
                disabled={!serverAvailable || busy || !name.trim()}
                >Create project</button
              >
            </div>
          </form>
          {#if !connected}<p class="subtle">
              Connect your studio above to create or open a project.
            </p>{/if}
        </div>
        <div class="welcome-frame" aria-hidden="true">
          <div class="frame-inner">
            <span class="frame-corner tl"></span><span class="frame-corner tr"
            ></span><span class="frame-corner bl"></span><span
              class="frame-corner br"
            ></span>
            <div class="light-beam"></div>
            <span class="frame-poem"
              >Every song<br />has a world<br />inside it.</span
            ><span class="frame-caption"
              >A canvas waiting for your first frame</span
            >
          </div>
          <div class="film-leader">
            <span></span><span></span><span></span><span></span><span
            ></span><span></span><span></span><span></span>
          </div>
        </div>
      </div>
      {#if connected && projects.length}<section class="recent-projects">
          <h2>Continue a film</h2>
          <div>
            {#each projects as item (item.id)}<button
                onclick={() => openProject(item.id)}
                disabled={busy}
                ><span class="project-thumb" aria-hidden="true"
                  ><Icon name="story" /></span
                ><strong>{item.name}</strong><span class="subtle"
                  >Revision {item.revision}</span
                ><span aria-hidden="true"><Icon name="arrow" /></span></button
              >{/each}
          </div>
        </section>{/if}
    {:else}
      <div class="workspace" class:inspector-collapsed={inspectorCollapsed}>
        <section class="canvas-column">
          <div class="view-heading">
            <div>
              <h1>
                {view === "Story"
                  ? "The world of your song"
                  : view === "References"
                    ? "Find your visual language"
                    : view === "Storyboard"
                      ? "See the film before it moves"
                      : view === "Production"
                      ? "From intention to footage"
                      : "Make every moment count"}
              </h1>
              <p>
                {view === "Story"
                  ? "A living treatment, one scene at a time."
                  : view === "References"
                    ? "Give the story faces, places, and a point of view."
                    : view === "Storyboard"
                      ? "Arrange, annotate and lock each section's board."
                      : view === "Production"
                      ? "Approved inputs. Local generation. Visible progress."
                      : "Compare candidates before changing your active cut."}
              </p>
            </div>
            {#if view === "Story"}<div class="button-row">
                {#if dirty}<button
                    class="quiet"
                    disabled={busy}
                    onclick={() => {
                      if (project) adopt(project);
                    }}>Discard drafts</button
                  >{/if}<span
                  class="save-state {storySave.status}"
                  role="status"
                  aria-live="polite"
                  title={storySave.message || undefined}
                  >{#if storySave.status === "saving"}Saving…{:else if storySave.status === "pending"}Unsaved changes…{:else if storySave.status === "held"}Not saved yet{:else if storySave.status === "failed"}Not saved{:else}Saved · revision {project.revision}{/if}</span
                >{#if storySave.status === "failed" && !impactHeld}<button
                    class="quiet"
                    disabled={!serverAvailable || connecting || conflict}
                    onclick={() => storyAutosave.flush(storyKey)}>Try again</button
                  >{/if}
              </div>{/if}
          </div>
          {#if view === "Story" && impactHeld && impact}
            <SectionImpactMap
              blocked={impact.blocked}
              losses={impact.losses}
              map={impact.map}
              onundo={undoSections}
              onconfirm={() => storyAutosave.flush(storyKey)}
              onstoryboard={() => (view = "Storyboard")}
            />
          {/if}
          {#if view === "Story" && storySave.status === "failed" && storySave.message}
            <p class="save-error" role="alert">Not saved: {storySave.message}</p>
          {/if}
          {#if view === "Story"}
            <div class="story-canvas">
              <article class="treatment-paper logline-paper">
                <div class="paper-heading">
                  <span class="paper-icon" aria-hidden="true"><Icon name="note" /></span>
                  <h2><label for="logline">Logline</label></h2>
                  <textarea
                    id="logline"
                    class="logline"
                    bind:value={logline}
                    maxlength="200"
                    rows="1"
                    autocomplete="off"
                    placeholder="Write the film in one sentence"
                    onkeydown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                    oninput={() => (logline = logline.replace(/\s*\n\s*/g, " "))}
                  ></textarea>
                  {#if logline.length > 160}<span class="subtle">{logline.length} / 200</span>{/if}
                </div>
              </article>
              <details class="treatment-paper treatment-drawer" bind:open={treatmentOpen}>
                <summary class="paper-heading">
                  <span class="paper-icon" aria-hidden="true"
                    ><Icon name="story" /></span
                  >
                  <h2>Treatment</h2>
                  {#if !treatmentOpen && treatment.trim()}<span class="treatment-peek">{treatment.trim()}</span>{/if}
                  <span class="subtle">{treatment.trim().split(/\s+/).filter(Boolean).length} words</span>
                  <span class="chev" aria-hidden="true"></span>
                </summary>
                <label class="sr-only" for="treatment">Story treatment</label
                ><textarea
                  id="treatment"
                  bind:value={treatment}
                  placeholder="What happens in this film? Start with a character, a place, or a feeling. Describe the journey the song takes us on."
                  rows="7"></textarea>
                <div class="paper-foot">
                  <span>Your direction stays in your hands.</span><span
                    class="subtle"
                    >{treatment.trim().split(/\s+/).filter(Boolean).length} words</span
                  >
                </div>
              </details>
              {#if masterAsset}
                {#key `${project.id}:${masterAsset.id}`}
                  <SongAnalysis client={api} projectId={project.id} asset={masterAsset} source={urls[masterAsset.id]} lyrics={alignedTranscript?.chunks ?? []} available={serverAvailable && !connecting} locked={dirty || busy || sectionLocked} hasSections={sections.length > 0}
                    savedCutPlan={project.cutPlan ?? null}
                    replaceWarning={(() => {
                      const named = sections.filter((s) => s.intent.trim()).length;
                      const boards = project.storyboards?.length ?? 0;
                      const parts = [named ? `${named} story sections have beats written` : "", boards ? `${boards} storyboards would be dropped when you save` : ""].filter(Boolean);
                      return parts.length ? parts.join(", and ") + "." : "";
                    })()}
                    onSaveCutPlan={(plan) => autosaveAction({ type: "setCutPlan", cutPlan: plan })}
                    onError={(e) => { if (e instanceof ApiError && e.status === 401) report(e); }}
                    onUse={(result) => {
                      if (dirty || busy || sectionLocked || !serverAvailable) return;
                      sections = result.sections.map((s) => ({ id: crypto.randomUUID(), name: s.originalLabel, startMs: s.startMs, endMs: s.endMs, intent: "" }));
                      notice = "Detected sections added to your draft. Listen, adjust, and save when ready.";
                    }} />
                  <label for="lyric-source">Lyrics audio source</label>
                  <select id="lyric-source" value={lyricAsset?.id ?? ''} disabled={!serverAvailable || busy} onchange={(e) => { vocalSourceId = e.currentTarget.value; transcript = null; }}>
                    {#each songAssets as audio (audio.id)}<option value={audio.id}>{audio.name}</option>{/each}
                  </select>
                  <p class="small-note">For sung lyrics, import an aligned vocal stem and select it here. This keeps the song master unchanged.</p>
                  {#if lyricAsset && lyricAsset.id !== masterAsset.id}
                    <label class="lyric-alignment"><input type="checkbox"
                      checked={lyrics?.alignedAssetId === lyricAsset.id}
                      disabled={busy || lyricAsset.durationMs !== masterAsset.durationMs}
                      onchange={(e) => { lyrics = { text: lyrics?.text ?? '', sourceName: lyrics?.sourceName ?? '', alignedAssetId: e.currentTarget.checked ? lyricAsset.id : null }; }} />
                      This vocal starts at song time 0 and stays aligned with the master</label>
                    <p class="small-note">Confirm alignment to place words on the cards. Matching duration alone does not prove synchronization.</p>
                  {/if}
                  {#if lyricAsset}{#key lyricAsset.id}<LyricsAnalysis client={api} projectId={project.id} asset={lyricAsset} available={serverAvailable && !connecting}
                    edits={(project.lyricEdits ?? []).filter((e) => e.assetId === lyricAsset.id)}
                    sections={sections} songUrl={masterAsset ? urls[masterAsset.id] : ''} vocalUrl={urls[lyricAsset.id] ?? ''}
                    crossed={(project.crossedCues ?? []).filter((c) => c.assetId === lyricAsset.id).map((c) => c.cue)}
                    onEditLine={(startMs, text) => autosaveAction({ type: "setLyricLine", assetId: lyricAsset.id, startMs, text })}
                    onCrossOut={(cue, crossed) => autosaveAction({ type: "crossOutCue", assetId: lyricAsset.id, cue, crossed })}
                    onResult={(result) => { transcriptSource = lyricAsset.id; transcript = result; }}
                    onError={(e) => { if (e instanceof ApiError && e.status === 401) report(e); }} />{/key}{/if}
                {/key}
              {/if}
              <details class="lyric-reference">
                <summary>Lyric wording reference{lyrics?.sourceName ? ` · ${lyrics.sourceName}` : ''}</summary>
                <p class="small-note">Your source wording is kept separately from recovered timing. Unlocated lines remain here; they are not assigned an invented timestamp.</p>
                <label for="lyric-file">Import lyric text</label>
                <input id="lyric-file" type="file" accept=".txt,text/plain" disabled={busy} onchange={(e) => { void importLyricReference(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
                <label for="lyric-wording">Reference lyrics</label>
                <textarea id="lyric-wording" rows="10" value={lyrics?.text ?? ''} disabled={busy}
                  oninput={(e) => { lyrics = { text: e.currentTarget.value, sourceName: lyrics?.sourceName ?? 'Entered wording', alignedAssetId: lyrics?.alignedAssetId ?? null }; }}></textarea>
              </details>
              <div class="section-heading">
                <h2>Story sections</h2>
                <button
                  class="quiet"
                  onclick={addSection}
                  disabled={busy || !project.master || sectionLocked}
                  >+ Add section</button
                >
              </div>
              {#if sectionLocked}<p class="small-note">
                  Section editing is locked once footage or revisions exist in
                  this release.
                </p>{/if}
              <div class="section-grid">
                {#each sections as section, i (section.id)}{@const cue = sectionLyrics(section, alignedTranscript)}<article
                    class="section-card"
                  >
                    <div class="section-card-top">
                      <span class="section-number"
                        >{String(i + 1).padStart(2, "0")}</span
                      ><label class="sr-only" for={`section-${section.id}`}
                        >Section name</label
                      ><input
                        id={`section-${section.id}`}
                        bind:value={section.name}
                        disabled={sectionLocked}
                        placeholder="Section name"
                      /><button
                        class="icon-button"
                        aria-label={`Remove ${section.name}`}
                        disabled={sectionLocked}
                        onclick={() =>
                          (sections = sections.filter(
                            (s) => s.id !== section.id,
                          ))}><Icon name="close" size={18} /></button
                      >
                    </div>
                    <div class="section-times">
                      <label
                        >Start (seconds)<input
                          type="number"
                          min="0"
                          step="0.001"
                          value={section.startMs / 1000}
                          disabled={sectionLocked}
                          oninput={(e) =>
                            (section.startMs = Math.round(
                              Number(e.currentTarget.value) * 1000,
                            ))}
                        /></label
                      ><label
                        >End (seconds)<input
                          type="number"
                          min="0"
                          step="0.001"
                          value={section.endMs / 1000}
                          disabled={sectionLocked}
                          oninput={(e) =>
                            (section.endMs = Math.round(
                              Number(e.currentTarget.value) * 1000,
                            ))}
                        /></label
                      >
                    </div>
                    <div class="section-lyrics">
                      <strong>Lyrics in this section</strong>
                      {#if cue.text}
                        <p>{cue.text}</p>
                        <small>{time(cue.startMs ?? 0)}–{time(cue.endMs ?? 0)} · Recovered timing{cue.needsReview ? ' · Check wording' : ''}</small>
                      {:else}<p class="small-note">{alignedTranscript ? 'No timed words detected here. This may be an instrumental passage or a transcription gap.' : 'Select aligned lyric audio to place recovered words here.'}</p>{/if}
                    </div>
                    <label for={`intent-${section.id}`}
                      >Story beat · editable draft</label
                    ><textarea
                      id={`intent-${section.id}`}
                      rows="3"
                      bind:value={section.intent}
                      disabled={sectionLocked}
                      placeholder="What changes in this moment?"></textarea>
                    <div class="section-state">
                      <span class="dot amber"></span>Awaiting footage
                    </div>
                  </article>{:else}<div class="empty-inline">
                    <p>
                      Give the song a beginning, a turning point, and somewhere
                      to arrive.
                    </p>
                    {#if !project.master}<p>
                        Import and select a song master before timing your
                        sections.
                      </p>{/if}
                    <button
                      class="quiet"
                      onclick={addSection}
                      disabled={!project.master || sectionLocked}
                      >Add the first section</button
                    >
                  </div>{/each}
              </div>
              <details class="breaks">
                <summary
                  >Dramatic audio breaks <span
                    >{audioBreaks.length
                      ? `${audioBreaks.length} planned`
                      : "Optional"}</span
                  ></summary
                >
                <p>
                  Insert pauses the song and extends the film. Cutout mutes the
                  song while its time continues.
                </p>
                {#each audioBreaks as item (item.id)}<div class="break-row">
                    <label
                      >Behavior<select bind:value={item.kind}
                        ><option value="insertion">Insert pause</option><option
                          value="cutout">Mute interval</option
                        ></select
                      ></label
                    ><label
                      >Song start (s)<input
                        type="number"
                        min="0"
                        value={item.songStartMs / 1000}
                        oninput={(e) =>
                          (item.songStartMs = Math.round(
                            Number(e.currentTarget.value) * 1000,
                          ))}
                      /></label
                    ><label
                      >Duration (s)<input
                        type="number"
                        min="0.001"
                        step="0.001"
                        value={item.durationMs / 1000}
                        oninput={(e) =>
                          (item.durationMs = Math.round(
                            Number(e.currentTarget.value) * 1000,
                          ))}
                      /></label
                    ><label
                      >Dialogue / SFX<select bind:value={item.assetId}
                        ><option value={null}>Silence</option
                        >{#each songAssets as asset (asset.id)}<option
                            value={asset.id}>{asset.name}</option
                          >{/each}</select
                      ></label
                    ><button
                      class="icon-button"
                      aria-label="Remove audio break"
                      onclick={() =>
                        (audioBreaks = audioBreaks.filter(
                          (b) => b.id !== item.id,
                        ))}><Icon name="close" size={18} /></button
                    >
                  </div>{/each}<button class="quiet" onclick={addBreak}
                  >+ Add audio break</button
                >
              </details>
            </div>
          {:else if view === "References"}
            <ReferenceLibrary
              {project}
              {urls}
              images={imageAssets}
              disabled={!serverAvailable || connecting || busy}
              act={action}
            />
            <details class="cast-editor">
              <summary>Edit names, looks and which sheet or plate each one uses</summary>
              <CastLocations
                {project}
                {urls}
                disabled={!serverAvailable || connecting || busy}
                act={action}
                autosave={autosaveAction}
              />
            </details>
          {:else if view === "Storyboard"}
            <Storyboards
              {project}
              {urls}
              images={imageAssets}
              disabled={!serverAvailable || connecting || busy}
              act={action}
              autosave={autosaveAction}
            />
          {:else if view === "Production"}
            <article class="panel approval-panel">
              <div class="section-heading">
                <h2>Production approval</h2>
                <span class:approved class="status-pill"
                  >{approved ? "Approved inputs" : "Approval needed"}</span
                >
              </div>
              <p>
                Approve the exact saved inputs below. Editing them will require
                a fresh approval.
              </p>
              <dl class="approval-details">
                <div>
                  <dt>Song master</dt>
                  <dd>
                    {masterAsset?.name ?? "Choose a master"}{project.master
                      ?.approved
                      ? " · Approved"
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>Treatment</dt>
                  <dd>
                    {project.treatment.trim()
                      ? `${project.treatment.length} characters saved`
                      : "Write the treatment"}
                  </dd>
                </div>
                <div>
                  <dt>Structure</dt>
                  <dd>
                    {project.sections.length} sections / {project.references
                      .length} references / {project.breaks.length} audio breaks
                  </dd>
                </div>
                <div>
                  <dt>Generation route</dt>
                  <dd>Local only. No paid fallback.</dd>
                </div>
                <div>
                  <dt>Resource allowance</dt>
                  <dd>Up to 3 attempts per shot, including replacements.</dd>
                </div>
              </dl>
              <button
                class="primary"
                disabled={!serverAvailable || connecting || busy ||
                  dirty ||
                  approved ||
                  !project.master?.approved ||
                  !project.treatment.trim() ||
                  !project.sections.length}
                onclick={() =>
                  action(
                    { type: "approveProduction", localAttemptsPerShot: 3 },
                    "Production inputs approved. Generation requires a verified local worker.",
                  )}
                >{approved
                  ? "Inputs approved"
                  : "Approve these production inputs"}</button
              >{#if dirty}<p class="subtle">
                  Your story is still saving. Approve production once it is saved.
                </p>{/if}
            </article>
            <h2 class="journey-heading">Local production journey</h2>
            <p class="subtle">
              The pilot's approved packet, prompts, SwarmUI renders, review and
              Keep decisions. Renders start from presets in SwarmUI's Generate
              tab; this view collects their receipts.
            </p>
            {#if masterAsset}
              <SongAnalysis client={api} projectId={project.id} asset={masterAsset} source={urls[masterAsset.id]}
                lyrics={alignedTranscript?.chunks ?? []} available={serverAvailable && !connecting} locked hasSections={sections.length > 0}
                focus={{ startMs: 229285, endMs: 263663 }}
                onError={(e) => { if (e instanceof ApiError && e.status === 401) report(e); }}
                onUse={() => {}} />
            {/if}
            <ProductionStudio embedded />
            {#if project.shots.length}<h2>Shot coverage</h2>
              <div class="shot-list">
                {#each project.shots as shot (shot.id)}<article
                    class="shot-row"
                  >
                    <div>
                      <strong>{shot.intent || "Untitled shot"}</strong><small
                        >{time(shot.startMs)}–{time(shot.endMs)} · {shot.attempts}/3
                        attempts</small
                      >
                    </div>
                    <span class="tag">{shot.status}</span><button
                      class="quiet"
                      disabled={!serverAvailable || connecting || busy || dirty}
                      onclick={() =>
                        action({
                          type: "pinShot",
                          shotId: shot.id,
                          pinned: !shot.pinned,
                        })}>{shot.pinned ? "Unpin shot" : "Pin shot"}</button
                    >
                  </article>{/each}
              </div>{/if}
          {:else}
            <div class="review-tabs" role="tablist" aria-label="Review">
              {#each [["cut", "First cut"], ["takes", "Take review"], ["revisions", "Revisions"]] as [id, label] (id)}
                <button
                  role="tab"
                  aria-selected={reviewTab === id}
                  class:active={reviewTab === id}
                  onclick={() => (reviewTab = id as typeof reviewTab)}>{label}</button
                >
              {/each}
            </div>
            {#if reviewTab === "cut"}
              <FirstCut onReviewTakes={() => (reviewTab = "takes")} />
            {:else if reviewTab === "takes"}
              <TakeReview embedded />
            {:else}
            <article class="panel review-summary">
              <div>
                <h2>
                  {candidateCount
                    ? `${candidateCount} candidate${candidateCount === 1 ? "" : "s"} to consider`
                    : "Room for a better cut"}
                </h2>
                <p>
                  Candidates stay separate until you choose Keep. Your active
                  edit remains safe.
                </p>
              </div>
              <span class="review-ring" aria-hidden="true"
                ><Icon name="review" /></span
              >
            </article>
            {#each project.revisions as revision (revision.id)}<article
                class="panel revision-card"
              >
                <div class="section-heading">
                  <h2>{revision.label}</h2>
                  <span class="tag">{revision.status}</span>
                </div>
                <p>
                  {revision.shots.length} shots · {revision.shots.filter(
                    (s) => s.pinned,
                  ).length} pinned · {revision.shots.filter(
                    (s) => s.status === "gap",
                  ).length} gaps
                </p>
                {#if revision.status === "candidate"}<div class="button-row">
                    <button
                      class="primary"
                      disabled={!serverAvailable || connecting || busy || dirty}
                      onclick={() =>
                        action(
                          { type: "keepRevision", revisionId: revision.id },
                          "Candidate kept as the active cut.",
                        )}>Keep candidate</button
                    ><button
                      class="quiet"
                      disabled={!serverAvailable || connecting || busy || dirty}
                      onclick={() =>
                        action({
                          type: "rejectRevision",
                          revisionId: revision.id,
                        })}>Reject</button
                    >
                  </div>{:else if revision.status === "archived"}<button
                    class="quiet"
                    disabled={!serverAvailable || connecting || busy || dirty}
                    onclick={() =>
                      action(
                        { type: "restoreRevision", revisionId: revision.id },
                        "Restored as a new candidate. Choose Keep to make it active.",
                      )}>Restore as candidate</button
                  >{/if}
              </article>{:else}<div class="empty-inline spacious">
                <span aria-hidden="true"><Icon name="production" /></span>
                <h2>Your first cut will arrive here.</h2>
                <p>
                  Generate and assemble footage before comparing revisions. No
                  review or technical checks have run yet.
                </p>
              </div>{/each}
            <div class="export-note">
              <h2>Finished export</h2>
              <p>
                Export becomes available when the selected range has accepted
                footage and passing technical checks. This project currently
                provides a timed story preview.
              </p>
              <span class="tag">1280 × 720 · 24 fps · H.264 / AAC</span>
            </div>
            {/if}
          {/if}
        </section>

        <aside class="inspector" aria-label="Preview and project files">
          <button
            class="inspector-toggle"
            aria-expanded={!inspectorCollapsed}
            aria-controls="inspector-body"
            title="Hide preview panel"
            onclick={toggleInspector}
            ><Icon name="chevron" size={16} /><span class="sr-only">Hide preview panel</span></button
          >
          <div class="inspector-body" id="inspector-body" hidden={inspectorCollapsed}>
          {#if pilotCut.info?.exists}
            {@const cut = pilotCut.info}
            <div class="preview-heading">
              <h2>Preview</h2>
              <span class="tag">Pilot cut</span>
            </div>
            <CutVideo compact url={cut.url} songStartMs={cut.songStartMs} durationMs={cut.durationMs} />
          {:else}
          <div class="preview-heading">
            <h2>Preview</h2>
            <span class="tag">Story placeholder</span>
          </div>
          <div class="preview-frame">
            <div class="preview-corners" aria-hidden="true"></div>
            <span class="preview-symbol" aria-hidden="true"
              ><Icon name="production" /></span
            ><strong>{currentSection?.name ?? "Your film starts here"}</strong>
            <p>
              {currentSection?.intent ||
                "Add story sections to preview their intentions alongside the song."}
            </p>
            <small>Unrendered story frame</small>
          </div>
          {/if}
          <section class="master-panel">
            <div class="section-heading">
              <h2>Song master</h2>
              {#if project.master?.approved}<span
                  class="dot connected"
                  title="Approved"
                ></span>{/if}
            </div>
            {#if masterAsset}<strong class="filename">{masterAsset.name}</strong
              >
              <p class="subtle">
                {time(project.master?.durationMs ?? 0)} · {project.master
                  ?.approved
                  ? "Approved master"
                  : "Awaiting your approval"}
              </p>{:else}<p>
                Import your song, then choose the recording this film will
                follow.
              </p>{/if}<label class="sr-only" for="master-select"
              >Choose song master</label
            ><select
              id="master-select"
              value={project.master?.assetId ?? ""}
              disabled={!serverAvailable || connecting || busy || dirty || project.revisions.length > 0}
              onchange={(e) => {
                const asset = assets.find(
                  (a) => a.id === e.currentTarget.value,
                );
                if (asset && asset.durationMs)
                  void action({
                    type: "setMaster",
                    assetId: asset.id,
                    durationMs: asset.durationMs,
                  });
              }}
              ><option value="">Select imported audio</option
              >{#each songAssets as asset (asset.id)}<option
                  value={asset.id}
                  disabled={!asset.durationMs}
                  >{asset.name}{!asset.durationMs
                    ? " (duration unavailable)"
                    : ""}</option
                >{/each}</select
            >{#if project.master && !project.master.approved}<button
                class="primary full"
                disabled={!serverAvailable || connecting || busy || dirty}
                onclick={() =>
                  action(
                    { type: "approveMaster" },
                    "Song approved as the production master.",
                  )}>Approve this master</button
              >{/if}
            <p class="small-note">
              Analysis appears in Story after you select a master. Detected sections remain suggestions until you edit and save them.
            </p>
          </section>
          <section class="asset-panel">
            {#key project.id}<ProcessingStack client={api} projectId={project.id} {assets} available={serverAvailable && !connecting} {upload}
              onError={(e) => { if (e instanceof ApiError && e.status === 401) report(e); }} />{/key}
            <div class="section-heading">
              <h2>Source files</h2>
              <span class="subtle">{assets.length}</span>
            </div>
            <label class="import-zone" class:disabled={!serverAvailable || connecting || busy}
              ><input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.wav,.mp3,.flac,.ogg,.mp4,.webm,.mov"
                multiple
                disabled={!serverAvailable || connecting || busy}
                onchange={(e) => {
                  void importFiles(e.currentTarget.files);
                  e.currentTarget.value = "";
                }}
              /><span aria-hidden="true"><Icon name="upload" /></span><strong
                >{upload && !upload.failed ? "Uploading…" : "Import files"}</strong
              ><small>Audio, images, or clips · 128 MiB per file</small></label
            >
            <div class="asset-list">
              {#each assets as asset (asset.id)}<div class="asset">
                  <span class="asset-type"
                    ><Icon
                      name={asset.mediaType.startsWith("audio/")
                        ? "audio"
                        : asset.mediaType.startsWith("image/")
                          ? "image"
                          : "story"}
                    /></span
                  >
                  <div>
                    <strong title={asset.name}>{asset.name}</strong><small
                      >{(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB · Original
                      preserved</small
                    >
                  </div>
                </div>{/each}
            </div>
            <small class="small-note"
              >Audio stems remain source files until alignment is verified. MIDI
              intake is not available yet. Lyrics can be extracted from the selected master in Story.</small
            >
          </section>
        </div>
        </aside>
        {#if inspectorCollapsed}<button class="inspector-tab" aria-controls="inspector-body" aria-expanded="false" onclick={toggleInspector}
            ><span class="inspector-tab-bar" aria-hidden="true"></span><span class="inspector-tab-label">Preview</span></button
          >{/if}
      </div>
      <!-- Only project/audio mapping changes replace playback. Story, reference,
           approval and pin saves keep the active media session and playhead. -->
      {#key playbackIdentity(project)}<Transport
          {project}
          {urls}
          bind:videoMs
        />{/key}
    {/if}
  </main>
</div>

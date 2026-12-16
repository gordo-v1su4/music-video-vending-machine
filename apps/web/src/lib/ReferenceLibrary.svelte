<script lang="ts">
  import Icon from "./Icon.svelte";
  import FullSizeViewer, { type ViewerItem } from "./FullSizeViewer.svelte";
  import type { Asset, Project, ProjectAction, Reference } from "./api";
  import { characterCards, headshotView, pendingReviews, referenceSections, sheetSizeProblem, type PendingReview } from "./review";
  import { referenceUsers } from "./references";

  type Section = "sheets" | "plates" | "other" | "originals";
  let {
    project,
    urls,
    images,
    disabled,
    act,
  }: {
    project: Project;
    urls: Record<string, string>;
    images: Asset[];
    disabled: boolean;
    act: (value: ProjectAction, message: string) => Promise<void>;
  } = $props();

  const groups = $derived(referenceSections(project));
  const cards = $derived(characterCards(project));
  const pending = $derived(pendingReviews(project));
  const reviewed = $derived(new Set(project.reviewedReferenceIds ?? []));
  const byRef = (id: string) => project.references.find((r) => r.id === id);
  const plateOf = (refId: string) => (project.locations ?? []).find((l) => l.plateReferenceIds.includes(refId));
  const waiting = $derived(pending.filter((p) => !p.reviewed).length);
  const pendingSummary = $derived(
    (["sheet", "plate", "keyframe"] as const)
      .map((kind) => [kind, pending.filter((p) => p.kind === kind).length] as const)
      .filter(([, n]) => n)
      .map(([kind, n]) => `${n} ${kind === "sheet" ? "sheet" : kind === "plate" ? "plate" : "keyframe"}${n === 1 ? "" : "s"}`)
      .join(" · "),
  );

  // ---- Full-size viewer, single or batch ----
  let viewer = $state<{ items: ViewerItem[]; start: number; batch: boolean } | null>(null);
  function toItem(p: PendingReview): ViewerItem {
    const r = byRef(p.referenceId);
    return {
      referenceId: p.referenceId,
      src: r ? urls[r.assetId] : undefined,
      title: p.label,
      detail: r?.description || r?.name || "",
      kind: p.kind,
      reviewed: reviewed.has(p.referenceId),
      approved: false,
      approve: p.approve
        ? {
            action: p.approve,
            label: p.kind === "sheet" ? "Approve sheet" : "Approve plate",
            message: `${p.label} ${p.kind === "sheet" ? "sheet" : "plate"} approved.`,
          }
        : null,
    };
  }
  function referenceItem(r: Reference): ViewerItem {
    const fromPending = pending.find((p) => p.referenceId === r.id && p.approve);
    if (fromPending) return toItem(fromPending);
    const character = cards.find((c) => c.character.looks.some((l) => l.sheetReferenceIds.includes(r.id)));
    const location = plateOf(r.id);
    return {
      referenceId: r.id,
      src: urls[r.assetId],
      title: r.name,
      detail: r.description,
      kind: character ? "sheet" : location ? "plate" : "keyframe",
      // Original art is look-only: opening it records nothing.
      reviewed: r.role === "inspiration" && !character && !location ? true : reviewed.has(r.id),
      approved: character ? character.approved : location ? location.approved : false,
      approve: null,
    };
  }
  // Keep open viewer items in step with the saved project (review marks, approvals).
  const liveItems = $derived(
    viewer?.items.map((i) => {
      const r = byRef(i.referenceId);
      const look = (project.characters ?? []).flatMap((c) => c.looks).find((l) => i.approve?.action.type === "approveLook" && "lookId" in i.approve.action && l.id === i.approve.action.lookId);
      const loc = (project.locations ?? []).find((l) => i.approve?.action.type === "approveLocation" && "locationId" in i.approve.action && l.id === i.approve.action.locationId);
      return { ...i, src: r ? urls[r.assetId] : i.src, reviewed: reviewed.has(i.referenceId), approved: look?.approved ?? loc?.approved ?? i.approved };
    }) ?? [],
  );
  function openReference(r: Reference) {
    viewer = { items: [referenceItem(r)], start: 0, batch: false };
  }
  function openBatch() {
    const items = pending.map(toItem);
    const firstUnseen = items.findIndex((i) => !i.reviewed);
    viewer = { items, start: Math.max(0, firstUnseen), batch: true };
  }
  async function review(referenceId: string) {
    await act({ type: "reviewReference", referenceId }, "");
  }
  async function approve(item: ViewerItem) {
    if (item.approve) await act(item.approve.action, item.approve.message);
  }

  // ---- Character drawer: hover previews, click pins ----
  let drawerId = $state<string | null>(null);
  let pinned = $state(false);
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  const drawer = $derived(cards.find((c) => c.character.id === drawerId) ?? null);
  function hoverOpen(id: string) {
    clearTimeout(hoverTimer);
    if (pinned) return;
    hoverTimer = setTimeout(() => (drawerId = id), 180);
  }
  function hoverClose() {
    clearTimeout(hoverTimer);
    if (!pinned) hoverTimer = setTimeout(() => (drawerId = null), 260);
  }
  function pin(id: string) {
    clearTimeout(hoverTimer);
    if (drawerId === id && pinned) {
      drawerId = null;
      pinned = false;
    } else {
      drawerId = id;
      pinned = true;
    }
  }
  function closeDrawer() {
    drawerId = null;
    pinned = false;
  }

  // ---- Measured sheet sizes, to flag any that are not the house size ----
  let sizes = $state<Record<string, string | null>>({});
  function measured(e: Event, ref: Reference) {
    const img = e.currentTarget as HTMLImageElement;
    sizes[ref.id] = sheetSizeProblem(img.naturalWidth, img.naturalHeight);
  }

  // ---- Add a reference into its section ----
  let adding = $state<Section | null>(null);
  let form = $state({ asset: "", name: "", description: "", target: "new", role: "inspiration" as Reference["role"] });
  const freeImages = $derived(images.filter((a) => !project.references.some((r) => r.assetId === a.id)).toReversed());
  function startAdd(section: Section) {
    adding = adding === section ? null : section;
    form = { asset: "", name: "", description: "", target: "new", role: section === "originals" ? "inspiration" : section === "other" ? "exact" : "inspiration" };
  }
  async function submitAdd() {
    const section = adding;
    if (!section || !form.asset || !form.name.trim()) return;
    const id = crypto.randomUUID();
    const name = form.name.trim();
    await act(
      { type: "addReference", reference: { id, assetId: form.asset, name, role: section === "originals" ? "inspiration" : section === "other" ? form.role : "exact", description: form.description } },
      section === "originals" ? "Added to original art." : section === "other" ? "Reference added." : "",
    );
    if (!project.references.some((r) => r.id === id)) return; // the add was refused; the error is shown
    if (section === "sheets") {
      const characters = structuredClone($state.snapshot(project.characters ?? []));
      const [characterId, lookId] = form.target.split("/");
      const c = characters.find((x) => x.id === characterId);
      const look = c?.looks.find((l) => l.id === lookId);
      if (c && look) {
        look.sheetReferenceIds = [...look.sheetReferenceIds, id];
        look.approved = false;
      } else {
        characters.push({ id: crypto.randomUUID(), name, description: form.description, looks: [{ id: crypto.randomUUID(), name: "First look", hair: "", costume: "", sheetReferenceIds: [id], approved: false }] });
      }
      await act({ type: "setCharacters", characters }, `Sheet added to Characters. Open it at full size to review it.`);
    } else if (section === "plates") {
      const locations = structuredClone($state.snapshot(project.locations ?? []));
      const l = locations.find((x) => x.id === form.target);
      if (l) {
        l.plateReferenceIds = [...l.plateReferenceIds, id];
        l.approved = false;
      } else {
        locations.push({ id: crypto.randomUUID(), name, description: form.description, plateReferenceIds: [id], approved: false });
      }
      await act({ type: "setLocations", locations }, `Plate added to Locations. Open it at full size to review it.`);
    }
    adding = null;
  }

  let confirmRemoveId = $state<string | null>(null);
  async function remove(id: string) {
    await act({ type: "removeReference", referenceId: id }, "Reference removed.");
    confirmRemoveId = null;
  }

  function status(refId: string, approved: boolean) {
    if (approved) return { label: "Approved", tone: "ok" };
    if (reviewed.has(refId)) return { label: "Seen · ready to approve", tone: "ready" };
    return { label: "Needs review", tone: "wait" };
  }
</script>

{#snippet addForm(section: Section)}
  <form class="add-inline" onsubmit={(e) => { e.preventDefault(); void submitAdd(); }}>
    <label>Image<select bind:value={form.asset} required>
        <option value="">Choose an imported image</option>
        {#each freeImages as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
      </select></label>
    {#if section === "sheets"}
      <label>Sheet for<select bind:value={form.target}>
          <option value="new">A new Character</option>
          {#each project.characters ?? [] as c (c.id)}{#each c.looks as l (l.id)}<option value={`${c.id}/${l.id}`}>{c.name}: {l.name}</option>{/each}{/each}
        </select></label>
    {:else if section === "plates"}
      <label>Plate for<select bind:value={form.target}>
          <option value="new">A new Location</option>
          {#each project.locations ?? [] as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
        </select></label>
    {:else if section !== "originals"}
      <label>How should it guide the film?<select bind:value={form.role}>
          <option value="inspiration">Inspiration: a visual direction</option>
          <option value="exact">Exact constraint: preserve these details</option>
        </select></label>
    {/if}
    <label>{section === "sheets" && form.target === "new" ? "Character name" : section === "plates" && form.target === "new" ? "Location name" : "Name"}<input
        bind:value={form.name}
        required
        placeholder={section === "sheets" ? "Juliet house sheet (teal slip dress)" : section === "plates" ? "The Bridge plate" : "Keyframe: the touch"}
      /></label>
    <label class="wide">What matters in it?<textarea bind:value={form.description} rows="2"></textarea></label>
    <div class="add-actions">
      <button class="primary" disabled={disabled || !form.asset || !form.name.trim()}>Add to {section === "sheets" ? "Character sheets" : section === "plates" ? "Location plates" : "other references"}</button>
      <button class="quiet" type="button" onclick={() => (adding = null)}>Cancel</button>
    </div>
  </form>
{/snippet}

{#snippet sectionHead(section: Section, title: string, count: number, note: string)}
  <div class="lib-head">
    <div>
      <h2>{title} <span class="n">{count}</span></h2>
      <p>{note}</p>
    </div>
    <button class="quiet" type="button" aria-expanded={adding === section} {disabled} onclick={() => startAdd(section)}>
      {adding === section ? "Close" : "+ Add"}
    </button>
  </div>
  {#if adding === section}{@render addForm(section)}{/if}
{/snippet}

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && drawer && !viewer) closeDrawer(); }} />

{#if pending.length}
  <div class="review-alert" role="status">
    <span class="dot" aria-hidden="true"></span>
    <div>
      <strong>{pending.length} waiting for your review</strong>
      <span>{pendingSummary}{waiting ? ` · ${waiting} not opened at full size yet` : " · all seen, ready to approve"}</span>
    </div>
    <button class="primary" type="button" onclick={openBatch}>Review all</button>
  </div>
{/if}

<section class="lib" aria-labelledby="sheets-heading">
  {@render sectionHead("sheets", "Character sheets", cards.length, "Headshot from each house sheet. Hover for the full sheet, click to keep it open.")}
  <div class="headshots">
    {#each cards as card (card.character.id)}
      {@const view = headshotView(card.group)}
      {@const st = status(card.sheet?.id ?? "", card.approved)}
      <button
        type="button"
        class="headshot"
        class:open={drawerId === card.character.id}
        class:wide={card.group}
        aria-expanded={drawerId === card.character.id}
        aria-controls="character-drawer"
        onpointerenter={() => hoverOpen(card.character.id)}
        onpointerleave={hoverClose}
        onfocus={() => hoverOpen(card.character.id)}
        onblur={hoverClose}
        onclick={() => pin(card.character.id)}
      >
        <span class="face" style:aspect-ratio={view.aspect}>
          {#if card.sheet && urls[card.sheet.assetId]}<img
              src={urls[card.sheet.assetId]}
              alt=""
              loading="lazy"
              decoding="async"
              style:object-position={view.position}
              onload={(e) => card.sheet && measured(e, card.sheet)}
            />{:else}<span class="ph">No sheet yet</span>{/if}
          {#if !card.approved}<span class="badge {st.tone}">{st.label}</span>{/if}
          {#if card.sheet && sizes[card.sheet.id]}<span class="badge flag" title={sizes[card.sheet.id] ?? ""}>Size differs</span>{/if}
        </span>
        <span class="name">{card.character.name}</span>
      </button>
    {:else}
      <p class="empty">No Characters yet. Add a sheet to start one.</p>
    {/each}
  </div>
</section>

{#if drawer}
  {@const sheet = drawer.sheet}
  <aside
    id="character-drawer"
    class="drawer"
    aria-label={`${drawer.character.name}, full sheet`}
    onpointerenter={() => clearTimeout(hoverTimer)}
    onpointerleave={hoverClose}
    onfocusin={() => clearTimeout(hoverTimer)}
  >
    <header>
      <h2>{drawer.character.name}</h2>
      <button class="quiet icon" type="button" aria-label="Close" onclick={closeDrawer}><Icon name="close" size={18} /></button>
    </header>
    {#if sheet}
      <button type="button" class="sheet" onclick={() => openReference(sheet)} aria-label={`Open ${sheet.name} at full size`}>
        {#if urls[sheet.assetId]}<img src={urls[sheet.assetId]} alt={sheet.description || sheet.name} />{/if}
        <span class="open-hint">Open at full size</span>
      </button>
      <p class="sheet-name">{sheet.name}{#if sizes[sheet.id]}<strong class="flag"> · {sizes[sheet.id]}</strong>{/if}</p>
    {/if}
    <p class="desc">{drawer.character.description}</p>
    {#each drawer.character.looks as look (look.id)}
      {@const seen = look.sheetReferenceIds.length > 0 && look.sheetReferenceIds.every((id) => reviewed.has(id))}
      <div class="look">
        <h3>{look.name} <span class="tag" class:ok={look.approved}>{look.approved ? "Sheet approved" : seen ? "Seen · ready" : "Needs review"}</span></h3>
        {#if look.hair}<p><b>Hair</b> {look.hair}</p>{/if}
        {#if look.costume}<p><b>Costume</b> {look.costume}</p>{/if}
        {#if !look.approved}
          <button
            class="primary"
            type="button"
            disabled={disabled || !seen}
            onclick={() => act({ type: "approveLook", lookId: look.id }, `${drawer.character.name}: ${look.name} sheet approved.`)}>Approve sheet</button
          >
          {#if !seen}<p class="hint">Open the sheet at full size first.</p>{/if}
        {/if}
      </div>
    {/each}
  </aside>
{/if}

<section class="lib" aria-labelledby="plates-heading">
  {@render sectionHead("plates", "Location plates", groups.plates.length, "Each plate keeps a place's layout, materials and light. Click to review at full size.")}
  <div class="plates">
    {#each groups.plates as r (r.id)}
      {@const loc = plateOf(r.id)}
      {@const st = status(r.id, !!loc?.approved)}
      <button type="button" class="plate" onclick={() => openReference(r)}>
        <span class="frame">
          {#if urls[r.assetId]}<img src={urls[r.assetId]} alt="" loading="lazy" decoding="async" />{:else}<span class="ph">Image unavailable</span>{/if}
          {#if !loc?.approved}<span class="badge {st.tone}">{st.label}</span>{/if}
        </span>
        <span class="name">{loc?.name ?? r.name}</span>
      </button>
    {:else}
      <p class="empty">No Location plates yet.</p>
    {/each}
  </div>
</section>

<section class="lib" aria-labelledby="other-heading">
  {@render sectionHead("other", "Keyframes and other references", groups.other.length, "Exact frames and details to keep, apart from sheets and plates.")}
  <div class="plates">
    {#each groups.other as r (r.id)}
      {@const st = status(r.id, false)}
      <div class="plate other">
        <button type="button" class="frame-button" onclick={() => openReference(r)} aria-label={`Open ${r.name} at full size`}>
          <span class="frame">
            {#if urls[r.assetId]}<img src={urls[r.assetId]} alt="" loading="lazy" decoding="async" />{:else}<span class="ph">Image unavailable</span>{/if}
            <span class="badge {reviewed.has(r.id) ? 'ok' : st.tone}">{reviewed.has(r.id) ? "Seen" : "Needs review"}</span>
          </span>
        </button>
        <span class="name">{r.name}</span>
        <div class="row">
          <span class="tag">{r.role === "exact" ? "Exact constraint" : "Inspiration"}</span>
          {#if referenceUsers(r.id, project).length === 0}
            {#if confirmRemoveId === r.id}
              <button class="danger" type="button" {disabled} onclick={() => remove(r.id)}>Confirm remove</button>
              <button class="quiet" type="button" onclick={() => (confirmRemoveId = null)}>Cancel</button>
            {:else}
              <button class="quiet" type="button" {disabled} aria-label={`Remove reference ${r.name}`} onclick={() => (confirmRemoveId = r.id)}>Remove</button>
            {/if}
          {/if}
        </div>
      </div>
    {:else}
      <p class="empty">No other references yet.</p>
    {/each}
  </div>
</section>

<section class="lib" aria-labelledby="originals-heading">
  {@render sectionHead("originals", "Original art", groups.originals.length, "Your source images: the look everything above is matched to. Click one to see it full size.")}
  <div class="originals">
    {#each groups.originals as r (r.id)}
      <div class="original">
        <button type="button" class="frame-button" onclick={() => openReference(r)} aria-label={`Open ${r.name} at full size`} title={r.name}>
          {#if urls[r.assetId]}<img src={urls[r.assetId]} alt="" loading="lazy" decoding="async" />{:else}<span class="ph">Unavailable</span>{/if}
        </button>
        {#if confirmRemoveId === r.id}
          <span class="row"><button class="danger" type="button" {disabled} onclick={() => remove(r.id)}>Remove</button><button class="quiet" type="button" onclick={() => (confirmRemoveId = null)}>Keep</button></span>
        {:else}
          <button class="x" type="button" {disabled} aria-label={`Remove ${r.name} from original art`} title="Remove from original art" onclick={() => (confirmRemoveId = r.id)}>×</button>
        {/if}
      </div>
    {:else}
      <p class="empty">No original art yet. Import images, then add them here.</p>
    {/each}
  </div>
</section>

{#if viewer}
  <FullSizeViewer
    items={liveItems}
    start={viewer.start}
    batch={viewer.batch}
    {disabled}
    onreview={review}
    onapprove={approve}
    onclose={() => (viewer = null)}
  />
{/if}

<style>
  .review-alert {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 16px;
    margin-bottom: 26px;
    border-radius: 12px;
    border: 1px solid rgb(214 190 145 / 34%);
    background: rgb(214 190 145 / 8%);
  }
  .review-alert > div { flex: 1; display: grid; gap: 2px; }
  .review-alert strong { color: #f1e3c4; font-size: 14px; }
  .review-alert span { color: var(--text-2); font-size: 12px; }
  .review-alert .dot { width: 9px; height: 9px; border-radius: 50%; background: #d6be91; box-shadow: 0 0 0 4px rgb(214 190 145 / 16%); flex: none; }

  .lib { margin-bottom: 34px; }
  .lib-head { display: flex; justify-content: space-between; align-items: end; gap: 16px; margin-bottom: 14px; }
  .lib-head h2 { margin: 0 0 4px; font-size: 17px; }
  .lib-head p { margin: 0; font-size: 12px; color: var(--text-3); }
  .lib-head button { white-space: nowrap; flex: none; }
  .n { font-family: var(--mono); font-size: 12px; color: var(--text-3); font-weight: 500; margin-left: 4px; }

  /* Every card is the same height; width follows the image: a headshot panel is 1021×1520, a group sheet 2688×1520. */
  .headshots { --card-h: 150px; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 14px; }
  .headshots .headshot { width: calc(var(--card-h) * 1021 / 1520); }
  .headshots .headshot.wide { width: calc(var(--card-h) * 2688 / 1520); }
  .headshot, .plate {
    display: grid;
    gap: 8px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .face, .frame {
    position: relative;
    display: block;
    overflow: hidden;
    border-radius: 10px;
    border: 1px solid var(--hairline-strong);
    background: var(--raised);
    transition: border-color 160ms var(--ease), transform 220ms var(--ease), box-shadow 220ms var(--ease);
  }
  .face img, .frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .frame { aspect-ratio: 16 / 9; }
  .headshot:hover .face, .headshot.open .face, .plate:hover .frame, .frame-button:hover .frame {
    border-color: var(--accent-line);
    transform: translateY(-2px);
    box-shadow: 0 14px 30px -18px rgb(0 0 0 / 90%);
  }
  .headshot:focus-visible .face, .plate:focus-visible .frame, .frame-button:focus-visible .frame { outline: 2px solid var(--accent); outline-offset: 2px; }
  .headshot:focus-visible, .plate:focus-visible, .frame-button:focus-visible { outline: none; }
  .name { font-size: 13px; font-weight: 600; color: var(--text); }
  .ph { display: grid; place-items: center; height: 100%; min-height: 80px; font-size: 12px; color: var(--text-3); }
  .badge {
    position: absolute;
    left: 8px;
    bottom: 8px;
    font-size: 11px;
    padding: 3px 7px;
    border-radius: 6px;
    background: rgb(10 10 12 / 82%);
    border: 1px solid rgb(214 190 145 / 40%);
    color: #f1e3c4;
  }
  .badge.ready { border-color: rgb(167 139 250 / 45%); color: var(--accent-strong); }
  .badge.ok { border-color: rgb(166 203 187 / 40%); color: #cfe6dc; }
  .badge.flag { left: auto; right: 8px; top: 8px; bottom: auto; border-color: #f87171; color: #fecaca; }

  .plates { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
  .plate.other { cursor: default; }
  .originals { display: flex; flex-wrap: wrap; gap: 8px; }
  .original { position: relative; }
  .original .frame-button { display: block; height: 72px; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); padding: 0; background: #111; cursor: zoom-in; }
  .original img { height: 100%; width: auto; display: block; }
  .original .frame-button:hover, .original .frame-button:focus-visible { border-color: var(--accent); outline: none; }
  .original .x { position: absolute; top: 3px; right: 3px; width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 0; background: rgba(0,0,0,.65); color: #fff; font-size: 13px; line-height: 20px; opacity: 0; cursor: pointer; }
  .original:hover .x, .original .x:focus-visible { opacity: 1; }
  .original .row { position: absolute; inset: auto 3px 3px 3px; display: flex; gap: 4px; }
  .original .row button { font-size: 11px; height: 22px; padding: 0 6px; }
  .frame-button { padding: 0; border: 0; background: none; cursor: pointer; display: block; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .empty { color: var(--text-3); font-size: 13px; }

  .drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(560px, 92vw);
    z-index: 40;
    overflow-y: auto;
    padding: 20px 22px 28px;
    background: var(--surface);
    border-left: 1px solid var(--hairline-strong);
    box-shadow: -24px 0 60px -20px rgb(0 0 0 / 70%);
    animation: slide 280ms var(--ease);
  }
  @keyframes slide { from { transform: translateX(32px); opacity: 0; } }
  .drawer header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .drawer h2 { margin: 0; font-size: 20px; }
  .icon { display: inline-grid; place-items: center; padding: 6px; }
  .sheet { position: relative; display: block; width: 100%; padding: 0; border: 1px solid var(--hairline-strong); border-radius: 10px; overflow: hidden; background: var(--raised); cursor: zoom-in; }
  .sheet img { display: block; width: 100%; aspect-ratio: 2688 / 1520; object-fit: cover; }
  .sheet:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .open-hint { position: absolute; right: 8px; bottom: 8px; font-size: 11px; padding: 3px 8px; border-radius: 6px; background: rgb(10 10 12 / 82%); color: var(--text); }
  .sheet-name { font-size: 12px; color: var(--text-3); margin: 8px 0 0; }
  .desc { font-size: 14px; line-height: 1.55; color: var(--text); margin: 14px 0; }
  .look { border-top: 1px solid var(--hairline); padding-top: 14px; margin-top: 14px; }
  .look h3 { display: flex; justify-content: space-between; align-items: center; margin: 0 0 8px; font-size: 14px; }
  .look p { font-size: 13px; margin: 0 0 6px; color: var(--text-2); }
  .look b { color: var(--text-3); font-weight: 600; margin-right: 6px; }
  .look .primary { margin-top: 8px; }
  .hint { font-size: 12px; color: var(--text-3); }
  .tag.ok { color: #cfe6dc; }
  .flag { color: #fecaca; }

  .add-inline {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    padding: 16px;
    margin-bottom: 18px;
    border: 1px solid var(--hairline-strong);
    border-radius: 12px;
    background: var(--panel);
  }
  .add-inline label { display: grid; gap: 6px; font-size: 12px; color: var(--text-2); }
  .add-inline .wide { grid-column: 1 / -1; }
  .add-actions { grid-column: 1 / -1; display: flex; gap: 8px; }
  @media (max-width: 760px) {
    .add-inline { grid-template-columns: 1fr; }
    .headshots { --card-h: 120px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .drawer { animation: none; }
    .face, .frame { transition: none; }
  }
</style>

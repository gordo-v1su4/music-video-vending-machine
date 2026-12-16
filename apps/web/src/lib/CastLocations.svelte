<script lang="ts">
  import type { components } from "./generated/api";
  import type { Project } from "./api";
  import { lookReadiness, type Character, type Look } from "./looks";
  import { locationReadiness, withEdit, type Location } from "./locations";
  import { Autosave, rebase, type AutosaveStatus } from "./autosave";
  import { untrack } from "svelte";

  type ProjectAction = components["schemas"]["Action"];
  let {
    project,
    urls,
    disabled,
    act,
    autosave,
  }: {
    project: Project;
    urls: Record<string, string>;
    disabled: boolean;
    act: (value: ProjectAction, message: string) => Promise<void>;
    /** Saves without blocking the form; throws when the change is refused. */
    autosave: (value: ProjectAction) => Promise<void>;
  } = $props();

  // Drafts follow the saved project and save themselves shortly after each change.
  // Edits typed while a save is in flight are kept (rebase) and saved next.
  let characters = $state<Character[]>([]);
  let locations = $state<Location[]>([]);
  let charactersBase: Character[] = [];
  let locationsBase: Location[] = [];
  let characterSave = $state<{ status: AutosaveStatus; message: string }>({ status: "saved", message: "" });
  let locationSave = $state<{ status: AutosaveStatus; message: string }>({ status: "saved", message: "" });
  const characterSaver = new Autosave(() => autosave({ type: "setCharacters", characters: $state.snapshot(characters) as Character[] }), {
    onchange: (s) => (characterSave = s),
  });
  const locationSaver = new Autosave(() => autosave({ type: "setLocations", locations: $state.snapshot(locations) as Location[] }), {
    onchange: (s) => (locationSave = s),
  });
  $effect(() => {
    const next = structuredClone($state.snapshot(project.characters ?? []) as Character[]);
    untrack(() => {
      characters = rebase($state.snapshot(characters) as Character[], charactersBase, next);
      charactersBase = next;
      characterSaver.reset(JSON.stringify(next));
    });
  });
  $effect(() => {
    const next = structuredClone($state.snapshot(project.locations ?? []) as Location[]);
    untrack(() => {
      locations = rebase($state.snapshot(locations) as Location[], locationsBase, next);
      locationsBase = next;
      locationSaver.reset(JSON.stringify(next));
    });
  });
  $effect(() => {
    const key = JSON.stringify(characters);
    untrack(() => characterSaver.change(key));
  });
  $effect(() => {
    const key = JSON.stringify(locations);
    untrack(() => locationSaver.change(key));
  });
  const reviewed = $derived(new Set(project.reviewedReferenceIds ?? []));
  const allSeen = (ids: string[]) => ids.length > 0 && ids.every((id) => reviewed.has(id));
  const charactersDirty = $derived(JSON.stringify(characters) !== JSON.stringify(project.characters ?? []));
  const locationsDirty = $derived(JSON.stringify(locations) !== JSON.stringify(project.locations ?? []));

  let newCharacter = $state({ name: "", description: "", look: "", hair: "", costume: "" });
  let newLocation = $state({ name: "", description: "" });

  // Only one picker shows every reference at a time; the rest show just what they use.
  let choosing = $state<string | null>(null);
  function toggle(ids: string[], id: string) {
    return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
  }
  function editLook(ci: number, li: number, edit: Partial<Look>) {
    const look = characters[ci].looks[li];
    const next = { ...look, ...edit };
    characters[ci].looks[li] = JSON.stringify(next) === JSON.stringify(look) ? look : { ...next, approved: false };
  }
  function editLocation(i: number, edit: Partial<Location>) {
    locations[i] = withEdit(locations[i], edit);
  }
  function addCharacter() {
    const c = newCharacter;
    if (!c.name.trim() || !c.look.trim()) return;
    characters = [
      ...characters,
      {
        id: crypto.randomUUID(),
        name: c.name.trim(),
        description: c.description,
        looks: [{ id: crypto.randomUUID(), name: c.look.trim(), hair: c.hair, costume: c.costume, sheetReferenceIds: [], approved: false }],
      },
    ];
    newCharacter = { name: "", description: "", look: "", hair: "", costume: "" };
  }
  function addLocation() {
    if (!newLocation.name.trim()) return;
    locations = [
      ...locations,
      { id: crypto.randomUUID(), name: newLocation.name.trim(), description: newLocation.description, plateReferenceIds: [], approved: false },
    ];
    newLocation = { name: "", description: "" };
  }
</script>

{#snippet saveState(state: { status: AutosaveStatus; message: string }, retry: () => void)}
  <div class="save-row">
    <span class="save-state {state.status}" role="status" aria-live="polite" title={state.message || undefined}
      >{state.status === "saving" ? "Saving…" : state.status === "pending" ? "Unsaved changes…" : state.status === "failed" ? `Not saved: ${state.message}` : "All changes saved"}</span
    >
    {#if state.status === "failed"}<button class="quiet" type="button" {disabled} onclick={retry}>Try again</button>{/if}
  </div>
{/snippet}

{#snippet picker(selected: string[], label: string, onpick: (id: string) => void)}
  {@const open = choosing === label}
  <div class="picker-head">
    <span class="subtle">{selected.length ? (open ? "Click a picture to add or remove it." : "In use:") : "No sheet or plate chosen yet."}</span>
    <button type="button" class="quiet" {disabled} aria-expanded={open} onclick={() => (choosing = open ? null : label)}>{open ? "Done" : selected.length ? "Change" : "Choose"}</button>
  </div>
  <div class="picker" role="group" aria-label={label}>
    {#each open ? project.references : project.references.filter((r) => selected.includes(r.id)) as r (r.id)}
      <button
        type="button"
        class="pick"
        class:on={selected.includes(r.id)}
        aria-pressed={selected.includes(r.id)}
        {disabled}
        onclick={() => onpick(r.id)}
        title={r.description || r.name}
      >
        {#if urls[r.assetId]}<img src={urls[r.assetId]} alt="" loading="lazy" decoding="async" />{:else}<span class="ph" aria-hidden="true"></span>{/if}
        <span class="pick-name">{r.name}</span>
        <span class="pick-role">{r.role === "exact" ? "Exact" : "Inspiration"}</span>
      </button>
    {:else}{#if open}<p class="subtle">Add references above to build a sheet or plate.</p>{/if}{/each}
  </div>
{/snippet}

<section class="cast" aria-labelledby="characters-heading">
  <div class="cast-head">
    <div>
      <h2 id="characters-heading">Characters</h2>
      <p class="subtle">Each Look's Character sheet must be approved before production.</p>
    </div>
    {@render saveState(characterSave, () => characterSaver.flush(JSON.stringify(characters)))}
  </div>

  {#each characters as character, ci (character.id)}
    <article class="panel entity">
      <div class="form-pair">
        <label>Name<input bind:value={characters[ci].name} {disabled} /></label>
        <label>Who they are<input bind:value={characters[ci].description} {disabled} /></label>
      </div>
      {#each character.looks as look, li (look.id)}
        {@const saved = (project.characters ?? []).flatMap((c) => c.looks).find((l) => l.id === look.id)}
        {@const ready = lookReadiness(look, project.references)}
        <div class="look">
          <div class="look-head">
            <h3>{look.name}</h3>
            <span class="tag" class:ok={saved?.approved}>{saved?.approved ? "Sheet approved" : "Awaiting approval"}</span>
          </div>
          <div class="form-pair">
            <label>Hair<input value={look.hair} {disabled} oninput={(e) => editLook(ci, li, { hair: e.currentTarget.value })} /></label>
            <label>Costume<input value={look.costume} {disabled} oninput={(e) => editLook(ci, li, { costume: e.currentTarget.value })} /></label>
          </div>
          {@render picker(look.sheetReferenceIds, `${look.name} Character sheet`, (id) => editLook(ci, li, { sheetReferenceIds: toggle(look.sheetReferenceIds, id) }))}
          <div class="approve-row">
            <button
              disabled={disabled || charactersDirty || !!ready || saved?.approved || !saved || !allSeen(look.sheetReferenceIds)}
              onclick={() => act({ type: "approveLook", lookId: look.id }, `${character.name}: ${look.name} sheet approved.`)}>Approve sheet</button>
            <span class="subtle">{charactersDirty ? "Saving your changes first…" : (ready ?? (saved?.approved ? "Approved for production." : !allSeen(look.sheetReferenceIds) ? "Open the sheet at full size above before approving." : "Seen at full size. Ready for your approval."))}</span>
          </div>
        </div>
      {/each}
    </article>
  {/each}

  <form class="panel add" onsubmit={(e) => { e.preventDefault(); addCharacter(); }}>
    <h3>Add a Character</h3>
    <div class="form-pair">
      <label>Name<input bind:value={newCharacter.name} required placeholder="Romeo" /></label>
      <label>Who they are<input bind:value={newCharacter.description} placeholder="Role in the story" /></label>
    </div>
    <div class="form-pair">
      <label>First Look<input bind:value={newCharacter.look} required placeholder="Red jacket" /></label>
      <label>Hair<input bind:value={newCharacter.hair} /></label>
    </div>
    <label>Costume<input bind:value={newCharacter.costume} /></label>
    <button {disabled}>Add Character</button>
  </form>
</section>

<section class="cast" aria-labelledby="locations-heading">
  <div class="cast-head">
    <div>
      <h2 id="locations-heading">Locations</h2>
      <p class="subtle">A Location plate keeps layout, materials and light stable. Approve each before production.</p>
    </div>
    {@render saveState(locationSave, () => locationSaver.flush(JSON.stringify(locations)))}
  </div>

  {#each locations as location, i (location.id)}
    {@const saved = (project.locations ?? []).find((l) => l.id === location.id)}
    {@const ready = locationReadiness(location, project.references)}
    <article class="panel entity">
      <div class="look-head">
        <h3>{location.name}</h3>
        <span class="tag" class:ok={saved?.approved}>{saved?.approved ? "Plate approved" : "Awaiting approval"}</span>
      </div>
      <label>Layout, materials and light<textarea rows="2" value={location.description} {disabled} oninput={(e) => editLocation(i, { description: e.currentTarget.value })}></textarea></label>
      {@render picker(location.plateReferenceIds, `${location.name} Location plate`, (id) => editLocation(i, { plateReferenceIds: toggle(location.plateReferenceIds, id) }))}
      <div class="approve-row">
        <button
          disabled={disabled || locationsDirty || !!ready || saved?.approved || !saved || !allSeen(location.plateReferenceIds)}
          onclick={() => act({ type: "approveLocation", locationId: location.id }, `${location.name} plate approved.`)}>Approve plate</button>
        <span class="subtle">{locationsDirty ? "Saving your changes first…" : (ready ?? (saved?.approved ? "Approved for production." : !allSeen(location.plateReferenceIds) ? "Open the plate at full size above before approving." : "Seen at full size. Ready for your approval."))}</span>
      </div>
    </article>
  {/each}

  <form class="panel add" onsubmit={(e) => { e.preventDefault(); addLocation(); }}>
    <h3>Add a Location</h3>
    <label>Name<input bind:value={newLocation.name} required placeholder="The Drowned Pool" /></label>
    <label>Layout, materials and light<textarea rows="2" bind:value={newLocation.description}></textarea></label>
    <button {disabled}>Add Location</button>
  </form>
</section>

<style>
  .cast { margin-top: 32px; }
  .cast-head { display: flex; justify-content: space-between; align-items: end; gap: 16px; margin-bottom: 14px; }
  .cast-head h2 { margin: 0 0 4px; }
  .entity h3, .add h3 { margin: 0; font-size: 15px; }
  .look { border-top: 1px solid #3f3f46; padding-top: 16px; margin-top: 16px; }
  .look-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  .tag.ok { background: color-mix(in srgb, var(--accent) 22%, #27272a); color: #f4f4f5; }
  label { display: grid; gap: 6px; font-size: 12px; color: var(--muted); margin-bottom: 12px; }
  .picker-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 4px; }
  .picker { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 10px; margin: 4px 0 14px; }
  .pick { display: grid; gap: 4px; padding: 6px; text-align: left; border: 1px solid #3f3f46; border-radius: 7px; background: #202023; color: inherit; cursor: pointer; }
  .pick img, .pick .ph { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 4px; background: #27272a; display: block; }
  .pick.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .pick:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .pick:disabled { cursor: not-allowed; opacity: 0.6; }
  .pick-name { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pick-role { font-size: 11px; color: var(--muted); }
  .approve-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .add { display: grid; gap: 4px; }
  .add button { justify-self: start; }
  .save-row { display: flex; align-items: center; gap: 10px; }
</style>

<script lang="ts" module>
  export type ViewerItem = {
    referenceId: string;
    src: string | undefined;
    title: string;
    detail: string;
    kind: "sheet" | "plate" | "keyframe" | "reference";
    reviewed: boolean;
    approved: boolean;
    approve: { action: import("./api").ProjectAction; label: string; message: string } | null;
  };
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";
  import { sheetSizeProblem } from "./review";

  let {
    items,
    start = 0,
    batch = false,
    disabled,
    onreview,
    onapprove,
    onclose,
  }: {
    items: ViewerItem[];
    start?: number;
    batch?: boolean;
    disabled: boolean;
    /** Record that the reference was shown at full size. */
    onreview: (referenceId: string) => Promise<void>;
    onapprove: (item: ViewerItem) => Promise<void>;
    onclose: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  let index = $state(0);
  let actual = $state(false);
  let size = $state<{ w: number; h: number } | null>(null);
  const item = $derived(items[Math.min(index, items.length - 1)]);

  $effect(() => {
    index = start;
    dialog.showModal();
    return () => dialog.close();
  });

  // A reference counts as seen once its full image has loaded in this viewer.
  const recorded = new Set<string>();
  function loaded(e: Event, current: ViewerItem) {
    const img = e.currentTarget as HTMLImageElement;
    size = { w: img.naturalWidth, h: img.naturalHeight };
    if (!current.reviewed && !recorded.has(current.referenceId)) {
      recorded.add(current.referenceId);
      void onreview(current.referenceId);
    }
  }
  function go(step: number) {
    if (!items.length) return;
    index = (index + step + items.length) % items.length;
    size = null;
    actual = false;
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
  }
  const sizeNote = $derived(item?.kind === "sheet" && size ? sheetSizeProblem(size.w, size.h) : null);
</script>

<dialog
  bind:this={dialog}
  class="viewer"
  aria-label={batch ? "Review pending items" : `${item?.title ?? "Reference"} at full size`}
  onclose={onclose}
  onkeydown={key}
>
  {#if item}
    <header>
      <div class="title">
        <h2>{item.title}</h2>
        <p>
          {#if batch}<span class="count">{index + 1} / {items.length}</span>{/if}
          {#if size}<span class="dims">{size.w}×{size.h}</span>{/if}
          <span class="state" class:ok={item.approved || item.reviewed}>
            {item.approved ? "Approved" : item.reviewed || recorded.has(item.referenceId) ? "Seen at full size" : "Loading full size…"}
          </span>
        </p>
      </div>
      <div class="tools">
        <button class="quiet" type="button" aria-pressed={actual} onclick={() => (actual = !actual)}>
          {actual ? "Fit to screen" : "Actual pixels"}
        </button>
        <button class="quiet icon" type="button" aria-label="Close" onclick={() => dialog.close()}><Icon name="close" size={18} /></button>
      </div>
    </header>

    {#if batch && items.length > 1}
      <nav class="strip" aria-label="Pending items">
        {#each items as entry, i (entry.referenceId + i)}
          <button
            type="button"
            class:on={i === index}
            class:seen={entry.reviewed || recorded.has(entry.referenceId)}
            aria-current={i === index ? "true" : undefined}
            aria-label={`${entry.title}${entry.reviewed || recorded.has(entry.referenceId) ? ", seen" : ", not seen yet"}`}
            onclick={() => { index = i; size = null; actual = false; }}
          >
            {#if entry.src}<img
                src={entry.src}
                alt=""
                class:headshot={entry.kind === "sheet"}
              />{/if}
          </button>
        {/each}
      </nav>
    {/if}

    <div class="stage" class:actual>
      {#if item.src}
        {#key item.referenceId}
          <img src={item.src} alt={item.detail || item.title} onload={(e) => loaded(e, item)} />
        {/key}
      {:else}
        <p class="missing">This image is not available, so it can't be reviewed yet.</p>
      {/if}
    </div>

    <footer>
      <p class="detail">
        {#if sizeNote}<strong class="flag">{sizeNote}</strong>{/if}
        {item.detail}
      </p>
      <div class="actions">
        {#if batch && items.length > 1}
          <button class="quiet" type="button" onclick={() => go(-1)}><span class="back"><Icon name="chevron" size={16} /></span> Previous</button>
        {/if}
        {#if item.approve && !item.approved}
          <button
            class="primary"
            type="button"
            disabled={disabled || !(item.reviewed || recorded.has(item.referenceId))}
            title={item.reviewed || recorded.has(item.referenceId) ? undefined : "Shown once the full image has loaded."}
            onclick={() => item && onapprove(item)}>{item.approve.label}</button
          >
        {/if}
        {#if batch && items.length > 1}
          <button class="quiet" type="button" onclick={() => go(1)}>Next <Icon name="chevron" size={16} /></button>
        {/if}
      </div>
    </footer>
  {/if}
</dialog>

<style>
  .viewer {
    width: min(1600px, 96vw);
    height: min(1000px, 94vh);
    max-width: none;
    max-height: none;
    padding: 0;
    border: 1px solid var(--hairline-strong);
    border-radius: 14px;
    background: #0a0a0c;
    color: var(--text);
    box-shadow: 0 30px 80px -20px rgb(0 0 0 / 80%);
    display: none;
  }
  .viewer[open] {
    display: grid;
    grid-template-rows: auto auto 1fr auto;
    animation: rise 260ms var(--ease);
  }
  .viewer::backdrop {
    background: rgb(5 5 7 / 82%);
    backdrop-filter: blur(6px);
  }
  @keyframes rise {
    from { opacity: 0; transform: translateY(10px) scale(0.99); }
  }
  header, footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 18px;
  }
  header { border-bottom: 1px solid var(--hairline); }
  footer { border-top: 1px solid var(--hairline); }
  h2 { margin: 0; font-size: 16px; }
  .title p { margin: 4px 0 0; display: flex; gap: 12px; font-size: 12px; color: var(--text-3); }
  .count, .dims { font-family: var(--mono); }
  .state { color: var(--amber, #d6be91); }
  .state.ok { color: var(--mint, #a6cbbb); }
  .tools, .actions { display: flex; gap: 8px; align-items: center; }
  .icon { display: inline-grid; place-items: center; padding: 6px; }
  .strip {
    display: flex;
    gap: 8px;
    padding: 10px 18px;
    overflow-x: auto;
    border-bottom: 1px solid var(--hairline);
  }
  .strip button {
    flex: none;
    width: 58px;
    height: 76px;
    padding: 0;
    border: 1px solid var(--hairline-strong);
    border-radius: 8px;
    overflow: hidden;
    background: var(--raised);
    cursor: pointer;
    opacity: 0.75;
    position: relative;
  }
  .strip button.seen::after {
    content: "";
    position: absolute;
    right: 4px;
    top: 4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--mint, #a6cbbb);
  }
  .strip button.on { border-color: var(--accent); opacity: 1; box-shadow: 0 0 0 1px var(--accent); }
  .strip button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .strip img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 50%; }
  .strip img.headshot { object-position: 100% 50%; }
  .stage {
    min-height: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    padding: 12px;
  }
  .stage img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 6px; }
  .stage.actual { overflow: auto; place-items: start; }
  .stage.actual img { max-width: none; max-height: none; }
  .missing { color: var(--text-3); }
  .detail { margin: 0; font-size: 12px; color: var(--text-2); max-width: 90ch; max-height: 4.8em; overflow: auto; }
  .flag { display: block; color: #fecaca; font-weight: 600; margin-bottom: 4px; }
  footer .actions :global(svg) { vertical-align: -3px; }
  .back { display: inline-block; transform: rotate(180deg); }
  @media (prefers-reduced-motion: reduce) {
    .viewer[open] { animation: none; }
  }
</style>

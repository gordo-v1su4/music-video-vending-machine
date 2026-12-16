<script lang="ts">
  import type { ImpactMapEntry } from "./section-impact";

  let {
    blocked,
    losses,
    map,
    reason = "",
    onundo,
    onconfirm,
    onstoryboard,
  }: {
    blocked: boolean;
    losses: string[];
    map: ImpactMapEntry[];
    /** The server's refusal, when it refused the save. */
    reason?: string;
    onundo: () => void;
    onconfirm: () => void;
    onstoryboard: () => void;
  } = $props();
</script>

<section class="impact" class:blocked aria-labelledby="impact-heading" role="alert">
  <h2 id="impact-heading">
    {blocked ? "This section change is not saved: it would delete a locked storyboard" : "This section change deletes work downstream"}
  </h2>
  <p class="lead">
    {blocked
      ? "Sections marked red have a locked storyboard. Unlock that board first, or keep the section."
      : "Nothing is saved until you confirm. Sections marked amber go away with what is attached to them."}
  </p>

  <div class="map" role="img" aria-label={`Song sections: ${map.map((m) => `${m.name} ${m.status === "kept" ? "kept" : m.status === "blocked" ? "locked board, blocked" : "removed"}`).join(", ")}`}>
    {#each map as m (m.id)}
      <span
        class="seg {m.status}"
        style:left={`${m.startPct}%`}
        style:width={`${m.widthPct}%`}
        title={`${m.name}: ${m.status === "kept" ? "kept" : m.status === "blocked" ? "locked storyboard, blocks the change" : "removed"}`}
      >
        <span class="label">{m.name}</span>
      </span>
    {/each}
  </div>
  <div class="legend" aria-hidden="true">
    <span><i class="kept"></i>Kept</span>
    <span><i class="removed"></i>Removed</span>
    <span><i class="blocked"></i>Locked board, blocks the change</span>
  </div>

  {#if losses.length}
    <ul>
      {#each losses as line (line)}<li>{line}</li>{/each}
    </ul>
  {/if}
  {#if reason && reason !== losses.join(" ")}<p class="reason">Server: {reason}</p>{/if}

  <div class="actions">
    <button class="quiet" type="button" onclick={onundo}>Undo the section change</button>
    {#if blocked}
      <button class="primary" type="button" onclick={onstoryboard}>Open the Storyboard screen</button>
    {:else}
      <button class="danger" type="button" onclick={onconfirm}>Save and delete these</button>
    {/if}
  </div>
</section>

<style>
  .impact {
    margin: 0 0 22px;
    padding: 18px 18px 16px;
    border-radius: 12px;
    border: 1px solid rgb(214 190 145 / 40%);
    background: rgb(214 190 145 / 7%);
  }
  .impact.blocked { border-color: rgb(248 113 113 / 55%); background: rgb(248 113 113 / 7%); }
  h2 { margin: 0 0 4px; font-size: 15px; color: var(--text); }
  .lead { margin: 0 0 14px; font-size: 13px; color: var(--text-2); }
  .map {
    position: relative;
    height: 44px;
    border-radius: 8px;
    background: rgb(255 255 255 / 4%);
    overflow: hidden;
  }
  .seg {
    position: absolute;
    top: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    padding: 0 6px;
    border-right: 1px solid #0b0b0d;
    overflow: hidden;
  }
  .seg.kept { background: rgb(255 255 255 / 9%); }
  .seg.removed { background: rgb(214 190 145 / 38%); }
  .seg.blocked { background: rgb(248 113 113 / 55%); }
  .label { font-size: 11px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .seg.blocked .label, .seg.removed .label { font-weight: 650; }
  .legend { display: flex; gap: 16px; margin: 8px 0 12px; font-size: 11px; color: var(--text-3); }
  .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
  .legend i.kept { background: rgb(255 255 255 / 18%); }
  .legend i.removed { background: rgb(214 190 145 / 70%); }
  .legend i.blocked { background: rgb(248 113 113 / 85%); }
  ul { margin: 0 0 12px; padding-left: 18px; font-size: 13px; color: var(--text); line-height: 1.6; }
  .reason { font-size: 12px; color: #fecaca; margin: 0 0 12px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
</style>

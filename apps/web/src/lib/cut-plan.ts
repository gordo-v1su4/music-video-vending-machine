import type { components } from "./generated/api";
import type { CutMap } from "./cut-map";

export type CutPlan = components["schemas"]["CutPlan"];
type Section = { startMs: number; endMs: number };

/** What the project saves from the cut map: the density and every shot, covering the song with no gaps. */
export function cutPlanFrom(map: Pick<CutMap, "slots">, density: number, durationMs: number): CutPlan {
  const edges = [0, ...map.slots.slice(1).map((s) => Math.round(s.startMs)), durationMs];
  const slots = edges.slice(1).map((end, i) => ({ startMs: edges[i], endMs: end })).filter((s) => s.endMs - s.startMs >= 200);
  if (slots.length) {
    slots[0].startMs = 0;
    slots[slots.length - 1].endMs = durationMs;
    for (let i = 1; i < slots.length; i++) slots[i].startMs = slots[i - 1].endMs;
  }
  return { densityPercent: Math.round(Math.min(1, Math.max(0.1, density)) * 100), slots };
}

/**
 * A section's shots from the saved cut plan, in seconds from the section's start. Shots crossing a
 * section edge are clipped to it; a sliver under minMs (default 0.5 s, the cut map's own minimum) joins its neighbour.
 */
export function sectionShots(plan: CutPlan, section: Section, minMs = 500): { startS: number; endS: number }[] {
  const cuts = [section.startMs];
  for (const s of plan.slots) if (s.startMs > section.startMs && s.startMs < section.endMs) cuts.push(s.startMs);
  cuts.push(section.endMs);
  const merged = [cuts[0]];
  for (const c of cuts.slice(1, -1)) if (c - merged[merged.length - 1] >= minMs) merged.push(c);
  if (section.endMs - merged[merged.length - 1] < minMs && merged.length > 1) merged.pop();
  merged.push(section.endMs);
  const r = (ms: number) => Math.round((ms - section.startMs) / 10) / 100;
  return merged.slice(1).map((end, i) => ({ startS: r(merged[i]), endS: r(end) }));
}

/** The shot list a video prompt's TIMELINE starts from. */
export function shotTimeline(shots: { startS: number; endS: number }[]): string {
  return shots.map((s, i) => `SHOT ${i + 1} | ${s.startS.toFixed(2)}–${s.endS.toFixed(2)} s`).join("\n");
}

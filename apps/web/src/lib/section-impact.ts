import type { Project, Section } from "./api";
import { time } from "./timing";

type ImpactProject = Pick<Project, "sections"> & Partial<Pick<Project, "storyboards" | "lookAssignments" | "characters">> & { durationMs: number };

export type MapStatus = "kept" | "removed" | "blocked";
export type ImpactMapEntry = { id: string; name: string; startPct: number; widthPct: number; status: MapStatus };

const pct = (n: number) => Math.round(n * 10000) / 100;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * What a section change does downstream, before it is saved. Mirrors the domain: a section that
 * disappears takes its storyboard and Look plan with it, and a locked storyboard refuses to go.
 * The map lays the current sections out on the song so the affected portions can be seen.
 */
export function sectionChangeImpact(project: ImpactProject, next: Section[]) {
  const losses: string[] = [];
  const map: ImpactMapEntry[] = [];
  const total = Math.max(1, project.durationMs || project.sections.at(-1)?.endMs || 1);
  const looks = new Map((project.characters ?? []).flatMap((c) => c.looks.map((l) => [l.id, `${c.name}: ${l.name}`] as const)));
  let blocked = false;
  for (const s of project.sections) {
    let status: MapStatus = "kept";
    if (!next.some((n) => n.id === s.id)) {
      const where = `${s.name} (${time(s.startMs)}–${time(s.endMs)})`;
      const board = (project.storyboards ?? []).find((b) => b.sectionId === s.id);
      const plan = (project.lookAssignments ?? []).find((a) => a.sectionId === s.id);
      status = "removed";
      if (board?.approved) {
        status = "blocked";
        blocked = true;
        losses.push(`${where}: locked storyboard, ${plural(board.frames.length, "frame")}. Unlock it on the Storyboard screen first.`);
      } else if (board?.frames.length) {
        losses.push(`${where}: draft storyboard, ${plural(board.frames.length, "frame")}, will be deleted.`);
      }
      if (plan?.lookIds.length)
        losses.push(`${where}: Look plan (${plan.lookIds.map((id) => looks.get(id) ?? "a Look").join(", ")}) will be cleared.`);
    }
    map.push({ id: s.id, name: s.name, startPct: pct(s.startMs / total), widthPct: pct((s.endMs - s.startMs) / total), status });
  }
  return { blocked, losses, map };
}

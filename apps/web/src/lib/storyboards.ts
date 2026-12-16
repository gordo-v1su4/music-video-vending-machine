import type { components } from "./generated/api";
import type { Project } from "./api";

export type Storyboard = components["schemas"]["Storyboard"];
export type StoryboardFrame = components["schemas"]["StoryboardFrame"];

/** The saved board for a section, or an empty 3-column one. */
export function boardFor(project: Pick<Project, "storyboards">, sectionId: string): Storyboard {
  return (
    (project.storyboards ?? []).find((b) => b.sectionId === sectionId) ?? {
      sectionId,
      columns: 3,
      frames: [],
      approved: false,
    }
  );
}

/** Any edit drops the lock, as the domain does; an unchanged board keeps it. */
export function withBoardEdit(board: Storyboard, edit: Partial<Omit<Storyboard, "sectionId" | "approved">>): Storyboard {
  const next = { ...board, ...edit };
  return JSON.stringify(next) === JSON.stringify(board) ? board : { ...next, approved: false };
}

/** Move one frame to a new position, keeping the rest in order. */
export function moveFrame(frames: StoryboardFrame[], from: number, to: number): StoryboardFrame[] {
  if (from === to || from < 0 || from >= frames.length) return frames;
  const next = [...frames];
  const [frame] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, frame);
  return next;
}

/** Mirrors the domain: once any board exists, every section needs a locked one before production. */
export function storyboardPlanProblems(project: Pick<Project, "sections" | "storyboards">): string[] {
  const boards = project.storyboards ?? [];
  if (!boards.length) return [];
  const open = project.sections.filter((s) => !boards.some((b) => b.sectionId === s.id && b.approved)).length;
  return open ? [`${open} ${open === 1 ? "section needs" : "sections need"} a locked storyboard.`] : [];
}

import { describe, expect, test } from "bun:test";
import { boardFor, moveFrame, storyboardPlanProblems, withBoardEdit, type StoryboardFrame } from "./storyboards";

const f = (id: string): StoryboardFrame => ({ id, assetId: `a-${id}`, caption: id, comment: "" });
const sections = [
  { id: "s1", name: "Open", startMs: 0, endMs: 1000, intent: "" },
  { id: "s2", name: "Run", startMs: 1000, endMs: 2000, intent: "" },
];

describe("storyboards", () => {
  test("a section without a board gets an empty 3-column one", () => {
    expect(boardFor({ storyboards: [] }, "s1")).toEqual({ sectionId: "s1", columns: 3, frames: [], approved: false });
  });
  test("moving a frame keeps the others in order", () => {
    const frames = [f("a"), f("b"), f("c"), f("d")];
    expect(moveFrame(frames, 0, 2).map((x) => x.id)).toEqual(["b", "c", "a", "d"]);
    expect(moveFrame(frames, 3, 0).map((x) => x.id)).toEqual(["d", "a", "b", "c"]);
    expect(moveFrame(frames, 1, 99).map((x) => x.id)).toEqual(["a", "c", "d", "b"]);
    expect(moveFrame(frames, 2, 2)).toBe(frames);
  });
  test("any edit unlocks a board; an unchanged one stays locked", () => {
    const locked = { sectionId: "s1", columns: 3, frames: [f("a")], approved: true };
    expect(withBoardEdit(locked, { columns: 3 })).toBe(locked);
    expect(withBoardEdit(locked, { columns: 4 }).approved).toBe(false);
    expect(withBoardEdit(locked, { frames: [{ ...f("a"), comment: "warmer" }] }).approved).toBe(false);
  });
  test("production waits for every section's lock once boards exist", () => {
    expect(storyboardPlanProblems({ sections, storyboards: [] })).toEqual([]);
    const one = { sectionId: "s1", columns: 3, frames: [f("a")], approved: true };
    expect(storyboardPlanProblems({ sections, storyboards: [one] })).toEqual(["1 section needs a locked storyboard."]);
    expect(storyboardPlanProblems({ sections, storyboards: [one, { ...one, sectionId: "s2" }] })).toEqual([]);
  });
});

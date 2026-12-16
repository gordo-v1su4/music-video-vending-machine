import { describe, expect, test } from "bun:test";
import { sectionChangeImpact } from "./section-impact";

const s = (id: string, name: string, startMs: number, endMs: number) => ({ id, name, startMs, endMs, intent: "" });
const frame = (id: string) => ({ id, assetId: `a-${id}`, caption: "", comment: "" });
const project = {
  sections: [s("open", "Cold open", 0, 12_000), s("met", "How they met", 12_000, 40_000), s("tag", "Tag", 40_000, 60_000)],
  storyboards: [
    { sectionId: "open", columns: 3, frames: [frame("1"), frame("2")], approved: true },
    { sectionId: "met", columns: 3, frames: [frame("3")], approved: false },
  ],
  lookAssignments: [{ sectionId: "met", lookIds: ["l1"] }],
  characters: [{ id: "c1", name: "Romeo", description: "", looks: [{ id: "l1", name: "White tee", hair: "", costume: "", sheetReferenceIds: [], approved: true }] }],
  durationMs: 60_000,
};

describe("section change impact", () => {
  test("retiming keeps every section, board and Look plan", () => {
    const next = [s("open", "Cold open", 0, 10_000), s("met", "How they met", 10_000, 40_000), s("tag", "Tag", 40_000, 60_000)];
    const impact = sectionChangeImpact(project, next);
    expect(impact.blocked).toBe(false);
    expect(impact.losses).toEqual([]);
    expect(impact.map.map((m) => m.status)).toEqual(["kept", "kept", "kept"]);
  });

  test("dropping a section with a locked board is blocked and names what to change", () => {
    const next = [s("met", "How they met", 0, 40_000), s("tag", "Tag", 40_000, 60_000)];
    const impact = sectionChangeImpact(project, next);
    expect(impact.blocked).toBe(true);
    expect(impact.losses).toEqual(["Cold open (0:00–0:12): locked storyboard, 2 frames. Unlock it on the Storyboard screen first."]);
    expect(impact.map).toEqual([
      { id: "open", name: "Cold open", startPct: 0, widthPct: 20, status: "blocked" },
      { id: "met", name: "How they met", startPct: 20, widthPct: 46.67, status: "kept" },
      { id: "tag", name: "Tag", startPct: 66.67, widthPct: 33.33, status: "kept" },
    ]);
  });

  test("dropping a section with only a draft board and a Look plan is allowed but listed", () => {
    const next = [s("open", "Cold open", 0, 40_000), s("tag", "Tag", 40_000, 60_000)];
    const impact = sectionChangeImpact(project, next);
    expect(impact.blocked).toBe(false);
    expect(impact.losses).toEqual([
      "How they met (0:12–0:40): draft storyboard, 1 frame, will be deleted.",
      "How they met (0:12–0:40): Look plan (Romeo: White tee) will be cleared.",
    ]);
    expect(impact.map.map((m) => m.status)).toEqual(["kept", "removed", "kept"]);
  });

  test("a section with nothing attached can go quietly", () => {
    const next = [s("open", "Cold open", 0, 12_000), s("met", "How they met", 12_000, 60_000)];
    const impact = sectionChangeImpact(project, next);
    expect(impact).toMatchObject({ blocked: false, losses: [] });
    expect(impact.map.map((m) => m.status)).toEqual(["kept", "kept", "removed"]);
  });
});

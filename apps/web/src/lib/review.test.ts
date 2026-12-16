import { describe, expect, test } from "bun:test";
import { characterCards, headshotView, pendingReviews, referenceSections, sheetSizeProblem } from "./review";

const ref = (id: string, name = id) => ({ id, assetId: `asset-${id}`, name, role: "exact" as const, description: `${name} details` });
const look = (id: string, sheet: string[], approved = true) => ({ id, name: `Look ${id}`, hair: "h", costume: "c", sheetReferenceIds: sheet, approved });
const project = {
  references: [ref("key", "Keyframe: the touch"), ref("romeo", "Romeo house sheet"), ref("crew", "Red House faction sheet v2"), ref("roof", "Garage Roof plate"), ref("moodboard")],
  characters: [
    { id: "c1", name: "Romeo", description: "Lead.", looks: [look("l1", ["romeo"])] },
    { id: "c2", name: "The Red House", description: "Crew.", looks: [look("l2", ["crew"], false)] },
  ],
  locations: [{ id: "p1", name: "Garage Roof", description: "Concrete", plateReferenceIds: ["roof"], approved: false }],
  reviewedReferenceIds: ["romeo", "roof"],
};

describe("reference sections", () => {
  test("sheets, plates and everything else each get their own section, in story order", () => {
    const sections = referenceSections(project);
    expect(sections.sheets.map((r) => r.id)).toEqual(["romeo", "crew"]);
    expect(sections.plates.map((r) => r.id)).toEqual(["roof"]);
    expect(sections.other.map((r) => r.id)).toEqual(["key", "moodboard"]);
  });

  test("a Character card carries its first sheet and whether every Look is approved", () => {
    const cards = characterCards(project);
    expect(cards.map((c) => [c.character.name, c.sheet?.id, c.approved, c.group])).toEqual([
      ["Romeo", "romeo", true, false],
      ["The Red House", "crew", false, true],
    ]);
  });
});

describe("card order", () => {
  test("headshots come first and group sheets after them, each keeping story order", () => {
    const mixed = {
      ...project,
      references: [...project.references, ref("juliet", "Juliet house sheet"), ref("order", "The Order faction sheet")],
      characters: [
        project.characters[1],
        project.characters[0],
        { id: "c3", name: "The Order", description: "Hunters.", looks: [look("l3", ["order"])] },
        { id: "c4", name: "Juliet", description: "Lead.", looks: [look("l4", ["juliet"])] },
      ],
    };
    expect(characterCards(mixed).map((c) => c.character.name)).toEqual(["Romeo", "Juliet", "The Red House", "The Order"]);
  });
});

describe("headshot", () => {
  test("a house sheet shows its right 38% at full height, face centred", () => {
    expect(headshotView(false)).toEqual({ crop: true, sizePercent: 263.16, position: "100% 50%", aspect: "1021 / 1520" });
  });
  test("a group sheet has no headshot panel, so the whole line-up shows", () => {
    expect(headshotView(true)).toEqual({ crop: false, sizePercent: 100, position: "50% 50%", aspect: "2688 / 1520" });
  });
  test("a sheet that is not 2688×1520 is flagged", () => {
    expect(sheetSizeProblem(2688, 1520)).toBeNull();
    expect(sheetSizeProblem(2688, 1512)).toBe("This sheet is 2688×1512, not the house 2688×1520, so the headshot crop may be off.");
  });
});

describe("pending reviews", () => {
  test("unapproved sheets and plates and unreviewed other references wait for review", () => {
    const pending = pendingReviews(project);
    expect(pending.map((p) => [p.kind, p.referenceId, p.label, p.reviewed])).toEqual([
      ["sheet", "crew", "The Red House: Look l2", false],
      ["plate", "roof", "Garage Roof", true],
      ["keyframe", "key", "Keyframe: the touch", false],
      ["keyframe", "moodboard", "moodboard", false],
    ]);
  });
  test("approved items and reviewed keyframes no longer wait", () => {
    const done = {
      ...project,
      characters: project.characters.map((c) => ({ ...c, looks: c.looks.map((l) => ({ ...l, approved: true })) })),
      locations: project.locations.map((l) => ({ ...l, approved: true })),
      reviewedReferenceIds: ["key", "moodboard"],
    };
    expect(pendingReviews(done)).toEqual([]);
  });
  test("projects saved before reviews existed load with nothing reviewed", () => {
    const { reviewedReferenceIds: _, ...legacy } = project;
    expect(pendingReviews(legacy).every((p) => !p.reviewed)).toBe(true);
  });
});

describe("original art", () => {
  const art = { id: "art", assetId: "asset-art", name: "Original: red room", role: "inspiration" as const, description: "" };
  const withArt = { ...project, references: [...project.references, art] };

  test("inspiration pictures off every sheet and plate are original art, not keyframes", () => {
    const sections = referenceSections(withArt);
    expect(sections.originals.map((r) => r.id)).toEqual(["art"]);
    expect(sections.other.map((r) => r.id)).toEqual(["key", "moodboard"]);
  });

  test("original art never waits for review", () => {
    expect(pendingReviews(withArt).some((p) => p.referenceId === "art")).toBe(false);
  });
});

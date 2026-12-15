import { describe, expect, test } from "bun:test";
import { referenceUsers } from "./references";

const look = { id: "k1", name: "White tee", hair: "Fade", costume: "Tee", sheetReferenceIds: ["r1"], approved: true };
const project = {
  characters: [{ id: "c1", name: "Romeo", description: "", looks: [look] }],
  locations: [{ id: "l1", name: "Red Room", description: "Tiles", plateReferenceIds: ["r2"], approved: true }],
};

describe("referenceUsers", () => {
  test("names every sheet and plate that lists the reference", () => {
    expect(referenceUsers("r1", project)).toEqual(["Romeo's White tee sheet"]);
    expect(referenceUsers("r2", project)).toEqual(["the Red Room plate"]);
  });
  test("an unused reference has no users", () => {
    expect(referenceUsers("r9", project)).toEqual([]);
    expect(referenceUsers("r1", { characters: [], locations: [] })).toEqual([]);
  });
});

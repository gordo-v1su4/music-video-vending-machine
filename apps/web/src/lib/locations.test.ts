import { describe, expect, test } from "bun:test";
import { locationPlanProblems, locationReadiness, withEdit, type Location } from "./locations";

const refs = [
  { id: "r1", assetId: "a1", name: "Pool", role: "exact" as const, description: "" },
  { id: "r2", assetId: "a2", name: "Mood", role: "inspiration" as const, description: "" },
];
const pool: Location = { id: "l1", name: "Drowned Pool", description: "Flooded tiles", plateReferenceIds: ["r1"], approved: false };

describe("locations", () => {
  test("readiness needs a description and an exact plate reference", () => {
    expect(locationReadiness(pool, refs)).toBeNull();
    expect(locationReadiness({ ...pool, description: " " }, refs)).toContain("Describe");
    expect(locationReadiness({ ...pool, plateReferenceIds: ["r2"] }, refs)).toContain("exact");
  });
  test("unapproved plates are reported for production approval", () => {
    expect(locationPlanProblems({ locations: [pool, { ...pool, id: "l2", approved: true }] })).toEqual([
      "1 Location plate needs approval.",
    ]);
    expect(locationPlanProblems({ locations: [] })).toEqual([]);
  });
  test("an edit drops approval only when something changed", () => {
    const approved = { ...pool, approved: true };
    expect(withEdit(approved, { description: "Flooded tiles" })).toBe(approved);
    expect(withEdit(approved, { description: "Drained" }).approved).toBe(false);
  });
});

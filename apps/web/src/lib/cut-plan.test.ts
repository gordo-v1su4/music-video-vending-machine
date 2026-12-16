import { describe, expect, test } from "bun:test";
import { cutPlanFrom, sectionShots, shotTimeline } from "./cut-plan";

const slot = (startMs: number, endMs: number) => ({ startMs, endMs, section: 0, sectionLabel: "", strength: 0 });

describe("cut plan", () => {
  test("covers the song with no gaps and drops slivers", () => {
    const plan = cutPlanFrom({ slots: [slot(420, 2000), slot(2000, 2100), slot(2100, 5000)] }, 0.45, 6000);
    expect(plan.densityPercent).toBe(45);
    expect(plan.slots).toEqual([
      { startMs: 0, endMs: 2000 },
      { startMs: 2000, endMs: 6000 },
    ]);
  });
  test("a section's shots are clipped to it and counted from its start", () => {
    const plan = { densityPercent: 45, slots: [{ startMs: 0, endMs: 1900 }, { startMs: 1900, endMs: 4100 }, { startMs: 4100, endMs: 8000 }] };
    expect(sectionShots(plan, { startMs: 1000, endMs: 6000 })).toEqual([
      { startS: 0, endS: 0.9 },
      { startS: 0.9, endS: 3.1 },
      { startS: 3.1, endS: 5 },
    ]);
  });
  test("a sliver at a section edge joins its neighbour", () => {
    const plan = { densityPercent: 45, slots: [{ startMs: 0, endMs: 1100 }, { startMs: 1100, endMs: 3000 }] };
    expect(sectionShots(plan, { startMs: 1000, endMs: 3000 })).toEqual([{ startS: 0, endS: 2 }]);
  });
  test("prints the TIMELINE skeleton", () => {
    expect(shotTimeline([{ startS: 0, endS: 1.94 }, { startS: 1.94, endS: 3.87 }])).toBe(
      "SHOT 1 | 0.00–1.94 s\nSHOT 2 | 1.94–3.87 s",
    );
  });
});

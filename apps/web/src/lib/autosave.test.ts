import { describe, expect, test } from "bun:test";
import { Autosave, rebase } from "./autosave";

/** A hand-cranked clock so the debounce is tested without waiting. */
function clock() {
  let now = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  return {
    set: (fn: () => void, ms: number) => {
      const id = next++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clear: (id: unknown) => {
      timers = timers.filter((t) => t.id !== id);
    },
    async tick(ms: number) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe("autosave", () => {
  test("saves once after changes settle", async () => {
    const c = clock();
    const saved: string[] = [];
    const a = new Autosave(async (key) => void saved.push(key), { delay: 1000, set: c.set, clear: c.clear });
    a.change("a");
    await c.tick(500);
    a.change("ab");
    await c.tick(999);
    expect(saved).toEqual([]);
    expect(a.status).toBe("pending");
    await c.tick(1);
    expect(saved).toEqual(["ab"]);
    expect(a.status).toBe("saved");
  });

  test("an unchanged draft is not saved again", async () => {
    const c = clock();
    const saved: string[] = [];
    const a = new Autosave(async (key) => void saved.push(key), { delay: 10, set: c.set, clear: c.clear });
    a.change("x");
    await c.tick(10);
    a.change("x");
    await c.tick(10);
    expect(saved).toEqual(["x"]);
  });

  test("a refused save is not retried until the draft changes", async () => {
    const c = clock();
    let calls = 0;
    const a = new Autosave(
      async () => {
        calls++;
        throw new Error("This change would delete the locked storyboard.");
      },
      { delay: 10, set: c.set, clear: c.clear },
    );
    a.change("bad");
    await c.tick(10);
    expect(a.status).toBe("failed");
    expect(a.message).toContain("locked storyboard");
    a.change("bad");
    await c.tick(10);
    expect(calls).toBe(1);
    a.change("fixed");
    await c.tick(10);
    expect(calls).toBe(2);
  });

  test("a change made while saving is saved next", async () => {
    const c = clock();
    const saved: string[] = [];
    let release = () => {};
    const a = new Autosave(
      (key) =>
        new Promise<void>((done) => {
          saved.push(key);
          release = done;
        }),
      { delay: 10, set: c.set, clear: c.clear },
    );
    a.change("one");
    await c.tick(10);
    a.change("two");
    await c.tick(10);
    expect(saved).toEqual(["one"]);
    release();
    await c.tick(0);
    await c.tick(10);
    expect(saved).toEqual(["one", "two"]);
  });

  test("hold() keeps a draft unsaved, for changes that need the owner's word", async () => {
    const c = clock();
    const saved: string[] = [];
    const a = new Autosave(async (key) => void saved.push(key), { delay: 10, set: c.set, clear: c.clear });
    a.hold("risky", "Confirm to delete the draft board.");
    await c.tick(10);
    expect(saved).toEqual([]);
    expect(a.status).toBe("held");
    expect(a.message).toBe("Confirm to delete the draft board.");
    await a.flush("risky");
    expect(saved).toEqual(["risky"]);
  });
});

describe("rebase", () => {
  test("an untouched draft follows the server", () => {
    expect(rebase({ v: 1 }, { v: 1 }, { v: 2 })).toEqual({ v: 2 });
  });
  test("edits made while a save was in flight are kept", () => {
    expect(rebase({ v: "typed more" }, { v: "old" }, { v: "saved" })).toEqual({ v: "typed more" });
  });
});

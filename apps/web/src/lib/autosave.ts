export type AutosaveStatus = "saved" | "pending" | "saving" | "failed" | "held";

type Timers = {
  delay?: number;
  set?: (fn: () => void, ms: number) => unknown;
  clear?: (id: unknown) => void;
  /** Called whenever status or message changes, so a component can mirror them. */
  onchange?: (state: { status: AutosaveStatus; message: string }) => void;
};

/**
 * Saves a draft shortly after it stops changing. The draft is identified by a key (its JSON):
 * an unchanged key is never saved twice, a refused key is not retried until the draft changes,
 * and a change made during a save is saved right after it.
 */
export class Autosave {
  status: AutosaveStatus = "saved";
  message = "";
  private savedKey: string | null = null;
  private failedKey: string | null = null;
  private wanted: string | null = null;
  private timer: unknown = null;
  private saving = false;
  private readonly delay: number;
  private readonly set: (fn: () => void, ms: number) => unknown;
  private readonly clear: (id: unknown) => void;
  private readonly onchange?: Timers["onchange"];

  constructor(
    private readonly save: (key: string) => Promise<void>,
    timers: Timers = {},
  ) {
    this.delay = timers.delay ?? 1200;
    this.set = timers.set ?? ((fn, ms) => setTimeout(fn, ms));
    this.clear = timers.clear ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
    this.onchange = timers.onchange;
  }

  /** The saved state the draft started from; nothing to save while the draft equals it. */
  reset(key: string) {
    this.savedKey = key;
    this.failedKey = null;
    this.wanted = null;
    this.cancel();
    if (!this.saving) this.update("saved", "");
  }

  change(key: string) {
    this.wanted = key;
    this.cancel();
    if (key === this.savedKey) {
      if (!this.saving) this.update("saved", "");
      return;
    }
    if (key === this.failedKey) return;
    if (!this.saving) this.update("pending", "");
    this.timer = this.set(() => void this.run(), this.delay);
  }

  /** Keep this draft unsaved until the owner confirms it with flush(). */
  hold(key: string, message: string) {
    this.wanted = key;
    this.cancel();
    this.update("held", message);
  }

  /** Save now: a confirmed held draft, or the pending one before leaving. */
  async flush(key = this.wanted) {
    this.cancel();
    if (key !== null && key !== this.savedKey) await this.run(key);
  }

  private cancel() {
    if (this.timer !== null) this.clear(this.timer);
    this.timer = null;
  }

  private async run(key = this.wanted) {
    this.timer = null;
    if (key === null || key === this.savedKey) return;
    if (this.saving) return; // the in-flight save picks up `wanted` when it ends
    this.saving = true;
    this.update("saving", "");
    try {
      await this.save(key);
      this.savedKey = key;
      this.failedKey = null;
      this.update("saved", "");
    } catch (e) {
      this.failedKey = key;
      this.update("failed", e instanceof Error ? e.message : String(e));
    } finally {
      this.saving = false;
    }
    if (this.wanted !== null && this.wanted !== this.savedKey && this.wanted !== this.failedKey && this.status !== "held") {
      this.update("pending", "");
      this.timer = this.set(() => void this.run(), this.delay);
    }
  }

  private update(status: AutosaveStatus, message: string) {
    this.status = status;
    this.message = message;
    this.onchange?.({ status, message });
  }
}

/** After a save, keep edits made while it was in flight; an untouched draft follows the server. */
export function rebase<T>(draft: T, base: T, next: T): T {
  return JSON.stringify(draft) === JSON.stringify(base) ? next : draft;
}

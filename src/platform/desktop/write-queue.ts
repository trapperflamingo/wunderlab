// The desktop app's saves: one after another, in the order the app made them.
// What can't be saved (a full disk, say) is kept and tried again until it is
// saved, or a newer copy of the same record has been.
import { noteProblem } from '../../core/problems';

const RETRY_MS = 15000;

type Job = () => Promise<unknown>;
/** One record or setting in a save: what it is, and how to save it on its own. */
export type Part = [key: string, job: Job];

export interface QueueEvents {
  /** Something started or ended. */
  changed(): void;
  /** A save failed for the first time. */
  failed(what: string): void;
}

export function writeQueue(tell: QueueEvents) {
  let pending = 0;
  let given = 0;
  /** Failed saves that can't be tried again by themselves. */
  let lost = 0;
  let chain: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsaved = new Map<string, Job>();

  function add(job: Job): void {
    pending++;
    tell.changed();
    chain = chain.then(job).finally(() => {
      pending--;
      tell.changed();
    });
  }

  async function pass(): Promise<void> {
    for (const [key, job] of [...unsaved]) {
      if (unsaved.get(key) !== job) continue; // a newer copy was saved, or is waiting itself
      try {
        await job();
        if (unsaved.get(key) === job) unsaved.delete(key);
      } catch {
        break; // still no good: the rest would fail too
      }
    }
    plan();
  }
  function plan(): void {
    clearTimeout(timer);
    timer = unsaved.size ? setTimeout(tryAgain, RETRY_MS) : undefined;
  }
  function tryAgain(): void {
    if (unsaved.size) add(pass);
  }

  return {
    get pending() {
      return pending;
    },
    get failed() {
      return lost + unsaved.size;
    },
    /** Changes given to be saved, ever. */
    get given() {
      return given;
    },
    idle: () => chain,
    tryAgain,

    save(what: string, job: Job, parts: Part[] = []): void {
      given++;
      add(async () => {
        try {
          await job();
        } catch (e) {
          if (!parts.length) lost++;
          parts.forEach(([key, again]) => unsaved.set(key, again));
          plan();
          noteProblem('save', 'Saving failed: ' + what, e);
          tell.failed(what);
          return;
        }
        parts.forEach(([key]) => unsaved.delete(key));
        // It works again: what waited needn't wait longer.
        if (unsaved.size) await pass();
      });
    },

    /** In turn with the saves, but its failure is the caller's to tell. Saved, it replaces everything waiting. */
    alone<T>(job: () => Promise<T>): Promise<T> {
      given++;
      return new Promise<T>((ok, no) =>
        add(() =>
          job().then((v) => {
            unsaved.clear();
            plan();
            ok(v);
          }, no),
        ),
      );
    },
  };
}

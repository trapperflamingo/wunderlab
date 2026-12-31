// Reads the lab again after another device changed it, without losing what is
// being edited here meanwhile. What was read is only used when nothing was
// saved since the read began; otherwise it already lacks an edit made here, and
// it is read again.

interface Writes {
  /** Goes up with every change handed over to be saved. */
  count(): number;
  /** Resolves once the changes handed over so far are saved. */
  idle(): Promise<unknown>;
}

/** Call the result whenever something arrives. Calls during a read lead to one more, not many. */
export function settledReader<T>(writes: Writes, read: () => Promise<T>, use: (got: T) => void): () => Promise<void> {
  let running = false;
  let again = false;
  return async () => {
    again = true;
    if (running) return;
    running = true;
    try {
      while (again) {
        again = false;
        const before = writes.count();
        await writes.idle();
        const got = await read();
        if (writes.count() !== before) again = true;
        else if (!again) use(got);
      }
    } finally {
      running = false;
    }
  };
}

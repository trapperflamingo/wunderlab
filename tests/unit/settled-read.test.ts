// Edits made here while another device's changes are read must not be lost.
import { expect, it } from 'vitest';
import { settledReader } from '../../src/platform/desktop/settled-read';

const pause = (ms = 1) => new Promise((r) => setTimeout(r, ms));

it('never shows a reading that lacks an edit made here', async () => {
  // `shown` stands for the screen, `saved` for the file; edits take a moment to reach it.
  const shown = new Set<string>();
  const saved = new Set<string>();
  let count = 0;
  let chain: Promise<unknown> = Promise.resolve();
  let reads = 0;
  const arrived = settledReader(
    { count: () => count, idle: () => chain },
    async () => {
      reads++;
      const got = [...saved];
      await pause(4);
      return got;
    },
    (got) => {
      for (const id of shown) expect(got, 'an edit made here').toContain(id);
      got.forEach((id) => shown.add(id));
    },
  );
  for (let i = 0; i < 60; i++) {
    if (i % 3) {
      const id = 'here' + i;
      shown.add(id);
      count++;
      chain = chain.then(() => pause(1)).then(() => saved.add(id));
    } else {
      saved.add('phone' + i);
      void arrived();
    }
    await pause(i % 5);
  }
  await pause(60);
  expect([...shown].sort()).toEqual([...saved].sort());
  expect(reads).toBeLessThan(60);
});

it('carries on after a reading that failed', async () => {
  let fail = true;
  const got: number[] = [];
  const arrived = settledReader(
    { count: () => 0, idle: async () => {} },
    async () => {
      if (fail) throw new Error('busy');
      return 7;
    },
    (n) => got.push(n),
  );
  await expect(arrived()).rejects.toThrow('busy');
  fail = false;
  await arrived();
  expect(got).toEqual([7]);
});

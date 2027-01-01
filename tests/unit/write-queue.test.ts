import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeQueue, type Part } from '../../src/platform/desktop/write-queue';

const disk = new Map<string, string>();
let full = false;
const put = (key: string, value: string): Part => [
  key,
  async () => {
    if (full) throw new Error('disk full');
    disk.set(key, value);
  },
];
const setUp = () => {
  const failed = vi.fn();
  const q = writeQueue({ changed: () => {}, failed });
  const save = (key: string, value: string) => {
    const part = put(key, value);
    q.save('notes', part[1], [part]);
  };
  return { q, save, failed };
};

beforeEach(() => {
  vi.useFakeTimers();
  disk.clear();
  full = false;
});
afterEach(() => vi.useRealTimers());

it('tries a failed save again until there is room, and says so once', async () => {
  const { q, save, failed } = setUp();
  full = true;
  save('a', '1');
  await vi.advanceTimersByTimeAsync(40000);
  expect([q.failed, failed.mock.calls.length]).toEqual([1, 1]);
  full = false;
  await vi.advanceTimersByTimeAsync(16000);
  expect([q.failed, q.pending, disk.get('a')]).toEqual([0, 0, '1']);
});

it('a later save that works brings the waiting ones along', async () => {
  const { q, save } = setUp();
  full = true;
  save('a', '1');
  save('b', '1');
  await vi.advanceTimersByTimeAsync(0);
  full = false;
  save('c', '1');
  await vi.advanceTimersByTimeAsync(0);
  expect([...disk.keys()].sort()).toEqual(['a', 'b', 'c']);
  expect(q.failed).toBe(0);
});

it('never puts an older copy over a newer one', async () => {
  const { q, save } = setUp();
  full = true;
  save('a', 'old');
  await vi.advanceTimersByTimeAsync(0);
  full = false;
  save('a', 'new');
  await vi.advanceTimersByTimeAsync(60000);
  expect([disk.get('a'), q.failed]).toEqual(['new', 0]);
});

it('a restore that works replaces what was waiting; one that fails is told and keeps it', async () => {
  const { q, save } = setUp();
  full = true;
  save('a', '1');
  await vi.advanceTimersByTimeAsync(0);
  await expect(q.alone(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
  expect(q.failed).toBe(1);
  await q.alone(async () => disk.clear());
  full = false;
  await vi.advanceTimersByTimeAsync(60000);
  expect([q.failed, disk.size]).toEqual([0, 0]);
});

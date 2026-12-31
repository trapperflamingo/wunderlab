// Bugs found in the 29 Dec check, kept from coming back.
import { afterEach, expect, it, vi } from 'vitest';
import { lastChangedMs, markChanged, noteBackup, resetChanged } from '../../src/data/changes';
import { loadState } from '../../src/data/load';
import { state } from '../../src/data/state';
import { StoreDB } from '../../src/data/store';
import { Undo } from '../../src/data/undo';
import { undoLast } from '../../src/data/undo-last';
import { moveToStage } from '../../src/lab/batch-bulk';
import { applyBatchEvent } from '../../src/lab/batch-events';
import type { Batch } from '../../src/core/types';

const batch = (id: string): Batch =>
  ({
    id,
    batch_code: id,
    stage: 'grain',
    status: 'active',
    generation: 1,
    created_at: '2026-12-01',
    timeline: [{ id: 'e_' + id, type: 'inoculated', at: '2026-12-01' }],
  }) as Batch;
const get = (id: string) => state.batches.find((b) => b.id === id)!;

afterEach(() => vi.useRealTimers());

it('undo takes the timeline entry back too', async () => {
  await StoreDB.put('batches', batch('A'));
  Undo.close('New batch');
  await loadState();
  await applyBatchEvent(get('A'), 'colonized', '2026-12-20', {});
  Undo.close('Marked colonized');
  await loadState();
  expect(get('A').timeline!.map((e) => e.type)).toEqual(['inoculated', 'colonized']);
  await undoLast(true);
  await loadState();
  expect(get('A').status).toBe('active');
  expect(get('A').timeline!.map((e) => e.type)).toEqual(['inoculated']);
});

it('changing a loaded record does not touch the stored one until it is saved', async () => {
  await StoreDB.bulkPut('batches', [batch('B'), batch('B')]);
  await loadState();
  expect(state.batches.filter((b) => b.id === 'B')).toHaveLength(1);
  get('B').timeline!.push({ id: 'x', type: 'custom', at: '2026-12-02' });
  await loadState();
  expect(get('B').timeline).toHaveLength(1);
});

it('moving a batch to a fruiting stage logs it and swaps its reminders', async () => {
  await StoreDB.put('batches', batch('C'));
  await loadState();
  await moveToStage(get('C'), 'fruiting');
  await loadState();
  expect(get('C')).toMatchObject({ stage: 'fruiting', status: 'colonized' });
  expect(get('C').timeline!.at(-1)!.label).toMatch(/^Moved to /);
  expect(state.tasks.some((t) => t.batch_id === 'C' && !t.done_at)).toBe(true);
});

it('a change soon after a backup still counts as new after closing the app', () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  resetChanged();
  markChanged();
  vi.advanceTimersByTime(5000);
  noteBackup();
  const backup = Date.now();
  vi.advanceTimersByTime(5000);
  markChanged();
  vi.advanceTimersByTime(100);
  resetChanged(); // the app was closed and opened again
  expect(lastChangedMs()).toBeGreaterThan(backup);
});

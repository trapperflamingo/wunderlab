// Batches worked on most recently on this device, so forms can start from them.
import { safeStorage } from '../data/persist-bridge';
import { state } from '../data/state';
import type { Batch } from '../core/types';

const KEY = 'wunderlab_recent_batches';
const MAX = 5;

function recentBatchIds(): string[] {
  try {
    const list = JSON.parse(safeStorage.get(KEY, '[]'));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recentBatches(): Batch[] {
  return recentBatchIds()
    .map((id) => state.batches.find((b) => b.id === id))
    .filter((b): b is Batch => !!b);
}

export function noteBatchUsed(id: string | null | undefined): void {
  if (!id) return;
  const list = [id, ...recentBatchIds().filter((x) => x !== id)].slice(0, MAX);
  safeStorage.set(KEY, JSON.stringify(list));
}

/** The batch a new entry most likely belongs to. */
export function lastBatchId(): string | null {
  return recentBatches()[0]?.id ?? null;
}

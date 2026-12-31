// Changing several batches at once, from the batch table. Each change goes
// through the same steps as the single-batch version (timeline events,
// reminders, stock of children), so the results match doing them one by one.
import type { Batch } from '../core/types';
import { todayISO } from '../core/format';
import { state } from '../data/state';
import { StoreDB } from '../data/store';
import { applyBatchEvent } from './batch-events';
import { isFruiting, stageLabel } from './stages';
import { buildStageTasks, closeBatchTasks } from './tasks';

/** The batches for these ids that still exist, in the table's order. */
export function pickBatches(ids: readonly string[]): Batch[] {
  const want = new Set(ids);
  return state.batches.filter((b) => want.has(b.id));
}

/** Marks active batches colonized. Returns how many changed. */
export async function bulkColonized(ids: readonly string[]): Promise<number> {
  let n = 0;
  for (const b of pickBatches(ids)) {
    if (b.status !== 'active') continue;
    b.colonization_pct = 100;
    await applyBatchEvent(b, 'colonized', todayISO(), {});
    n++;
  }
  return n;
}

/**
 * Moves a batch to a stage and saves it. The timeline says so, and a batch that
 * makes its own reminders gets the new stage's in place of the old stage's. An
 * active batch moved to a fruiting stage counts as colonized. Used by the batch
 * table and by the batch's own edit form.
 */
export async function moveToStage(b: Batch, stage: string): Promise<void> {
  const today = todayISO();
  b.stage = stage;
  // Fruiting means colonizing is over, as with "Moved to fruiting" in the batch log.
  if (isFruiting(stage) && b.status === 'active') b.status = 'colonized';
  await applyBatchEvent(b, 'custom', today, { label: 'Moved to ' + stageLabel(stage) });
  if (b.auto_tasks !== false) {
    await closeBatchTasks(b.id, ['check-col', 'check-contam', 'break-shake', 'swirl', 'next-step']);
    const list = buildStageTasks({ ...b, created_at: today });
    if (list.length) await StoreDB.bulkPut('tasks', list);
  }
}

/** Moves batches to a stage (see moveToStage). Contaminated ones stay put. */
export async function bulkStage(ids: readonly string[], stage: string): Promise<number> {
  let n = 0;
  for (const b of pickBatches(ids)) {
    if (b.stage === stage || b.status === 'contaminated') continue;
    await moveToStage(b, stage);
    n++;
  }
  return n;
}

/** Marks batches contaminated, with a type if given. Returns how many changed. */
export async function bulkContaminated(ids: readonly string[], type: string | null): Promise<number> {
  let n = 0;
  for (const b of pickBatches(ids)) {
    if (b.status === 'contaminated') continue;
    await applyBatchEvent(b, 'contaminated', todayISO(), { label: type || undefined });
    n++;
  }
  return n;
}

/**
 * Deletes batches to Recently deleted, with their reminders. Children that
 * stay lose their link to a deleted parent, as when deleting one batch.
 */
export async function bulkDelete(ids: readonly string[]): Promise<number> {
  const gone = pickBatches(ids);
  const goneIds = new Set(gone.map((b) => b.id));
  for (const kid of state.batches)
    if (kid.parent_batch_id && goneIds.has(kid.parent_batch_id) && !goneIds.has(kid.id))
      await StoreDB.put('batches', { ...kid, parent_batch_id: null });
  for (const b of gone) {
    await StoreDB.delete('batches', b.id);
    for (const t of state.tasks.filter((t) => t.batch_id === b.id)) await StoreDB.delete('tasks', t.id);
  }
  return gone.length;
}

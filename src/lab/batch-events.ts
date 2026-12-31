import type { Batch } from '../core/types';
import type { EventOptions } from './tasks';
import { uid } from '../core/ids';
import { onBatchMilestone } from './tasks';
import { ensureTimeline } from './timeline';
import { StoreDB } from '../data/store';
import { byMe } from '../data/lab-access';

export async function applyBatchEvent(b: Batch, type: string, at: string, opts?: EventOptions): Promise<void> {
  opts = opts || {};
  const timeline = ensureTimeline(b);
  if (type !== 'harvested') {
    timeline.push(Object.assign({ id: uid('ev'), type: type, at: at, label: opts.label || null }, byMe()));
  }
  if (type === 'colonized' && b.status === 'active') b.status = 'colonized';
  if (type === 'contaminated') {
    b.status = 'contaminated';
    if (opts.label) b.contamination_type = opts.label;
  }
  await StoreDB.put('batches', b);
  await onBatchMilestone(b, type, at, opts);
}

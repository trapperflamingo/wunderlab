import type { Batch } from '../core/types';
import { state } from './state';
import { findById, groupBy } from './memo';

export function getStrain(id: string | null | undefined) {
  return findById(state.strains, id);
}
export function getBatch(id: string | null | undefined) {
  return findById(state.batches, id);
}
export function getHarvest(id: string | null | undefined) {
  return findById(state.harvests, id);
}
export function getInventory(id: string | null | undefined) {
  return findById(state.inventory_items, id);
}
export function getNote(id: string | null | undefined) {
  return findById(state.notes, id);
}
export function getPhoto(id: string | null | undefined) {
  return findById(state.photos, id);
}
export function getBatchHarvests(batchId: string) {
  return (groupBy(state.harvests, 'batch_id').get(batchId) || [])
    .slice()
    .sort((a, b) => a.flush_number - b.flush_number);
}
export function getAncestorTrail(batchId: string): Batch[] {
  const trail: Batch[] = [];
  const seen: Record<string, boolean> = {};
  let cur = getBatch(batchId);
  while (cur && !seen[cur.id]) {
    seen[cur.id] = true;
    trail.unshift(cur);
    cur = cur.parent_batch_id ? getBatch(cur.parent_batch_id) : null;
  }
  return trail;
}

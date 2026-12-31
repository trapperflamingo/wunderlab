// What deleting a batch or a stock item would affect, in words for the
// confirmation dialog.
import { state } from '../data/state';

const count = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

function listNames(names: string[], max = 3): string {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? shown + ' and ' + (names.length - max) + ' more' : shown;
}

/** Sentences describing what happens to records linked to this batch. Empty if nothing is linked. */
export function batchDeleteImpact(id: string): string[] {
  const kids = state.batches.filter((b) => b.parent_batch_id === id);
  const harvests = state.harvests.filter((h) => h.batch_id === id).length;
  const photos = state.photos.filter((p) => p.batch_id === id).length;
  const notes = state.notes.filter((n) => n.batch_id === id).length;
  const tasks = state.tasks.filter((t) => t.batch_id === id).length;
  const out: string[] = [];
  if (kids.length)
    out.push(
      count(kids.length, 'batch', 'batches') +
        ' made from it (' +
        listNames(kids.map((k) => k.batch_code)) +
        ') will become starting batches with no parent.',
    );
  const kept = [
    harvests && count(harvests, 'harvest'),
    photos && count(photos, 'photo'),
    notes && count(notes, 'note'),
  ].filter(Boolean);
  if (kept.length) out.push(listNames(kept as string[], 3) + ' will stay but no longer show a batch.');
  if (tasks) out.push(count(tasks, 'reminder') + ' for it will be deleted.');
  return out;
}

/** Sentences describing where this stock item is used. Empty if it is not used anywhere. */
export function stockDeleteImpact(id: string): string[] {
  const recipes = state.recipes.filter((r) => (r.ingredients || []).some((i) => i.item_id === id));
  const batches = state.batches.filter((b) => (b.materials_used || []).some((m) => m.item_id === id)).length;
  const notes = state.notes.filter((n) => n.inventory_item_id === id).length;
  const out: string[] = [];
  if (recipes.length)
    out.push(
      'It is an ingredient in ' +
        count(recipes.length, 'recipe') +
        ' (' +
        listNames(recipes.map((r) => r.name)) +
        '). Those will show it as a missing item, leave it out of costs, and stop taking it from stock.',
    );
  if (batches) out.push(count(batches, 'batch', 'batches') + ' used it; their records will show it as "item".');
  if (notes) out.push(count(notes, 'note') + ' linked to it will stay, without the link.');
  return out;
}

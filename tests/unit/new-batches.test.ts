import { beforeEach, expect, it } from 'vitest';
import type { Batch, InventoryItem, Recipe } from '../../src/core/types';
import { loadState } from '../../src/data/load';
import { state } from '../../src/data/state';
import { StoreDB } from '../../src/data/store';
import { createBatches, type NewBatches } from '../../src/lab/new-batches';

const start: NewBatches = {
  codes: 'A-GR01',
  batch: { parent_batch_id: null, strain_id: 's', stage: 'grain', generation: 1, dry_weight_g: 500, material_cost: 2 },
  created: '2026-12-01',
  reminders: true,
  source: { recipeId: null, cultureId: null, useStock: false },
};
const run = { prefix: 'A-GR', suffix: '', width: 2, start: 1, count: 3 };

beforeEach(async () => {
  await StoreDB.clearAll();
  await StoreDB.put('batches', { id: 'old', batch_code: 'A-GR02', stage: 'grain', status: 'active' } as Batch);
  await loadState();
});

it('starts one batch, with its first timeline entry and reminders', async () => {
  const { batches, renamed } = await createBatches(start);
  await loadState();
  expect(renamed).toBe(0);
  const b = state.batches.find((x) => x.id === batches[0].id)!;
  expect(b).toMatchObject({ batch_code: 'A-GR01', status: 'active', created_at: '2026-12-01', dry_weight_g: 500 });
  expect(b.timeline).toMatchObject([{ type: 'inoculated', at: '2026-12-01' }]);
  expect(state.tasks.some((t) => t.batch_id === b.id)).toBe(true);
});

it('moves a taken code on, for one batch and for a run', async () => {
  expect((await createBatches({ ...start, codes: 'A-GR02' })).batches[0].batch_code).toBe('A-GR03');
  const made = await createBatches({ ...start, codes: { ...run, start: 1 } });
  expect(made.batches.map((b) => b.batch_code)).toEqual(['A-GR01', 'A-GR04', 'A-GR05']);
  expect(made.renamed).toBe(2);
});

it('makes no reminders when asked not to', async () => {
  const { batches } = await createBatches({ ...start, reminders: false });
  await loadState();
  expect(state.tasks).toHaveLength(0);
  expect(batches[0].auto_tasks).toBe(false);
});

it('takes materials for every batch from inventory, never below zero', async () => {
  await StoreDB.put('inventory_items', {
    id: 'i',
    name: 'Rye',
    category: 'x',
    unit: 'g',
    stock_qty: 250,
  } as InventoryItem);
  await StoreDB.put('recipes', {
    id: 'r',
    name: 'Rye jars',
    kind: 'grain',
    units_per_run: 1,
    ingredients: [{ item_id: 'i', qty: 100, unit: 'g' }],
  } as unknown as Recipe);
  await loadState();
  const source = { recipeId: 'r', cultureId: 'c', useStock: true };
  const made = await createBatches({ ...start, codes: { ...run, start: 10 }, source });
  await loadState();
  expect(made.materialsTaken).toBe(true);
  expect(state.inventory_items[0].stock_qty).toBe(0);
  expect(made.batches[2]).toMatchObject({ recipe_id: 'r', culture_id: 'c' });
  expect(made.batches[2].materials_used).toEqual([{ item_id: 'i', qty: 100, unit: 'g' }]);
});

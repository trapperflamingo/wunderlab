// Stock: small uses, units, recipes and merges (audit of 31 Dec 2026).
import { beforeEach, describe, expect, it } from 'vitest';
import { planMerge } from '../../src/core/merge';
import type { BaseRecord, InventoryItem, LabData, Recipe } from '../../src/core/types';
import { buildBackupPayload } from '../../src/data/backup-file';
import { planStockRollup } from '../../src/data/housekeeping';
import { loadState } from '../../src/data/load';
import { state } from '../../src/data/state';
import { STORES, StoreDB } from '../../src/data/store';
import { Undo } from '../../src/data/undo';
import { undoLast } from '../../src/data/undo-last';
import { fmtQty, recipeNeeds, recipeRunCost } from '../../src/lab/cultures-recipes';
import { createBatches } from '../../src/lab/new-batches';

const item = (unit: string, stock_qty: number, more = {}) =>
  ({ id: 'i', name: 'Agar', category: 'x', unit, stock_qty, cost_per_unit: 1, ...more }) as InventoryItem;
const recipe = (...lines: [number, string][]) =>
  ({
    id: 'r',
    name: 'R',
    kind: 'grain',
    units_per_run: 1,
    ingredients: lines.map(([qty, unit]) => ({ item_id: 'i', name: 'Agar', qty, unit })),
  }) as Recipe;
const save = async (rec: InventoryItem) => {
  await StoreDB.put('inventory_items', rec);
  await loadState();
};
const stock = () => state.inventory_items[0].stock_qty;
const use = async (n: number) => save({ ...state.inventory_items[0], stock_qty: stock() - n });
const start = async (count: number) => {
  const made = await createBatches({
    codes: { prefix: 'B', suffix: '', width: 2, start: 1, count },
    batch: { parent_batch_id: null, strain_id: 's', stage: 'grain', generation: 1, dry_weight_g: 1, material_cost: 0 },
    created: '2026-12-01',
    reminders: false,
    source: { recipeId: 'r', cultureId: null, useStock: true },
  });
  await loadState();
  return made;
};
/** The lab as a file, as an export holds it. */
const file = () => JSON.parse(JSON.stringify(buildBackupPayload().stores)) as LabData;
async function merge(from: LabData) {
  const plan = planMerge(StoreDB.mem, from, STORES);
  StoreDB.raw++;
  for (const p of plan.puts) await StoreDB.put(p.store, p.record);
  for (const d of plan.deletes) await StoreDB.delete(d.store, d.id);
  StoreDB.raw--;
  await loadState();
}
const wait = () => new Promise((r) => setTimeout(r, 5));

beforeEach(async () => {
  await StoreDB.clearAll();
  Undo.close();
  await loadState();
});

describe('small uses count', () => {
  it('half-gram uses, and grams of something kept in kilograms', async () => {
    await save(item('g', 50));
    for (let i = 0; i < 50; i++) await use(0.4);
    expect(stock()).toBe(30);
    await save(item('kg', 1, { id: 'i' }));
    for (let i = 0; i < 50; i++) await use(0.004);
    expect(stock()).toBe(0.8);
  });
  it('through a recipe', async () => {
    await save(item('g', 100));
    await StoreDB.put('recipes', recipe([0.4, 'g']));
    await loadState();
    expect((await start(20)).materialsTaken).toBe(true);
    expect(stock()).toBe(92);
  });
  it('shows them', () => {
    expect(fmtQty(0.0004, 'kg')).toBe('0.0004 kg');
    expect(fmtQty(0.04, 'kg')).toBe('0.04 kg');
    expect(fmtQty(2.5, 'g')).toBe('2.5 g');
    expect(fmtQty(0, 'g')).toBe('0 g');
  });
  it('saving an item without changing its amount logs nothing', async () => {
    await save(item('kg', 1 / 3));
    await save({ ...state.inventory_items[0], name: 'Agar powder' });
    expect(StoreDB.mem.stock_log).toEqual([]);
  });
});

describe('recipes and units', () => {
  it('a recipe in grams takes grams from an item now counted in kilograms', async () => {
    await save(item('g', 20000, { cost_per_unit: 0.002 }));
    await StoreDB.put('recipes', recipe([500, 'g']));
    await save({ ...state.inventory_items[0], unit: 'kg', stock_qty: 20, cost_per_unit: 2 });
    const { batches } = await start(1);
    expect(stock()).toBe(19.5);
    expect(batches[0].materials_used).toEqual([{ item_id: 'i', qty: 0.5, unit: 'kg' }]);
    expect(recipeRunCost(state.recipes[0])).toBe(1);
  });
  it('takes nothing when the units have nothing in common, and says so', async () => {
    await save(item('bags', 4));
    await StoreDB.put('recipes', recipe([500, 'g']));
    await loadState();
    expect(recipeNeeds(state.recipes[0], 1)).toMatchObject([{ missing: true, qty: 500, unit: 'g', item: { id: 'i' } }]);
    await start(1);
    expect(stock()).toBe(4);
  });
  it('an item on two lines is taken for both, and the shortage is of both', async () => {
    await save(item('g', 1000));
    await StoreDB.put('recipes', recipe([300, 'g'], [0.1, 'kg']));
    await loadState();
    expect(recipeNeeds(state.recipes[0], 3).map((n) => n.short)).toEqual([0, 200]);
    await start(1);
    expect(stock()).toBe(600);
  });
});

describe('merging stock', () => {
  it('a use that was undone stays undone', async () => {
    await save(item('g', 1000));
    Undo.close();
    await use(500);
    Undo.close('Used');
    const before = file();
    await wait();
    await undoLast(true);
    expect(stock()).toBe(1000);
    await merge(before);
    expect(stock()).toBe(1000);
  });
  it('uses from before a change of unit stay out, and undoing the change brings them back', async () => {
    await save(item('g', 5000));
    await use(1000);
    const before = file();
    await wait();
    Undo.close();
    await save({ ...state.inventory_items[0], unit: 'kg', stock_qty: 4 });
    Undo.close('Unit');
    await use(0.5);
    Undo.close('Used');
    expect(stock()).toBe(3.5);
    await merge(before);
    expect([stock(), state.inventory_items[0].unit]).toEqual([3.5, 'kg']);
    await undoLast(true);
    await undoLast(true);
    expect([stock(), state.inventory_items[0].unit]).toEqual([4000, 'g']);
  });
  it('uses in the old unit on another device are converted', async () => {
    await save(item('kg', 4));
    StoreDB.raw++;
    const at = new Date(Date.now() + 1000).toISOString();
    await StoreDB.put('stock_log', { id: 'x', item_id: 'i', delta: -500, unit: 'g', at } as BaseRecord);
    StoreDB.raw--;
    await loadState();
    expect(stock()).toBe(3.5);
  });
  it('a count after two devices used the same stock is what was counted', async () => {
    await save(item('g', 1000));
    StoreDB.raw++;
    for (const id of ['a', 'b'])
      await StoreDB.put('stock_log', { id, item_id: 'i', delta: -800, at: new Date().toISOString() } as BaseRecord);
    StoreDB.raw--;
    await loadState();
    expect(stock()).toBe(0);
    await save({ ...state.inventory_items[0], name: 'Renamed' });
    await save({ ...state.inventory_items[0], stock_qty: 1000 });
    expect(stock()).toBe(1000);
  });
  it('carrying old entries forward leaves out those from before the unit changed', () => {
    const e = (id: string, delta: number, at: string, unit?: string) => ({ id, item_id: 'i', delta, at, unit });
    const plan = planStockRollup(
      [
        e('old', -1000, '2026-01-01T00:00:00.000Z'),
        e('g', -500, '2026-03-01T00:00:00.000Z', 'g'),
        e('kg', -1, '2026-04-01T00:00:00.000Z', 'kg'),
      ],
      new Map([['i', item('kg', 0, { base_qty: 9, base_at: '2026-02-01T00:00:00.000Z' })]]),
      '2026-06-01T00:00:00.000Z',
    );
    expect(plan.add).toMatchObject([{ delta: -1.5, unit: 'kg' }]);
    expect(plan.remove.sort()).toEqual(['g', 'kg', 'old']);
  });
});

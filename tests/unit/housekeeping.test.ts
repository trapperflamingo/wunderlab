import { describe, expect, it } from 'vitest';
import { planStockRollup, stockCutoff } from '../../src/data/housekeeping';
import { planMerge } from '../../src/core/merge';
import type { InventoryItem, StockEntry } from '../../src/core/types';

const e = (id: string, item: string, delta: number, at: string): StockEntry =>
  ({ id, item_id: item, delta, at }) as StockEntry;

const items = new Map([['inv', { id: 'inv', unit: 'g' } as InventoryItem]]);

describe('stock log carry-forward', () => {
  const cutoff = stockCutoff(new Date('2026-12-18T12:00:00Z'));
  it('cuts off at the start of the month six months back', () => {
    expect(cutoff).toBe('2026-06-01T00:00:00.000Z');
  });
  const log = [
    e('a1', 'inv', -1, '2026-01-05T00:00:00.000Z'),
    e('a2', 'inv', -2.5, '2026-05-31T23:00:00.000Z'),
    e('a3', 'inv', -4, '2026-07-01T00:00:00.000Z'),
    e('g1', 'gone', -3, '2026-01-01T00:00:00.000Z'),
  ];
  const plan = planStockRollup(log, items, cutoff);
  it('adds old entries into one, keeps recent ones, and drops entries for deleted items', () => {
    expect(plan.add).toHaveLength(1);
    expect(plan.add[0]).toMatchObject({ id: 'stk_roll_inv_2026-06', delta: -3.5, rolled_before: cutoff });
    expect(plan.remove.sort()).toEqual(['a1', 'a2', 'g1']);
  });
  it('is the same entry on every device, and running it again changes nothing', () => {
    const after = [plan.add[0], log[2]];
    expect(planStockRollup(after, items, cutoff)).toEqual({ add: [], remove: [] });
  });
  it('an older transfer file does not count rolled-up entries twice', () => {
    const here = { stock_log: [plan.add[0], log[2]] };
    const oldFile = { stock_log: log.slice(0, 3) };
    const m = planMerge(here, oldFile, ['stock_log']);
    expect(m.puts).toEqual([]);
    expect(m.deletes).toEqual([]);
  });
  it('a carried-forward entry from another device replaces the entries it covers here', () => {
    const here = { stock_log: log.slice(0, 3) };
    const fromOther = { stock_log: [plan.add[0], log[2]] };
    const m = planMerge(here, fromOther, ['stock_log']);
    expect(m.puts.map((p) => p.record.id)).toEqual(['stk_roll_inv_2026-06']);
    expect(m.deletes.map((d) => d.id).sort()).toEqual(['a1', 'a2']);
  });
});

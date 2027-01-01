import { convertAmount } from '../core/cell-values';
import { editTime } from '../core/edit-time';
import { uid } from '../core/ids';
import type { InventoryItem, StockEntry } from '../core/types';
import { Memory } from './memory';

/* ---------- Stock: a starting amount plus a log of changes ---------- */

/** Enough for a milligram of something counted in kilograms. */
export const stockRound = (n: number): number => Number(n.toFixed(6));
/** Smaller than this is a rounding error, not a change. */
const NOISE = 5e-7;

/**
 * How much a log entry adds to its item, in the item's unit. Entries from
 * before the item was last counted afresh (`base_at`) are in its starting
 * amount already. They stay in the log, so a merge can't bring them back.
 */
export function entryAmount(e: StockEntry, item: Pick<InventoryItem, 'unit' | 'base_at'>): number {
  if (item.base_at && (e.rolled_before || e.at || '') <= item.base_at) return 0;
  const delta = Number(e.delta) || 0;
  return (e.unit ? convertAmount(delta, e.unit, item.unit) : delta) || 0;
}

const entriesOf = (id: string): StockEntry[] => Memory.stores.stock_log.filter((l) => l.item_id === id);

/** The sum as it is: below zero when two devices used the same stock. */
function counted(item: InventoryItem): number {
  if (item.base_qty === undefined || item.base_qty === null) return Number(item.stock_qty) || 0;
  const sum = entriesOf(item.id).reduce((t, l) => t + entryAmount(l, item), 0);
  return stockRound(Number(item.base_qty) + sum);
}

export const stockNow = (item: InventoryItem): number => Math.max(0, counted(item));

/**
 * What saving an item means for its stock: the item with its starting amount,
 * and the log entry for this change, if any.
 */
export function planStock(item: InventoryItem): { item: InventoryItem; log: StockEntry | null } {
  const prev = Memory.stores.inventory_items.find((x) => x.id === item.id);
  if (!prev || prev.unit !== item.unit || prev.base_qty === undefined || prev.base_qty === null) {
    const old = entriesOf(item.id);
    const last = old.reduce((t, e) => (e.at > t ? e.at : t), prev?.base_at || '');
    const fresh = { ...item, base_qty: Number(item.stock_qty) || 0 };
    if (old.length || prev?.base_at) fresh.base_at = editTime(last);
    return { item: fresh, log: null };
  }
  const base = { ...item, base_qty: Number(prev.base_qty) };
  if (prev.base_at) base.base_at = prev.base_at;
  const want = Number(item.stock_qty) || 0;
  if (Math.abs(want - stockNow(prev)) < NOISE) return { item: base, log: null };
  const delta = stockRound(want - counted(prev));
  const log = { id: uid('stk'), item_id: item.id, delta, unit: item.unit, at: editTime(prev.base_at) };
  return { item: base, log };
}

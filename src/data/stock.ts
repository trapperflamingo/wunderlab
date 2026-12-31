import type { InventoryItem, StockEntry } from '../core/types';
import { uid } from '../core/ids';
import { Memory } from './memory';

/* ---------- Stock: a starting amount plus a log of changes ---------- */
export function stockNow(item: InventoryItem): number {
  if (item.base_qty === undefined || item.base_qty === null) return Number(item.stock_qty) || 0;
  const sum = Memory.stores.stock_log.reduce((t, l) => (l.item_id === item.id ? t + (Number(l.delta) || 0) : t), 0);
  return Math.max(0, Number((Number(item.base_qty) + sum).toFixed(4)));
}

/**
 * What saving an item means for its stock: the item with its starting amount,
 * old log entries to delete first, and the entry for this change, if any.
 */
export function planStock(item: InventoryItem): { item: InventoryItem; drop: string[]; log: StockEntry | null } {
  const entries = () => Memory.stores.stock_log.filter((l) => l.item_id === item.id).map((l) => l.id);
  const startOver = { ...item, base_qty: Number(item.stock_qty) || 0 };
  const prev = Memory.stores.inventory_items.find((x) => x.id === item.id);
  if (!prev) return { item: startOver, drop: [], log: null };
  if (prev.unit !== item.unit) return { item: startOver, drop: entries(), log: null };
  const fresh = prev.base_qty === undefined || prev.base_qty === null;
  const base = fresh ? Number(prev.stock_qty) || 0 : Number(prev.base_qty);
  const delta = Number(((Number(item.stock_qty) || 0) - stockNow(prev)).toFixed(4));
  // Ignore rounding noise from unit conversion in the edit form.
  const noise = item.unit === 'g' || item.unit === 'mL' ? 0.5 : 0.005;
  const log =
    Math.abs(delta) >= noise ? { id: uid('stk'), item_id: item.id, delta, at: new Date().toISOString() } : null;
  return { item: { ...item, base_qty: base }, drop: fresh ? entries() : [], log };
}

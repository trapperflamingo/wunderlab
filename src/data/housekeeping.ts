// Keeps two lists from growing forever. Runs at most once a day, after the
// lab has loaded, and is never undoable.
//
// - Recently deleted: entries older than TRASH_DAYS lose the deleted record
//   (and its photo), keeping only a small marker of the deletion. The marker
//   stops an old transfer file from bringing the record back.
// - Stock log: for each item, entries from before the start of the month
//   STOCK_MONTHS ago are added up into one carried-forward entry. Its id is
//   fixed by item and month, so two devices doing this produce the same entry.
//   Entries for items that no longer exist (and can't be restored) go.
import { noteProblem } from '../core/problems';
import type { StockEntry, TrashEntry } from '../core/types';
import { feature, Persist, safeStorage } from './persist-bridge';
import { StoreDB } from './store';
import { Undo } from './undo';
import { refuseWrite } from './lab-access';
import { localDateISO } from '../core/format';

const TRASH_DAYS = 60;
const STOCK_MONTHS = 6;
const LAST_RUN_KEY = 'wunderlab_housekeeping_day';

export interface HousekeepingResult {
  trashPruned: number;
  stockRolled: number;
  stockRemoved: number;
  photoFilesRemoved: number;
}

/** First instant of the month `months` before `now`, as an edit-time string. */
export function stockCutoff(now: Date, months = STOCK_MONTHS): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1)).toISOString();
}

/** What to change in the stock log; pure, so it can be tested on its own. */
export function planStockRollup(
  log: StockEntry[],
  itemIds: Set<string>,
  cutoff: string,
): { add: StockEntry[]; remove: string[] } {
  const add: StockEntry[] = [];
  const remove: string[] = [];
  const byItem = new Map<string, StockEntry[]>();
  for (const e of log) {
    if (!itemIds.has(e.item_id)) {
      remove.push(e.id);
      continue;
    }
    const old = e.rolled_before ? e.rolled_before <= cutoff : (e.at || '') < cutoff;
    if (old) byItem.set(e.item_id, [...(byItem.get(e.item_id) || []), e]);
  }
  const month = cutoff.slice(0, 7);
  for (const [item, old] of byItem) {
    // Already a single carried-forward entry up to this cutoff: nothing to do.
    if (old.length === 1 && old[0].rolled_before === cutoff) continue;
    const delta = Number(old.reduce((t, e) => t + (Number(e.delta) || 0), 0).toFixed(4));
    add.push({
      id: 'stk_roll_' + item + '_' + month,
      item_id: item,
      delta,
      at: new Date(Date.parse(cutoff) - 1).toISOString(),
      rolled_before: cutoff,
    } as StockEntry);
    for (const e of old) if (e.id !== 'stk_roll_' + item + '_' + month) remove.push(e.id);
  }
  return { add, remove };
}

export async function runHousekeeping(now = new Date(), force = false): Promise<HousekeepingResult | null> {
  const today = localDateISO(now);
  if (!force && safeStorage.get(LAST_RUN_KEY, '') === today) return null;
  if (refuseWrite()) return null;
  const res: HousekeepingResult = { trashPruned: 0, stockRolled: 0, stockRemoved: 0, photoFilesRemoved: 0 };
  Undo.paused++;
  StoreDB.raw++;
  try {
    // Recently deleted.
    const cutoff = new Date(now.getTime() - TRASH_DAYS * 86400000).toISOString();
    const shrink = (StoreDB.list('trash') as TrashEntry[]).filter(
      (t) => !t.pruned && (t.deleted_at || '') < cutoff && t.record,
    );
    if (shrink.length) {
      await StoreDB.bulkPut(
        'trash',
        shrink.map((t) => ({
          id: t.id,
          store: t.store,
          record: { id: t.record.id },
          deleted_at: t.deleted_at,
          pruned: true,
        })) as TrashEntry[],
      );
      res.trashPruned = shrink.length;
    }

    // Stock log. Items still restorable from Recently deleted keep their log.
    const items = new Set(StoreDB.list('inventory_items').map((i) => i.id));
    for (const t of StoreDB.list('trash') as TrashEntry[])
      if (t.store === 'inventory_items' && !t.pruned && t.record) items.add(t.record.id);
    const plan = planStockRollup(StoreDB.list('stock_log') as StockEntry[], items, stockCutoff(now));
    if (plan.add.length) await StoreDB.bulkPut('stock_log', plan.add);
    for (const id of plan.remove) await StoreDB.delete('stock_log', id);
    res.stockRolled = plan.add.length;
    res.stockRemoved = plan.remove.length;
  } finally {
    StoreDB.raw--;
    Undo.paused--;
  }

  // Desktop: photo files nothing uses any more.
  if (Persist?.cleanUnusedFiles) {
    try {
      res.photoFilesRemoved = await feature('cleanUnusedFiles', 'Photo clean-up')();
    } catch (e) {
      noteProblem('file', 'Photo clean-up failed', e);
    }
  }
  safeStorage.set(LAST_RUN_KEY, today);
  return res;
}

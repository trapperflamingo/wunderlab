// Combining records that come from another device or a transfer file.
// Rule: for each record, the newer edit wins. A deletion counts as an edit
// made when the record was deleted.
import type { BaseRecord, LabData, StockEntry, StoreName, TrashEntry } from './types';

export interface MergePlan {
  puts: { store: StoreName; record: BaseRecord }[];
  deletes: { store: StoreName; id: string }[];
  /** Records left alone because the copy here is as new or newer. */
  kept: number;
}

const stamp = (r: { updated_at?: string } | undefined) => (r && r.updated_at) || '';
const key = (store: string, id: string) => store + '\u0000' + id;

export function planMerge(local: Partial<LabData>, incoming: Partial<LabData>, stores: StoreName[]): MergePlan {
  const plan: MergePlan = { puts: [], deletes: [], kept: 0 };
  const here = new Map<string, BaseRecord>();
  for (const s of stores) for (const r of (local[s] || []) as BaseRecord[]) here.set(key(s, r.id), r);
  // When each record was deleted here, if it was.
  const deletedHere = new Map<string, string>();
  for (const t of (local.trash || []) as TrashEntry[]) {
    if (t && t.record) deletedHere.set(key(t.store, t.record.id), t.deleted_at || '');
  }

  // Stock log entries carried forward into one entry per item (see data/housekeeping.ts).
  const rolledHere = rolledBefore((local.stock_log || []) as StockEntry[]);
  const put = new Set<string>();
  for (const store of stores) {
    for (const rec of (incoming[store] || []) as BaseRecord[]) {
      if (store === 'stock_log' && stockAlreadyCounted(rec as StockEntry, rolledHere)) {
        plan.kept++;
        continue;
      }
      const k = key(store, rec.id);
      const mine = here.get(k);
      const gone = deletedHere.get(k);
      if (!mine) {
        // Deleted here after the other copy was last edited: stays deleted.
        if (gone !== undefined && gone >= stamp(rec)) plan.kept++;
        else {
          plan.puts.push({ store, record: rec });
          put.add(k);
        }
      } else if (stamp(rec) > stamp(mine)) {
        plan.puts.push({ store, record: rec });
        put.add(k);
      }
      // Records saved before edit times were kept have no stamp: the copy
      // here stays, so a transfer never quietly undoes local work.
      else plan.kept++;
    }
  }
  // Deletions made on the other device win over any older edit here,
  // including edits from before edit times were kept.
  for (const t of (incoming.trash || []) as TrashEntry[]) {
    if (!t || !t.record || !stores.includes(t.store)) continue;
    const k = key(t.store, t.record.id);
    const mine = here.get(k);
    if (mine && !put.has(k) && (t.deleted_at || '') > stamp(mine)) plan.deletes.push({ store: t.store, id: mine.id });
  }
  // A carried-forward entry from the other device replaces the entries it covers here.
  if (stores.includes('stock_log')) {
    const rolledThere = rolledBefore(
      plan.puts.filter((p) => p.store === 'stock_log').map((p) => p.record as StockEntry),
    );
    for (const e of (local.stock_log || []) as StockEntry[]) {
      const cut = rolledThere.get(e.item_id);
      if (!cut) continue;
      const covered = e.rolled_before ? e.rolled_before < cut : (e.at || '') < cut;
      if (covered) plan.deletes.push({ store: 'stock_log', id: e.id });
    }
  }
  return plan;
}

/** For each stock item, the latest time before which its log was carried forward. */
function rolledBefore(entries: StockEntry[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of entries) {
    if (e && e.rolled_before && e.rolled_before > (out.get(e.item_id) || '')) out.set(e.item_id, e.rolled_before);
  }
  return out;
}

/** True if this stock entry is already included in a carried-forward entry here. */
function stockAlreadyCounted(e: StockEntry, rolledHere: Map<string, string>): boolean {
  const cut = rolledHere.get(e.item_id);
  if (!cut) return false;
  return e.rolled_before ? e.rolled_before <= cut : (e.at || '') < cut;
}

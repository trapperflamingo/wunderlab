// The lab's records as held in memory, and whether they are being saved. Only
// StoreDB (store.ts) changes them; files it depends on read them from here.
import type { BaseRecord, LabData, StoreName } from '../core/types';

const ownValue = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(ownValue)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ownValue(x)]))
      : v;
/**
 * A record of its own, lists inside it included. Screens change the copies they
 * hold before saving; if a timeline were shared, the stored record would change
 * too, and undo would no longer know what it was.
 */
export const ownCopy = <T extends object>(r: T): T => ownValue(r) as T;

export const Memory = {
  mode: 'memory' as 'memory' | 'device',
  stores: <LabData>{
    strains: [],
    inventory_items: [],
    batches: [],
    harvests: [],
    notes: [],
    photos: [],
    tasks: [],
    cultures: [],
    recipes: [],
    stock_log: [],
    trash: [],
    lab_lists: [],
  },
  /** A store's records, seen as plain records. */
  list(storeName: StoreName): BaseRecord[] {
    return (this.stores[storeName] || []) as BaseRecord[];
  },
  setList(storeName: StoreName, list: BaseRecord[]): void {
    (this.stores as unknown as Record<StoreName, BaseRecord[]>)[storeName] = list;
  },
};

import { noteProblem } from '../core/problems';
import { ALL_STORES } from '../core/types';
import type { BaseRecord, InventoryItem, LabData, StoreName } from '../core/types';
import { markChanged } from './changes';
import { Memory, ownCopy } from './memory';
import { Persist, memStorage, persistCall } from './persist-bridge';
import { CLOCK_SLACK_MS, scrubList } from './sanitize';
import { planStock, stockNow } from './stock';
import { Undo } from './undo';
import { currentLab, refuseWrite } from './lab-access';

// All lab records, held in memory and copied to the platform's storage.
export const STORES: StoreName[] = ALL_STORES;
export const SEEDED_KEY = 'wunderlab_seeded_v2';
/** Now, but always later than the record's last edit, even if the clock was set back since. */
export function editTime(last?: string): string {
  const now = Date.now();
  const before = Date.parse(last || '') || 0;
  return new Date(before >= now && before < now + CLOCK_SLACK_MS ? before + 1 : now).toISOString();
}

export const StoreDB = {
  _initP: null as Promise<void> | null,
  raw: 0, // above zero while restoring records exactly as they were

  get mode() {
    return Memory.mode;
  },
  get mem(): LabData {
    return Memory.stores;
  },
  list: (storeName: StoreName) => Memory.list(storeName),
  setList: (storeName: StoreName, list: BaseRecord[]) => Memory.setList(storeName, list),

  init(): Promise<void> {
    if (this._initP) return this._initP;
    this._initP = (async () => {
      if (!Persist) {
        Memory.mode = 'memory';
        return;
      }
      try {
        const snap = await Persist.ready;
        STORES.forEach((s) => this.setList(s, scrubList(snap.stores[s], s)));
        Object.keys(snap.kv || {}).forEach((k) => {
          memStorage[k] = String(snap.kv[k]);
        });
        Memory.mode = 'device';
      } catch (e) {
        noteProblem('save', 'Saved data could not be read; nothing is kept this session', e);
        Memory.mode = 'memory';
      }
    })();
    return this._initP;
  },

  _upsert(storeName: StoreName, item: BaseRecord): void {
    const arr = this.list(storeName);
    const idx = arr.findIndex((x) => x.id === item.id);
    if (idx >= 0) arr[idx] = ownCopy(item);
    else arr.push(ownCopy(item));
    this.setList(storeName, arr);
  },

  /** Copies of a store's records; stock items carry their current amount. */
  async getAll(storeName: StoreName): Promise<BaseRecord[]> {
    await this.init();
    return this.list(storeName).map((x) =>
      storeName === 'inventory_items' ? { ...x, stock_qty: stockNow(x as InventoryItem) } : ownCopy(x),
    );
  },

  async prepare<T extends BaseRecord>(storeName: StoreName, item: T): Promise<T> {
    if (this.raw) return item;
    if (storeName === 'stock_log' || storeName === 'trash') return item;
    // Undo puts back an older copy: it keeps its stock baseline, but gets a
    // fresh edit time so it counts as the newest edit when devices sync.
    if (storeName === 'inventory_items' && !Undo.applying) {
      const plan = planStock(item as unknown as InventoryItem);
      for (const id of plan.drop) await this.delete('stock_log', id);
      if (plan.log) await this.put('stock_log', plan.log);
      item = plan.item as unknown as T;
    }
    const stamp: { updated_at: string; updated_by?: string } = { updated_at: editTime(item.updated_at) };
    const by = currentLab() === 'shared' ? Persist?.userId : null;
    if (by) {
      stamp.updated_by = by;
    }
    return Object.assign({}, item, stamp);
  },

  async put<T extends BaseRecord>(storeName: StoreName, item: T): Promise<T> {
    await this.init();
    if (refuseWrite()) return item;
    item = await this.prepare(storeName, item);
    Undo.note(storeName, item.id);
    markChanged();
    this._upsert(storeName, item);
    if (this.mode === 'device') await persistCall((P) => P.put(storeName, item));
    return item;
  },

  async bulkPut(storeName: StoreName, items: BaseRecord[]): Promise<void> {
    await this.init();
    if (!items || !items.length || refuseWrite()) return;
    const ready: BaseRecord[] = [];
    for (let i = 0; i < items.length; i++) ready.push(await this.prepare(storeName, items[i]));
    items = ready;
    items.forEach((item) => Undo.note(storeName, item.id));
    markChanged();
    const arr = this.list(storeName);
    const at = new Map(arr.map((x, i) => [x.id, i]));
    for (const item of items) {
      const i = at.get(item.id) ?? arr.length;
      at.set(item.id, i);
      arr[i] = ownCopy(item);
    }
    this.setList(storeName, arr);
    if (this.mode === 'device') await persistCall((P) => P.bulkPut(storeName, items));
  },

  async delete(storeName: StoreName, id: string): Promise<void> {
    await this.init();
    if (refuseWrite()) return;
    const gone = this.list(storeName).find((x) => x.id === id);
    if (gone && storeName !== 'trash' && storeName !== 'stock_log') {
      // Undoing a new record also deletes it. That is noted too, so a transfer
      // file can't bring it back, but it is hidden from Recently deleted.
      await this.put('trash', <BaseRecord>{
        id: storeName + '.' + id,
        store: storeName,
        record: Object.assign({}, gone),
        deleted_at: new Date().toISOString(),
        deleted_by: currentLab() === 'shared' ? Persist?.userId : null,
        ...(Undo.applying ? { undone: true } : {}),
      });
    }
    Undo.note(storeName, id);
    markChanged();
    this.setList(
      storeName,
      this.list(storeName).filter((x) => x.id !== id),
    );
    if (this.mode === 'device') await persistCall((P) => P.delete(storeName, id));
  },

  /**
   * Replaces the whole lab, as a restore does. Throws, with nothing changed,
   * when it can't be saved.
   */
  async replaceAll(
    stores: Partial<Record<StoreName, BaseRecord[]>>,
    step: (done: number, total: number) => void = () => {},
  ): Promise<void> {
    await this.init();
    if (refuseWrite()) return;
    // One of each: a file can hold a record twice, and the last one counts.
    const all = Object.fromEntries(
      STORES.map((s) => [s, [...new Map((stores[s] || []).map((r) => [r.id, r])).values()]]),
    ) as Record<StoreName, BaseRecord[]>;
    const saves = this.mode === 'device';
    const atOnce = saves && Persist?.replaceAll;
    if (atOnce) await atOnce.call(Persist, all, step);
    const gone: [StoreName, string][] = [];
    for (const s of STORES) {
      const kept = new Set(all[s].map((r) => r.id));
      for (const r of this.list(s)) if (!kept.has(r.id)) gone.push([s, r.id]);
      Undo.noteAll(s);
      all[s].forEach((r) => Undo.note(s, r.id));
    }
    markChanged();
    STORES.forEach((s) => this.setList(s, all[s].map(ownCopy)));
    if (!saves || atOnce) return;
    // New records first: if this is cut short, nothing has been lost yet.
    for (const s of STORES) await persistCall((P) => P.bulkPut(s, all[s]));
    for (const [s, id] of gone) await persistCall((P) => P.delete(s, id));
  },

  async clearAll(): Promise<void> {
    await this.init();
    if (refuseWrite()) return;
    STORES.forEach((s) => Undo.noteAll(s));
    markChanged();
    STORES.forEach((s) => this.setList(s, []));
    if (this.mode === 'device') await persistCall((P) => P.clearAll(STORES));
  },
};

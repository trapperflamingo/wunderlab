import type { BaseRecord, StoreName } from '../core/types';
import { STORES, StoreDB } from './store';
import { dataEvents } from './events';
import { state } from './state';

export async function loadState() {
  const lists = await Promise.all(STORES.map((s) => StoreDB.getAll(s)));
  const target = state as unknown as Record<StoreName, BaseRecord[]>;
  STORES.forEach((s, i) => {
    target[s] = lists[i] || [];
  });
  dataEvents.loaded();
}

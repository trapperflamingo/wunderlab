import { noteProblem } from '../core/problems';
import type { StoragePort } from './storage-port';
import { platformStorage } from '../platform';
// Where data is kept on this host (null: nowhere, for this session only),
// plus a small store of settings that is copied to it.
export const Persist: StoragePort | null = platformStorage;
export function persistCall(fn: (p: StoragePort) => unknown): Promise<unknown> {
  if (!Persist) return Promise.resolve();
  try {
    return Promise.resolve(fn(Persist)).catch((e) => {
      noteProblem('save', 'Saving failed', e);
    });
  } catch (e) {
    noteProblem('save', 'Saving failed', e);
    return Promise.resolve();
  }
}
export const memStorage: Record<string, string> = {};
export const safeStorage = {
  get(key: string, fallback: string): string {
    return key in memStorage ? memStorage[key] : fallback;
  },
  set(key: string, val: unknown): void {
    memStorage[key] = String(val);
    persistCall((P) => P.setKV(key, String(val)));
  },
  remove(key: string): void {
    delete memStorage[key];
    persistCall((P) => P.removeKV(key));
  },
};

/** The storage this app saves to. Throws when there is none (this session only). */
function storage(): StoragePort {
  if (!Persist) throw new Error('Nothing is saved on this device in this session.');
  return Persist;
}

/** A storage feature this device may not have. Throws a plain message when it is missing. */
export function feature<K extends keyof StoragePort>(key: K, what: string): NonNullable<StoragePort[K]> {
  const s = storage();
  const f = s[key];
  if (f === undefined || f === null) throw new Error(what + ' is not available on this device.');
  return (typeof f === 'function' ? f.bind(s) : f) as NonNullable<StoragePort[K]>;
}

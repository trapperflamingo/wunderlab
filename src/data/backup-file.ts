// What a JSON backup file holds: building one, counting it, and checking one
// that is being restored.
import type { BaseRecord, StoreName } from '../core/types';
import { prefs } from './prefs';
import { scrubList } from './sanitize';
import { STORES, StoreDB } from './store';

/** A backup file's contents. */
export interface BackupPayload {
  app: string;
  schemaVersion: number;
  exportedAt: string;
  unitSystem: string;
  stores: Partial<Record<StoreName, BaseRecord[]>>;
  /** Automatic backups only: why it was made. */
  backupReason?: string;
}

export function buildBackupPayload(): BackupPayload {
  return {
    app: 'WunderLab',
    schemaVersion: 4,
    exportedAt: new Date().toISOString(),
    unitSystem: prefs().units.weight,
    stores: STORES.reduce((o: Partial<Record<StoreName, BaseRecord[]>>, st) => {
      o[st] = StoreDB.mem[st] || [];
      return o;
    }, {}),
  };
}

/** What a backup holds, in words, leaving out bookkeeping lists. */
const STORE_WORDS: Partial<Record<StoreName, [string, string]>> = {
  batches: ['batch', 'batches'],
  harvests: ['harvest', 'harvests'],
  strains: ['strain', 'strains'],
  cultures: ['culture', 'cultures'],
  recipes: ['recipe', 'recipes'],
  inventory_items: ['stock item', 'stock items'],
  notes: ['note', 'notes'],
  photos: ['photo', 'photos'],
  tasks: ['reminder', 'reminders'],
};

export function backupCounts(clean: Partial<Record<StoreName, BaseRecord[]>>): { label: string; n: number }[] {
  return (Object.keys(STORE_WORDS) as StoreName[]).map((s) => {
    const n = (clean[s] || []).length;
    const w = STORE_WORDS[s]!;
    return { label: n === 1 ? w[0] : w[1], n };
  });
}

export function backupCountsText(clean: Partial<Record<StoreName, BaseRecord[]>>): string {
  const parts = backupCounts(clean)
    .filter((c) => c.n)
    .map((c) => c.n + ' ' + c.label);
  return parts.length ? parts.join(', ') : 'no records';
}

// Validates a parsed backup file and returns clean store arrays (throws if invalid).
export function cleanBackupObject(obj: unknown): Record<StoreName, BaseRecord[]> {
  const o = (obj && typeof obj === 'object' ? obj : {}) as Record<string, unknown>;
  const storesObj = (o.stores && typeof o.stores === 'object' ? o.stores : o) as Record<string, unknown>;
  if (!STORES.some((s) => Array.isArray(storesObj[s]))) throw new Error('Missing valid WunderLab store arrays.');
  const clean = {} as Record<StoreName, BaseRecord[]>;
  STORES.forEach((s) => {
    clean[s] = scrubList(storesObj[s], s);
  });
  return clean;
}

/** How many entries of a backup file are too damaged to use. */
export function unusableIn(obj: unknown, clean: Record<StoreName, BaseRecord[]>): number {
  const o = obj as { stores?: Record<string, unknown> } & Record<string, unknown>;
  const from = o.stores && typeof o.stores === 'object' ? o.stores : o;
  return STORES.reduce((n, s) => n + (Array.isArray(from[s]) ? from[s].length : 0) - clean[s].length, 0);
}

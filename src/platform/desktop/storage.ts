import { noteProblem } from '../../core/problems';
import { ALL_STORES } from '../../core/types';
// Desktop app storage: records in a SQLite file, photos as image files, both
// in the app's data folder on this computer. Works fully offline.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import type { BaseRecord, StoreName } from '../../core/types';
import { settledReader } from './settled-read';
import type { StorageListener, StoragePort, StorageSnapshot, SyncControls } from '../../data/storage-port';

export function isDesktopApp(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

const STORES: StoreName[] = ALL_STORES;

/** Where the web view loads a stored photo from (differs on Windows). */
function photoUrl(file: string): string {
  return navigator.userAgent.includes('Windows') ? 'http://wlphoto.localhost/' + file : 'wlphoto://localhost/' + file;
}
const PHOTO_URL = /^(?:wlphoto:\/\/localhost\/|http:\/\/wlphoto\.localhost\/)([\w.-]+)$/;

/** A record as the desktop database holds it: photos name a file instead of carrying a picture. */
type DiskRecord = {
  [key: string]: unknown;
  id?: string;
  photo_file?: string;
  data_url?: unknown;
  store?: string;
  record?: DiskRecord | null;
};

// Stored photos keep a file name; the app sees a loadable address.
function toApp(store: string, r: DiskRecord): BaseRecord {
  const out: DiskRecord = { ...r };
  if (store === 'photos' && out.photo_file) {
    out.data_url = photoUrl(out.photo_file);
    delete out.photo_file;
  }
  if (store === 'trash' && out.store === 'photos' && out.record) out.record = toApp('photos', out.record) as DiskRecord;
  return out as unknown as BaseRecord;
}

async function toDisk(store: string, r: DiskRecord | BaseRecord): Promise<DiskRecord> {
  const out: DiskRecord = { ...r };
  if (store === 'photos' && typeof out.data_url === 'string') {
    const m = out.data_url.match(PHOTO_URL);
    if (m) out.photo_file = m[1];
    else if (out.data_url.startsWith('data:image/'))
      out.photo_file = await invoke<string>('save_photo', { id: out.id, dataUrl: out.data_url });
    if (out.photo_file) delete out.data_url;
  }
  if (store === 'trash' && out.store === 'photos' && out.record) out.record = await toDisk('photos', out.record);
  return out;
}

// What the desktop part of the app does by itself: each line is one of its commands.
const sync: SyncControls = {
  status: () => invoke('sync_status'),
  start: () => invoke('sync_start'),
  stop: () => invoke('sync_stop'),
  newCode: () => invoke('sync_new_code'),
  removeDevice: (id: string) => invoke('sync_remove_device', { id }),
};
const backupFiles: StoragePort['backupFiles'] = {
  dir: (folder = '') => invoke<string>('backup_dir', { folder }),
  write: (folder, name, text, keep) => invoke<string>('backup_write', { folder, name, text, keep }),
  list: (folder) => invoke('backup_list', { folder }),
  read: (path) => invoke<string>('backup_read', { path }),
  pickFolder: () => invoke<string | null>('pick_backup_folder'),
  openFolder: (folder) => invoke('open_backup_folder', { folder }),
};
const problems: StoragePort['problems'] = {
  read: () => invoke('problem_log'),
  add: (entry) => invoke('problem_add', { entry }),
  clear: () => invoke('problem_clear'),
  steps: (steps) => invoke('problem_steps', { steps }),
};

export function createDesktopStorage(): StoragePort | null {
  if (!isDesktopApp()) return null;

  let listener: StorageListener | null = null;
  let pending = 0;
  let handedOver = 0; // changes given to be saved, ever
  let failed = 0;
  let damagedFile: string | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  // Writes run one after another, in the order the app made them.
  function queue(what: string, job: () => Promise<unknown>) {
    pending++;
    handedOver++;
    listener?.status();
    chain = chain
      .then(job)
      .catch((e) => {
        failed++;
        noteProblem('save', 'Saving failed: ' + what, e);
        listener?.error(what);
      })
      .finally(() => {
        pending--;
        listener?.status();
      });
  }

  async function snapshot(): Promise<StorageSnapshot> {
    const raw = await invoke<{
      stores: Record<string, DiskRecord[]>;
      kv: Record<string, string>;
      damaged: string | null;
    }>('load_all');
    damagedFile = raw.damaged;
    const stores: StorageSnapshot['stores'] = {};
    STORES.forEach((s) => (stores[s] = (raw.stores[s] || []).map((r) => toApp(s, r))));
    return { stores, kv: raw.kv || {} };
  }

  // Another device changed something (Wi-Fi sync): show it here.
  listen(
    'lab-changed',
    settledReader({ count: () => handedOver, idle: () => chain }, snapshot, (snap) =>
      STORES.forEach((s) => listener?.records(s, snap.stores[s] || [])),
    ),
  );

  // The window is being closed: finish saving, then close.
  listen('closing', async () => {
    if (pending) {
      await invoke('closing_heard');
      listener?.closing?.();
    }
    while (pending) await chain;
    await invoke('close_now');
  });

  return {
    ready: snapshot(),
    place: 'computer',
    get pendingCount() {
      return pending;
    },
    get failedCount() {
      return failed;
    },
    put(store, item) {
      queue(store, async () => invoke('put_records', { store, records: [await toDisk(store, item)] }));
    },
    bulkPut(store, items) {
      queue(store, async () => {
        const list = [];
        for (const i of items) list.push(await toDisk(store, i));
        return invoke('put_records', { store, records: list });
      });
    },
    delete(store, id) {
      queue(store, () => invoke('delete_record', { store, id }));
    },
    replaceAll(stores, step) {
      // In turn with the other writes, but its failure is the caller's to tell.
      const work = chain.then(async () => {
        const total = stores.photos.length;
        const all: Record<string, DiskRecord[]> = {};
        for (const s of STORES) {
          all[s] = [];
          for (const r of stores[s]) {
            all[s].push(await toDisk(s, r));
            if (s === 'photos') step(all[s].length, total);
          }
        }
        await invoke('replace_all', { stores: all });
        damagedFile = null;
      });
      pending++;
      handedOver++;
      chain = work
        .catch(() => {})
        .finally(() => {
          pending--;
          listener?.status();
        });
      return work;
    },
    get damage() {
      const file = damagedFile;
      if (!file) return null;
      return {
        file,
        async done() {
          await invoke('damage_done');
          damagedFile = null;
        },
      };
    },
    clearAll(stores) {
      queue('all', () => invoke('clear_stores', { stores }));
    },
    setKV(key, value) {
      queue('settings', () => invoke('set_kv', { key, value }));
    },
    removeKV(key) {
      queue('settings', () => invoke('set_kv', { key, value: null }));
    },
    listen(fn) {
      listener = fn;
    },
    saveFile: (suggestedName, text) => invoke<string | null>('save_export', { suggestedName, text }),
    saveSheet: (suggestedName, data, kind) => {
      let bin = '';
      for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return invoke<string | null>('save_sheet', { suggestedName, dataB64: btoa(bin), kind });
    },
    backupFiles,
    async findPhotos(links) {
      const nameOf = (link: string) => link.match(PHOTO_URL)?.[1] || '';
      const lost = new Set(await invoke<string[]>('restore_photo_files', { names: links.map(nameOf) }));
      return links.filter((l) => lost.has(nameOf(l)));
    },
    cleanUnusedFiles: () => invoke<number>('clean_photo_files'),
    async notify(title, body) {
      let ok = await isPermissionGranted();
      if (!ok) ok = (await requestPermission()) === 'granted';
      if (ok) sendNotification({ title, body });
    },
    problems,
    openProject: (url) => invoke('open_project', { url }),
    newestVersion: () => invoke<string | null>('newest_version'),
    sync,
  };
}

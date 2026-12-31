// Storage on Claude's hosted pages (the prototype): records in Claude's hosted
// database, full-size photos in its file storage. Two labs: 'private' lives in
// the viewer's own database area; 'shared' is visible to everyone who can open
// the page (switched off for now). Does nothing outside Claude.
import { ALL_STORES } from '../../core/types';
import type { BaseRecord, StoreName } from '../../core/types';
import type { StorageListener, StoragePort, StorageSnapshot } from '../../data/storage-port';
import type { DocBody, HostAssets, HostDb, HostQuerySnap, HostUser } from './host';
import { localSettings, rememberedLab, rememberLab } from './local';
import { forgetUploads, offload } from './photos';
import { WriteQueue } from './write-queue';

type Lab = 'private' | 'shared';
type Host = NonNullable<Window['claude']>;

// Shared labs are built but switched off. Set to true to bring back the
// lab chooser, the switcher and the sharing screen.
const SHARED_LABS = false;

const STORES: StoreName[] = ALL_STORES;
// Settings stored with the lab; everything else stays in this browser.
const LAB_KV = ['wunderlab_seeded_v2', 'wunderlab_last_backup', 'wunderlab_changed_at'];
const SETTINGS = 'meta/settings';
const ANNOUNCE_MS = 300;

const docId = (id: string) => String(id).replace(/[^A-Za-z0-9_\-:@+]/g, (c) => '.' + c.charCodeAt(0).toString(16));

function fromDoc(body: DocBody): BaseRecord {
  const r: DocBody = { ...body };
  delete r._ord;
  if (r.asset_id) r.data_url = '/_blob/' + r.asset_id;
  if (r.store === 'photos' && r.record && r.record.asset_id)
    r.record = { ...r.record, data_url: '/_blob/' + r.record.asset_id };
  return r as unknown as BaseRecord;
}
/** Stored documents as records, oldest first. */
const inOrder = (docs: Map<string, DocBody>): BaseRecord[] =>
  Array.from(docs.values())
    .sort((a, b) => (a._ord || 0) - (b._ord || 0))
    .map(fromDoc);

/** Reads a collection once, when the database (not its cache) has answered. */
function readConfirmed(db: HostDb, path: string): Promise<[string, DocBody][]> {
  return new Promise((resolve, reject) => {
    let off: (() => void) | null = null,
      finished = false;
    off = db.collection(path).onSnapshot((snap) => {
      if (finished || snap.metadata.fromCache) return;
      finished = true;
      resolve(snap.docs.map((d) => [d.id, d.data()]));
      if (off) off();
    }, reject);
    if (finished && off) off();
  });
}

class ClaudeStorage implements StoragePort {
  private db = null as unknown as HostDb; // set by connect() before any use
  private assets: HostAssets | null = null;
  private user: HostUser | null = null;
  private me: string | null = null;
  private canShare = true;
  private owner = false;
  private openedLab: Lab | null = null;
  /** Where the open lab's documents live. */
  private prefix = '';
  private unsubs: (() => void)[] = [];
  /** Collections that changed and that the app is about to hear of. */
  private readonly announcing = new Map<StoreName, ReturnType<typeof setTimeout>>();
  /** Every collection of the open lab has been read. */
  private loaded = false;
  private listener: StorageListener | null = null;
  private readonly cache: Record<string, Map<string, DocBody>> = {}; // store -> Map(docId -> stored body)
  private readonly settings: Record<string, unknown> = {};
  private readonly ord = new Map<string, number>(); // path -> creation order
  private lastOrd = 0;
  private readonly queue = new WriteQueue({
    db: () => this.db,
    bodyFor: async (path, record) => (path === this.prefix + SETTINGS ? record : this.toDoc(path, record)),
    changed: () => this.listener?.status(),
    gaveUp: (path) => this.listener?.error(path.slice(this.prefix.length).split('/')[0]),
  });
  /** The app registers how to ask which lab to open. */
  private chooser: (ask: () => Promise<string>) => void = () => {};
  private readonly asker = new Promise<() => Promise<string>>((r) => {
    this.chooser = r;
  });
  readonly ready: Promise<StorageSnapshot>;

  constructor(private readonly host: Host) {
    this.ready = this.start();
  }

  /* ---------- Starting, and opening a lab ---------- */
  private async start(): Promise<StorageSnapshot> {
    await this.connect();
    let which = SHARED_LABS ? rememberedLab(this.me) : 'private';
    if (!which) {
      which = this.me ? await (await this.asker)() : 'shared';
      rememberLab(this.me, which);
    }
    return this.openLab(which);
  }

  private async connect(): Promise<void> {
    const host = this.host;
    this.db = (await host.use('db')) as HostDb;
    if (!this.db) throw new Error('database not available in this view');
    this.assets = ((await host.use('assets').catch(() => null)) as HostAssets | null) || null;
    this.user = ((await host.use('user').catch(() => null)) as HostUser | null) || null;
    const user = this.user;
    this.owner = user ? await user.isOwner().catch(() => false) : false;
    this.me = user ? await user.id() : null;
    this.canShare = user ? (await user.can('data.write')) !== false : true;
  }

  private closeLab(): void {
    this.unsubs.forEach((u) => {
      if (typeof u === 'function') u();
    });
    this.unsubs = [];
    this.announcing.forEach((t) => clearTimeout(t));
    this.announcing.clear();
    this.loaded = false;
    this.queue.failed = 0;
    Object.keys(this.cache).forEach((k) => delete this.cache[k]);
    Object.keys(this.settings).forEach((k) => delete this.settings[k]);
    this.ord.clear();
    forgetUploads();
  }

  private async openLab(which: string): Promise<StorageSnapshot> {
    this.closeLab();
    if (!SHARED_LABS && !this.me) throw new Error('a private lab needs a signed-in account');
    this.openedLab = (which === 'private' || !SHARED_LABS) && this.me ? 'private' : 'shared';
    this.prefix = this.openedLab === 'private' ? 'data/users/' + this.me + '/mine/' : '';
    await this.subscribe();
    if (this.openedLab === 'private' && !SHARED_LABS) await this.bringOwnerData();
    const stores: StorageSnapshot['stores'] = {};
    STORES.forEach((s) => {
      stores[s] = inOrder(this.cache[s]);
    });
    return { stores, kv: Object.assign(localSettings.all(), this.settings) };
  }

  // Resolves only once the database has confirmed every collection, so nothing
  // is judged empty (and overwritten) just because it had not arrived yet.
  private subscribe(): Promise<void> {
    const opened = this.prefix; // ignore late snapshots from a lab we have left
    return new Promise<void>((resolve, reject) => {
      const waiting = new Set<string>([...STORES, 'meta']);
      const done = (name: string) => {
        waiting.delete(name);
        if (!waiting.size && !this.loaded) {
          this.loaded = true;
          resolve();
        }
      };
      STORES.forEach((store) => {
        this.cache[store] = new Map();
        this.unsubs.push(
          this.db.collection(opened + store).onSnapshot(
            (snap) => {
              if (opened === this.prefix) this.arrived(store, snap, () => done(store));
            },
            (e) => {
              if (!this.loaded) reject(e);
              else this.listener?.lost();
            },
          ),
        );
      });
      this.unsubs.push(
        this.db.doc(opened + SETTINGS).onSnapshot(
          (snap) => {
            if (opened !== this.prefix || snap.metadata.fromCache) return;
            const data = snap.exists ? snap.data() : {};
            if (!this.queue.pending.has(opened + SETTINGS)) Object.assign(this.settings, data);
            if (!this.loaded) done('meta');
          },
          (e) => {
            if (!this.loaded) reject(e);
          },
        ),
      );
    });
  }

  /** A collection arrived: the first time while opening, later when another device changed it. */
  private arrived(store: StoreName, snap: HostQuerySnap, firstRead: () => void): void {
    const base = this.prefix + store + '/';
    const next = new Map<string, DocBody>();
    snap.docs.forEach((d) => {
      const body = d.data();
      next.set(d.id, body);
      if (body._ord) this.ord.set(base + d.id, body._ord);
    });
    this.cache[store] = next;
    if (!this.loaded) {
      if (!snap.metadata.fromCache) firstRead();
      return;
    }
    if (snap.metadata.fromCache || this.announcing.has(store)) return;
    // Every saved record comes back as the whole collection. During an import
    // that is hundreds in a row, so the app is told once per pause, not each time.
    this.announcing.set(
      store,
      setTimeout(() => {
        this.announcing.delete(store);
        this.announce(store);
      }, ANNOUNCE_MS),
    );
  }

  private announce(store: StoreName): void {
    if (!this.listener) return;
    const base = this.prefix + store + '/';
    // Keep this page's unsent edits on top of what arrived.
    const merged = new Map(this.cache[store]);
    this.queue.pending.forEach((job, path) => {
      if (path.indexOf(base) !== 0) return;
      const id = path.slice(base.length);
      if (job.record === null) merged.delete(id);
      else merged.set(id, Object.assign({ _ord: this.ord.get(path) || Date.now() }, job.record));
    });
    this.listener.records(store, inOrder(merged));
  }

  // Before shared labs were switched off, the owner's records lived in the
  // shared area. Copy them into the owner's private lab once. The originals
  // stay where they are. An interrupted copy resumes on the next visit.
  private async bringOwnerData(): Promise<void> {
    const { settings, cache, db, prefix } = this;
    if (settings.copy_done || !this.user || !(await this.user.isOwner())) return;
    const untouched = STORES.every((s) => !cache[s].size) && !Object.keys(settings).length;
    if (!untouched && !settings.copy_started) return;
    const found: [StoreName, string, DocBody][] = [];
    for (const store of STORES) {
      (await readConfirmed(db, store)).forEach(([id, body]) => {
        if (!cache[store].has(id)) found.push([store, id, body]);
      });
    }
    const meta = db.doc(prefix + SETTINGS);
    if (found.length) {
      settings.copy_started = true;
      await meta.set(Object.assign({}, settings));
      for (const [store, id, body] of found) {
        await db.doc(prefix + store + '/' + id).set(body);
        cache[store].set(id, body);
        if (body._ord) this.ord.set(prefix + store + '/' + id, body._ord);
      }
      settings.wunderlab_seeded_v2 = '1';
    }
    settings.copy_done = true;
    await meta.set(Object.assign({}, settings));
  }

  /* ---------- Saving ---------- */
  /** A record as it is stored: with its place in the order, and its photo made to fit. */
  private async toDoc(path: string, record: object): Promise<DocBody> {
    const body = JSON.parse(JSON.stringify(record)) as DocBody;
    body._ord = this.ord.get(path) || (this.lastOrd = Math.max(Date.now(), this.lastOrd + 1));
    this.ord.set(path, body._ord);
    const rel = path.slice(this.prefix.length);
    const files = this.openedLab === 'shared' ? this.assets : null;
    if (rel.indexOf('photos/') === 0) await offload(body, files);
    else if (rel.indexOf('trash/') === 0 && body.store === 'photos' && body.record) await offload(body.record, files);
    return body;
  }

  private save(path: string, record: object | null): void {
    if (!this.loaded) return; // never write before the saved data has been read
    if (!this.canWrite) {
      this.listener?.readOnly?.();
      return;
    }
    this.queue.add(path, record);
  }
  private saveSettings(): void {
    this.save(this.prefix + SETTINGS, this.settings);
  }

  put(store: StoreName, item: BaseRecord): void {
    this.save(this.prefix + store + '/' + docId(item.id), item);
  }
  bulkPut(store: StoreName, items: BaseRecord[]): void {
    items.forEach((item) => this.put(store, item));
  }
  delete(store: StoreName, id: string): void {
    this.save(this.prefix + store + '/' + docId(id), null);
  }
  clearAll(stores: readonly StoreName[]): void {
    stores.forEach((store) => {
      const base = this.prefix + store + '/';
      const ids = new Set(this.cache[store] ? this.cache[store].keys() : []);
      this.queue.pending.forEach((job, path) => {
        if (path.indexOf(base) === 0) ids.add(path.slice(base.length));
      });
      ids.forEach((id) => this.save(base + id, null));
    });
  }
  setKV(key: string, val: string): void {
    if (LAB_KV.indexOf(key) < 0) return localSettings.set(key, val);
    this.settings[key] = val;
    this.saveSettings();
  }
  removeKV(key: string): void {
    if (LAB_KV.indexOf(key) < 0) return localSettings.remove(key);
    delete this.settings[key];
    this.saveSettings();
  }

  /* ---------- What the app asks about ---------- */
  listen(fn: StorageListener): void {
    this.listener = fn;
  }
  onChoose(ask: () => Promise<string>): void {
    this.chooser(ask);
  }
  async open(which: string): Promise<StorageSnapshot> {
    const snap = await this.openLab(which);
    rememberLab(this.me, this.openedLab || 'private');
    return snap;
  }
  async names(ids: string[]): Promise<Record<string, { name: string }>> {
    return this.user && ids.length ? this.user.profiles(ids) : {};
  }
  get lab() {
    return this.openedLab;
  }
  get userId() {
    return this.me;
  }
  get canPrivate() {
    return !!this.me;
  }
  get sharedLabs() {
    return SHARED_LABS;
  }
  get isOwner() {
    return this.owner;
  }
  get canWrite() {
    return this.openedLab !== 'shared' || this.canShare;
  }
  get pendingCount() {
    return this.queue.pending.size;
  }
  get failedCount() {
    return this.queue.failed;
  }
}

export function createClaudeStorage(): StoragePort | null {
  const host = window.claude;
  if (!host || typeof host.use !== 'function') return null;
  return new ClaudeStorage(host);
}

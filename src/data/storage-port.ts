// What the app needs from wherever data is kept. Each platform (the Claude
// prototype, the desktop app, the future phone app) provides one of these.
import type { LogEntry } from '../core/problems';
import type { BaseRecord, StoreName } from '../core/types';

export interface StorageSnapshot {
  stores: Partial<Record<StoreName, BaseRecord[]>>;
  /** Saved settings, as strings. */
  kv: Record<string, string>;
}

/** Changes arriving from elsewhere (another device, another person). */
export interface StorageListener {
  records(store: StoreName, list: BaseRecord[]): void;
  status(): void;
  error(store: string): void;
  readOnly?(): void;
  /** The app is closing as soon as the changes still waiting are saved. */
  closing?(): void;
  lost(): void;
}

export interface StoragePort {
  /** Resolves once saved data has been read. Nothing is written before this. */
  ready: Promise<StorageSnapshot>;
  put(store: StoreName, item: BaseRecord): void;
  bulkPut(store: StoreName, items: BaseRecord[]): void;
  delete(store: StoreName, id: string): void;
  clearAll(stores: readonly StoreName[]): void;
  /**
   * Replaces every record, or changes nothing and rejects. Without it, new
   * records are saved before old ones go, so an interruption loses nothing.
   */
  replaceAll?(stores: Record<StoreName, BaseRecord[]>, step: (done: number, total: number) => void): Promise<void>;
  /** The lab's file was damaged at start-up and put aside: its new name, until `done`. */
  readonly damage?: { file: string; done(): Promise<void> } | null;
  setKV(key: string, value: string): void;
  removeKV(key: string): void;
  /** Where data is kept, for status text: 'cloud' or 'computer'. */
  readonly place?: 'cloud' | 'computer';
  readonly pendingCount: number;
  readonly failedCount: number;
  listen?(listener: StorageListener): void;

  // Labs (hosted prototype only).
  onChoose?(ask: () => Promise<string>): void;
  open?(lab: string): Promise<StorageSnapshot>;
  readonly lab?: string | null;
  readonly userId?: string | null;
  readonly canPrivate?: boolean;
  readonly canWrite?: boolean;
  /** In a shared lab: true for the person who owns it. */
  readonly isOwner?: boolean;
  readonly sharedLabs?: boolean;
  names?(ids: string[]): Promise<Record<string, { name: string }>>;

  // Desktop extras. The app checks for each before using it.
  /** Native save dialog; resolves to the saved path, or null if cancelled. */
  saveFile?(suggestedName: string, text: string): Promise<string | null>;
  /** Saves a spreadsheet through a save dialog; resolves to where, or null if cancelled. */
  saveSheet?(suggestedName: string, data: Uint8Array, kind: 'xlsx' | 'csv'): Promise<string | null>;
  /** Automatic backups kept inside the app's own storage. */
  saveSnapshot?(meta: SnapshotMeta, text: string, keep: number): Promise<void>;
  listSnapshots?(): Promise<SnapshotMeta[]>;
  readSnapshot?(id: string): Promise<string>;
  /** Automatic backups written as files to a folder. '' means the default folder. */
  backupFiles?: {
    dir(folder?: string): Promise<string>;
    /** Writes the file, removes the oldest beyond `keep`, resolves to its path. */
    write(folder: string, name: string, text: string, keep: number): Promise<string>;
    list(folder: string): Promise<BackupFileInfo[]>;
    read(path: string): Promise<string>;
    pickFolder(): Promise<string | null>;
    openFolder(folder: string): Promise<void>;
  };
  /**
   * Before a restore: finds the photo files these links name, fetching lost ones
   * from the backup folders. Resolves to the links that lead nowhere.
   */
  findPhotos?(links: string[]): Promise<string[]>;
  /** Removes stored photo files no record uses; resolves to how many. */
  cleanUnusedFiles?(): Promise<number>;
  notify?(title: string, body: string): Promise<void> | void;
  /** The problem log, kept where a crash can't lose it. Without this the browser keeps it. */
  problems?: {
    read(): Promise<{ entries: LogEntry[]; crashed: boolean }>;
    add(entry: LogEntry): Promise<void>;
    clear(): Promise<void>;
    /** The last buttons pressed, for when the app stops without warning. */
    steps(names: string[]): Promise<void>;
  };
  /** Opens a page of the project in the browser. Without this a plain link does it. */
  openProject?(link: string): Promise<void>;
  /** Asks GitHub for the newest released version, such as '0.2.0'; null while there is none (desktop app). */
  newestVersion?(): Promise<string | null>;
  /** Wi-Fi sync with paired devices (desktop app). */
  sync?: SyncControls;
}

export interface SyncStatus {
  running: boolean;
  port: number;
  addresses: string[];
  /** Current pairing code, or '' when none is active. */
  code: string;
  code_expires_ms: number;
  /** For pairing without a camera: how the phone recognizes this computer. */
  key: string;
  /** The same with address and code, as a QR code: rows of 1 (dark) and 0. Empty without a code. */
  qr: string[];
  /** The last code was cancelled after too many wrong guesses. */
  code_cancelled?: boolean;
  devices: { id: string; name: string; paired_at: string; last_seen: string | null }[];
}

export interface SyncControls {
  status(): Promise<SyncStatus>;
  start(): Promise<SyncStatus>;
  stop(): Promise<SyncStatus>;
  newCode(): Promise<SyncStatus>;
  removeDevice(id: string): Promise<SyncStatus>;
}

interface SnapshotMeta {
  id: string;
  at: string;
  size: number;
  reason?: string;
}

interface BackupFileInfo {
  path: string;
  name: string;
  size: number;
  modified_ms: number;
}

// The parts of Claude's page features the hosted storage uses.
/** A stored document as the host keeps it: a record plus this file's own fields. */
export type DocBody = {
  [key: string]: unknown;
  _ord?: number;
  asset_id?: string;
  data_url?: unknown;
  store?: string;
  record?: DocBody | null;
};
interface HostSnap {
  exists: boolean;
  data(): DocBody;
  metadata: { fromCache: boolean };
}
export interface HostQuerySnap {
  docs: { id: string; data(): DocBody }[];
  metadata: { fromCache: boolean };
}
export type HostError = { code?: string };
export interface HostDb {
  doc(path: string): {
    set(body: object): Promise<void>;
    delete(): Promise<void>;
    onSnapshot(next: (s: HostSnap) => void, error?: (e: HostError) => void): () => void;
  };
  collection(path: string): {
    onSnapshot(next: (s: HostQuerySnap) => void, error?: (e: HostError) => void): () => void;
  };
}
export interface HostAssets {
  upload(blob: Blob): Promise<{ id: string }>;
}
export interface HostUser {
  id(): Promise<string | null>;
  isOwner(): Promise<boolean>;
  can(name: string): Promise<boolean | null>;
  profiles(ids: string[]): Promise<Record<string, { name: string }>>;
}

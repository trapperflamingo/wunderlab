// Shared by the browser tests: the sample lab, and looking up what was saved.
import { readFileSync } from 'node:fs';
import type { FakeHost } from './fake-host';

export const legacy = JSON.parse(readFileSync(new URL('../fixtures/legacy-shared-lab.json', import.meta.url), 'utf8'));
const MINE = 'data/users/u_owner/mine/';
export const shared = (h: FakeHost) => [...h.docs.keys()].filter((k) => !k.startsWith('data/')).sort();
export const rec = (h: FakeHost, store: string, id: string) => h.docs.get(MINE + store + '/' + id);
export const records = (h: FakeHost, store: string) => h.under(MINE + store + '/').map((k) => h.docs.get(k));

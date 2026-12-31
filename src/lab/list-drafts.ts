// Unsaved edits to the lab's lists. A draft stays on this device only (it is
// not lab data), so it survives a reload or the app closing, and is never
// seen by other devices until saved.
//
// Each draft remembers the list it started from. If that list changes on
// another device before the draft is saved, the screen says so, and saving
// asks first instead of quietly replacing the other change.
import type { ListItem, ListName } from '../core/types';
import { safeStorage } from '../data/persist-bridge';
import { LIST_NAMES, MAX_ITEMS, allItems, checkList, saveList } from './lists';

export const DRAFTS_KEY = 'wunderlab_settings_drafts';

export interface Draft {
  items: ListItem[];
  /** The saved list when editing started, as JSON. */
  base: string;
}

type Drafts = Partial<Record<ListName, Draft>>;

const asJson = (items: ListItem[]) => JSON.stringify(items);

function validItems(v: unknown): v is ListItem[] {
  return (
    Array.isArray(v) &&
    v.length <= MAX_ITEMS &&
    v.every(
      (i) =>
        i &&
        typeof i === 'object' &&
        typeof (i as ListItem).key === 'string' &&
        typeof (i as ListItem).label === 'string' &&
        (i as ListItem).key.length <= 200 &&
        (i as ListItem).label.length <= 200,
    )
  );
}

let cache: Drafts | null = null;

/** Forgets the drafts read into memory, so the next read comes from storage (tests, lab switches). */
export function forgetListDrafts(): void {
  cache = null;
}

/** Drafts on this device, read from storage the first time. */
export function drafts(): Drafts {
  if (cache) return cache;
  const out: Drafts = {};
  try {
    const raw = JSON.parse(safeStorage.get(DRAFTS_KEY, '{}'));
    for (const name of LIST_NAMES) {
      const d = raw && raw[name];
      if (d && validItems(d.items) && typeof d.base === 'string') {
        out[name] = {
          items: d.items.map((i: ListItem) => ({
            key: i.key,
            label: i.label,
            ...(i.hidden ? { hidden: true } : {}),
            ...(typeof i.color === 'string' ? { color: i.color } : {}),
          })),
          base: d.base,
        };
      }
    }
  } catch {
    // A damaged draft is dropped; the saved lists are untouched.
  }
  cache = out;
  return out;
}

/** Writes the drafts that still differ from the saved lists; forgets the rest. */
export function keepDrafts(): void {
  const all = drafts();
  for (const name of LIST_NAMES) if (all[name] && !isDirty(name)) delete all[name];
  const keep = Object.keys(all).length ? JSON.stringify(all) : '';
  if (keep) safeStorage.set(DRAFTS_KEY, keep);
  else safeStorage.remove(DRAFTS_KEY);
}

/** The draft for a list, started from the saved list if there is none yet. */
export function draftOf(name: ListName): Draft {
  const all = drafts();
  const saved = allItems(name);
  return (all[name] ??= { items: saved.map((i) => ({ ...i })), base: asJson(saved) });
}

export function isDirty(name: ListName): boolean {
  const d = drafts()[name];
  return !!d && asJson(d.items) !== asJson(allItems(name));
}

/** True when the saved list changed (on another device) after this draft started. */
export function changedElsewhere(name: ListName): boolean {
  const d = drafts()[name];
  return !!d && isDirty(name) && d.base !== asJson(allItems(name));
}

export function unsavedLists(): ListName[] {
  return LIST_NAMES.filter(isDirty);
}

export function discardDraft(name: ListName): void {
  delete drafts()[name];
  keepDrafts();
}

/** Saves a draft. Returns the problems instead when it can't be saved. */
export async function saveDraft(name: ListName): Promise<string[]> {
  const d = drafts()[name];
  if (!d) return [];
  const problems = checkList(d.items);
  if (problems.length) return problems;
  await saveList(name, d.items);
  delete drafts()[name];
  keepDrafts();
  return [];
}

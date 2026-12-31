// Lists each lab can change: contamination types, photo categories and stock
// categories. The built-in lists are the defaults; a lab's own version is
// stored (in lab_lists) only once someone edits it, and syncs like any record.
//
// Records store an item's key. The key never changes, so renaming an item is
// only a new label, and hiding an item keeps old records readable.
import { CONTAM_TYPES, contamName } from '../core/constants';
import type { LabList, ListItem, ListName } from '../core/types';
import { StoreDB } from '../data/store';
import { state } from '../data/state';

export const PILL_COLORS = ['emerald', 'teal', 'amber', 'rose', 'sky', 'purple', 'slate'] as const;
/** What each stored colour key is called on screen (the keys are older names). */
export const PILL_COLOR_NAMES: Record<(typeof PILL_COLORS)[number], string> = {
  emerald: 'Cyan',
  teal: 'Teal',
  amber: 'Amber',
  rose: 'Red',
  sky: 'Blue',
  purple: 'Purple',
  slate: 'Grey',
};

export const LIST_INFO: Record<ListName, { title: string; noun: string; explain: string }> = {
  contamination_types: {
    title: 'Contamination types',
    noun: 'type',
    explain: 'Offered when you mark a batch contaminated, and used to group contamination in Analytics.',
  },
  photo_categories: {
    title: 'Photo categories',
    noun: 'category',
    explain: 'Used to sort and filter photos in the gallery.',
  },
  stock_categories: {
    title: 'Stock categories',
    noun: 'category',
    explain: 'Used to group and filter items in Stock.',
  },
};

const DEFAULT_LISTS: Record<ListName, ListItem[]> = {
  contamination_types: CONTAM_TYPES.map((t) => ({ key: t, label: t })),
  photo_categories: [
    { key: 'mycelium', label: 'Mycelium', color: 'emerald' },
    { key: 'pinning', label: 'Pinning', color: 'teal' },
    { key: 'harvest', label: 'Harvest', color: 'amber' },
    { key: 'contamination', label: 'Contamination', color: 'rose' },
    { key: 'lab', label: 'Lab', color: 'slate' },
  ],
  stock_categories: [
    { key: 'substrate', label: 'Substrate' },
    { key: 'grain', label: 'Grain' },
    { key: 'agar', label: 'Agar' },
    { key: 'consumable', label: 'Consumable' },
  ],
};

export const LIST_NAMES = Object.keys(DEFAULT_LISTS) as ListName[];
export const MAX_LABEL = 40;
export const MAX_ITEMS = 40;

function stored(name: ListName): LabList | undefined {
  return (state.lab_lists || []).find((l) => l.id === name) as LabList | undefined;
}

/** True once the lab has its own version of this list. */
export function isCustomized(name: ListName): boolean {
  return !!stored(name);
}

/** Every item of a list, hidden ones included, in the lab's order. */
export function allItems(name: ListName): ListItem[] {
  const own = stored(name);
  const items = own && Array.isArray(own.items) && own.items.length ? own.items : DEFAULT_LISTS[name];
  return items.filter((i) => i && typeof i.key === 'string' && i.key);
}

/** The items to offer in pickers and filters. */
export function visibleItems(name: ListName): ListItem[] {
  return allItems(name).filter((i) => !i.hidden);
}

/** What to show for a stored key. Keys no list knows (older data) show as written. */
export function itemLabel(name: ListName, key: string | null | undefined): string {
  const k = String(key || '');
  if (!k) return '';
  const hit = allItems(name).find((i) => i.key === k) || DEFAULT_LISTS[name].find((i) => i.key === k);
  return hit ? hit.label : k.charAt(0).toUpperCase() + k.slice(1);
}

export function itemColor(name: ListName, key: string | null | undefined): string {
  const hit = allItems(name).find((i) => i.key === key) || DEFAULT_LISTS[name].find((i) => i.key === key);
  return hit && hit.color && (PILL_COLORS as readonly string[]).includes(hit.color) ? hit.color : 'slate';
}

/** How many records use each key of a list. */
export function usageCounts(name: ListName): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (k: unknown) => {
    const key = String(k || '');
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  };
  if (name === 'contamination_types') state.batches.forEach((b) => add(b.contamination_type));
  if (name === 'photo_categories') state.photos.forEach((p) => add(p.category));
  if (name === 'stock_categories') state.inventory_items.forEach((i) => add(i.category));
  return counts;
}

/** A key for a new item: its label, cleaned, made unique within the list. */
export function newKey(label: string, taken: string[]): string {
  const base = label.replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) || 'item';
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  let key = base;
  for (let n = 2; lower.has(key.toLowerCase()); n++) key = base + ' ' + n;
  return key;
}

/** What is wrong with one item's name, for showing beside it. */
export function nameProblem(items: { label: string }[], idx: number): string {
  const l = items[idx].label.trim().toLowerCase();
  if (!l) return 'Enter a name.';
  return items.some((o, i) => i !== idx && o.label.trim().toLowerCase() === l)
    ? 'Already used. Enter a different name.'
    : '';
}

/** Problems with a list about to be saved; empty when it can be saved. */
export function checkList(items: ListItem[]): string[] {
  const out: string[] = [];
  if (!items.some((i) => !i.hidden)) out.push('Keep at least one item visible.');
  if (items.length > MAX_ITEMS) out.push('A list can have at most ' + MAX_ITEMS + ' items.');
  const seen = new Set<string>();
  for (const i of items) {
    const l = i.label.trim();
    if (!l) out.push('Every item needs a name.');
    else if (l.length > MAX_LABEL) out.push('"' + l.slice(0, 20) + '…" is longer than ' + MAX_LABEL + ' characters.');
    else if (seen.has(l.toLowerCase())) out.push('"' + l + '" is in the list twice.');
    seen.add(l.toLowerCase());
  }
  return [...new Set(out)];
}

export async function saveList(name: ListName, items: ListItem[]): Promise<void> {
  const clean = items.map((i) => {
    const out: ListItem = { key: i.key, label: i.label.trim() };
    if (i.hidden) out.hidden = true;
    if (i.color && (PILL_COLORS as readonly string[]).includes(i.color)) out.color = i.color;
    return out;
  });
  await StoreDB.put('lab_lists', { id: name, items: clean } as LabList);
}

/** Back to the built-in list. Items added since stay, hidden, if records use them. */
export async function resetList(name: ListName): Promise<void> {
  const used = usageCounts(name);
  const defaults = DEFAULT_LISTS[name].map((i) => ({ ...i }));
  const extra = allItems(name)
    .filter((i) => !defaults.some((d) => d.key === i.key) && used.has(i.key))
    .map((i) => ({ ...i, hidden: true }));
  await saveList(name, [...defaults, ...extra]);
}

/**
 * The contamination type a batch counts under. A value that is in the lab's
 * list is used as it is; anything else is folded by common spelling
 * ("trich" and "green mold" count as Trichoderma). '' when none was recorded.
 */
export function contamKey(raw: string | null | undefined): string {
  const r = String(raw || '').trim();
  if (!r) return '';
  if (allItems('contamination_types').some((i) => i.key === r)) return r;
  return contamName(r);
}

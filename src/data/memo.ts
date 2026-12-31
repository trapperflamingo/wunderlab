// Caches that stay correct without being told about changes. loadState()
// replaces every list with a new array after each save, so a result worked
// out from some lists is reused for as long as those same arrays (with the
// same lengths) are in place, and worked out again as soon as one is replaced.

type Dep = unknown;

const memos = new Map<string, { deps: Dep[]; lens: number[]; value: unknown }>();

/** Returns fn()'s value, reusing the last one while `deps` are unchanged. */
export function memo<T>(key: string, deps: Dep[], fn: () => T): T {
  const lens = deps.map((d) => (Array.isArray(d) ? d.length : -1));
  const hit = memos.get(key);
  if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i] && hit.lens[i] === lens[i]))
    return hit.value as T;
  const value = fn();
  memos.set(key, { deps, lens, value });
  return value;
}

const byIdCache = new WeakMap<object, { len: number; map: Map<string, number> }>();

/** Finds a record by id in a list without searching it every time. */
export function findById<T extends { id: string }>(list: T[], id: string | null | undefined): T | null {
  if (id === null || id === undefined) return null;
  let c = byIdCache.get(list);
  if (!c || c.len !== list.length) {
    const map = new Map<string, number>();
    list.forEach((r, i) => map.set(r.id, i));
    c = { len: list.length, map };
    byIdCache.set(list, c);
  }
  const i = c.map.get(id);
  if (i !== undefined && list[i] && list[i].id === id) return list[i];
  // Edited in place since the index was made: fall back to a search.
  return list.find((r) => r.id === id) || null;
}

const groupCache = new WeakMap<object, Map<string, { len: number; groups: Map<string, unknown[]> }>>();

/** The records in `list` grouped by one field, e.g. harvests by batch_id. */
export function groupBy<T>(list: T[], field: keyof T & string): Map<string, T[]> {
  let perField = groupCache.get(list);
  if (!perField) groupCache.set(list, (perField = new Map()));
  const hit = perField.get(field);
  if (hit && hit.len === list.length) return hit.groups as Map<string, T[]>;
  const groups = new Map<string, T[]>();
  for (const r of list) {
    const k = String(r[field] ?? '');
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  perField.set(field, { len: list.length, groups: groups as Map<string, unknown[]> });
  return groups;
}

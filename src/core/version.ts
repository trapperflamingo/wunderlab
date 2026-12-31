// Version numbers such as 0.2.0.

const parts = (v: string): number[] | null => (/^\d{1,5}(\.\d{1,5}){2}$/.test(v) ? v.split('.').map(Number) : null);

/** Whether `other` is a later version than `mine`. False when either isn't a version number. */
export function isNewer(other: string, mine: string): boolean {
  const a = parts(other);
  const b = parts(mine);
  if (!a || !b) return false;
  const i = a.findIndex((n, at) => n !== b[at]);
  return i >= 0 && a[i] > b[i];
}

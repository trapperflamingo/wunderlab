import { safeStorage } from './persist-bridge';

// Tracks when lab data last changed, so automatic backups only run when needed.
export const CHANGED_KEY = 'wunderlab_changed_at';
let changedAtMs = 0;
let changedSavedMs = 0;
export function resetChanged() {
  changedAtMs = 0;
  changedSavedMs = 0;
}
/** A backup is being made: the next change is noted at once, so it counts as newer. */
export function noteBackup() {
  changedSavedMs = 0;
}
export function markChanged() {
  changedAtMs = Date.now();
  if (changedAtMs - changedSavedMs > 20000) {
    changedSavedMs = changedAtMs;
    setTimeout(() => safeStorage.set(CHANGED_KEY, new Date(changedAtMs).toISOString()), 0);
  }
}
export function lastChangedMs() {
  const saved = Date.parse(safeStorage.get(CHANGED_KEY, '')) || 0;
  return Math.max(saved, changedAtMs);
}

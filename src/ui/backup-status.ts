// The automatic backup settings, and when the last one was made.
import { Persist, safeStorage } from '../data/persist-bridge';
import { StoreDB } from '../data/store';

const AUTO_KEY = 'wunderlab_auto_backup';
export const LAST_AUTO_KEY = 'wunderlab_last_auto_backup';
export const AUTO_FREQS = [
  ['off', 'Off', 0],
  ['6h', 'Every 6 hours', 6 * 3600000],
  ['daily', 'Every day', 86400000],
  ['weekly', 'Every week', 7 * 86400000],
];
export const AUTO_KEEPS = [5, 10, 20, 30];
export function autoBackupKind() {
  if (StoreDB.mode !== 'device') return null; // nothing was read, so there is nothing true to back up
  if (Persist && Persist.backupFiles) return 'files';
  if (Persist && typeof Persist.saveSnapshot === 'function') return 'device';
  return null;
}
export function autoSettings() {
  let o: { freq?: string; keep?: number; dir?: string } = {};
  try {
    o = JSON.parse(safeStorage.get(AUTO_KEY, '{}')) || {};
  } catch (e) {
    o = {};
  }
  const freq = AUTO_FREQS.some((f) => f[0] === o.freq) ? o.freq : 'daily';
  const keep = AUTO_KEEPS.indexOf(Number(o.keep)) >= 0 ? Number(o.keep) : autoBackupKind() === 'device' ? 5 : 10;
  return {
    freq: freq,
    keep: keep,
    dir: typeof o.dir === 'string' ? o.dir : '',
  };
}
export function saveAutoSettings(patch: { freq?: string; keep?: number; dir?: string }) {
  safeStorage.set(AUTO_KEY, JSON.stringify(Object.assign(autoSettings(), patch)));
}
export function autoIntervalMs(freq: string | number | undefined): number {
  const f = AUTO_FREQS.find((x) => x[0] === freq);
  return f ? Number(f[2]) : 0;
}
export function fmtAgo(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 2) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + 'h ago';
  return Math.round(h / 24) + 'd ago';
}

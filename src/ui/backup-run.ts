// Makes automatic backups: now, when due, and before anything risky.
import { noteProblem } from '../core/problems';
import { LAST_AUTO_KEY, autoBackupKind, autoIntervalMs, autoSettings } from './backup-status';
import { WORK_STORES } from '../core/types';
import { errorText } from '../core/format';
import { buildBackupPayload } from '../data/backup-file';
import { lastChangedMs, noteBackup } from '../data/changes';
import { feature, safeStorage } from '../data/persist-bridge';
import { StoreDB } from '../data/store';
import { updateChrome } from './chrome';
import { showProblem } from './feedback';

function backupStamp(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    '-' +
    p(d.getMonth() + 1) +
    '-' +
    p(d.getDate()) +
    '-' +
    p(d.getHours()) +
    p(d.getMinutes()) +
    p(d.getSeconds())
  );
}
const PHOTOS_KEY = 'wunderlab_backup_photos';
let autoBackupBusy = false;
export function hasLabData() {
  return WORK_STORES.some((st) => (StoreDB.mem[st] || []).length > 0);
}
// Makes one automatic backup now. reason: scheduled | manual | before-restore | before-clear | before-reset.
// Returns the saved path/name, or null if automatic backups are unavailable or it failed.
export async function runAutoBackup(reason: string) {
  const kind = autoBackupKind();
  if (!kind) return null;
  // Before a restore the backup has to be there, so wait for one under way and then make it.
  if (autoBackupBusy && reason === 'scheduled') return null;
  while (autoBackupBusy) await new Promise((r) => setTimeout(r, 100));
  if (reason !== 'manual' && reason !== 'scheduled' && !hasLabData()) return null;
  autoBackupBusy = true;
  try {
    const set = autoSettings();
    noteBackup();
    const payload = { ...buildBackupPayload(), backupReason: reason };
    const name =
      'wunderlab-auto-' + backupStamp(new Date()) + (reason && reason !== 'scheduled' ? '-' + reason : '') + '.json';
    let where;
    if (kind === 'files') {
      where = await feature('backupFiles', 'Backup to a folder').write(
        set.dir,
        name,
        JSON.stringify(payload, null, 1),
        set.keep,
      );
    } else {
      const json = JSON.stringify(payload);
      await feature('saveSnapshot', 'Device backups')(
        { id: name, at: payload.exportedAt, size: json.length, reason: reason },
        json,
        set.keep,
      );
      where = name;
    }
    safeStorage.set(LAST_AUTO_KEY, payload.exportedAt);
    if (kind === 'files') safeStorage.set(PHOTOS_KEY, '1');
    updateChrome();
    return where;
  } catch (err) {
    const what = 'Automatic backup failed';
    if (reason === 'scheduled') {
      noteProblem('backup', what, err);
      safeStorage.set(LAST_AUTO_KEY + '_error', errorText(err));
    } else showProblem('backup', what, err, what + ': ' + errorText(err));
    return null;
  } finally {
    autoBackupBusy = false;
  }
}
/** Backups made before photos were copied beside them: make one now that has them. */
const photosNeverCopied = () =>
  autoBackupKind() === 'files' && StoreDB.mem.photos.length > 0 && !safeStorage.get(PHOTOS_KEY, '');
function autoBackupDue() {
  const set = autoSettings();
  const every = autoIntervalMs(set.freq);
  if (!autoBackupKind() || !every || !hasLabData()) return false;
  const last = Date.parse(safeStorage.get(LAST_AUTO_KEY, '')) || 0;
  if (!last || photosNeverCopied()) return true;
  // Dated ahead: the clock was wrong then, and waiting for that day would mean no backups.
  if (last > Date.now() + 60000) return true;
  if (Date.now() - last < every) return false;
  return lastChangedMs() > last; // skip if nothing changed since the last backup
}
export async function maybeAutoBackup() {
  if (!autoBackupDue()) return;
  const where = await runAutoBackup('scheduled');
  if (where) safeStorage.remove(LAST_AUTO_KEY + '_error');
}
export function startAutoBackupClock() {
  if (!autoBackupKind()) return;
  setTimeout(maybeAutoBackup, 4000);
  setInterval(maybeAutoBackup, 10 * 60 * 1000);
  // Phones: back up when the app goes to the background, if one is due.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') maybeAutoBackup();
  });
}

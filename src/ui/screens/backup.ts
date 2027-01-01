import { modalHead } from '../components/form-parts';
import { noteProblem } from '../../core/problems';
import { hasLabData, runAutoBackup } from '../backup-run';
import { autoBackupKind } from '../backup-status';
import {
  type BackupPayload,
  backupCounts,
  buildBackupPayload,
  cleanBackupObject,
  unusableIn,
} from '../../data/backup-file';
import { downloadJson } from '../downloads';
import { withWait, type Wait } from '../waiting';
import { planMerge } from '../../core/merge';
import { byId } from '../dom';
import { BACKUP_KEY } from '../../core/constants';
import { formatDate, todayISO, errorText, wasDeclined } from '../../core/format';
import { html, setHtml, type SafeHtml } from '../html';
import { loadState } from '../../data/load';
import { Persist, safeStorage } from '../../data/persist-bridge';
import { SEEDED_KEY, STORES, StoreDB } from '../../data/store';
import { updateChrome } from '../chrome';
import { closeModal, openModal, showConfirm, showProblem, showToast } from '../feedback';
import { svg } from '../icons';
import { renderView } from '../render';
import { view } from '../view';
import { recordName } from './trash';
import { WORK_STORES } from '../../core/types';
import type { BaseRecord, LabData, Photo, StoreName, TrashEntry } from '../../core/types';

/* =======================================================================
13. FULL JSON BACKUP & RESTORE (WITH PHOTOS)
======================================================================= */
/** Hosted photos are links; a backup file carries the pictures themselves. */
async function inlinePhotos(payload: BackupPayload, wait?: Wait): Promise<number> {
  const trash = (payload.stores.trash || []) as TrashEntry[];
  // Deleted over 60 days ago: only the fact of the deletion is left, no picture.
  const isPhoto = (t: TrashEntry) => t.store === 'photos' && !!t.record && !t.pruned;
  const total = (payload.stores.photos || []).length + trash.filter(isPhoto).length;
  let done = 0;
  let missing = 0;
  const inline = async (p: BaseRecord) => {
    // One lost picture must not stop the rest: its small preview goes in instead.
    const out = await fetchInto(p).catch(() => {
      missing++;
      return { ...p, data_url: (p as Photo).thumbnail_url || '' } as BaseRecord;
    });
    wait?.step(++done, total);
    return out;
  };
  const fetchInto = async (p: BaseRecord): Promise<BaseRecord> => {
    const url = (p as Photo).data_url || '';
    if (!url || url.startsWith('data:')) return p;
    const res = await fetch(url);
    if (!res.ok) throw new Error('a photo could not be downloaded');
    const blob = await res.blob();
    const data = await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = no;
      r.readAsDataURL(blob);
    });
    const copy: Record<string, unknown> = { ...p, data_url: data };
    delete copy.asset_id;
    return copy as unknown as BaseRecord;
  };
  payload.stores.photos = await Promise.all((payload.stores.photos || []).map(inline));
  payload.stores.trash = await Promise.all(
    trash.map(async (t) => (isPhoto(t) ? Object.assign({}, t, { record: await inline(t.record) }) : t)),
  );
  return missing;
}
const WANTED_KEY = 'wunderlab_photos_wanted';
const LOCAL_PHOTO = /^(wlphoto:|http:\/\/wlphoto\.)/;
/**
 * Automatic backups on a computer name their full-size photos instead of
 * holding them. Finds those files; where one is gone, uses the picture this lab
 * still has, or else the small preview. Returns the links of those: the folder the
 * backup came from may have them (see lookForPhotos).
 */
async function findPhotos(clean: Partial<Record<StoreName, BaseRecord[]>>): Promise<string[]> {
  const deleted = ((clean.trash || []) as TrashEntry[]).filter((t) => t.store === 'photos' && t.record);
  const photos = [...(clean.photos || []), ...deleted.map((t) => t.record)] as Photo[];
  const linked = photos.filter((p) => LOCAL_PHOTO.test(p.data_url || ''));
  if (!linked.length) return [];
  const links = linked.map((p) => p.data_url);
  const lost = new Set(Persist?.findPhotos ? await Persist.findPhotos(links) : links);
  const previews: string[] = [];
  for (const p of linked) {
    if (!lost.has(p.data_url)) continue;
    const here = StoreDB.mem.photos.find((x) => x.id === p.id)?.data_url;
    if (here && !lost.has(here)) p.data_url = here;
    else {
      previews.push(p.data_url);
      p.data_url = p.thumbnail_url;
    }
  }
  return previews;
}
/** A folder was picked: brings back from it the full-size photos an earlier restore didn't find. */
export async function lookForPhotos(): Promise<boolean> {
  const links: unknown = JSON.parse(safeStorage.get(WANTED_KEY, '[]'));
  if (!Persist?.findPhotos || !Array.isArray(links) || !links.length) return false;
  await Persist.findPhotos(links.map(String));
  safeStorage.remove(WANTED_KEY);
  return true;
}
export async function applyRestore(
  clean: Partial<Record<StoreName, BaseRecord[]>>,
  mode: string | null,
  button?: Element,
) {
  const size = STORES.reduce((n, s) => n + (clean[s] || []).length, 0);
  // The window it was started from; if the person closed it, leave any other alone.
  const box = document.querySelector('#modal-root .modal-box');
  // Before the safety backup, which may clear out the oldest backup and its photos.
  const previewsOnly = await findPhotos(clean);
  const go = () =>
    withWait('Restoring the backup', (wait) => restore(clean, mode, previewsOnly, box, wait), {
      button,
      size,
      lock: true,
    });
  const replaces = mode === 'replace';
  const effect = replaces ? null : mergeEffect(clean);
  // Adding records takes nothing away; anything else gets a safety backup first.
  if (!hasLabData() || (effect && !effect.updated && !effect.removed.length && !effect.settings.length))
    return void (await go());
  const canBackUp = !!autoBackupKind();
  if (canBackUp && (await withWait('Backing up first', () => runAutoBackup('before-restore'), { button }))) {
    await go();
    return;
  }
  // No copy of what is there now: only go on if the person says so.
  showConfirm({
    title: canBackUp ? 'No safety backup was made' : replaces ? 'Replace everything in the lab?' : 'Merge this file?',
    message:
      (canBackUp ? 'The lab could not be backed up first. ' : '') +
      (replaces
        ? 'Replacing removes every record that is not in the backup file.'
        : 'Merging changes records or settings you already have, as listed.') +
      ' You can undo it until the app is closed. Export a backup first if you might want the lab as it is now.',
    confirmText: replaces ? 'Replace anyway' : 'Merge anyway',
    danger: true,
    onConfirm: go,
  });
}
async function restore(
  clean: Partial<Record<StoreName, BaseRecord[]>>,
  mode: string | null,
  previewsOnly: string[],
  box: Element | null,
  wait: Wait,
) {
  let note = '';
  let done = 0;
  StoreDB.raw++;
  try {
    if (mode === 'replace') {
      await StoreDB.replaceAll(clean, wait.step);
    } else {
      // Keep whichever copy of each record was edited last.
      const plan = planMerge(StoreDB.mem, clean as Partial<LabData>, STORES);
      for (const s of STORES) {
        const list = plan.puts.filter((p) => p.store === s).map((p) => p.record);
        if (list.length) await StoreDB.bulkPut(s, list);
        wait.step((done += list.length), plan.puts.length);
      }
      for (const d of plan.deletes) await StoreDB.delete(d.store, d.id);
      note =
        ' ' +
        plan.puts.length +
        ' added or updated, ' +
        plan.deletes.length +
        ' removed, ' +
        plan.kept +
        ' already up to date.';
    }
  } catch (err) {
    showProblem(
      'backup',
      'A restore failed',
      err,
      'Could not restore: ' + errorText(err) + (mode === 'replace' ? '. Nothing was changed.' : '.'),
    );
    return;
  } finally {
    StoreDB.raw--;
  }
  safeStorage.set(SEEDED_KEY, '1');
  if (previewsOnly.length) safeStorage.set(WANTED_KEY, JSON.stringify(previewsOnly));
  if (!box || box.isConnected) closeModal();
  await loadState();
  renderView();
  showToast(
    (mode === 'replace' ? 'Backup restored (replaced all records).' : 'Merged, keeping the newest copies.' + note) +
      (previewsOnly.length
        ? ' ' +
          previewsOnly.length +
          (previewsOnly.length === 1 ? ' photo has' : ' photos have') +
          ' only a small preview. To look for the full pictures, open Backups and change the folder to the one this file came from.'
        : ''),
  );
}
export async function exportBackup(button?: Element) {
  const size = STORES.reduce((n, s) => n + (StoreDB.mem[s] || []).length, 0);
  await withWait('Making the backup file', saveBackupFile, { button, size });
}
async function saveBackupFile(wait: Wait) {
  try {
    const payload = buildBackupPayload();
    const missing = await inlinePhotos(payload, wait);
    const note = missing
      ? ' ' +
        missing +
        (missing === 1 ? ' photo was' : ' photos were') +
        ' not found: only the small preview is in the file.'
      : '';
    const json = JSON.stringify(payload, null, 2);
    const fileName = 'wunderlab-backup-' + todayISO() + '.json';
    if (Persist && typeof Persist.saveFile === 'function') {
      // Desktop app: native Save dialog.
      const savedPath = await Persist.saveFile(fileName, json);
      if (!savedPath) {
        showToast('Export cancelled.', 'info');
        return;
      }
      safeStorage.set(BACKUP_KEY, payload.exportedAt);
      updateChrome();
      showToast('Backup saved to ' + savedPath + '.' + note, missing ? 'info' : undefined);
      return;
    }
    await downloadJson(fileName, json);
    safeStorage.set(BACKUP_KEY, payload.exportedAt);
    updateChrome();
    showToast('Exported JSON backup (including photos and tasks).' + note, missing ? 'info' : undefined);
  } catch (err) {
    if (wasDeclined(err)) showToast('Export cancelled.', 'info');
    else showProblem('backup', 'Backup export failed', err, 'Backup export failed: ' + errorText(err));
  }
}
const SETTINGS: Record<string, string> = {
  contamination_types: 'contamination types',
  photo_categories: 'photo categories',
  stock_categories: 'stock categories',
  reminders: 'reminder rules',
  batch_codes: 'batch codes',
  custom_fields: 'your own fields',
  stages: 'stages',
};
interface MergeEffect {
  added: number;
  updated: number;
  /** Names of the records the file deletes here. */
  removed: string[];
  settings: string[];
}
/** What merging the file would do to this lab. */
function mergeEffect(clean: Partial<Record<StoreName, BaseRecord[]>>): MergeEffect {
  const plan = planMerge(StoreDB.mem, clean as Partial<LabData>, STORES);
  const counted = (s: StoreName) => s !== 'stock_log' && s !== 'trash';
  const puts = plan.puts.filter((p) => counted(p.store));
  const records = puts.filter((p) => p.store !== 'lab_lists');
  const here = new Set(WORK_STORES.flatMap((s) => StoreDB.list(s).map((r) => s + r.id)));
  const updated = records.filter((p) => here.has(p.store + p.record.id)).length;
  return {
    added: records.length - updated,
    updated,
    removed: plan.deletes
      .filter((d) => counted(d.store))
      .map((d) => recordName(StoreDB.list(d.store).find((r) => r.id === d.id) || d)),
    settings: puts.filter((p) => p.store === 'lab_lists').map((p) => SETTINGS[p.record.id] || 'lab settings'),
  };
}
function mergeEffectHtml(e: MergeEffect): SafeHtml {
  const more = e.removed.length - 5;
  return html`<div class="u-label u-muted u-mt-8" id="merge-effect">
    If you merge: ${e.added} added, ${e.updated} updated, ${e.removed.length} deleted.
    ${e.removed.length > 0 && html`<p class="note-error u-mt-8">Deletes ${e.removed.slice(0, 5).join(', ')}${more > 0 && ' and ' + more + ' more'}.</p>`}
    ${e.settings.length > 0 && html`<p class="note-error u-mt-8">Replaces lab settings: ${e.settings.join(', ')}.</p>`}
  </div>`;
}
const fileSummaryHtml = (
  clean: Parameters<typeof backupCounts>[0],
  exportedAt: string | undefined,
  unusable: number,
): SafeHtml =>
  html`<div class="card card-pad u-inset">
    <div class="row-between u-mb-10">
      <span class="pill pill-emerald">Valid backup file</span
      ><span class="mono u-label u-muted">${exportedAt ? formatDate(exportedAt) : ''}</span>
    </div>
    <div class="grid-3">
      ${backupCounts(clean).map(
        (c) =>
          html`<div class="u-well u-pad-8-10 u-round-8 u-line">
            <div class="u-label u-upper u-muted">${c.label}</div>
            <div class="mono u-heading u-bold u-strong">${c.n}</div>
          </div>`,
      )}
    </div>
    ${hasLabData() && mergeEffectHtml(mergeEffect(clean as Partial<Record<StoreName, BaseRecord[]>>))}
    ${
      unusable > 0 &&
      html`<p class="note-error u-mt-8">
        ${unusable === 1 ? 'One entry is' : unusable + ' entries are'} damaged and will be left out.
      </p>`
    }
  </div>`;

/** The browser's own message quotes the file, which must not end up in the problem log. */
function readJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('it is damaged, or not a backup');
  }
}

/** Checks the chosen file and says what it holds; nothing is written yet. */
async function readBackupFile(file: Blob): Promise<void> {
  const show = (ok: boolean, message: SafeHtml) => {
    (byId('btn-restore-merge') as HTMLInputElement).disabled = !ok;
    (byId('btn-restore-replace') as HTMLInputElement).disabled = !ok;
    setHtml(byId('restore-summary'), message);
  };
  try {
    const obj = readJson(await file.text());
    const clean = cleanBackupObject(obj);
    if (!byId('restore-summary')) return; // closed meanwhile
    view.pendingRestoreBackup = clean;
    show(true, fileSummaryHtml(clean, obj.exportedAt, unusableIn(obj, clean)));
  } catch (err) {
    if (!byId('restore-summary')) return;
    view.pendingRestoreBackup = null;
    noteProblem('backup', 'A backup file could not be read', err);
    show(false, html`<div class="note-error">This file can't be used: ${errorText(err)}</div>`);
  }
}

function wireRestoreFile(): void {
  const dz = byId('restore-dropzone');
  const input = byId('restore-file-input');
  input.addEventListener('change', (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (f) readBackupFile(f);
  });
  dz.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    dz.classList.add('dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (ev) => {
    ev.preventDefault();
    dz.classList.remove('dragover');
    const f = ev.dataTransfer?.files[0];
    if (f) readBackupFile(f);
  });
}

export function openRestoreModal() {
  view.pendingRestoreBackup = null;
  openModal(
    html`${modalHead('Restore JSON backup')}
      <div class="modal-body">
        <label class="dropzone" id="restore-dropzone"
          ><input id="restore-file-input" type="file" accept=".json,application/json" class="file-pick" />
          <div class="u-cyan u-mb-6">${svg('upload', 'lg')}</div>
          <div class="u-semibold u-strong">Drop a WunderLab .json backup here or click to choose</div>
          <div class="u-label u-muted u-mt-3">Checks the file before anything is written</div></label
        >
        <div id="restore-summary"></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button
            type="button"
            id="btn-restore-merge"
            class="btn btn-emerald-soft btn-sm"
            data-action="restore-run"
            data-mode="merge"
            disabled
          >
            Merge (keep newest)
          </button>
          <button
            type="button"
            id="btn-restore-replace"
            class="btn btn-primary btn-sm"
            data-action="restore-run"
            data-mode="replace"
            disabled
          >
            Replace all
          </button>
        </div>
      </div>`,
  );
  wireRestoreFile();
}

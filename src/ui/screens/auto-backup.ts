import { modalHead } from '../components/form-parts';
import { noteProblem } from '../../core/problems';
import { maybeAutoBackup } from '../backup-run';
import {
  AUTO_FREQS,
  AUTO_KEEPS,
  LAST_AUTO_KEY,
  autoBackupKind,
  autoSettings,
  fmtAgo,
  saveAutoSettings,
} from '../backup-status';
import { backupCountsText, cleanBackupObject } from '../../data/backup-file';
import { byId } from '../dom';
import { errorText } from '../../core/format';
import { safeStorage, feature } from '../../data/persist-bridge';
import { updateChrome } from '../chrome';
import { openModal, showConfirm, showProblem, showToast } from '../feedback';
import { svg } from '../icons';
import { flag, html, type SafeHtml } from '../html';
import { applyRestore } from './backup';

/* =======================================================================
13a. AUTOMATIC BACKUPS
Desktop: JSON files in a folder (default Documents/WunderLab Backups).
Phone/installed web: copies kept inside the app on the device.
Preview (no device storage): not available.
======================================================================= */
const AUTO_REASONS: Record<string, string> = {
  scheduled: 'Scheduled',
  manual: 'Manual',
  'before-restore': 'Before restore',
  'before-clear': 'Before clear all',
  'before-reset': 'Before demo reset',
};
function parseBackupName(name: string) {
  const m = /^wunderlab-auto-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})(?:-([a-z-]+))?\.json$/.exec(name || '');
  if (m)
    return {
      auto: true,
      at: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]),
      reason: m[7] || 'scheduled',
    };
  const e = /^wunderlab-backup-(\d{4}-\d{2}-\d{2})/.exec(name || '');
  return {
    auto: false,
    at: e ? new Date(e[1] + 'T12:00:00') : null,
    reason: 'export',
  };
}
function fmtBytes(n: number) {
  n = Number(n) || 0;
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}
/** One saved automatic backup, as the Backups window lists it. */
export interface BackupRow {
  id: string;
  name: string;
  size: number;
  at: Date;
  reason: string;
}
async function listAutoBackups(): Promise<BackupRow[]> {
  const kind = autoBackupKind();
  if (kind === 'files') {
    const rows = await feature('backupFiles', 'Backup to a folder').list(autoSettings().dir);
    return rows.map((r) => {
      const info = parseBackupName(r.name);
      return {
        id: r.path,
        name: r.name,
        size: r.size,
        at: info.at || new Date(r.modified_ms),
        reason: info.reason,
      };
    });
  }
  if (kind === 'device') {
    const rows = await feature('listSnapshots', 'Device backups')();
    return rows.map((r) => ({
      id: r.id,
      name: r.id,
      size: r.size,
      at: new Date(r.at),
      reason: r.reason || 'scheduled',
    }));
  }
  return [];
}
export async function readAutoBackup(id: string) {
  const kind = autoBackupKind();
  if (kind === 'files') return feature('backupFiles', 'Backup to a folder').read(id);
  if (kind === 'device') return feature('readSnapshot', 'Device backups')(id);
  throw new Error('Automatic backups are not available here.');
}
type Kind = ReturnType<typeof autoBackupKind>;

/** Where the backups go, and what that protects against. */
function whereHtml(kind: Kind, folder: string): SafeHtml {
  const set = autoSettings();
  return kind === 'files'
    ? html`<div class="ab-where">
        <div class="field-label">Backup folder</div>
        <div class="ab-path mono" title="${folder}">${folder}</div>
        <div class="ab-where-btns">
          <button type="button" class="btn btn-secondary btn-xs" data-action="backup-pick-folder">
            ${svg('folder', 'sm')} Change folder</button
          ><button type="button" class="btn btn-secondary btn-xs" data-action="backup-open-folder">Open folder</button
          >${set.dir && html`<button type="button" class="btn btn-secondary btn-xs" data-action="backup-reset-folder">Use default</button>`}
        </div>
        <div class="field-hint">
          Full-size photos are kept in a <b>wunderlab-photos</b> folder beside the backups; keep the two together. Pick
          a folder that syncs (OneDrive, iCloud Drive, Dropbox) or a USB drive to keep copies off this computer. Only
          automatic backups are deleted when the limit is reached, the oldest first and at most two at a time. Safety
          backups, made before a restore, are counted apart. Exported files are kept.
        </div>
      </div>`
    : kind === 'device'
      ? html`<div class="ab-note">
          Backups are kept inside the app on this device. They protect against mistakes and bad restores, not against
          losing or resetting the phone. Use <b>Download</b> or <b>Export</b> now and then to keep a copy somewhere
          else.
        </div>`
      : html`<div class="ab-note warn">
          Automatic backups work in the installed app (desktop or phone). This preview keeps data only until the tab
          closes, so use Export to keep a copy.
        </div>`;
}

function statusHtml(kind: Kind): SafeHtml | null | false {
  if (!kind) return null;
  const set = autoSettings();
  const lastErr = safeStorage.get(LAST_AUTO_KEY + '_error', '');
  const lastAuto = Date.parse(safeStorage.get(LAST_AUTO_KEY, '')) || 0;
  return html`${
    set.freq === 'off'
      ? html`<span class="pill pill-amber">Automatic backups are off</span>`
      : html`<span class="pill pill-emerald">On</span>
          <span class="ab-status-text"
            >${lastAuto ? 'Last backup ' + fmtAgo(Date.now() - lastAuto) : 'First backup runs in a few seconds'}. Runs
            only when something changed.</span
          >`
  }${lastErr && html`<div class="ab-note warn u-mt-8">Last scheduled backup failed: ${lastErr}</div>`}`;
}

function backupListHtml(kind: Kind, list: BackupRow[], listErr: string) {
  const when = (b: BackupRow) =>
    b.at && !isNaN(b.at.getTime())
      ? b.at.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
      : b.name;
  return list.length
    ? html`<div class="ab-list">
        ${list.map(
          (b) =>
            html`<div class="ab-row">
              <div class="ab-row-main">
                <div class="ab-row-date">${when(b)}</div>
                <div class="ab-row-meta">
                  ${AUTO_REASONS[b.reason] || (b.reason === 'export' ? 'Exported file' : b.reason)} ·
                  ${fmtBytes(b.size)}
                </div>
              </div>
              <div class="ab-row-btns">
                ${kind === 'device' && html`<button type="button" class="btn btn-secondary btn-xs" data-action="backup-download" data-id="${b.id}">Download</button>`}<button
                  type="button"
                  class="btn btn-emerald-soft btn-xs"
                  data-action="backup-restore"
                  data-id="${b.id}"
                >
                  Restore
                </button>
              </div>
            </div>`,
        )}
      </div>`
    : kind && html`<div class="ab-empty">${listErr ? 'Could not read backups: ' + listErr : 'No backups yet.'}</div>`;
}

function choicesHtml(kind: Kind): SafeHtml {
  const set = autoSettings();
  const freqSel = html`<select id="ab-freq" class="select" ${flag(!kind, 'disabled')}>
    ${AUTO_FREQS.map((f) => html`<option value="${f[0]}" ${flag(f[0] === set.freq, 'selected')}>${f[1]}</option>`)}
  </select>`;
  const keepSel = html`<select id="ab-keep" class="select" ${flag(!kind, 'disabled')}>
    ${AUTO_KEEPS.map((k) => html`<option value="${k}" ${flag(k === set.keep, 'selected')}>Keep the newest ${k}</option>`)}
  </select>`;
  return html`<div class="grid-2">
    <div><label class="field-label" for="ab-freq">Automatic backup</label>${freqSel}</div>
    <div><label class="field-label" for="ab-keep">How many to keep</label>${keepSel}</div>
  </div>`;
}

function wireBackupChoices(): void {
  const fr = byId('ab-freq');
  const kp = byId('ab-keep');
  if (fr)
    fr.addEventListener('change', () => {
      saveAutoSettings({ freq: fr.value });
      updateChrome();
      if (fr.value !== 'off') maybeAutoBackup().then(() => openBackupsModal());
      else openBackupsModal();
    });
  if (kp)
    kp.addEventListener('change', () => {
      saveAutoSettings({ keep: Number(kp.value) });
      showToast(
        'Keeps the newest ' + kp.value + ' automatic backups (older ones are removed at the next backup).',
        'info',
      );
    });
}

export async function openBackupsModal() {
  const kind = autoBackupKind();
  let folder = '';
  let list: BackupRow[] = [];
  let listErr = '';
  try {
    if (kind === 'files') folder = await feature('backupFiles', 'Backup to a folder').dir(autoSettings().dir);
    list = await listAutoBackups();
  } catch (e) {
    noteProblem('backup', 'Listing the backups failed', e);
    listErr = errorText(e);
  }
  openModal(
    html`${modalHead('Backups')}
      <div class="modal-body">
        <div class="ab-status">${statusHtml(kind)}</div>
        ${kind && choicesHtml(kind)} ${whereHtml(kind, folder)}
        <div class="row u-gap-8 u-wrap">
          ${kind && html`<button type="button" class="btn btn-primary btn-sm" data-action="backup-now">${svg('shield', 'sm')} Back up now</button>`}<button
            type="button"
            class="btn btn-secondary btn-sm"
            data-action="export-backup"
          >
            ${svg('download', 'sm')} Export a copy
          </button>
        </div>
        ${
          kind &&
          html`<div>
            <div class="field-label u-mb-6">Saved backups</div>
            ${backupListHtml(kind, list, listErr)}
          </div>`
        }
        ${kind && html`<div class="field-hint">Restoring replaces all current data. A backup of the current data is made first, and you can also Undo right after.</div>`}
      </div>`,
    'lg',
  );
  wireBackupChoices();
}
export async function restoreAutoBackup(id: string) {
  let clean: ReturnType<typeof cleanBackupObject>;
  let when = '';
  try {
    const raw = await readAutoBackup(id);
    const obj = JSON.parse(raw);
    clean = cleanBackupObject(obj);
    when = obj.exportedAt
      ? new Date(obj.exportedAt).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : '';
  } catch (err) {
    showProblem('backup', 'A saved backup could not be read', err, 'Could not read that backup: ' + errorText(err));
    return;
  }
  const counts = backupCountsText(clean);
  showConfirm({
    title: 'Restore backup',
    message:
      'Replace all current data with the backup' +
      (when ? ' from ' + when : '') +
      ' (' +
      counts +
      ')? The current data is backed up first, and you can Undo right after.',
    confirmText: 'Restore',
    danger: true,
    onConfirm: async () => {
      await applyRestore(clean, 'replace');
    },
  });
}

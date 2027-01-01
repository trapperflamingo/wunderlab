// Clicks for backups: export, automatic backups and restore.
import { runAutoBackup } from '../backup-run';
import { autoBackupKind, autoSettings, saveAutoSettings } from '../backup-status';
import { downloadJson } from '../downloads';
import { withWait } from '../waiting';
import { onActions } from '../actions';
import { BACKUP_KEY } from '../../core/constants';
import { errorText } from '../../core/format';
import { Persist, safeStorage, feature } from '../../data/persist-bridge';
import { updateChrome } from '../chrome';
import { closeModal, showConfirm, showProblem, showToast, runUndo } from '../feedback';
import { openBackupsModal, readAutoBackup, restoreAutoBackup } from '../screens/auto-backup';
import { renderView } from '../render';
import { applyRestore, exportBackup, lookForPhotos, openRestoreModal } from '../screens/backup';
import { view } from '../view';

onActions('click', {
  'export-backup': async (el, ev, action) => {
    await exportBackup(el);
  },
  undo: async (el, ev, action) => {
    await runUndo();
  },
  'open-backups': async (el, ev, action) => {
    openBackupsModal();
  },
  'backup-now': async (el, ev, action) => {
    const where = await withWait('Backing up', () => runAutoBackup('manual'), { button: el });
    if (where) {
      showToast(autoBackupKind() === 'files' ? 'Backup saved to ' + where : 'Backup saved on this device.');
      if (el.isConnected) openBackupsModal();
    }
  },
  'backup-restore': async (el, ev, action) => {
    restoreAutoBackup(el.getAttribute('data-id') || '');
  },
  'backup-download': async (el, ev, action) => {
    try {
      const id = el.getAttribute('data-id') || '';
      const raw = await readAutoBackup(id);
      await downloadJson(id.replace('wunderlab-auto-', 'wunderlab-backup-'), raw);
      safeStorage.set(BACKUP_KEY, new Date().toISOString());
      updateChrome();
      showToast('Backup downloaded.');
    } catch (err) {
      showProblem('backup', 'Backup download failed', err, 'Download failed: ' + errorText(err));
    }
  },
  'backup-pick-folder': async (el, ev, action) => {
    try {
      const dir = await feature('backupFiles', 'Backup to a folder').pickFolder();
      if (dir) {
        saveAutoSettings({ dir: dir });
        // Before the backup, which copies this computer's photos there.
        const looked = await lookForPhotos();
        await runAutoBackup('manual');
        showToast('Backups now save to ' + dir + (looked ? '. Looked there for full-size photos.' : ''));
        renderView();
        openBackupsModal();
      }
    } catch (err) {
      showProblem('backup', 'Changing the backup folder failed', err, 'Could not change folder: ' + errorText(err));
    }
  },
  'backup-reset-folder': async (el, ev, action) => {
    saveAutoSettings({ dir: '' });
    openBackupsModal();
  },
  'backup-open-folder': async (el, ev, action) => {
    try {
      await feature('backupFiles', 'Backup to a folder').openFolder(autoSettings().dir);
    } catch (err) {
      showProblem('backup', 'Opening the backup folder failed', err, 'Could not open folder: ' + errorText(err));
    }
  },
  'damage-new-lab': () =>
    showConfirm({
      title: 'Start a new lab?',
      message:
        'Older backups are then removed as new ones are made, and photos the new lab does not use are deleted. Copy the backup folder somewhere else first if you might want them.',
      confirmText: 'Start a new lab',
      danger: true,
      onConfirm: async () => {
        await Persist?.damage?.done();
        closeModal();
      },
    }),
  'open-restore': async (el, ev, action) => {
    openRestoreModal();
  },
  'restore-run': async (el, ev, action) => {
    if (!view.pendingRestoreBackup) return;
    await applyRestore(view.pendingRestoreBackup, el.getAttribute('data-mode'), el);
  },
});

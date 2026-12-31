import { modalHead } from '../components/form-parts';
import { stopAt } from '../form-help';
import { byId } from '../dom';
import { html } from '../html';
import { loadState } from '../../data/load';
import { Persist } from '../../data/persist-bridge';
import { prefs } from '../../data/prefs';
import { StoreDB } from '../../data/store';
import { hasLabData, runAutoBackup } from '../backup-run';
import { autoBackupKind } from '../backup-status';
import { withWait } from '../waiting';
import { closeModal, openModal, showConfirm, showToast } from '../feedback';
import { currentLab } from '../../data/lab-access';
import { LAB_NAMES, sharedLabsOn } from '../labs';
import { renderView } from '../render';

/* ---------- Data controls ---------- */
export function openPrivacyModal() {
  const onComputer = Persist?.place === 'computer';
  openModal(
    html`${modalHead('About your data')}
      <div class="modal-body u-body">
        <p>
          <strong>What is stored:</strong> the records and photos you
          enter.${sharedLabsOn() && ' In a shared lab, records also carry the ID of the account that last changed them.'}
        </p>
        <p>
          <strong>Where:</strong> ${
            onComputer
              ? 'in the app’s own folder on this computer. Your lab never goes online.'
              : 'in the storage Claude provides for this app. Unit and alert preferences stay in this browser.'
          }
        </p>
        ${
          onComputer &&
          html`<p>
            <strong>Going online:</strong> only to ask GitHub for the newest version number, and only if you allow it in
            Settings or press Check now. ${prefs().updates === 'on' ? 'This is on: once a day.' : 'This is off.'}
          </p>`
        }
        <p>
          <strong>Who can see it:</strong> ${
            onComputer
              ? 'people who use your account on this computer, and phones you pair in Phone sync.'
              : html`your lab is shown only to your
                sign-in.${sharedLabsOn() && ' A shared lab is visible to everyone given access to the app.'} The app's
                owner and editors control its code, so use an app run by someone you trust.`
          }
        </p>
        <p>
          <strong>Your copy:</strong> Export a backup file saves a lab to a file. Delete lab data removes your lab's
          records.${!onComputer && " Some photo files uploaded earlier may remain in the app's file storage."}
        </p>
        <p>
          <strong>When something goes wrong:</strong> the app notes the error and the last buttons pressed, on this
          device only. It leaves out what you wrote in your records and sends nothing. See or clear it under Report a
          problem.
        </p>
      </div>`,
  );
}
export function openDeleteModal() {
  const lab = currentLab();
  const name = lab ? LAB_NAMES[lab] : 'this lab';
  openModal(
    html`${modalHead('Delete lab data')}
      <div class="modal-body">
        <p>
          This deletes every record in
          <strong>${name}</strong>${lab === 'shared' && html`, <strong>for everyone who uses it</strong>`}, including
          Recently deleted.${!autoBackupKind() && ' Export a backup first if you might want it.'}
        </p>
        ${
          autoBackupKind() &&
          html`<p class="u-m-0 u-muted">
            A backup is made first and listed under Backups, so you can bring the lab back. To remove the data for good,
            delete the files in the backup folder too.
          </p>`
        }
        <label class="field-label" for="del-word">Type DELETE to confirm</label
        ><input id="del-word" class="input log-input" autocomplete="off" />
        <div class="modal-foot">
          <button class="btn btn-secondary btn-sm" data-action="export-backup">Export first</button
          ><button class="btn btn-danger btn-sm" data-action="delete-all-confirm">Delete</button>
        </div>
      </div>`,
  );
}
export async function deleteLabData() {
  if (byId('del-word').value.trim().toUpperCase() !== 'DELETE') {
    stopAt(byId('del-word'), 'Type the word DELETE to go ahead.');
    return;
  }
  const kind = autoBackupKind();
  const wanted = !!kind && hasLabData();
  const button = document.querySelector('[data-action=delete-all-confirm]');
  const made = wanted && (await withWait('Backing up first', () => runAutoBackup('before-clear'), { button }));
  const go = async () => {
    closeModal();
    await StoreDB.clearAll();
    await loadState();
    renderView();
    showToast(made ? 'Lab data deleted. The backup made just before is under Backups.' : 'Lab data deleted.', 'info');
  };
  if (made || !wanted) return go();
  showConfirm({
    title: 'No safety backup was made',
    message:
      'The lab could not be backed up first. If you delete it now, you can undo it only until the app is closed.',
    confirmText: 'Delete anyway',
    danger: true,
    onConfirm: go,
  });
}

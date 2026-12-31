// Shown at start-up when the lab's file on this computer was damaged. It was
// put aside and an empty lab opened; the backups are still there.
import { Persist } from '../../data/persist-bridge';
import { modalHead } from '../components/form-parts';
import { openModal } from '../feedback';
import { html } from '../html';
import { svg } from '../icons';

export function openDamagedModal(): void {
  const damage = Persist?.damage;
  if (!damage) return;
  openModal(
    html`${modalHead('Your lab file was damaged')}
      <div class="modal-body">
        <p class="u-m-0 u-body">
          The file that holds your lab could not be read, so the app opened an empty lab. Your automatic backups and
          photos are still here. Restore the newest backup to carry on from there.
        </p>
        <p class="u-m-0 u-muted u-body">
          The damaged file was kept as <span class="mono">${damage.file}</span>. If your backups go to a folder you
          chose, pick it again under Change folder. Until you restore a backup or start a new lab, no backup or photo is
          deleted, and this message comes back each time the app opens.
        </p>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="damage-new-lab">Start a new lab</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="open-backups">
            ${svg('shield', 'sm')} See my backups
          </button>
        </div>
      </div>`,
  );
}

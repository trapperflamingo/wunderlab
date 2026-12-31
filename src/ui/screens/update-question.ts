// Asked once in the desktop app: may it look for new versions?
import { modalHead } from '../components/form-parts';
import { openModal } from '../feedback';
import { html } from '../html';

export function openUpdateQuestion(): void {
  openModal(
    html`${modalHead('Check for new versions?')}
      <div class="modal-body u-body">
        <p class="u-m-0">
          WunderLab can ask GitHub once a day whether a newer version is out, and tell you here. You decide whether to
          get it: nothing is downloaded by itself.
        </p>
        <p class="u-m-0">
          Nothing from your lab is sent. GitHub sees this computer's internet address, like every website you visit.
        </p>
        <p class="u-m-0 u-muted">You can change this at any time in Settings, under This device.</p>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Don't check</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="updates-allow">Check once a day</button>
        </div>
      </div>`,
  );
}

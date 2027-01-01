// The "About WunderLab" window: version, license, and where the source code is.
// The AGPL asks that everyone who uses the app, on the web too, can get its
// source: keep this window easy to find.
import { modalHead } from '../components/form-parts';
import { projectLink } from '../components/project-link';
import { openModal } from '../feedback';
import { versionWaiting } from '../updates';
import { html } from '../html';

/** WunderLab's license and those of all it is built from (tools/notices.mjs), which works offline. */
export async function openLicensesModal(): Promise<void> {
  const res = await fetch('licenses.txt').catch(() => null);
  const text = res?.ok ? await res.text() : '';
  openModal(
    html`${modalHead('Licenses')}
      <div class="modal-body">
        ${
          text.includes('GNU AFFERO')
            ? html`<textarea class="textarea mono licenses" readonly aria-label="Licenses">${text}</textarea>`
            : html`<p class="u-m-0">They could not be opened here. They are also with the source code:</p>
                <div class="row u-gap-8 u-wrap">
                  ${projectLink('/blob/main/LICENSE', 'WunderLab', 'btn-secondary')}
                  ${projectLink('/blob/main/docs/THIRD-PARTY.md', 'Work by others', 'btn-secondary')}
                </div>`
        }
      </div>`,
    'lg',
  );
}

export function openAboutModal(): void {
  const newer = versionWaiting();
  openModal(
    html`${modalHead('About WunderLab')}
      <div class="modal-body u-body">
        <p class="u-m-0">
          <strong>Version ${__APP_VERSION__}</strong><br />
          Copyright © 2026 Trapper Flamingo and the WunderLab contributors.
        </p>
        ${newer && html`<p class="u-m-0">Version ${newer} is out. ${projectLink('/releases/latest', "See what's new", 'btn-secondary')}</p>`}
        <p class="u-m-0">
          WunderLab is free software. You can use it, change it and share it under the GNU Affero General Public
          License, version 3 or later. If you share a changed version, or let others use one online, share its source
          code too.
        </p>
        <p class="u-m-0 u-muted">
          It comes without any warranty. The libraries and icons it uses keep their own licenses.
        </p>
        <div class="row u-gap-8 u-wrap">
          ${projectLink('', 'Get the source code', 'btn-primary')}
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-licenses">Read the licenses</button>
        </div>
      </div>`,
  );
}

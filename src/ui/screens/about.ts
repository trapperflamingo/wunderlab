// The "About WunderLab" window: version, license, and where the source code is.
// The AGPL asks that everyone who uses the app, on the web too, can get its
// source: keep this window easy to find.
import { PROJECT_PAGE } from '../../core/constants';
import { modalHead } from '../components/form-parts';
import { openModal } from '../feedback';
import { html, type SafeHtml } from '../html';

/** A link to a page of the project. A plain link on the web; the desktop app opens it in the browser. */
const projectLink = (path: string, text: string, look: string): SafeHtml =>
  html`<a
    class="btn ${look} btn-sm"
    href="${PROJECT_PAGE + path}"
    target="_blank"
    rel="noopener noreferrer"
    data-action="open-project"
    >${text}</a
  >`;

export function openAboutModal(): void {
  openModal(
    html`${modalHead('About WunderLab')}
      <div class="modal-body u-body">
        <p class="u-m-0">
          <strong>Version ${__APP_VERSION__}</strong><br />
          Copyright © 2026 Trapper Flamingo and the WunderLab contributors.
        </p>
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
          ${projectLink('/blob/main/LICENSE', 'Read the license', 'btn-secondary')}
          ${projectLink('/blob/main/docs/THIRD-PARTY.md', 'Work by others', 'btn-secondary')}
        </div>
      </div>`,
  );
}

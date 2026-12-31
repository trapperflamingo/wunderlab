import { PROJECT_PAGE } from '../../core/constants';
import { html, type SafeHtml } from '../html';

/** A link to a page of the project. A plain link on the web; the desktop app opens it in the browser. */
export const projectLink = (path: string, text: string, look: string): SafeHtml =>
  html`<a
    class="btn ${look} btn-sm"
    href="${PROJECT_PAGE + path}"
    target="_blank"
    rel="noopener noreferrer"
    data-action="open-project"
    >${text}</a
  >`;

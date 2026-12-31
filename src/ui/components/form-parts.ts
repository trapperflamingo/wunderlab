// Pieces every window with a form shares: its heading and the
// buttons at the bottom.
import { html, type SafeHtml } from '../html';
import { svg } from '../icons';

/** The top of a window: what goes beside the close button. Holds the .modal-title that names the window. */
export const modalTop = (content: SafeHtml): SafeHtml =>
  html`<div class="modal-head">
    ${content}
    <button class="icon-btn" data-action="close-modal" aria-label="Close">${svg('x')}</button>
  </div>`;

/** A window's title and close button; `under` is a line below the title. */
export const modalHead = (title: string, under?: SafeHtml | false | null): SafeHtml => {
  const name = html`<h3 class="modal-title">${title}</h3>`;
  return modalTop(under ? html`<div>${name} ${under}</div>` : name);
};

export const modalFoot = (save: SafeHtml): SafeHtml =>
  html`<div class="modal-foot">
    <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
    ${save}
  </div>`;

export const saveButton = (text: string): SafeHtml =>
  html`<button type="submit" class="btn btn-primary btn-sm">${text}</button>`;

import { html, type SafeHtml } from '../html';
import { svg } from '../icons';

/**
 * A filter that is on or off: outlined when off, tinted with a tick when on,
 * so it doesn't look like a button that does something. Put several in a
 * `.chip-row`. `attrs` is its data-action and what goes with it.
 */
export const filterChip = (label: string, on: boolean, attrs: SafeHtml): SafeHtml =>
  html`<button type="button" class="chip${on ? ' on' : ''}" aria-pressed="${on ? 'true' : 'false'}" ${attrs}>
    ${on && svg('check', 'sm')}${label}
  </button>`;

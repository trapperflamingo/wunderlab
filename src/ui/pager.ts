// Long lists draw their first rows and a "Show more" button, so a lab with
// thousands of records still opens quickly. Each list remembers how far it
// has been opened until the page is reloaded.
import { html, type SafeHtml } from './html';
import { view } from './view';

export const PAGE = 50;

function limits(): Record<string, number> {
  return view.listLimits;
}

/** The first rows of `items` to draw for the list called `key`. */
export function firstPage<T>(key: string, items: T[], step = PAGE): T[] {
  return items.slice(0, limits()[key] || step);
}

/** The "Show more" button for that list, or nothing when everything is shown. */
export function moreButton(key: string, total: number, step = PAGE, wrap: 'div' | 'tr' = 'div', cols = 1): SafeHtml {
  const shown = Math.min(total, limits()[key] || step);
  if (shown >= total) return html``;
  const next = Math.min(step, total - shown);
  const btn = html`<button
    type="button"
    class="btn btn-secondary btn-sm list-more"
    data-action="list-more"
    data-list="${key}"
    data-step="${step}"
  >
    Show ${next} more <span class="list-more-count">(${shown} of ${total})</span>
  </button>`;
  return wrap === 'tr'
    ? html`<tr class="list-more-row">
        <td colspan="${cols}">${btn}</td>
      </tr>`
    : html`<div class="list-more-row">${btn}</div>`;
}

export function showMore(key: string, step = PAGE): void {
  limits()[key] = (limits()[key] || step) + step;
}

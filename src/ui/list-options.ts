// Pickers and pills built from the lab's lists (see lab/lists.ts).
import { flag, html, type SafeHtml } from './html';
import type { ListName } from '../core/types';
import { state } from '../data/state';
import { itemColor, itemLabel, visibleItems } from '../lab/lists';

/**
 * <option>s for a list. The current value is always offered, even if hidden
 * or unknown, so editing a record never quietly changes it.
 */
export function listOptionsHtml(name: ListName, selected?: string | null, blank?: string): SafeHtml {
  const items = visibleItems(name).map((i) => ({ key: i.key, label: i.label }));
  const cur = String(selected || '');
  if (cur && !items.some((i) => i.key === cur)) items.push({ key: cur, label: itemLabel(name, cur) });
  return html`${blank !== undefined && html`<option value="" ${flag(!cur, 'selected')}>${blank}</option>`}${items.map(
    (i) => html`<option value="${i.key}" ${flag(i.key === cur, 'selected')}>${i.label}</option>`,
  )}`;
}

/** The label to show for a stored value. */
export function listLabel(name: ListName, key: string | null | undefined): SafeHtml {
  return html`${itemLabel(name, key)}`;
}

export function listPill(name: ListName, key: string | null | undefined, extraStyle = ''): SafeHtml {
  return html`<span class="pill pill-${itemColor(name, key)}" ${extraStyle && html` style="${extraStyle}"`}
    >${itemLabel(name, key)}</span
  >`;
}

/** Options for a strain filter, "All strains" first. */
export const strainOptions = (selected: string) =>
  html`<option value="all" ${flag(selected === 'all', 'selected')}>All strains</option>
    ${state.strains.map((s) => html`<option value="${s.id}" ${flag(selected === s.id, 'selected')}>${s.strain_code} — ${s.species}</option>`)}`;

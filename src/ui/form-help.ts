// Help with filling in forms, the same in every window:
// - required fields get an asterisk, with "* Required" at the top of the form;
// - a problem is shown under the field it belongs to, says how to fix it, and
//   takes the place of the field's hint until it is put right.
// The browser's own checks (required, min, max, step) decide what is wrong;
// this shows their result in the page instead of in the browser's bubble.
import { byId } from './dom';
import { html, type SafeHtml } from './html';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isField = (el: EventTarget | null): el is Field =>
  el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;

/** The element the message goes after: the whole box when a field is part of one. */
const host = (el: Field): Element => el.closest('.measure-box, .cf-num') || el;

const labelOf = (el: Field): HTMLLabelElement | null =>
  el.id ? document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(el.id)}"]`) : null;

/** "Item name" → "item name"; short forms such as "PO number" stay. */
function nameOf(el: Field): string {
  const label = labelOf(el)?.cloneNode(true) as HTMLElement | undefined;
  label?.querySelector('.req-mark')?.remove();
  const text = (label?.textContent || el.getAttribute('aria-label') || '').replace(/\(.*?\)/g, '').trim();
  return /^[A-Z][A-Z]/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

const isBlank = (el: Field) => el.required && el.value.trim() === '' && !el.validity.badInput;

/** What to do about a field, from the browser's check; '' when it is fine. */
function problemWith(el: Field): string {
  const v = el.validity;
  const date = el instanceof HTMLInputElement && el.type === 'date';
  if (v.badInput) return date ? 'Enter the whole date.' : 'Enter a number.';
  if (isBlank(el)) {
    if (el.dataset.missing) return el.dataset.missing;
    if (date) return 'Choose a date.';
    return (el instanceof HTMLSelectElement ? 'Choose the ' : 'Enter the ') + (nameOf(el) || 'value') + '.';
  }
  if (v.valid || !(el instanceof HTMLInputElement)) return '';
  if (v.rangeUnderflow) return 'Must be ' + el.min + ' or more.';
  if (v.rangeOverflow) return date ? 'Choose an earlier date.' : 'Must be ' + el.max + ' or less.';
  if (v.stepMismatch) return Number(el.step || 1) % 1 ? 'Use fewer decimal places.' : 'Use a whole number.';
  return 'Check this value.';
}

/** Shows a problem under a field. */
function fieldError(el: Field, message: string): void {
  clearFieldError(el);
  const p = document.createElement('p');
  p.className = 'field-error';
  p.id = (el.id || 'field-' + (el.name || 'x')) + '-error';
  p.setAttribute('role', 'alert');
  p.textContent = message;
  host(el).after(p);
  el.setAttribute('aria-invalid', 'true');
  el.setAttribute('aria-describedby', p.id);
}

function clearFieldError(el: Field): void {
  if (!el.hasAttribute('aria-invalid')) return;
  const id = el.getAttribute('aria-describedby');
  if (id) document.getElementById(id)?.remove();
  el.removeAttribute('aria-invalid');
  el.removeAttribute('aria-describedby');
}

/** Shows a problem found while saving, and goes to the field. */
export function stopAt(el: Field, message: string): void {
  fieldError(el, message);
  el.focus();
}

/**
 * Required text filled with only spaces passes the browser's check. Returns
 * false, with the problem shown, when a form has such a field.
 */
export function formIsFilled(form: HTMLFormElement): boolean {
  const blank = [...form.elements].filter((el): el is Field => isField(el) && el.willValidate && isBlank(el));
  blank.forEach((el) => fieldError(el, problemWith(el)));
  blank[0]?.focus();
  return !blank.length;
}

/** Marks the required fields of the forms in a window. */
export function markRequired(root: ParentNode): void {
  root.querySelectorAll('form').forEach((form) => {
    let marked = false;
    for (const el of form.elements) {
      if (!isField(el) || !el.required || el.disabled) continue;
      const label = labelOf(el);
      if (!label || label.querySelector('.req-mark')) continue;
      const mark = document.createElement('span');
      mark.className = 'req-mark';
      // The field itself already tells a screen reader that it is required.
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = ' *';
      label.append(mark);
      marked = true;
    }
    if (!marked) return;
    const note = document.createElement('p');
    note.className = 'req-note';
    note.textContent = '* Required';
    form.prepend(note);
  });
}

/** Attributes for a Settings field with a problem, and the message under its row. */
export const badField = (id: string, problem: string): SafeHtml =>
  problem ? html`aria-invalid="true" aria-describedby="${id}"` : html``;
export const rowError = (id: string, problem: string): SafeHtml =>
  problem ? html`<p class="field-error" id="${id}">${problem}</p>` : html``;

/** Goes to the first Settings field with a problem. */
export function showFirstProblem(): void {
  const el = byId('app-view').querySelector<HTMLElement>('[aria-invalid="true"]');
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: 'center' });
}

export function startFormHelp(): void {
  let first: Field | null = null;
  document.addEventListener(
    'invalid',
    (ev) => {
      const el = ev.target;
      if (!isField(el)) return;
      ev.preventDefault(); // no browser bubble
      fieldError(el, problemWith(el));
      if (first) return;
      first = el;
      setTimeout(() => {
        first?.focus();
        first = null;
      });
    },
    true,
  );
  // The message goes as soon as the field is right, however it was changed
  // (typed, or with a - / + or quantity button).
  const recheck = (ev: Event) => {
    const el = ev.target;
    if (isField(el)) {
      if (el.hasAttribute('aria-invalid') && el.form && !problemWith(el)) clearFieldError(el);
      return;
    }
    const form = (el as Element | null)?.closest?.('form');
    if (form)
      setTimeout(() =>
        form.querySelectorAll('[aria-invalid="true"]').forEach((f) => {
          if (isField(f) && f.type === 'number' && !problemWith(f)) clearFieldError(f);
        }),
      );
  };
  for (const kind of ['input', 'change', 'click']) document.addEventListener(kind, recheck);
}

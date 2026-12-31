// Buttons, fields and forms say what they do with data-action (or data-form
// on a form). Each screen registers what those names mean; one listener per
// kind of event looks the name up and runs it.
import { noteStep } from '../core/problems';

type Kind = 'click' | 'change' | 'input';
export type ActionHandler = (el: HTMLElement & HTMLInputElement, ev: Event, action: string) => unknown;
export type FormHandler = (form: HTMLFormElement, ev: SubmitEvent, formType: string) => unknown;
/** Runs before the lookup; returns true when it handled the action. */
export type ActionPrefix = (el: HTMLElement, ev: Event, action: string) => boolean | Promise<boolean>;

const handlers: Record<Kind, Map<string, ActionHandler>> = {
  click: new Map(),
  change: new Map(),
  input: new Map(),
};
const formHandlers = new Map<string, FormHandler>();
const clickPrefixes: ActionPrefix[] = [];

/** Names registered twice, which would hide one of the handlers. */
export const duplicateActions: string[] = [];

export function onActions(kind: Kind, map: Record<string, ActionHandler>): void {
  for (const [name, fn] of Object.entries(map)) {
    if (handlers[kind].has(name)) duplicateActions.push(kind + ':' + name);
    handlers[kind].set(name, fn);
  }
}

export function onForms(map: Record<string, FormHandler>): void {
  for (const [name, fn] of Object.entries(map)) {
    if (formHandlers.has(name)) duplicateActions.push('form:' + name);
    formHandlers.set(name, fn);
  }
}

/** Runs before a form is handled; returning false stops it. */
let formCheck: (form: HTMLFormElement) => boolean = () => true;
export function onFormCheck(fn: (form: HTMLFormElement) => boolean): void {
  formCheck = fn;
}

export function onClickPrefix(fn: ActionPrefix): void {
  clickPrefixes.push(fn);
}

export function registeredActions(kind: Kind | 'form'): string[] {
  return kind === 'form' ? [...formHandlers.keys()] : [...handlers[kind].keys()];
}

let started = false;
export function startActions(): void {
  if (started) return;
  started = true;
  document.addEventListener('click', async (ev) => {
    const el = (ev.target as Element | null)?.closest<HTMLElement>('[data-action]');
    if (!el) return;
    const action = el.getAttribute('data-action') || '';
    noteStep(action, el.dataset.view);
    for (const prefix of clickPrefixes) if (await prefix(el, ev, action)) return;
    await handlers.click.get(action)?.(el as HTMLElement & HTMLInputElement, ev, action);
  });
  for (const kind of ['change', 'input'] as const) {
    document.addEventListener(kind, async (ev) => {
      const el = ev.target as (HTMLElement & HTMLInputElement) | null;
      const action = el?.getAttribute?.('data-action');
      if (!el || !action) return;
      if (kind === 'change') noteStep(action);
      await handlers[kind].get(action)?.(el, ev, action);
    });
  }
  document.addEventListener('submit', async (ev) => {
    const form = ev.target as HTMLFormElement;
    const formType = form.getAttribute?.('data-form');
    if (!formType) return;
    ev.preventDefault();
    noteStep('save', formType);
    if (!formCheck(form)) return;
    await formHandlers.get(formType)?.(form, ev as SubmitEvent, formType);
  });
}

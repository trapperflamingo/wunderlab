// The short messages at the bottom of the screen. One at a time:
// - a message with Undo stays until it is used, closed, or followed by another;
// - an error stays longer and can be closed; a plain one goes by itself;
// - a notice the app gives by itself (tasks due, back online) waits its turn;
// - the clock stops while the pointer or the keyboard is on the message.
// #toast-root is a polite live region, so a screen reader says the message
// without focus moving.
import { PROJECT_PAGE } from '../core/constants';
import { byId } from './dom';

export interface Message {
  text: string;
  kind: string;
  undo?: () => void;
  /** Offers to report it: something failed that should not have. */
  report?: boolean;
  /** Offers to open a page of the project. */
  page?: { text: string; path: string };
}

const PLAIN_MS = 5000;
const ERROR_MS = 10000;
/** A message with Undo, or an error, is not covered by a lesser one sooner than this. */
const KEEP_MS = 2500;

let shown: { el: HTMLElement; msg: Message; at: number } | null = null;
let next: Message | null = null;
let nextTimer: ReturnType<typeof setTimeout> | undefined;
/** A notice waiting for the current message to go. */
let waiting: { msg: Message; since: number } | null = null;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

/** After this a waiting notice is old news. */
const STALE_MS = 60000;

const matters = (m: Message) => !!m.undo || !!m.report || !!m.page || m.kind === 'error';

export function showMessage(msg: Message): void {
  clearTimeout(nextTimer);
  next = null;
  const left = shown ? shown.at + KEEP_MS - Date.now() : 0;
  if (shown && left > 0 && matters(shown.msg) && !matters(msg)) {
    next = msg;
    nextTimer = setTimeout(() => {
      const m = next;
      next = null;
      if (m) draw(m);
    }, left);
    return;
  }
  draw(msg);
}

/** For notices nobody asked for: never pushes out a message about what the person did. */
export function showNotice(text: string): void {
  const msg = { text, kind: 'info' };
  if (shown || next) waiting = { msg, since: Date.now() };
  else draw(msg);
}

/** The message has run its course or was closed: a waiting notice can show. */
function finish(): void {
  remove();
  const w = waiting;
  waiting = null;
  if (w && !next && Date.now() - w.since < STALE_MS) draw(w.msg);
}

function button(cls: string, label: string, text: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  if (label !== text) b.setAttribute('aria-label', label);
  b.addEventListener('click', run);
  return b;
}

function draw(msg: Message): void {
  remove();
  const el = document.createElement('div');
  el.className = 'toast ' + msg.kind;
  const text = document.createElement('span');
  text.textContent = msg.text;
  el.append(text);
  const { undo } = msg;
  if (undo)
    el.append(
      button('toast-undo', 'Undo', 'Undo', () => {
        remove();
        undo();
      }),
    );
  if (msg.report) {
    const b = button('toast-undo', 'Report a problem', 'Report', remove);
    b.dataset.action = 'report-problem';
    el.append(b);
  }
  if (msg.page) {
    const a = document.createElement('a');
    a.className = 'toast-undo';
    a.href = PROJECT_PAGE + msg.page.path;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = msg.page.text;
    a.dataset.action = 'open-project';
    el.append(a);
  }
  if (matters(msg)) el.append(button('toast-close', 'Close message', '×', finish));
  byId('toast-root').append(el);
  shown = { el, msg, at: Date.now() };
  if (undo) return;
  const wait = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(fade, matters(msg) ? ERROR_MS : PLAIN_MS);
  };
  for (const on of ['pointerenter', 'focusin']) el.addEventListener(on, () => clearTimeout(hideTimer));
  for (const off of ['pointerleave', 'focusout']) el.addEventListener(off, wait);
  wait();
}

function fade(): void {
  const el = shown?.el;
  el?.classList.add('leaving');
  hideTimer = setTimeout(finish, 220);
}

function remove(): void {
  clearTimeout(hideTimer);
  shown?.el.remove();
  shown = null;
}

/** Takes away the message and any about to follow it. */
export function clearMessages(): void {
  clearTimeout(nextTimer);
  next = null;
  remove();
}

/** A window is opening: an older message would sit on top of it. Its Undo stays in the menu. */
export function clearOldMessage(): void {
  if (shown && Date.now() - shown.at > 1000) remove();
}

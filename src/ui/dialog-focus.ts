// Keyboard and screen-reader handling for the two window layers, #modal-root
// (forms and sheets) and #confirm-root (confirmations, which sit on top).
//
// While a window is open:
// - it is announced as a dialog, named by its title;
// - focus starts inside it and Tab / Shift+Tab cycle within it;
// - everything behind it is inert, so it can't be reached or read.
// When it closes, focus goes back to the control that opened it.

const ROOTS = ['confirm-root', 'modal-root'] as const;
type RootId = (typeof ROOTS)[number];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const openers: Partial<Record<RootId, HTMLElement | null>> = {};
let titleCount = 0;

function rootEl(id: RootId): HTMLElement | null {
  return document.getElementById(id);
}
function isOpen(id: RootId): boolean {
  const r = rootEl(id);
  return !!r && !r.classList.contains('hidden') && !!r.querySelector('.modal-box');
}
/** The window on top, if any: a confirmation sits above a form. */
function topRoot(): HTMLElement | null {
  for (const id of ROOTS) if (isOpen(id)) return rootEl(id);
  return null;
}
function box(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('.modal-box');
}
function focusables(el: HTMLElement): HTMLElement[] {
  return Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (n) => !n.closest('[hidden], .hidden') && n.getClientRects().length > 0,
  );
}

/** Marks the page behind the top window inert, or frees it when none is open. */
function updateInert() {
  const top = topRoot();
  for (const child of Array.from(document.body.children) as HTMLElement[]) {
    if (child.tagName === 'SCRIPT' || child.id === 'toast-root' || child.id === 'sync-chip') continue;
    const behind = !!top && child !== top;
    if (behind) child.setAttribute('inert', '');
    else child.removeAttribute('inert');
  }
}

/** Gives the window its dialog role and name. Safe to call again after its content is redrawn. */
function label(id: RootId) {
  const r = rootEl(id);
  const b = r && box(r);
  if (!b) return;
  b.setAttribute('role', id === 'confirm-root' ? 'alertdialog' : 'dialog');
  b.setAttribute('aria-modal', 'true');
  b.tabIndex = -1;
  const title = b.querySelector<HTMLElement>('.modal-title');
  if (title) {
    if (!title.id) title.id = 'dialog-title-' + ++titleCount;
    b.setAttribute('aria-labelledby', title.id);
  } else b.removeAttribute('aria-labelledby');
  const msg = id === 'confirm-root' ? b.querySelector<HTMLElement>('.modal-body > p') : null;
  if (msg) {
    if (!msg.id) msg.id = 'dialog-msg-' + ++titleCount;
    b.setAttribute('aria-describedby', msg.id);
  }
}

/** First place for focus: a form's first field, otherwise its first control. */
function firstTarget(b: HTMLElement, confirm: boolean): HTMLElement {
  if (!confirm) {
    const field = b.querySelector<HTMLElement>(
      '.modal-body input:not([type="hidden"]):not([disabled]), .modal-body select:not([disabled]), .modal-body textarea:not([disabled])',
    );
    if (field && field.getClientRects().length > 0) return field;
  }
  return focusables(b)[0] || b;
}

/** Call right after a window's content is put in place. */
export function dialogOpened(id: RootId, wasOpen: boolean) {
  if (!wasOpen) {
    const active = document.activeElement as HTMLElement | null;
    openers[id] = active && active !== document.body ? active : null;
  }
  label(id);
  updateInert();
  const r = rootEl(id);
  const b = r && box(r);
  // Only move focus when opening, or when a redraw dropped focus out of the window.
  if (b && (!wasOpen || !b.contains(document.activeElement))) {
    firstTarget(b, id === 'confirm-root').focus({ preventScroll: true });
  }
}

/** Call right after a window is emptied and hidden. */
export function dialogClosed(id: RootId) {
  updateInert();
  const back = openers[id];
  openers[id] = null;
  const under = topRoot();
  if (back && back.isConnected && (!under || under.contains(back))) back.focus({ preventScroll: true });
  else if (under) {
    const b = box(under);
    if (b && !b.contains(document.activeElement)) firstTarget(b, under.id === 'confirm-root').focus();
  }
}

export function isDialogOpen(id: RootId): boolean {
  return isOpen(id);
}

// Tab and Shift+Tab wrap around inside the top window.
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Tab') return;
  const top = topRoot();
  const b = top && box(top);
  if (!b) return;
  const list = focusables(b);
  if (!list.length) {
    ev.preventDefault();
    b.focus();
    return;
  }
  const first = list[0];
  const last = list[list.length - 1];
  const at = document.activeElement as HTMLElement | null;
  if (!at || !b.contains(at)) {
    ev.preventDefault();
    (ev.shiftKey ? last : first).focus();
  } else if (ev.shiftKey && (at === first || at === b)) {
    ev.preventDefault();
    last.focus();
  } else if (!ev.shiftKey && at === last) {
    ev.preventDefault();
    first.focus();
  }
});

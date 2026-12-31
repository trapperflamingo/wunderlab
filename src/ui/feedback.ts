import { noteProblem, type ProblemKind } from '../core/problems';
import { byId } from './dom';
import { Undo } from '../data/undo';
import { undoLast } from '../data/undo-last';
import { viewOnly } from '../data/lab-access';
import { view } from './view';
import { html, setHtml, type SafeHtml } from './html';
import { clearOldMessage, showMessage } from './messages';
import { markRequired } from './form-help';
import { dialogClosed, dialogOpened } from './dialog-focus';

/* Toast, Modal & Confirm Helpers */
export function showToast(msg: string, type?: string | undefined) {
  if (type !== 'error' && type !== 'info' && viewOnly()) return;
  const kind = type || 'success';
  const group = kind !== 'error' && Undo.hasOpen() ? Undo.close(msg) : null;
  if (!group) return showMessage({ text: msg, kind });
  showMessage({
    text: msg,
    kind,
    undo: () => {
      if (Undo.stack[Undo.stack.length - 1] === group) runUndo();
      else showToast('That change was already undone or replaced by a newer one. Use Undo in the menu.', 'info');
    },
  });
}
/** Something failed that should not have: notes it in the problem log and says so, with a way to report it. */
export function showProblem(kind: ProblemKind, what: string, err: unknown, text: string): void {
  noteProblem(kind, what, err);
  showMessage({ text, kind: 'error', report: true });
}
/** The window another one was opened over, as it was left. */
let under: ChildNode[] | null = null;
/** Opens a window over the open one, which comes back as it was when this one closes. */
export function openModalOver(content: SafeHtml, sizeClass?: string) {
  const root = byId('modal-root');
  const kept = root.classList.contains('hidden') ? null : [...root.childNodes];
  kept?.forEach((n) => n.remove());
  openModal(content, sizeClass);
  under = kept;
}
export function openModal(content: SafeHtml, sizeClass?: string | undefined) {
  under = null;
  const root = byId('modal-root');
  const wasOpen = !root.classList.contains('hidden');
  if (!wasOpen) clearOldMessage();
  root.classList.remove('hidden');
  setHtml(
    root,
    html`<div class="modal-overlay" data-action="modal-backdrop">
      <div class="modal-box ${sizeClass || ''}">${content}</div>
    </div>`,
  );
  markRequired(root);
  dialogOpened('modal-root', wasOpen);
}
export function closeModal() {
  const root = byId('modal-root');
  if (under) {
    root.replaceChildren(...under);
    under = null;
    dialogOpened('modal-root', true);
    return;
  }
  const wasOpen = !root.classList.contains('hidden');
  root.classList.add('hidden');
  root.innerHTML = '';
  view.pendingUploadFiles = [];
  view.pendingRestoreBackup = null;
  if (wasOpen) dialogClosed('modal-root');
}
export let activeConfirmCb: (() => unknown) | null = null;
export function showConfirm(opts: {
  title: string;
  message: string;
  confirmText: string;
  danger?: boolean;
  /** Extra points shown as a list under the message. */
  details?: string[];
  onConfirm: () => unknown;
}) {
  activeConfirmCb = opts.onConfirm || null;
  const root = byId('confirm-root');
  const wasOpen = !root.classList.contains('hidden');
  root.classList.remove('hidden');
  setHtml(
    root,
    html`<div class="modal-overlay" data-action="confirm-cancel">
      <div class="modal-box confirm-box">
        <div class="modal-head"><h3 class="modal-title">${opts.title}</h3></div>
        <div class="modal-body">
          <p class="u-m-0 u-muted u-body">${opts.message}</p>
          ${
            opts.details?.length
              ? html`<ul class="confirm-details">
                  ${opts.details.map((d) => html`<li>${d}</li>`)}
                </ul>`
              : null
          }
          <div class="modal-foot">
            <button class="btn btn-secondary btn-sm" data-action="confirm-cancel">Cancel</button>
            <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'} btn-sm" data-action="confirm-ok">
              ${opts.confirmText || 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </div>`,
  );
  dialogOpened('confirm-root', wasOpen);
}
export function closeConfirm() {
  activeConfirmCb = null;
  const root = byId('confirm-root');
  const wasOpen = !root.classList.contains('hidden');
  root.classList.add('hidden');
  root.innerHTML = '';
  if (wasOpen) dialogClosed('confirm-root');
}

/** Undo the last action; if another device changed those records since, ask first. */
export async function runUndo(): Promise<void> {
  const res = await undoLast();
  if (!res || res.done !== false) return;
  const n = res.changedElsewhere;
  showConfirm({
    title: 'Changed on another device',
    message:
      (n === 1 ? 'One record' : n + ' records') +
      ' in "' +
      Undo.peekLabel() +
      '" changed on another device after you made this change. Undoing now replaces those changes with the copy from before.',
    confirmText: 'Undo anyway',
    danger: true,
    onConfirm: () => undoLast(true),
  });
}

// Choosing a lab on the first visit and switching between labs later.
import { modalHead } from './components/form-parts';
import { currentLab } from '../data/lab-access';
import { BACKUP_KEY } from '../core/constants';
import { html, setHtml, type SafeHtml } from './html';
import { CHANGED_KEY, resetChanged } from '../data/changes';
import { loadState } from '../data/load';
import { Persist, memStorage, feature } from '../data/persist-bridge';
import { scrubList } from '../data/sanitize';
import { SEEDED_KEY, STORES, StoreDB } from '../data/store';
import { Undo } from '../data/undo';
import { closeModal, openModal, showProblem, showToast } from './feedback';
import { LAB_NAMES, sharedLabsOn } from './labs';
import { renderView } from './render';
import { view } from './view';

const LAB_EXPLAIN: Record<string, string> = {
  private: 'Only your sign-in can see these records. Use it for your own work.',
  shared: 'Everyone who has been given access to this app sees the same records.',
};
function labButtons(action: string): SafeHtml {
  return html`${['private', 'shared'].map((k) => {
    const open = action === 'lab-switch' && currentLab() === k;
    return html`<button class="log-row ${open ? 'on' : ''}" data-action="${action}" data-lab="${k}">
      <strong>${LAB_NAMES[k]}${open && ' (open now)'}</strong><span>${LAB_EXPLAIN[k]}</span>
    </button>`;
  })}`;
}
// First visit: asked before any records are read.
export function askWhichLab(): Promise<string> {
  return new Promise<string>((resolve) => {
    const box = document.createElement('div');
    box.id = 'lab-chooser';
    setHtml(
      box,
      html`<div class="log-screen">
        <h2 class="page-title">Choose a lab</h2>
        <p class="page-sub">You can switch at any time.</p>
        ${labButtons('choose')}
      </div>`,
    );
    document.body.appendChild(box);
    box.addEventListener('click', (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>('[data-lab]');
      if (!b) return;
      ev.stopPropagation();
      box.remove();
      resolve(b.getAttribute('data-lab') || 'private');
    });
  });
}
export function openLabModal() {
  if (!sharedLabsOn()) return;
  if (!currentLab()) {
    showToast('Labs are available once saved data is connected.', 'info');
    return;
  }
  openModal(
    html`${modalHead('Labs')}
      <div class="modal-body">
        ${Persist?.canPrivate ? labButtons('lab-switch') : html`<p>A private lab is not available for this sign-in.</p>`}
        <div class="card card-pad u-label">
          <strong>Sharing a lab with someone</strong>
          <p class="u-lead-6">
            The owner of this app invites them by email from the Share button, with a role that lets them save. They
            then choose Shared lab. There is one shared lab per copy of the app. Only invite people you trust: an editor
            can also change the app itself.
          </p>
        </div>
      </div>`,
  );
}
export async function switchLab(which: string | null | undefined) {
  if (!which) return;
  if (!sharedLabsOn()) return;
  if (!currentLab() || which === Persist?.lab) {
    closeModal();
    return;
  }
  if (Persist?.pendingCount) {
    showToast('Still saving. Try again when the save indicator clears.', 'error');
    return;
  }
  closeModal();
  const veil = document.createElement('div');
  veil.id = 'load-veil';
  veil.textContent = 'Opening ' + LAB_NAMES[which] + '…';
  document.body.appendChild(veil);
  const slow = setTimeout(() => {
    veil.textContent = 'Still trying to reach ' + LAB_NAMES[which] + '. Nothing has been changed.';
  }, 10000);
  try {
    const snap = await feature('open', 'Switching labs')(which);
    STORES.forEach((s) => {
      StoreDB.setList(s, scrubList(snap.stores[s], s));
    });
    [SEEDED_KEY, CHANGED_KEY, BACKUP_KEY].forEach((k) => {
      delete memStorage[k];
    });
    Object.keys(snap.kv || {}).forEach((k) => {
      memStorage[k] = String(snap.kv[k]);
    });
    Undo.stack = [];
    Undo.cur = null;
    clearTimeout(Undo.timer);
    resetChanged();
    view.logBatchId = null;
    view.logSearch = '';
    view.genealogyFilter.strainId = 'all';
    view.currentView = 'dashboard';
    await loadState();
    renderView();
    showToast(LAB_NAMES[Persist?.lab || 'private'] + ' is open.', 'info');
  } catch (e) {
    showProblem('error', 'Opening a lab failed', e, 'Could not open that lab. Reload the page.');
  } finally {
    clearTimeout(slow);
    veil.remove();
  }
}

import { noteProblem } from '../core/problems';
import { showMessage } from './messages';
import type { BaseRecord } from '../core/types';
import { byId } from './dom';
import { loadState } from '../data/load';
import { Persist } from '../data/persist-bridge';
import { scrubList } from '../data/sanitize';
import { StoreDB } from '../data/store';
import { updateChrome } from './chrome';
import { showToast } from './feedback';
import { renderView } from './render';

// Changes made on another device arrive here.
let remoteTimer: ReturnType<typeof setTimeout> | undefined;
function refreshFromRemote() {
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(async () => {
    const f = document.activeElement;
    if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) && byId('app-view').contains(f)) {
      refreshFromRemote();
      return;
    }
    await loadState();
    renderView();
  }, 400);
}
export function startLiveSync() {
  const canon = (v: unknown) =>
    JSON.stringify(v, (k, x) =>
      x && typeof x === 'object' && !Array.isArray(x)
        ? Object.keys(x)
            .sort()
            .reduce((o: Record<string, unknown>, key) => {
              if (key !== 'data_url') o[key] = (x as Record<string, unknown>)[key];
              return o;
            }, {})
        : x,
    );
  const sig = (list: readonly BaseRecord[] | undefined) =>
    canon((list || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id))));
  Persist?.listen?.({
    records(store, list) {
      list = scrubList(list, store);
      if (sig(list) === sig(StoreDB.mem[store])) return;
      StoreDB.setList(store, list);
      refreshFromRemote();
    },
    status() {
      updateChrome();
    },
    error(store) {
      showMessage({
        text: 'A change to ' + store.replace('_', ' ') + ' was not saved. Export a backup.',
        kind: 'error',
        report: true,
      });
    },
    closing() {
      showMessage({ text: 'Saving your last changes. The app closes when that is done.', kind: 'info' });
    },
    readOnly() {
      showToast('You can view this shared lab but not change it. That was not saved.', 'error');
    },
    lost() {
      noteProblem('save', 'Lost the connection to saved data');
      showToast('Lost the connection to saved data. Reload the page.', 'error');
    },
  });
  window.addEventListener('beforeunload', (e) => {
    if (Persist?.pendingCount) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

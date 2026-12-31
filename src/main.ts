import { noteProblem } from './core/problems';
import { askWhichLab } from './ui/lab-switch';
import { startAutoBackupClock } from './ui/backup-run';
import { applyTextSize } from './ui/text-size';
import { prefs, reloadPrefs } from './data/prefs';
import { runHousekeeping } from './data/housekeeping';
import { onFormCheck, registeredActions, startActions } from './ui/actions';
import { watchTyping } from './ui/morph';
import { wireDataEvents } from './ui/wire-data-events';
import './styles/index.css';
import './ui/events/task-and-lab-clicks';
import './ui/events/app-shell';
import './ui/events/backups';
import './ui/events/batches';
import './ui/events/cultures-recipes';
import './ui/events/stock-notes-photos';
import './ui/events/inputs-and-forms';
import './ui/events/settings';
import './ui/events/rule-settings';
import './ui/events/field-settings';
import './ui/events/stage-settings';
import './ui/events/batch-bulk';
import './ui/events/device-settings';
import './ui/events/export';
import './ui/events/import';
import './ui/events/report-problem';
import './ui/events/updates';
import { resetChanged } from './data/changes';
import { loadState } from './data/load';
import { Persist } from './data/persist-bridge';
import { StoreDB } from './data/store';
import { Undo } from './data/undo';
import { startTaskClock } from './ui/alerts';
import { updateChrome } from './ui/chrome';
import { hydrateStaticIcons } from './ui/diagnostics';
import { openDamagedModal } from './ui/screens/damaged';
import { mentionCrash, watchErrors } from './ui/error-watch';
import { showToast } from './ui/feedback';
import { startLiveSync } from './ui/live-sync';
import { showNotice } from './ui/messages';
import { formIsFilled, startFormHelp } from './ui/form-help';
import { drawRail, startRail } from './ui/rail';
import { renderView } from './ui/render';
import { startUpdateClock } from './ui/updates';
import { view } from './ui/view';

watchErrors();

async function boot() {
  wireDataEvents();
  applyTextSize();
  startRail();
  startFormHelp();
  onFormCheck(formIsFilled);
  const readAsTyped = new Set(registeredActions('input'));
  watchTyping(document, (field) => readAsTyped.has(field.getAttribute('data-action') || ''));
  startActions();
  hydrateStaticIcons();
  Undo.paused++; // first load and demo seeding are not undoable
  let veil: HTMLDivElement | null = null,
    slow: ReturnType<typeof setTimeout> | undefined;
  if (Persist) {
    veil = document.createElement('div');
    veil.id = 'load-veil';
    veil.textContent = 'Loading your lab data…';
    veil.className = 'is-loading';
    document.body.appendChild(veil);
    slow = setTimeout(() => {
      if (veil) veil.textContent = 'Can’t reach your saved data yet. Still trying. Nothing has been changed.';
    }, 10000);
  }
  if (Persist && Persist.onChoose)
    Persist.onChoose(() => {
      clearTimeout(slow);
      if (veil) veil.hidden = true;
      return askWhichLab().then((k) => {
        if (veil) {
          veil.hidden = false;
        }
        return k;
      });
    });
  await StoreDB.init();
  clearTimeout(slow);
  if (veil) veil.remove();
  reloadPrefs();
  applyTextSize();
  drawRail();
  await loadState();
  // The start screen chosen on this device; by default Today on a phone, Analytics on a computer.
  const start = prefs().startView;
  view.currentView = start !== 'auto' ? start : window.matchMedia('(max-width: 767px)').matches ? 'today' : 'dashboard';

  Undo.paused--;
  resetChanged();
  if (StoreDB.mode === 'device') startLiveSync();
  renderView();
  if (Persist && StoreDB.mode !== 'device')
    showToast('Saved data is unavailable here. Nothing you enter will be kept.', 'error');
  startTaskClock();
  startAutoBackupClock();
  void mentionCrash();
  openDamagedModal();
  startUpdateClock();
  // Trim old deleted items and stock history a little after start-up.
  if (StoreDB.mode === 'device')
    setTimeout(async () => {
      const res = await runHousekeeping().catch((e) => noteProblem('error', 'Housekeeping failed', e));
      if (res && (res.trashPruned || res.stockRolled || res.stockRemoved)) {
        await loadState();
        renderView();
      }
    }, 5000);
}
window.addEventListener('online', () => {
  updateChrome();
  showNotice('Back online.');
});
window.addEventListener('offline', () => {
  updateChrome();
  showNotice(
    StoreDB.mode === 'device'
      ? 'Offline. Keep this page open so changes can upload.'
      : 'Offline. Export a backup to keep your data.',
  );
});
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

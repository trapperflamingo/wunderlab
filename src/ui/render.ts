import { noteProblem } from '../core/problems';
import { html } from './html';
import { drawScreen, sameScreen } from './draw';
import { unsavedSettingTitles } from '../lab/setting-drafts';
import { showToast } from './feedback';
import { renderSettings } from './screens/settings';
import { keepFocus } from './keep-place';
import { renderToday } from './screens/today';
import { byId } from './dom';
import { updateChrome } from './chrome';
import { fillNames, updateLabLabels } from './labs';
import { renderBatchLog } from './screens/batch-log';
import { renderCultures } from './screens/cultures';
import { renderDashboard } from './screens/dashboard';
import { renderGallery } from './screens/gallery';
import { renderGenealogy } from './screens/genealogy';
import { renderInventory } from './screens/inventory';
import { renderNotes } from './screens/notes';
import { renderRecipes } from './screens/recipes';
import { renderTasks } from './screens/tasks';
import { welcomeHtml } from './screens/welcome';
import { state } from '../data/state';
import { view } from './view';

let lastView = '';

let rendering = false;
let renderAgain = false;

/**
 * Redraws the current screen, in place if it is already showing. A focused
 * field that has to go loses focus, and its change handler may ask for another
 * redraw while this one is still running; that one waits and runs straight after.
 */
export function renderView() {
  if (rendering) {
    renderAgain = true;
    return;
  }
  rendering = true;
  try {
    renderViewNow();
  } finally {
    rendering = false;
    if (renderAgain) {
      renderAgain = false;
      queueMicrotask(renderView);
    }
  }
}

const brokenHtml = () =>
  html`<div class="card card-pad stack">
    <h2 class="page-title">This screen could not be shown</h2>
    <p class="u-m-0 u-muted u-body">
      Something in the lab's data stopped it. Your records are safe, and the other screens still work.
    </p>
    <div class="row">
      <button type="button" class="btn btn-secondary btn-sm" data-action="report-problem">Report a problem</button>
    </div>
  </div>`;

function drawCurrent(el: HTMLInputElement): void {
  if ((view.currentView === 'dashboard' || view.currentView === 'today') && !state.batches.length)
    drawScreen(el, welcomeHtml());
  else if (view.currentView === 'today') renderToday(el);
  else if (view.currentView === 'dashboard') renderDashboard(el);
  else if (view.currentView === 'log') renderBatchLog(el);
  else if (view.currentView === 'genealogy') renderGenealogy(el);
  else if (view.currentView === 'inventory') renderInventory(el);
  else if (view.currentView === 'notes') renderNotes(el);
  else if (view.currentView === 'gallery') renderGallery(el);
  else if (view.currentView === 'tasks') renderTasks(el);
  else if (view.currentView === 'cultures') renderCultures(el);
  else if (view.currentView === 'recipes') renderRecipes(el);
  else if (view.currentView === 'settings') renderSettings(el);
}

function renderViewNow() {
  updateChrome();
  updateLabLabels();
  setTimeout(fillNames, 0);
  const el = byId('app-view');
  const restoreFocus = sameScreen(el) ? keepFocus(el) : null;
  try {
    drawCurrent(el);
  } catch (err) {
    noteProblem('error', 'A screen could not be drawn', err);
    drawScreen(el, brokenHtml());
  }
  restoreFocus?.();
  const leftSettings = lastView === 'settings' && view.currentView !== 'settings';
  lastView = view.currentView;
  markUnsavedSettings(leftSettings);
}

/** A dot on Settings while lists have unsaved changes, and a reminder on leaving. */
function markUnsavedSettings(justLeft: boolean): void {
  const n = unsavedSettingTitles().length;
  document
    .querySelectorAll('[data-view="settings"], .dock-btn[data-action="open-more-sheet"]')
    .forEach((b) => b.classList.toggle('has-unsaved', n > 0));
  if (justLeft && n)
    showToast('Settings has unsaved changes. They are kept on this device; open Settings to save them.', 'info');
}

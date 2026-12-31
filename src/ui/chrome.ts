import { LAST_AUTO_KEY, autoBackupKind, autoSettings, fmtAgo } from './backup-status';
import { isImperialVolume, tempUnit, unitSummary } from '../lab/units';
import { byId, setAttr, setClass, setText } from './dom';
import { html, setHtml, type SafeHtml } from './html';
import { BACKUP_KEY } from '../core/constants';
import { cultureHealth } from '../lab/cultures-recipes';
import { todayISO } from '../core/format';
import { isImperial } from '../lab/units';
import { Persist, safeStorage } from '../data/persist-bridge';
import { StoreDB } from '../data/store';
import { Undo } from '../data/undo';
import { state } from '../data/state';
import { view } from './view';

/* =======================================================================
7. CHROME UPDATES (SIDEBAR, UNIT SWITCHER, BACKUP FRESHNESS)
======================================================================= */
/** A count and its word; the slim rail shows only the count. */
const badge = (n: number, word: string) => html`${n}<span class="nav-badge-word"> ${word}</span>`;

const badgeShown = new WeakMap<Element, string>();
function setBadge(el: Element, content: SafeHtml): void {
  if (badgeShown.get(el) === content.value) return;
  setHtml(el, content);
  badgeShown.set(el, content.value);
}

const pressed = (b: Element, on: boolean) => {
  b.classList.toggle('active', on);
  setAttr(b, 'aria-pressed', String(on));
};

function showUnits(): void {
  const sum = unitSummary();
  document.querySelectorAll('.unit-btn-metric').forEach((b) => pressed(b, sum === 'Metric'));
  document.querySelectorAll('.unit-btn-imperial').forEach((b) => pressed(b, sum === 'Imperial'));
  const hint = byId('unit-hint-label');
  setText(
    hint,
    (isImperial() ? 'oz · lb' : 'g · kg') + ' · ' + (isImperialVolume() ? 'fl oz' : 'mL') + ' · °' + tempUnit(),
  );

  const mUnit = byId('mobile-unit-pill');
  setText(mUnit, sum.toUpperCase());
}

function markCurrentScreen(): void {
  document.querySelectorAll('.nav-btn, .dock-btn[data-view]').forEach((b) => {
    const here = b.getAttribute('data-view') === view.currentView;
    b.classList.toggle('active', here);
    setAttr(b, 'aria-current', here ? 'page' : null);
  });
}

/** The numbers beside the screens' names. */
function showCounts(): void {
  const activeBatches = state.batches.filter((b) => b.status === 'active' || b.status === 'colonized').length;
  const lowStock = state.inventory_items.filter((i) => Number(i.stock_qty) <= Number(i.reorder_threshold)).length;
  setText(byId('nav-active-batches'), String(activeBatches));
  setText(byId('nav-notes-count'), String(state.notes.length));
  setText(byId('nav-photos-count'), String(state.photos.length));
  const dueCount = state.tasks.filter((t) => !t.done_at && t.due <= todayISO()).length;
  const dueEl = byId('nav-tasks-due');
  if (dueEl) {
    setText(dueEl, String(dueCount));
    dueEl.classList.toggle('hidden', dueCount === 0);
  }
  const culEl = byId('nav-cultures');
  if (culEl) {
    const act = state.cultures.filter((c) => c.status === 'active');
    const warn = act.filter((c) => cultureHealth(c).level !== 'ok').length;
    setBadge(culEl, warn ? badge(warn, 'check') : html`${act.length}`);
    culEl.classList.toggle('warn', warn > 0);
  }
  const recEl = byId('nav-recipes');
  setText(recEl, String(state.recipes.length));
  const lowEl = byId('nav-low-stock');
  if (lowStock > 0) {
    setBadge(lowEl, badge(lowStock, 'low'));
  }
  lowEl.classList.toggle('hidden', lowStock === 0);
}

/** Whether changes are saved, on their way, or not kept at all. */
function showSaving(): void {
  const sEl = byId('storage-mode-indicator');
  if (sEl) {
    if (StoreDB.mode === 'device') {
      const pending = Persist?.pendingCount ?? 0,
        bad = Persist?.failedCount ?? 0;
      const onComputer = Persist?.place === 'computer';
      setText(
        sEl,
        bad
          ? bad + ' not saved'
          : pending
            ? 'Saving ' + pending + '…'
            : onComputer
              ? 'Saved on this computer'
              : 'Saved to cloud',
      );
      setClass(sEl, 'storage-pill ' + (bad || pending ? 'memory' : 'device'));
      setAttr(
        sEl,
        'title',
        bad
          ? 'Some changes could not be saved. Export a backup now.'
          : onComputer
            ? 'Kept in the app’s folder on this computer. Works offline.'
            : 'Shared between your devices. Keep the page open until it says Saved.',
      );
    } else {
      setText(sEl, 'Not saving');
      setClass(sEl, 'storage-pill memory');
      setAttr(sEl, 'title', 'Data lasts until you close this tab. Use Export to keep a copy.');
    }
    const chip = byId('sync-chip');
    if (chip) {
      const show = StoreDB.mode !== 'device' || (Persist?.pendingCount ?? 0) > 0 || (Persist?.failedCount ?? 0) > 0;
      setText(chip, sEl.textContent || '');
      chip.hidden = !show;
    }
  }
}

function showOnline(): void {
  const nEl = byId('net-indicator');
  if (nEl) {
    const on = navigator.onLine !== false;
    setText(nEl, on ? 'Online' : 'Offline');
    setClass(nEl, 'storage-pill ' + (on ? 'online' : 'offline'));
  }
}

/** How long ago the last backup was, and whether that is too long. */
function showBackupAge(): void {
  const bEl = byId('last-backup-indicator');
  const abKind = autoBackupKind();
  const abOn = abKind && autoSettings().freq !== 'off';
  const lastExport = Date.parse(safeStorage.get(BACKUP_KEY, '')) || 0;
  const lastAuto = Date.parse(safeStorage.get(LAST_AUTO_KEY, '')) || 0;
  // Desktop backup files count as real backups; phone copies live on the same device.
  const ref = abKind === 'files' ? Math.max(lastExport, lastAuto) : lastExport;
  const prefix = abOn ? 'Auto · ' : '';
  if (!ref) {
    setText(bEl, abOn && abKind === 'files' ? 'Auto · starting' : abOn ? 'Auto · no export yet' : 'Not backed up yet');
    setClass(bEl, 'backup-status clickable ' + (abOn && abKind === 'files' ? 'ok' : 'warn'));
  } else {
    const age = Date.now() - ref;
    const days = Math.floor(age / 86400000);
    const stale = abKind === 'device' ? days > 7 : days > 14;
    setText(
      bEl,
      stale
        ? prefix + (abKind === 'device' ? 'export due' : 'overdue')
        : prefix + (age < 120000 ? (abOn ? 'just now' : 'Backed up just now') : fmtAgo(age)),
    );
    setClass(bEl, 'backup-status clickable ' + (stale ? 'warn' : 'ok'));
  }
  setAttr(
    bEl,
    'title',
    abKind === 'device'
      ? 'Automatic copies are kept on this phone' +
          (lastAuto ? ' (last ' + fmtAgo(Date.now() - lastAuto) + ')' : '') +
          '. Last export: ' +
          (lastExport ? fmtAgo(Date.now() - lastExport) : 'never') +
          '. Tap for backup settings.'
      : 'Backup settings',
  );
}

export function updateChrome() {
  showUnits();
  markCurrentScreen();
  showCounts();
  showSaving();
  showOnline();
  showBackupAge();
  updateUndoButton();
}

export function updateUndoButton() {
  document.querySelectorAll<HTMLButtonElement>('[data-action="undo"].undo-btn').forEach((b) => {
    const label = Undo.peekLabel();
    if (b.disabled !== !label) b.disabled = !label;
    setAttr(b, 'title', label ? 'Undo: ' + label + ' (Ctrl+Z)' : 'Nothing to undo yet');
  });
}

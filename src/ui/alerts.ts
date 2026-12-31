import { alertsEnabled, systemNotify } from './notify';
import { byId } from './dom';
import { todayISO } from '../core/format';
import { dueNowTasks } from '../lab/tasks';
import { LAST_ALERT_KEY } from '../lab/timeline';
import { loadState } from '../data/load';
import { safeStorage } from '../data/persist-bridge';
import { showNotice } from './messages';
import { renderView } from './render';
import { openBatchDetailModal } from './screens/batch-detail';

/* ---------- Alerts (desktop notification + in-app) ---------- */
function checkDueTasks(force: boolean) {
  const today = todayISO();
  const due = dueNowTasks();
  const badge = byId('nav-tasks-due');
  if (badge) {
    badge.textContent = String(due.length);
    badge.classList.toggle('hidden', due.length === 0);
  }
  if (!due.length) return;
  if (!force && safeStorage.get(LAST_ALERT_KEY, '') === today) return;
  safeStorage.set(LAST_ALERT_KEY, today);
  const overdue = due.filter((t) => t.due < today).length;
  const body =
    due
      .slice(0, 3)
      .map((t) => t.title)
      .join(' · ') + (due.length > 3 ? ' · +' + (due.length - 3) + ' more' : '');
  const title =
    'WunderLab: ' +
    due.length +
    ' task' +
    (due.length === 1 ? '' : 's') +
    ' due' +
    (overdue ? ' (' + overdue + ' overdue)' : '');
  if (alertsEnabled()) systemNotify(title, body);
  showNotice(
    due.length +
      ' task' +
      (due.length === 1 ? '' : 's') +
      ' due today' +
      (overdue ? ', ' + overdue + ' overdue' : '') +
      '.',
  );
}
let lastSeenDay: string | null = null;
export function startTaskClock() {
  lastSeenDay = todayISO();
  setTimeout(() => checkDueTasks(false), 1200);
  setInterval(
    () => {
      const d = todayISO();
      if (d !== lastSeenDay) {
        lastSeenDay = d;
        renderView();
      }
      checkDueTasks(false);
    },
    5 * 60 * 1000,
  );
}
export async function refreshAfterTaskChange(reopenBatchId: string | null) {
  await loadState();
  renderView();
  if (reopenBatchId) openBatchDetailModal(reopenBatchId);
}

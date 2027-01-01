import { handleLogAction, saveLogPhoto } from '../batch-log-actions';
import { alertsEnabled, systemNotify } from '../notify';
import { openLabModal, switchLab } from '../lab-switch';
import { WORK_STORES } from '../../core/types';
import { onActions, onClickPrefix, onForms } from '../actions';
import { handleSyncAction, openPhoneSyncModal } from '../screens/phone-sync';
import { byId, query } from '../dom';
import { formatDate, todayISO } from '../../core/format';
import { buildStageTasks, completeTask, makeTask } from '../../lab/tasks';
import { ALERTS_KEY, addDaysISO, ensureTimeline, maxISO, milestoneLabel, minISO } from '../../lab/timeline';
import { applyBatchEvent } from '../../lab/batch-events';
import { seedDemoData } from '../../lab/demo';
import { loadState } from '../../data/load';
import { getBatch } from '../../data/lookups';
import { Persist, safeStorage } from '../../data/persist-bridge';
import { StoreDB } from '../../data/store';
import { Undo } from '../../data/undo';
import { refreshAfterTaskChange } from '../alerts';
import { closeModal, showConfirm, showToast } from '../feedback';
import { currentLab } from '../../data/lab-access';
import { stopAt } from '../form-help';
import { renderView } from '../render';
import { openAboutModal, openLicensesModal } from '../screens/about';
import { deleteLabData, openDeleteModal, openPrivacyModal } from '../screens/data-controls';
import { openTaskModal } from '../screens/tasks';
import { openTrashModal, restoreFromTrash } from '../screens/trash';
import { state } from '../../data/state';
import { view } from '../view';
import { atRiskNote } from '../risk-ui';

export function modalBatchId() {
  const f = query('#modal-root form[data-form="batch-edit"]');
  return f ? f.getAttribute('data-id') : null;
}
// The batch log's buttons all start with 'log-'; phone sync's with 'sync-'.
onClickPrefix(async (el, ev, action) => {
  if (action.indexOf('log-') !== 0) return false;
  await handleLogAction(action, el);
  return true;
});
onClickPrefix((el, ev, action) => handleSyncAction(action, el));
onActions('change', {
  'add-log-photo': async (el) => {
    const file = el.files?.[0];
    el.value = ''; // so the same photo can be chosen again
    if (file) await saveLogPhoto(el.getAttribute('data-id'), file);
  },
});
onActions('click', {
  'lineage-focus': async (el, ev, action) => {
    view.lineageFocus = el.getAttribute('data-id') || null;
    renderView();
    window.scrollTo(0, 0);
  },
  'open-phone-sync': async (el, ev, action) => {
    await openPhoneSyncModal();
  },
  'open-trash': async (el, ev, action) => {
    openTrashModal();
  },
  'open-labs': async (el, ev, action) => {
    openLabModal();
  },
  'lab-switch': async (el, ev, action) => {
    await switchLab(el.getAttribute('data-lab'));
  },
  'open-about': openAboutModal,
  'open-licenses': openLicensesModal,
  'open-project': async (el, ev) => {
    if (!Persist?.openProject) return; // the link itself opens the page
    ev.preventDefault();
    await Persist.openProject(el.getAttribute('href') || '');
  },
  'open-privacy': async (el, ev, action) => {
    openPrivacyModal();
  },
  'clear-all': async (el, ev, action) => {
    openDeleteModal();
  },
  'delete-all-confirm': async (el, ev, action) => {
    await deleteLabData();
  },
  'load-demo': async (el, ev, action) => {
    showConfirm({
      title: 'Load demo data',
      message:
        currentLab() === 'shared'
          ? 'Add example strains and batches to the shared lab? Everyone using it will see them.'
          : 'Add example strains and batches to this lab?',
      confirmText: 'Load demo',
      onConfirm: async () => {
        if (!WORK_STORES.every((st) => !StoreDB.mem[st].length)) return;
        Undo.paused++;
        try {
          await seedDemoData();
        } finally {
          Undo.paused--;
        }
        renderView();
        showToast('Demo data loaded. Delete lab data removes it.', 'info');
      },
    });
  },
  'trash-restore': async (el, ev, action) => {
    await restoreFromTrash(el.getAttribute('data-id') || '');
  },
  'complete-task': async (el, ev, action) => {
    const t = state.tasks.find((x) => x.id === el.getAttribute('data-id'));
    if (!t) return;
    const next = await completeTask(t);
    await refreshAfterTaskChange(modalBatchId());
    showToast(next ? 'Done. Next one is due ' + formatDate(next.due) + '.' : 'Task done.');
  },
  'reopen-task': async (el, ev, action) => {
    const t = state.tasks.find((x) => x.id === el.getAttribute('data-id'));
    if (!t) return;
    t.done_at = null;
    t.auto_closed = false;
    await StoreDB.put('tasks', t);
    await refreshAfterTaskChange(modalBatchId());
    showToast('Task reopened.', 'info');
  },
  'snooze-task': async (el, ev, action) => {
    const t = state.tasks.find((x) => x.id === el.getAttribute('data-id'));
    if (!t) return;
    t.due = addDaysISO(maxISO(t.due, todayISO()), 1);
    await StoreDB.put('tasks', t);
    await refreshAfterTaskChange(modalBatchId());
    showToast('Moved to ' + formatDate(t.due) + '.', 'info');
  },
  'delete-task': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const back = modalBatchId();
    await StoreDB.delete('tasks', id);
    await refreshAfterTaskChange(back);
    showToast('Task deleted.', 'info');
  },
  'open-task-modal': async (el, ev, action) => {
    openTaskModal(el.getAttribute('data-id') || '', {
      batchId: el.getAttribute('data-batch') || '',
    });
  },
  'toggle-done-tasks': async (el, ev, action) => {
    view.showDoneTasks = !view.showDoneTasks;
    renderView();
  },
  'add-stage-tasks': async (el, ev, action) => {
    const b = getBatch(el.getAttribute('data-id'));
    if (!b) return;
    const list = buildStageTasks(b);
    if (b.auto_tasks === false) {
      b.auto_tasks = true;
      await StoreDB.put('batches', b);
    }
    await StoreDB.bulkPut('tasks', list);
    await refreshAfterTaskChange(b.id);
    showToast('Added ' + list.length + ' reminder' + (list.length === 1 ? '' : 's') + '.');
  },
  'toggle-task-alerts': async (el, ev, action) => {
    const turningOn = !alertsEnabled();
    if (
      turningOn &&
      !(Persist && typeof Persist.notify === 'function') &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      try {
        await Notification.requestPermission();
      } catch (e) {
        /* ignore */
      }
    }
    safeStorage.set(ALERTS_KEY, turningOn ? 'on' : 'off');
    renderView();
    if (turningOn) {
      const sys =
        (Persist && typeof Persist.notify === 'function') ||
        ('Notification' in window && Notification.permission === 'granted');
      showToast(
        sys
          ? "Alerts on. You'll get a notification when tasks are due."
          : 'Alerts on inside the app. System notifications are blocked here.',
        'info',
      );
      if (sys) systemNotify('WunderLab alerts are on', "You'll be notified when lab tasks are due.");
    } else {
      showToast('Alerts off.', 'info');
    }
  },
  'delete-timeline-event': async (el, ev, action) => {
    const b = getBatch(el.getAttribute('data-batch'));
    if (!b) return;
    ensureTimeline(b);
    b.timeline = (b.timeline || []).filter((e) => e.id !== el.getAttribute('data-id'));
    await StoreDB.put('batches', b);
    await refreshAfterTaskChange(b.id);
    showToast('Event removed.', 'info');
  },
});
onActions('change', {
  'filter-task-strain': async (el) => {
    view.taskFilter.strainId = el.value;
    renderView();
  },
});
onForms({
  task: async (form, ev, formType) => {
    ev.preventDefault();
    const id = form.getAttribute('data-id');
    const ex = id ? state.tasks.find((t) => t.id === id) : null;
    const fields = {
      title: byId('tsk-title').value.trim(),
      due: byId('tsk-due').value || todayISO(),
      every: Math.max(0, parseInt(byId('tsk-every').value, 10) || 0),
      batch_id: byId('tsk-batch').value || null,
      notes: byId('tsk-notes').value.trim(),
    };
    if (!fields.title) return;
    const t = ex ? Object.assign(ex, fields) : makeTask(fields);
    await StoreDB.put('tasks', t);
    closeModal();
    await loadState();
    renderView();
    showToast(ex ? 'Task saved.' : 'Task added for ' + formatDate(t.due) + '.');
  },
  'timeline-event': async (form, ev, formType) => {
    ev.preventDefault();
    const b = getBatch(form.getAttribute('data-id'));
    if (!b) return;
    const type = byId('tle-type').value;
    const at = minISO(byId('tle-date').value || todayISO(), todayISO());
    const label = byId('tle-label').value.trim();
    if (type === 'custom' && !label) {
      stopAt(byId('tle-label'), 'Describe the event in a few words.');
      return;
    }
    await applyBatchEvent(b, type, at, { label: label });
    await refreshAfterTaskChange(b.id);
    showToast(
      milestoneLabel({ type: type, label: label }, b) +
        ' logged for ' +
        b.batch_code +
        '.' +
        (type === 'contaminated' ? atRiskNote(b) : ''),
    );
  },
});

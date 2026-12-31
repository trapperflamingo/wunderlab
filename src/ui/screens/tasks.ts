import { modalHead } from '../components/form-parts';
import { alertsEnabled } from '../notify';
import { stageLabel } from '../../lab/stages';
import { firstPage, moreButton } from '../pager';
import { byId } from '../dom';

import { formatDate, todayISO } from '../../core/format';
import { flag, html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { openTasks, tasksForBatch } from '../../lab/tasks';
import { REPEAT_OPTIONS, addDaysISO, dayDiff, isBatchOpen, repeatLabel } from '../../lab/timeline';
import { getBatch } from '../../data/lookups';
import { openModal } from '../feedback';
import { svg } from '../icons';
import { state } from '../../data/state';
import { view } from '../view';
import { Batch } from '../../core/types';
import { Task } from '../../core/types';

function relDue(due: string) {
  const d = dayDiff(todayISO(), due);
  if (d === 0) return { text: 'Today', cls: 'pill-amber' };
  if (d === 1) return { text: 'Tomorrow', cls: 'pill-slate' };
  if (d < 0) return { text: Math.abs(d) + 'd overdue', cls: 'pill-rose' };
  return { text: 'In ' + d + ' days', cls: 'pill-slate' };
}
function taskRowHtml(t: Task, opts?: { hideBatch?: boolean }): SafeHtml {
  opts = opts || {};
  const b = t.batch_id ? getBatch(t.batch_id) : null;
  const r = relDue(t.due);
  const done = !!t.done_at;
  return html`<div class="task-row${done ? ' done' : ''}" data-key="${t.id}">
    <button
      class="task-check${done ? ' checked' : ''}"
      data-action="${done ? 'reopen-task' : 'complete-task'}"
      data-id="${t.id}"
      aria-label="${done ? 'Mark not done' : 'Mark done'}"
    >
      ${done && svg('check', 'sm')}
    </button>
    <div class="task-main">
      <div class="task-title">${t.title}</div>
      <div class="task-meta">
        ${
          done
            ? html`<span class="pill pill-slate"
                >${t.auto_closed ? 'Closed automatically' : 'Done ' + formatDate(String(t.done_at || '').slice(0, 10))}</span
              >`
            : html`<span class="pill ${r.cls} mono">${r.text}</span
                ><span class="mono u-dim">${formatDate(t.due)}</span>`
        }${b && !opts.hideBatch && html`<button class="pill pill-emerald mono" data-action="open-batch-detail" data-id="${b.id}">${b.batch_code}</button>`}${Number(t.every) > 0 && html`<span class="pill pill-teal">${svg('repeat', 'sm')} ${repeatLabel(Number(t.every))}</span>`}${t.notes && html`<span class="u-muted">${t.notes}</span>`}
      </div>
    </div>
    ${!done && html`<div class="task-actions"><button class="btn btn-ghost btn-xs" data-action="snooze-task" data-id="${t.id}" title="Move to tomorrow">+1 day</button><button class="icon-btn" data-action="open-task-modal" data-id="${t.id}" title="Edit">${svg('edit', 'sm')}</button><button class="icon-btn danger" data-action="delete-task" data-id="${t.id}" title="Delete">${svg('trash', 'sm')}</button></div>`}
  </div>`;
}
function taskGroupHtml(title: string, list: Task[], tone: string | null, emptyText: string): SafeHtml {
  return html`<div class="card">
    <div class="card-head">
      <h3 class="card-title" style="color:${tone || 'var(--text-strong)'}">${title}</h3>
      <span class="u-label u-muted">${list.length}</span>
    </div>
    ${
      list.length
        ? html`<div class="task-list">${firstPage('tasks-' + title, list, 30).map((t) => taskRowHtml(t))}</div>
            ${moreButton('tasks-' + title, list.length, 30)}`
        : html`<div class="empty-state u-pad-18">${emptyText}</div>`
    }
  </div>`;
}
export function renderTasks(el: HTMLInputElement) {
  const today = todayISO();
  const tf = view.taskFilter;
  const match = (t: Task) => {
    if (tf.strainId === 'all') return true;
    const b = t.batch_id ? getBatch(t.batch_id) : null;
    return b && b.strain_id === tf.strainId;
  };
  const open = openTasks()
    .filter(match)
    .sort((a, c) => a.due.localeCompare(c.due) || a.title.localeCompare(c.title));
  const overdue = open.filter((t) => t.due < today);
  const dueToday = open.filter((t) => t.due === today);
  const week = addDaysISO(today, 7);
  const upcoming = open.filter((t) => t.due > today && t.due <= week);
  const later = open.filter((t) => t.due > week);
  const doneList = state.tasks
    .filter((t) => t.done_at && match(t))
    .sort((a, c) => String(c.done_at).localeCompare(String(a.done_at)))
    .slice(0, 15);
  const alerts = alertsEnabled();

  const kpi = (label: string, color: string, icon: string, val: number, valCls: string, sub: string) =>
    html`<div class="kpi-card">
      <div class="kpi-top"><span>${label}</span><span style="color:${color}">${svg(icon)}</span></div>
      <div class="kpi-val ${valCls}">${val}</div>
      <div class="kpi-sub">${sub}</div>
    </div>`;
  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Tasks &amp; reminders</h2>
          <p class="page-sub">What needs doing in the lab, generated from each batch's stage and your own to-dos.</p>
        </div>
        <div class="row">
          <button class="btn btn-sm ${alerts ? 'btn-emerald-soft' : 'btn-secondary'}" data-action="toggle-task-alerts">
            ${svg('bell', 'sm')} Alerts ${alerts ? 'on' : 'off'}</button
          ><button class="btn btn-primary btn-sm" data-action="open-task-modal">${svg('plus', 'sm')} New task</button>
        </div>
      </div>
      <div class="grid-3">
        ${kpi('Overdue', 'var(--red-hi)', 'alert', overdue.length, overdue.length ? 'rose' : '', 'Past their due date')}
        ${kpi('Due today', 'var(--amber-hi)', 'clock', dueToday.length, '', formatDate(today))}
        ${kpi('Next 7 Days', 'var(--cyan-hi)', 'calendar', upcoming.length, 'emerald', 'Coming up this week')}
      </div>
      <div class="row-between">
        <select class="select select-sm u-w-auto" data-action="filter-task-strain" aria-label="Strain">
          <option value="all">All strains</option>
          ${state.strains.map((s) => html`<option value="${s.id}" ${flag(tf.strainId === s.id, 'selected')}>${s.strain_code}</option>`)}
        </select>
        <span class="u-label u-muted"
          >Stage reminders are added when you create a batch and update as you log milestones.</span
        >
      </div>
      ${overdue.length > 0 && taskGroupHtml('Overdue', overdue, 'var(--red-hi)', '')}
      ${taskGroupHtml('Today', dueToday, 'var(--amber-hi)', 'Nothing due today.')}
      ${taskGroupHtml('Next 7 days', upcoming, null, 'Nothing scheduled this week.')}
      ${later.length > 0 && taskGroupHtml('Later', later, null, '')}
      <div class="card">
        <div class="card-head">
          <h3 class="card-title">Recently completed</h3>
          <button class="btn btn-ghost btn-xs" data-action="toggle-done-tasks">
            ${view.showDoneTasks ? 'Hide' : 'Show'} (${doneList.length})
          </button>
        </div>
        ${
          view.showDoneTasks &&
          (doneList.length
            ? html`<div class="task-list">${doneList.map((t) => taskRowHtml(t))}</div>`
            : html`<div class="empty-state u-pad-18">No completed tasks yet.</div>`)
        }
      </div>
    </div>`,
  );
}
export function todayTasksCardHtml(): SafeHtml {
  const today = todayISO();
  const list = openTasks()
    .filter((t) => t.due <= today)
    .sort((a, c) => a.due.localeCompare(c.due));
  const shown = list.slice(0, 5);
  return html`<div class="card">
    <div class="card-head">
      <h3 class="card-title">Today in the lab</h3>
      <button class="btn btn-ghost btn-xs" data-action="nav" data-view="tasks">View all tasks →</button>
    </div>
    ${
      shown.length
        ? html`<div class="task-list">${shown.map((t) => taskRowHtml(t))}</div>
            ${list.length > shown.length && html`<div class="task-group-note">+${list.length - shown.length} more due</div>`}`
        : html`<div class="empty-state u-pad-18">You're all caught up for today.</div>`
    }
  </div>`;
}
export function remindersCardHtml(b: Batch): SafeHtml {
  const list = tasksForBatch(b.id);
  return html`<div>
    <div class="row-between u-mb-8">
      <strong class="u-body">Reminders (${list.length})</strong>
      <div class="row">
        ${list.length === 0 && isBatchOpen(b) && html`<button class="btn btn-secondary btn-xs" data-action="add-stage-tasks" data-id="${b.id}">Add stage reminders</button>`}<button
          class="btn btn-emerald-soft btn-xs"
          data-action="open-task-modal"
          data-batch="${b.id}"
        >
          + Add reminder
        </button>
      </div>
    </div>
    ${
      list.length
        ? html`<div class="card task-list u-inset">${list.map((t) => taskRowHtml(t, { hideBatch: true }))}</div>`
        : html`<div class="u-label u-dim">No open reminders.</div>`
    }
  </div>`;
}
export function openTaskModal(taskId: string, defaults?: { batchId?: string | null; due?: string | null }) {
  const ex = taskId ? state.tasks.find((t) => t.id === taskId) : null;
  defaults = defaults || {};
  const batchId = ex ? ex.batch_id : defaults.batchId || '';
  const every = ex ? Number(ex.every) || 0 : 0;
  const batches = state.batches
    .slice()
    .sort((a, c) => Number(isBatchOpen(c)) - Number(isBatchOpen(a)) || a.batch_code.localeCompare(c.batch_code));
  openModal(
    html`${modalHead(ex ? 'Edit task' : 'New task')}
      <form class="modal-body" data-form="task" data-id="${ex ? ex.id : ''}">
        <div>
          <label class="field-label" for="tsk-title">Task</label
          ><input
            id="tsk-title"
            class="input"
            required
            maxlength="120"
            value="${ex ? ex.title : ''}"
            placeholder="e.g. Check humidity in the fruiting tent"
          />
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="tsk-due">Due date</label
            ><input
              id="tsk-due"
              type="date"
              class="input mono"
              required
              value="${ex ? ex.due : defaults.due || todayISO()}"
            />
          </div>
          <div>
            <label class="field-label" for="tsk-every">Repeat</label
            ><select id="tsk-every" class="select">
              ${REPEAT_OPTIONS.map((r) => html`<option value="${r[0]}" ${flag(r[0] === every, 'selected')}>${r[1]}</option>`)}${!REPEAT_OPTIONS.some((r) => r[0] === every) && html`<option value="${every}" selected>${repeatLabel(every)}</option>`}
            </select>
          </div>
        </div>
        <div>
          <label class="field-label" for="tsk-batch">Batch (optional)</label
          ><select id="tsk-batch" class="select">
            <option value="">No batch</option>
            ${batches.map((x) => html`<option value="${x.id}" ${flag(x.id === batchId, 'selected')}>${x.batch_code} · ${stageLabel(x.stage)} · ${x.status}</option>`)}
          </select>
        </div>
        <div>
          <label class="field-label" for="tsk-notes">Notes (optional)</label
          ><input id="tsk-notes" class="input" maxlength="160" value="${ex ? ex.notes || '' : ''}" />
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">${ex ? 'Save task' : 'Add task'}</button>
        </div>
      </form>`,
  );
  setTimeout(() => {
    const i = byId('tsk-title');
    if (i) i.focus();
  }, 30);
}

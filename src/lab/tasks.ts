import type { Batch, Task } from '../core/types';

/** Extra details of a logged event. */
export interface EventOptions {
  label?: string | null;
  flush?: number;
}
import { todayISO } from '../core/format';
import { uid } from '../core/ids';
import { NEXT_STEP, addDaysISO, batchStart, ensureTimeline, maxISO, strainEstDays, strainFruitDays } from './timeline';
import { getBatch } from '../data/lookups';
import { isFruiting, isStagesCustomized, nextStage, stageLabel } from './stages';
import { StoreDB } from '../data/store';
import { byMe } from '../data/lab-access';
import { state } from '../data/state';
import { CLOSE_ON_COLONIZED, reminderSettings, rulesForStage, timingDays } from './reminder-rules';

/* ---------- Tasks ---------- */
export function openTasks() {
  return state.tasks.filter((t) => !t.done_at);
}
export function tasksForBatch(batchId: string) {
  return openTasks()
    .filter((t) => t.batch_id === batchId)
    .sort((a, c) => a.due.localeCompare(c.due));
}
export function dueNowTasks() {
  const t = todayISO();
  return openTasks().filter((x) => x.due <= t);
}
export function makeTask(fields: Partial<Task>): Task {
  return Object.assign(
    {
      id: uid('tsk'),
      title: '',
      due: todayISO(),
      batch_id: null,
      every: 0,
      until: null,
      notes: '',
      kind: 'manual',
      source: 'manual',
      done_at: null,
      created_at: new Date().toISOString(),
    },
    fields,
  );
}
/** The reminders a batch gets on entering its stage, from the lab's rules. */
export function stageTemplates(b: Batch): { kind: string; title: string; d: number; every?: number; until?: number }[] {
  const est = strainEstDays(b),
    fr = strainFruitDays(b);
  return rulesForStage(b.stage)
    .filter((r) => !r.off)
    .map((r) => ({
      kind: r.kind,
      title: r.title.split('{code}').join(b.batch_code),
      d: timingDays(r.at, est, fr),
      ...(r.every ? { every: r.every } : {}),
      ...(r.every && r.until ? { until: timingDays(r.until, est, fr) } : {}),
    }));
}
export function buildStageTasks(b: Batch): Task[] {
  const start = batchStart(b),
    today = todayISO();
  const out: Task[] = [];
  stageTemplates(b).forEach((tpl: { kind: string; title: string; d: number; every?: number; until?: number }) => {
    let due = addDaysISO(start, tpl.d);
    if (due < today) {
      if (tpl.kind === 'check-col' || tpl.every) due = today;
      else return;
    }
    out.push(
      makeTask({
        title: tpl.title,
        due: due,
        batch_id: b.id,
        every: tpl.every || 0,
        until: tpl.until ? addDaysISO(start, tpl.until) : null,
        kind: tpl.kind,
        source: 'auto',
      }),
    );
  });
  return out;
}
export async function closeBatchTasks(batchId: string, kinds?: string[]): Promise<number> {
  const list = openTasks().filter((t) => t.batch_id === batchId && (!kinds || kinds.indexOf(t.kind || '') >= 0));
  const now = new Date().toISOString();
  list.forEach((t) => {
    t.done_at = now;
    t.auto_closed = true;
  });
  if (list.length) await StoreDB.bulkPut('tasks', list);
  return list.length;
}
/**
 * The reminder to move a colonized batch on. With the built-in stages it
 * names the usual choices; once the lab has its own stages it names the next
 * one in the lab's order. Fruiting stages have none.
 */
function nextStepTitle(b: Batch): string | null {
  if (isFruiting(b.stage)) return null;
  if (!isStagesCustomized()) return NEXT_STEP[b.stage] ? NEXT_STEP[b.stage].replace('{c}', b.batch_code) : null;
  const next = nextStage(b.stage);
  return next && next !== b.stage ? 'Move ' + b.batch_code + ' on to ' + stageLabel(next) : null;
}
export async function onBatchMilestone(b: Batch, type: string, at: string, opts?: EventOptions): Promise<void> {
  if (b.auto_tasks === false) return;
  const today = todayISO();
  const c = b.batch_code;
  const add: Task[] = [];
  if (type === 'colonized') {
    await closeBatchTasks(b.id, CLOSE_ON_COLONIZED);
    const next = nextStepTitle(b);
    if (next)
      add.push(
        makeTask({
          title: next,
          due: maxISO(addDaysISO(at, 1), today),
          batch_id: b.id,
          kind: 'next-step',
          source: 'auto',
        }),
      );
  } else if (type === 'pinning') {
    await closeBatchTasks(b.id, ['look-pins']);
    add.push(
      makeTask({
        title: 'Check ' + c + ' for harvest',
        due: maxISO(addDaysISO(at, reminderSettings().harvest_check_days), today),
        batch_id: b.id,
        kind: 'check-harvest',
        source: 'auto',
      }),
    );
  } else if (type === 'harvested') {
    await closeBatchTasks(b.id, ['look-pins', 'check-harvest']);
    const next = (Number(opts?.flush) || 1) + 1;
    add.push(
      makeTask({
        title: 'Look for flush #' + next + ' pins on ' + c,
        due: maxISO(addDaysISO(at, reminderSettings().next_flush_days), today),
        batch_id: b.id,
        kind: 'look-pins',
        source: 'auto',
      }),
    );
  } else if (type === 'contaminated') {
    await closeBatchTasks(b.id);
    add.push(
      makeTask({
        title: 'Dispose of ' + c + ' safely (contaminated)',
        due: today,
        batch_id: b.id,
        kind: 'dispose',
        source: 'auto',
      }),
    );
  } else if (type === 'finished') {
    await closeBatchTasks(b.id);
  }
  if (add.length) await StoreDB.bulkPut('tasks', add);
}
export async function completeTask(t: Task): Promise<Task | null> {
  t.done_at = new Date().toISOString();
  const puts = [t];
  let next = null;
  if (Number(t.every) > 0) {
    const nd = addDaysISO(maxISO(t.due, todayISO()), Number(t.every));
    if (!t.until || nd <= t.until) {
      next = makeTask({
        title: t.title,
        due: nd,
        batch_id: t.batch_id,
        every: t.every,
        until: t.until,
        notes: t.notes,
        kind: t.kind,
        source: t.source,
      });
      puts.push(next);
    }
  }
  await StoreDB.bulkPut('tasks', puts);
  const b = t.batch_id ? getBatch(t.batch_id) : null;
  if (b && !(Number(t.every) > 0)) {
    ensureTimeline(b).push(
      Object.assign(
        {
          id: uid('ev'),
          type: 'task',
          at: todayISO(),
          label: t.title,
          task_id: t.id,
        },
        byMe(),
      ),
    );
    await StoreDB.put('batches', b);
  }
  return next;
}

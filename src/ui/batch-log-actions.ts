// What the Batch log's buttons and photo boxes do.
import { fruitingStageAfter } from '../lab/stages';
import { noteBatchUsed } from '../lab/recent';
import { byId } from './dom';
import { formatDate, todayISO } from '../core/format';
import { uid } from '../core/ids';
import { buildStageTasks, closeBatchTasks } from '../lab/tasks';
import { applyBatchEvent } from '../lab/batch-events';
import { loadState } from '../data/load';
import { getBatch } from '../data/lookups';
import { StoreDB } from '../data/store';
import { closeModal, showProblem, showToast } from './feedback';
import { compressImageFile } from './images';
import { renderView } from './render';
import { atRiskNote } from './risk-ui';
import { view } from './view';

export async function saveLogPhoto(batchId: string | null | undefined, file: Blob) {
  const b = getBatch(batchId);
  if (!b || !file) return;
  try {
    const comp = await compressImageFile(file);
    await StoreDB.put('photos', {
      id: uid('pho'),
      data_url: comp.data_url,
      thumbnail_url: comp.thumbnail_url,
      caption: b.batch_code + ' · ' + formatDate(todayISO()),
      category: b.status === 'contaminated' ? 'contamination' : 'lab',
      strain_id: b.strain_id,
      batch_id: b.id,
      harvest_id: null,
      note_id: null,
      taken_at: todayISO(),
      created_at: new Date().toISOString(),
    });
    await loadState();
    renderView();
    showToast('Photo added to ' + b.batch_code + '.');
  } catch (err) {
    showProblem('file', 'Adding a photo failed', err, 'Could not process that photo.');
  }
}
let logBusy = false;
export async function handleLogAction(action: string, el: HTMLElement) {
  if (action === 'log-open') {
    view.currentView = 'log';
    view.logBatchId = el.getAttribute('data-id') || null;
    view.logSearch = '';
    closeModal();
    renderView();
    window.scrollTo(0, 0);
    return;
  }
  if (action === 'log-pick' || action === 'log-back') {
    view.logBatchId = action === 'log-pick' ? el.getAttribute('data-id') : null;
    renderView();
    window.scrollTo(0, 0);
    return;
  }
  const b = getBatch(el.getAttribute('data-id'));
  if (!b || logBusy) return;
  noteBatchUsed(b.id);
  logBusy = true;
  try {
    const today = todayISO();
    let msg = '';
    if (action === 'log-col') {
      const pct = Number(el.getAttribute('data-val'));
      if (pct === 100) {
        if (b.status !== 'active') return;
        b.colonization_pct = 100;
        await applyBatchEvent(b, 'colonized', today, {});
      } else {
        if (b.status === 'active' && Number(b.colonization_pct) === pct) return;
        b.colonization_pct = pct;
        if (b.status === 'colonized') b.status = 'active';
        await applyBatchEvent(b, 'custom', today, {
          label: 'Colonization ' + pct + '%',
        });
      }
      msg = b.batch_code + ': ' + pct + '% colonized.';
    } else if (action === 'log-fruit') {
      b.stage = fruitingStageAfter(b.stage);
      if (b.status !== 'harvested') b.status = 'colonized';
      await applyBatchEvent(b, 'custom', today, { label: 'Moved to fruiting' });
      if (b.auto_tasks !== false) {
        await closeBatchTasks(b.id, ['check-col', 'check-contam', 'break-shake', 'swirl', 'next-step']);
        const list = buildStageTasks(Object.assign({}, b, { created_at: today }));
        if (list.length) await StoreDB.bulkPut('tasks', list);
      }
      msg = b.batch_code + ' moved to fruiting.';
    } else if (action === 'log-pins') {
      await applyBatchEvent(b, 'pinning', today, {});
      msg = b.batch_code + ': pins logged.';
    } else if (action === 'log-contam') {
      const type = el.getAttribute('data-val');
      await applyBatchEvent(b, 'contaminated', today, { label: type });
      msg = b.batch_code + ' marked contaminated.' + atRiskNote(b);
    } else if (action === 'log-note-save') {
      const text = byId('log-note').value.trim();
      if (!text) return;
      byId('log-note').value = '';
      const now = new Date().toISOString();
      await StoreDB.put('notes', {
        id: uid('not'),
        title: b.batch_code + ' · ' + formatDate(today),
        content: text,
        tags: [],
        pinned: false,
        strain_id: b.strain_id,
        batch_id: b.id,
        harvest_id: null,
        inventory_item_id: null,
        created_at: now,
        updated_at: now,
      });
      msg = 'Note saved.';
    }
    await loadState();
    renderView();
    showToast(msg);
  } finally {
    logBusy = false;
  }
}

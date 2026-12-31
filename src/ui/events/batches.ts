// Clicks for strains, batches and harvests.
import { batchDeleteImpact } from '../../lab/delete-impact';
import { onActions } from '../actions';
import { byId } from '../dom';
import { todayISO } from '../../core/format';
import { applyBatchEvent } from '../../lab/batch-events';
import { loadState } from '../../data/load';
import { getBatch } from '../../data/lookups';
import { StoreDB } from '../../data/store';
import { closeModal, showConfirm, showToast } from '../feedback';
import { renderView } from '../render';
import { openBatchCreateModal } from '../screens/batch-create';
import { openBatchDetailModal } from '../screens/batch-detail';
import { openHarvestModal } from '../screens/harvest-modal';
import { openStrainModal } from '../screens/strain-modal';
import { state } from '../../data/state';
import { view } from '../view';

onActions('click', {
  'open-harvest-modal': async (el, ev, action) => {
    openHarvestModal(el.getAttribute('data-batch') || '');
  },
  'edit-harvest': async (el) => {
    openHarvestModal('', el.getAttribute('data-id') || '');
  },
  'delete-harvest': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    showConfirm({
      title: 'Delete harvest',
      message: 'Remove this harvest flush record?',
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        await StoreDB.delete('harvests', id);
        await loadState();
        renderView();
        showToast('Harvest deleted.');
      },
    });
  },
  'set-flush': async (el, ev, action) => {
    const inp = byId('har-flush');
    if (inp) {
      inp.value = el.getAttribute('data-val') || '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  },
  'toggle-ready-filter': async (el, ev, action) => {
    view.genealogyFilter.readyOnly = !view.genealogyFilter.readyOnly;
    renderView();
  },
  'set-gen-tab': async (el, ev, action) => {
    view.genealogySubTab = el.getAttribute('data-tab') || 'tree';
    renderView();
  },
  'open-strain-modal': async (el, ev, action) => {
    openStrainModal(el.getAttribute('data-id') || '');
  },
  'delete-strain': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const used = (
      [
        ['batches', 'batch', 'batches'],
        ['cultures', 'culture', 'cultures'],
        ['photos', 'photo', 'photos'],
        ['notes', 'note', 'notes'],
      ] as ['batches' | 'cultures' | 'photos' | 'notes', string, string][]
    )
      .map((u) => {
        const n = (state[u[0]] as { strain_id?: string | null }[]).filter((r) => r.strain_id === id).length;
        return n ? n + ' ' + (n === 1 ? u[1] : u[2]) : '';
      })
      .filter(Boolean);
    if (used.length) {
      showConfirm({
        title: 'Strain is in use',
        message: 'This strain is linked to ' + used.join(', ') + '. Delete or reassign those first.',
        confirmText: 'OK',
        onConfirm: () => {},
      });
      return;
    }
    showConfirm({
      title: 'Delete strain',
      message: 'Remove this strain from the catalog?',
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        await StoreDB.delete('strains', id);
        await loadState();
        renderView();
        showToast('Strain deleted.');
      },
    });
  },
  'open-batch-create': async (el, ev, action) => {
    openBatchCreateModal(el.getAttribute('data-parent') || '');
  },
  'set-bulk-qty': async (el, ev, action) => {
    const qInput = byId('bat-qty');
    if (qInput) {
      qInput.value = el.getAttribute('data-qty') || '';
      qInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  },
  'open-batch-detail': async (el, ev, action) => {
    openBatchDetailModal(el.getAttribute('data-id'));
  },
  // A new batch like this one: another transfer from the same parent, or a new start.
  'repeat-batch': async (el) => {
    const b = getBatch(el.getAttribute('data-id'));
    if (!b) return;
    const parent = b.parent_batch_id ? getBatch(b.parent_batch_id) : null;
    openBatchCreateModal(parent ? parent.id : '', { repeatOf: b.id });
  },
  // Checked and found clean: clears contamination warnings from relatives up to now.
  'risk-clear': async (el) => {
    const b = getBatch(el.getAttribute('data-id'));
    if (!b) return;
    await StoreDB.put('batches', { ...b, risk_checked_at: new Date().toISOString() });
    await loadState();
    renderView();
    openBatchDetailModal(b.id);
    showToast(b.batch_code + ' checked clean.');
  },
  'mark-colonized': async (el, ev, action) => {
    const b = getBatch(el.getAttribute('data-id'));
    if (b) {
      await applyBatchEvent(b, 'colonized', todayISO(), {});
      await loadState();
      renderView();
      openBatchDetailModal(b.id);
      showToast(b.batch_code + ' marked as colonized.');
    }
  },
  'delete-batch': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const b = getBatch(id);
    const impact = batchDeleteImpact(id);
    showConfirm({
      title: 'Delete batch ' + (b ? b.batch_code : ''),
      message: impact.length
        ? 'This batch has records linked to it:'
        : 'Delete this batch? You can restore it from Recently deleted.',
      details: impact.length ? [...impact, 'You can restore the batch from Recently deleted.'] : undefined,
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        const kids = state.batches.filter((c) => c.parent_batch_id === id);
        for (let i = 0; i < kids.length; i++) {
          kids[i].parent_batch_id = null;
          await StoreDB.put('batches', kids[i]);
        }
        await StoreDB.delete('batches', id);
        const orphanTasks = state.tasks.filter((t) => t.batch_id === id);
        for (let i = 0; i < orphanTasks.length; i++) await StoreDB.delete('tasks', orphanTasks[i].id);
        closeModal();
        await loadState();
        renderView();
        showToast('Batch deleted.');
      },
    });
  },
  'select-inspector-batch': async (el, ev, action) => {
    view.selectedBatchId = el.getAttribute('data-id');
    renderView();
  },
});

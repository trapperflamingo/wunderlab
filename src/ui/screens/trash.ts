import { modalHead } from '../components/form-parts';
import { editTime } from '../../core/edit-time';
import { formatDate } from '../../core/format';
import { html } from '../html';
import { loadState } from '../../data/load';
import { StoreDB } from '../../data/store';
import { openModal, showToast } from '../feedback';
import { fillNames, who } from '../labs';
import { renderView } from '../render';

/* ---------- Recently deleted ---------- */
const TRASH_LABELS: Record<string, string> = {
  strains: 'Strain',
  inventory_items: 'Stock item',
  batches: 'Batch',
  harvests: 'Harvest',
  notes: 'Note',
  photos: 'Photo',
  tasks: 'Reminder',
  cultures: 'Culture',
  recipes: 'Recipe',
};
export function recordName(rec: object): string {
  const r = rec as Record<string, unknown>;
  return String(
    r.batch_code ||
      r.code ||
      r.name ||
      r.title ||
      r.species ||
      r.caption ||
      (r.flush_number ? 'Flush #' + r.flush_number : r.id),
  );
}
export function openTrashModal() {
  const list = StoreDB.mem.trash
    // A newer copy can have come back by a merge: there is nothing to restore then.
    .filter((t) => !t.undone && !t.pruned && !StoreDB.list(t.store).some((r) => r.id === t.record?.id))
    .sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)));
  openModal(
    html`${modalHead('Recently deleted')}
      <div class="modal-body">
        ${
          list.length
            ? list.slice(0, 100).map(
                (t) =>
                  html`<div class="row-between card card-pad u-pad-10-12 u-nowrap u-gap-10">
                    <div class="u-min-0">
                      <strong>${recordName(t.record || {})}</strong>
                      <div class="u-label u-muted">
                        ${TRASH_LABELS[t.store] || t.store} · deleted ${formatDate(t.deleted_at)}${who(t.deleted_by)}
                      </div>
                    </div>
                    <button class="btn btn-secondary btn-sm" data-action="trash-restore" data-id="${t.id}">
                      Restore
                    </button>
                  </div>`,
              )
            : html`<div class="empty-state">Nothing has been deleted.</div>`
        }
      </div>`,
  );
  fillNames();
}
export async function restoreFromTrash(id: string) {
  const t = StoreDB.mem.trash.find((x) => x.id === id);
  if (!t || !TRASH_LABELS[t.store] || !t.record || StoreDB.list(t.store).some((r) => r.id === t.record.id)) return;
  StoreDB.raw++;
  try {
    // As edited after it was deleted, or the next merge would delete it again.
    const last = [t.deleted_at, t.record.updated_at || ''].sort().pop();
    await StoreDB.put(t.store, { ...t.record, updated_at: editTime(last) });
  } finally {
    StoreDB.raw--;
  }
  await StoreDB.delete('trash', id);
  await loadState();
  renderView();
  openTrashModal();
  showToast('Restored ' + recordName(t.record) + '.');
}

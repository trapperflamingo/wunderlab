// The batch table's tick boxes and the bar for changing the ticked batches.
// Each change is one undo step.
import { loadState } from '../../data/load';
import { batchDeleteImpact } from '../../lab/delete-impact';
import { bulkColonized, bulkContaminated, bulkDelete, bulkStage, pickBatches } from '../../lab/batch-bulk';
import { relativesAtRisk } from '../../lab/contam-risk';
import { itemLabel } from '../../lab/lists';
import { stageKeys, stageLabel } from '../../lab/stages';
import { onActions } from '../actions';
import { showConfirm, showToast } from '../feedback';
import { renderView } from '../render';
import { UNKNOWN_CONTAM, tableBatches } from '../screens/genealogy';
import { view } from '../view';

const plural = (n: number) => n + (n === 1 ? ' batch' : ' batches');

function tick(ids: string[], on: boolean): void {
  const set = new Set(view.selectedBatchIds);
  for (const id of ids) {
    if (on) set.add(id);
    else set.delete(id);
  }
  view.selectedBatchIds = [...set];
  renderView();
}

async function done(msg: string, keepTicks = true): Promise<void> {
  await loadState();
  if (!keepTicks) view.selectedBatchIds = [];
  renderView();
  showToast(msg);
}

/** Words for batches the change skipped, e.g. "2 weren't active". */
const skipped = (total: number, changed: number, why: string) =>
  total > changed ? ' ' + (total - changed) + ' ' + why + '.' : '';

onActions('change', {
  'bulk-pick': async (el) => tick([el.getAttribute('data-id') || ''], (el as HTMLInputElement).checked),
  'bulk-all': async (el) =>
    tick(
      tableBatches().map((b) => b.id),
      (el as HTMLInputElement).checked,
    ),
  'bulk-stage': async (el) => {
    const stage = el.value;
    if (!stageKeys().includes(stage)) return;
    const ids = [...view.selectedBatchIds];
    const total = pickBatches(ids).length;
    const n = await bulkStage(ids, stage);
    await done(
      plural(n) + ' moved to ' + stageLabel(stage) + '.' + skipped(total, n, 'were already there or contaminated'),
    );
  },
  'bulk-contam': async (el) => {
    const val = el.value;
    if (!val) return;
    const ids = [...view.selectedBatchIds];
    const picked = pickBatches(ids).filter((b) => b.status !== 'contaminated');
    const type = val === UNKNOWN_CONTAM ? null : val;
    el.value = '';
    if (!picked.length) {
      showToast('The ticked batches are already marked contaminated.', 'info');
      return;
    }
    showConfirm({
      title: 'Mark ' + plural(picked.length) + ' contaminated',
      message:
        'Mark ' +
        picked.map((b) => b.batch_code).join(', ') +
        ' contaminated' +
        (type ? ' (' + itemLabel('contamination_types', type) + ')' : '') +
        '? You can undo this.',
      confirmText: 'Mark contaminated',
      danger: true,
      onConfirm: async () => {
        const n = await bulkContaminated(ids, type);
        await loadState();
        // Relatives of the newly contaminated batches, not counting the ticked ones.
        const tickedIds = new Set(ids);
        const atRisk = new Set<string>();
        for (const b of pickBatches(ids))
          for (const l of relativesAtRisk(b)) if (!tickedIds.has(l.batch.id)) atRisk.add(l.batch.id);
        await done(
          plural(n) +
            ' marked contaminated.' +
            (atRisk.size ? ' ' + plural(atRisk.size) + ' related to them may be at risk; Today lists them.' : ''),
        );
      },
    });
  },
});

onActions('click', {
  'bulk-clear': async () => {
    view.selectedBatchIds = [];
    renderView();
  },
  'bulk-colonized': async () => {
    const ids = [...view.selectedBatchIds];
    const total = pickBatches(ids).length;
    const n = await bulkColonized(ids);
    await done(plural(n) + ' marked colonized.' + skipped(total, n, "weren't active"));
  },
  'bulk-delete': async () => {
    const picked = pickBatches(view.selectedBatchIds);
    if (!picked.length) return;
    const linked = picked.filter((b) => batchDeleteImpact(b.id).length).length;
    showConfirm({
      title: 'Delete ' + plural(picked.length),
      message: 'Delete ' + picked.map((b) => b.batch_code).join(', ') + '?',
      details: [
        ...(linked ? [plural(linked) + ' of these have harvests, photos or other records linked to them.'] : []),
        'Their reminders are deleted with them. You can restore the batches from Recently deleted.',
      ],
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        const n = await bulkDelete(picked.map((b) => b.id));
        await done(plural(n) + ' deleted.', false);
      },
    });
  },
});

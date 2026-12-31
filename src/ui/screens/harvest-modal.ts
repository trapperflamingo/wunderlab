import { modalHead } from '../components/form-parts';
import { isBulk, isFruiting, stageLabel } from '../../lab/stages';
import { customInputsHtml } from '../custom-fields-ui';
import { lastBatchId } from '../../lab/recent';
import { byId } from '../dom';
import { todayISO } from '../../core/format';
import { flag, html, type SafeHtml } from '../html';
import { formatWeight } from '../../lab/units';
import { getBatch, getBatchHarvests, getStrain } from '../../data/lookups';
import type { Batch, Harvest } from '../../core/types';
import { unitBoxHtml } from '../unit-box';
import { openModal, showToast } from '../feedback';
import { svg } from '../icons';
import { state } from '../../data/state';

function batchOption(b: Batch, selected: boolean): SafeHtml {
  const st = getStrain(b.strain_id);
  return html`<option value="${b.id}" ${flag(selected, 'selected')}>
    ${b.batch_code} (${st ? st.strain_code : '?'} · ${stageLabel(b.stage)} · ${formatWeight(b.dry_weight_g || 0)} dry)
  </option>`;
}

/** Which batch: fixed while editing; otherwise a list with fruiting batches first. */
function batchPickHtml(editing: Harvest | null, preselectedBatchId: string): SafeHtml {
  if (editing) {
    const editBatch = getBatch(editing.batch_id);
    return html`<div>
      <label class="field-label" for="har-batch-id">Batch</label
      ><input type="hidden" id="har-batch-id" value="${editing.batch_id}" />
      <div class="input input-sm mono har-batch-fixed">${editBatch ? editBatch.batch_code : 'Deleted batch'}</div>
    </div>`;
  }
  const sorted = state.batches.slice().sort((a, b) => {
    const rank = (st: string) => (isFruiting(st) ? 0 : isBulk(st) ? 1 : 2);
    return rank(a.stage) - rank(b.stage);
  });
  const last = lastBatchId();
  const defId =
    preselectedBatchId || (last && sorted.some((b) => b.id === last) ? last : sorted[0] ? sorted[0].id : '');

  return html`<div>
    <label class="field-label" for="har-batch-id">Fruiting / substrate batch</label
    ><select id="har-batch-id" class="select" required>
      ${sorted.map((b) => batchOption(b, b.id === defId))}
    </select>
  </div>`;
}

const flushAndDateHtml = (editing: Harvest | null): SafeHtml =>
  html`<div>
    <label class="field-label">Flush number</label>
    <div class="flush-pills">
      ${[1, 2, 3, 4].map((n) => html`<button type="button" class="flush-pill" data-action="set-flush" data-val="${n}">#${n}</button>`)}
    </div>
    <div class="grid-2 u-mt-8">
      <div>
        <label class="field-label" for="har-flush">Custom flush number</label
        ><input
          id="har-flush"
          type="number"
          inputmode="decimal"
          min="1"
          required
          class="input input-sm mono"
          value="${editing ? String(editing.flush_number || 1) : '1'}"
        />
      </div>
      <div>
        <label class="field-label" for="har-date">Harvest date</label
        ><input
          id="har-date"
          type="date"
          required
          class="input input-sm mono"
          value="${editing ? String(editing.harvested_at || '').slice(0, 10) || todayISO() : todayISO()}"
        />
      </div>
    </div>
  </div>`;

const weightsHtml = (editing: Harvest | null): SafeHtml =>
  html`<div>
      <label class="field-label" for="har-wet">Wet weight</label>${unitBoxHtml({
        id: 'har-wet',
        box: 'harvest.wet',
        kind: 'weight',
        metric: 'g',
        imperial: 'oz',
        base: editing ? Number(editing.wet_weight_g) || null : null,
        typed: editing?.typed?.wet_weight_g,
        exampleBase: 680,
        required: true,
        stepper: true,
        label: 'Wet weight',
      })}
    </div>
    <div>
      <label class="field-label" for="har-dry">Dry weight (optional)</label>${unitBoxHtml({
        id: 'har-dry',
        box: 'harvest.dry',
        kind: 'weight',
        metric: 'g',
        imperial: 'oz',
        base: editing ? Number(editing.dry_weight_g) || null : null,
        typed: editing?.typed?.dry_weight_g,
        exampleBase: 70,
        stepper: true,
        label: 'Dry weight',
      })}
    </div>`;

/** Keeps the flush buttons and number in step, and suggests the next flush of the batch chosen. */
function wireFlush(editing: boolean): void {
  const syncFlushPills = () => {
    const v = String(byId('har-flush').value);
    document.querySelectorAll('.flush-pill').forEach((btn) => {
      const on = btn.getAttribute('data-val') === v;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  };
  const suggestFlush = () => {
    const list = getBatchHarvests(byId('har-batch-id').value);
    byId('har-flush').value = String(list.length ? Math.max(...list.map((x) => Number(x.flush_number))) + 1 : 1);
    syncFlushPills();
  };
  byId('har-flush').addEventListener('input', syncFlushPills);
  if (editing) {
    syncFlushPills();
    return;
  }
  byId('har-batch-id').addEventListener('change', suggestFlush);
  suggestFlush();
}

/** Logs a new harvest, or with a harvest id edits that one (its batch stays as it is). */
export function openHarvestModal(preselectedBatchId: string, harvestId?: string) {
  const editing = harvestId ? state.harvests.find((h) => h.id === harvestId) || null : null;
  if (harvestId && !editing) {
    showToast('That harvest is no longer there.', 'error');
    return;
  }
  if (!editing && !state.batches.length) {
    showToast('Create a batch first before logging a harvest.', 'error');
    return;
  }
  openModal(
    html`${modalHead(editing ? 'Edit harvest' : 'Log harvest')}
      <form class="modal-body" data-form="harvest" ${editing && html` data-id="${editing.id}"`}>
        ${batchPickHtml(editing, preselectedBatchId)} ${flushAndDateHtml(editing)} ${weightsHtml(editing)}
        ${customInputsHtml('harvests', editing)}
        <div class="row-between u-pt-6">
          <button type="button" class="btn btn-secondary btn-xs" data-action="open-photo-upload">
            ${svg('images', 'sm')} Upload photo
          </button>
          <div class="row">
            <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn btn-primary btn-sm">${editing ? 'Save changes' : 'Save harvest'}</button>
          </div>
        </div>
      </form>`,
  );
  wireFlush(!!editing);
}

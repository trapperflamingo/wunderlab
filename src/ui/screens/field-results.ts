// Analytics card: contamination and yield grouped by one of the lab's own
// batch fields (choice or yes/no). Hidden until the lab has such a field.
import { groupBatchesBy, groupableFields } from '../../lab/custom-fields';
import { formatWeight } from '../../lab/units';
import { groupBy, memo } from '../../data/memo';
import { state } from '../../data/state';
import { view } from '../view';
import { flag, html, type SafeHtml } from '../html';

export function fieldResultsCardHtml(): SafeHtml {
  const fields = groupableFields();
  if (!fields.length) return html``;
  const chosen = fields.find((f) => f.id === view.groupFieldId) || fields[0];
  const rows = memo('field-results:' + chosen.id, [state.batches, state.harvests, state.lab_lists], () => {
    const byBatch = groupBy(state.harvests, 'batch_id');
    return groupBatchesBy(chosen, (b) =>
      (byBatch.get(b.id) || []).reduce((t, h) => t + (Number(h.dry_weight_g) || 0), 0),
    );
  });
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '—');
  return html`<div class="card" id="field-results">
    <div class="card-head row-between">
      <h3 class="card-title">Results by your fields</h3>
      ${
        fields.length > 1
          ? html`<select class="select select-sm fr-pick" data-action="pick-group-field" aria-label="Group by">
              ${fields.map((f) => html`<option value="${f.id}" ${flag(f.id === chosen.id, 'selected')}>${f.label}</option>`)}
            </select>`
          : html`<span class="pill pill-slate">${chosen.label}</span>`
      }
    </div>
    <div class="table-wrap">
      <table class="stack">
        <thead>
          <tr>
            <th>${chosen.label}</th>
            <th>Batches</th>
            <th>Contaminated</th>
            <th>Rate</th>
            <th>Avg dry harvest</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(
            (r) =>
              html`<tr data-key="${r.value}">
                <td>${r.value || html`<span class="u-dim">Not recorded</span>`}</td>
                <td>${r.batches}</td>
                <td>${r.contaminated}</td>
                <td>${pct(r.contaminated, r.batches)}</td>
                <td>${r.harvestedBatches ? formatWeight(r.dryGrams / r.harvestedBatches) : '—'}</td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
    <p class="set-explain fr-note">
      Average dry harvest is per batch that has a harvest logged. Small groups can mislead; look at the batch counts
      too.
    </p>
  </div>`;
}

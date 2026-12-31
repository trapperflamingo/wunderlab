// Analytics: the harvests ledger.
import { formatDate } from '../../core/format';
import { getBatch, getStrain } from '../../data/lookups';
import { state } from '../../data/state';
import { amountText } from '../../lab/units';
import { customCellsHtml, customColumnCount, customHeadHtml } from '../custom-fields-ui';
import { html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { strainOptions } from '../list-options';
import { PAGE, firstPage, moreButton } from '../pager';
import { view } from '../view';

export function harvestsCardHtml(): SafeHtml {
  const filteredHarvests = state.harvests
    .filter((h) => {
      if (view.harvestStrainFilter === 'all') return true;
      const b = getBatch(h.batch_id);
      return b && b.strain_id === view.harvestStrainFilter;
    })
    .sort((a, b) => (b.harvested_at || '').localeCompare(a.harvested_at || ''));

  const harvestCols = 7 + customColumnCount('harvests');
  return html`<div class="card">
    <div class="card-head">
      <div><h3 class="card-title">Harvests ledger</h3></div>
      <select class="select select-sm u-w-auto u-min-180" data-action="filter-harvest-strain" aria-label="Strain">
        ${strainOptions(view.harvestStrainFilter)}
      </select>
    </div>
    <div class="table-wrap">
      <table class="stack">
        <thead>
          <tr>
            <th>Batch</th>
            <th>Strain</th>
            <th>Flush #</th>
            <th>Wet weight</th>
            <th>Dry weight</th>
            <th>Date</th>
            ${customHeadHtml('harvests')}
            <th class="text-right">Action</th>
          </tr>
        </thead>
        <tbody>
          ${
            filteredHarvests.length === 0
              ? html`<tr>
                  <td colspan="${harvestCols}" class="empty-state">No harvests recorded yet.</td>
                </tr>`
              : html`${firstPage('harvests', filteredHarvests).map((h) => {
                  const b = getBatch(h.batch_id);
                  const s = b ? getStrain(b.strain_id) : null;
                  return html`<tr data-key="${h.id}">
                    <td>
                      ${b ? html`<button class="btn-ghost btn-xs mono u-cyan u-bold" data-action="open-batch-detail" data-id="${b.id}">${b.batch_code}</button>` : html`<span class="u-dim">Deleted</span>`}
                    </td>
                    <td>${s ? html`<span class="pill pill-slate">${s.strain_code}</span>` : '—'}</td>
                    <td>#${h.flush_number}</td>
                    <td><strong>${amountText(h.wet_weight_g, 'weight', h.typed?.wet_weight_g)}</strong></td>
                    <td class="u-muted">
                      ${amountText(h.dry_weight_g, 'weight', h.typed?.dry_weight_g, { dashIfZero: true })}
                    </td>
                    <td class="u-muted u-label">${formatDate(h.harvested_at)}</td>
                    ${customCellsHtml('harvests', h)}
                    <td class="text-right nowrap">
                      <button
                        class="icon-btn"
                        data-action="edit-harvest"
                        data-id="${h.id}"
                        title="Edit"
                        aria-label="Edit harvest"
                      >
                        ${svg('edit', 'sm')}</button
                      ><button class="icon-btn danger" data-action="delete-harvest" data-id="${h.id}" title="Delete">
                        ${svg('trash', 'sm')}
                      </button>
                    </td>
                  </tr>`;
                })}${moreButton('harvests', filteredHarvests.length, PAGE, 'tr', harvestCols)}`
          }
        </tbody>
      </table>
    </div>
  </div>`;
}

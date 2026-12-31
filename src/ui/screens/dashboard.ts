// The Analytics screen. Its larger cards are in the analytics-*.ts files.
import { todayISO } from '../../core/format';
import { state } from '../../data/state';
import { formatWeight, unitSummary } from '../../lab/units';
import { dashboardCardsHtml, showCard } from '../dashboard-cards';
import { drawScreen } from '../draw';
import { html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { contamByStageCardHtml, worstStageNote } from './analytics-contamination';
import { harvestsCardHtml } from './analytics-harvests';
import { recentPhotos, photoHeroHtml, photoRailHtml } from './analytics-photos';
import { strainsCardHtml } from './analytics-strains';
import { fieldResultsCardHtml } from './field-results';
import { todayTasksCardHtml } from './tasks';

/** The two figures at the top: total harvested, and the contamination rate. */
function totalsHtml(): SafeHtml {
  const totalWet = state.harvests.reduce((s, h) => s + (Number(h.wet_weight_g) || 0), 0);
  const totalDry = state.harvests.reduce((s, h) => s + (Number(h.dry_weight_g) || 0), 0);
  const contamCount = state.batches.filter((b) => b.status === 'contaminated').length;
  const contamRate = state.batches.length ? ((contamCount / state.batches.length) * 100).toFixed(1) : '0.0';
  const worst = worstStageNote();
  return html`<div class="grid-2">
    <div class="kpi-card">
      <div class="kpi-top"><span>Total harvested</span><span class="u-cyan">${svg('scale')}</span></div>
      <div class="kpi-val">${formatWeight(totalWet)}</div>
      <div class="kpi-sub">
        Dry equiv: ${formatWeight(totalDry)} · ${state.harvests.length} flush${state.harvests.length === 1 ? '' : 'es'}
      </div>
    </div>
    <div class="kpi-card">
      <div class="kpi-top"><span>Contamination rate</span><span class="u-red">${svg('shield')}</span></div>
      <div class="kpi-val ${Number(contamRate) > 15 ? 'rose' : ''}">${contamRate}%</div>
      <div class="kpi-sub">
        ${contamCount} of ${state.batches.length} batches, all stages${worst ? ' · ' + worst : ''}
      </div>
    </div>
  </div>`;
}

export function renderDashboard(el: HTMLInputElement) {
  const activeBatchesCount = state.batches.filter((b) => b.status === 'active' || b.status === 'colonized').length;
  const dueTasksCount = state.tasks.filter((t) => !t.done_at && t.due <= todayISO()).length;
  const photos = recentPhotos();
  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Analytics &amp; cultivation overview</h2>
          <div class="wb-status-bar u-mt-4">
            <span><i class="wb-dot"></i> ${activeBatchesCount} Active batches</span
            ><span>· ${dueTasksCount} Tasks due</span><span>· ${unitSummary()}</span>
          </div>
        </div>
        <div class="row">
          <button class="btn btn-secondary btn-sm in-plus" data-action="open-harvest-modal">
            ${svg('plus', 'sm')} Log harvest</button
          ><button class="btn btn-primary btn-sm in-plus" data-action="open-batch-create">
            ${svg('plus', 'sm')} New batch</button
          ><button class="btn btn-secondary btn-sm" data-action="open-export">${svg('download', 'sm')} Export</button>
        </div>
      </div>
      ${showCard('photos') && photoHeroHtml(photos)}
      <div class="workbench-grid">
        <div class="stack">
          ${dashboardCardsHtml({
            tasks: todayTasksCardHtml(),
            totals: totalsHtml(),
            contamination: contamByStageCardHtml(),
            strains: strainsCardHtml(),
            fields: fieldResultsCardHtml(),
            harvests: harvestsCardHtml(),
          })}
        </div>
        ${showCard('photos') && photoRailHtml(photos)}
      </div>
    </div>`,
  );
}

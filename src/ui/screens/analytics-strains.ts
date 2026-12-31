// Analytics: how each strain is doing.
import { memo, groupBy } from '../../data/memo';
import { state } from '../../data/state';
import { shownStageKeys, stageAbbr, stageLabel } from '../../lab/stages';
import { formatWeight } from '../../lab/units';
import { html, type SafeHtml } from '../html';
import { contamStageStats } from './analytics-contamination';

function spCellHtml(con: number, total: number, label: string, cls: string): SafeHtml {
  if (!total) return html`<td class="${cls}" title="${label}: no batches"><span class="u-dim">—</span></td>`;
  const pct = (con / total) * 100;
  const col = pct > 15 ? 'var(--red-hi)' : con ? 'var(--amber-hi, #fbbf24)' : 'var(--muted)';
  return html`<td class="${cls}" title="${label}: ${con} of ${total} contaminated">
    <div class="mono" style="color:${col};font-weight:${con ? 700 : 400}">${pct.toFixed(0)}%</div>
    <div class="u-label u-dim">${con}/${total}</div>
  </td>`;
}

function strainRows() {
  return memo('strain-rows', [state.strains, state.batches, state.harvests], () =>
    state.strains.map((s) => {
      const sBatches = groupBy(state.batches, 'strain_id').get(s.id) || [];
      const sIds = new Set(sBatches.map((b) => b.id));
      const sHarv = state.harvests.filter((h) => sIds.has(h.batch_id));
      const sWet = sHarv.reduce((sum, h) => sum + (Number(h.wet_weight_g) || 0), 0);
      const sContam = sBatches.filter((b) => b.status === 'contaminated').length;
      const sContamPct = sBatches.length ? (sContam / sBatches.length) * 100 : 0;
      return {
        strain: s,
        wet: sWet,
        flushes: sHarv.length,
        contamPct: sContamPct,
        contam: sContam,
        total: sBatches.length,
        stages: contamStageStats(s.id),
      };
    }),
  );
}

export function strainsCardHtml(): SafeHtml {
  const rows = strainRows();
  const stages = shownStageKeys();
  return html`<div class="card">
    <div class="card-head">
      <h3 class="card-title">Strain performance</h3>
      <span class="u-label u-muted">${rows.length} strains</span>
    </div>
    <div class="table-wrap">
      <table class="sp-table">
        <thead>
          <tr>
            <th rowspan="2">Strain</th>
            <th rowspan="2" class="sp-hide">Harvested weight</th>
            <th rowspan="2" class="sp-hide">Flushes</th>
            <th colspan="${stages.length}" class="sp-group">Contamination by stage</th>
            <th rowspan="2" class="sp-all"><span class="sp-hide">All stages</span><span class="sp-show">All</span></th>
          </tr>
          <tr>
            ${stages.map((st) => html`<th class="sp-st" title="${stageLabel(st)}">${stageAbbr(st)}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${
            rows.length === 0
              ? html`<tr>
                  <td colspan="${4 + stages.length}" class="empty-state">No strains added yet.</td>
                </tr>`
              : rows.map(
                  (r) =>
                    html`<tr data-key="${r.strain.id}">
                      <td>
                        <span class="pill pill-emerald u-mr-8" title="${r.strain.species}">${r.strain.strain_code}</span
                        ><strong class="sp-hide">${r.strain.species}</strong>
                        <div class="sp-show u-label u-muted u-mt-4 u-one-line">
                          ${formatWeight(r.wet)} · ${r.flushes} fl.
                        </div>
                      </td>
                      <td class="sp-hide"><strong>${formatWeight(r.wet)}</strong></td>
                      <td class="sp-hide">${r.flushes}</td>
                      ${r.stages.map((x) => spCellHtml(x.contam, x.total, stageLabel(x.stage), 'sp-st'))}${spCellHtml(r.contam, r.total, 'All stages', 'sp-all')}
                    </tr>`,
                )
          }
        </tbody>
      </table>
    </div>
  </div>`;
}

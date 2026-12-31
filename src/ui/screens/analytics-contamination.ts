// Analytics: contamination rate split by stage.
import { memo } from '../../data/memo';
import { state } from '../../data/state';
import { contamKey } from '../../lab/lists';
import { shownStageKeys, stageAbbr, stageLabel } from '../../lab/stages';
import { joinHtml, html, type SafeHtml } from '../html';
import { listLabel, strainOptions } from '../list-options';
import { view } from '../view';

export function contamStageStats(strainId: string) {
  return memo('contam-stage:' + strainId, [state.batches], () => contamStageStatsNow(strainId));
}
function contamStageStatsNow(strainId: string) {
  const list = state.batches.filter((b) => !strainId || strainId === 'all' || b.strain_id === strainId);
  return shownStageKeys().map((st) => {
    const bs = list.filter((b) => (b.stage || 'agar') === st);
    const con = bs.filter((b) => b.status === 'contaminated');
    const active = bs.filter((b) => b.status === 'active').length;
    const types: Record<string, number> = {};
    con.forEach((b) => {
      const t = contamKey(b.contamination_type);
      types[t] = (types[t] || 0) + 1;
    });
    const typeList = Object.entries(types).sort((a, b) => b[1] - a[1]);
    return {
      stage: st,
      total: bs.length,
      contam: con.length,
      active,
      settled: bs.length - active,
      pct: bs.length ? (con.length / bs.length) * 100 : 0,
      types: typeList,
      batches: con,
    };
  });
}
export function worstStageNote(): string {
  const rows = contamStageStats('all').filter((r) => r.contam > 0);
  if (!rows.length) return '';
  rows.sort((a, b) => b.pct - a.pct);
  return 'highest: ' + stageLabel(rows[0].stage) + ' ' + rows[0].pct.toFixed(0) + '%';
}
const dash = html`<span class="u-dim">—</span>`;

function stageRow(r: ReturnType<typeof contamStageStats>[number]): SafeHtml {
  if (!r.total)
    return html`<tr class="cstage-empty" data-key="${r.stage}">
      <td><strong>${stageLabel(r.stage)}</strong></td>
      <td class="u-dim" colspan="5">No batches at this stage</td>
    </tr>`;
  const hot = r.pct > 15;
  const w = Math.max(r.pct, r.contam ? 3 : 0).toFixed(1);
  return html`<tr data-key="${r.stage}">
    <td class="u-one-line">
      <span class="pill pill-slate mono cs-hide u-mr-8">${stageAbbr(r.stage)}</span
      ><strong>${stageLabel(r.stage)}</strong>
    </td>
    <td>${r.total}${r.active > 0 && html`<div class="u-label u-dim">${r.active} still growing</div>`}</td>
    <td class="cs-hide" style="${r.contam ? 'color:var(--red-hi);font-weight:700' : 'color:var(--muted)'}">
      ${r.contam}
    </td>
    <td class="cs-rate">
      <div class="cbar-row">
        <div class="cbar"><div class="cbar-fill${hot ? ' hot' : ''}" style="width:${w}%"></div></div>
        <span class="mono" style="color:${hot ? 'var(--red-hi)' : r.contam ? 'var(--text)' : 'var(--muted)'}"
          >${r.pct.toFixed(1)}%</span
        >
      </div>
      <div class="cs-show u-label u-dim">${r.contam} of ${r.total}</div>
    </td>
    <td>
      ${
        r.types.length
          ? r.types.map(
              (t) =>
                html`<span class="pill pill-rose cs-tag"
                  >${t[0] ? listLabel('contamination_types', t[0]) : 'Not recorded'}${t[1] > 1 ? ' ×' + t[1] : ''}</span
                >`,
            )
          : html`<span class="u-dim">None</span>`
      }
    </td>
    <td>
      ${
        r.batches.length
          ? html`${joinHtml(
              r.batches
                .slice(0, 12)
                .map(
                  (b) =>
                    html`<button
                      class="btn-ghost btn-xs mono u-red u-bold"
                      data-action="open-batch-detail"
                      data-id="${b.id}"
                    >
                      ${b.batch_code}
                    </button>`,
                ),
              ' ',
            )}${r.batches.length > 12 && html` <span class="u-dim u-label">and ${r.batches.length - 12} more</span>`}`
          : dash
      }
    </td>
  </tr>`;
}

export function contamByStageCardHtml(): SafeHtml {
  const f = view.contamStrainFilter || 'all';
  const rows = contamStageStats(f);
  const any = rows.some((r) => r.total > 0);
  const body = !any
    ? html`<div class="empty-state">No batches${f === 'all' ? '' : ' for this strain'} yet.</div>`
    : html`<div class="table-wrap">
        <table class="cstage stack">
          <thead>
            <tr>
              <th>Stage</th>
              <th>Batches</th>
              <th class="cs-hide">Contaminated</th>
              <th class="cs-rate">Rate</th>
              <th>Contaminants</th>
              <th>Affected batches</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(stageRow)}
          </tbody>
        </table>
      </div>`;
  return html`<div class="card">
    <div class="card-head">
      <div>
        <h3 class="card-title">Contamination by stage</h3>
        <p class="u-lead-2 u-label u-muted">
          Share of batches at each stage that were marked contaminated. Rates above 15% are highlighted.
        </p>
      </div>
      <select class="select select-sm u-w-auto u-min-180" data-action="filter-contam-strain" aria-label="Strain">
        ${strainOptions(f)}
      </select>
    </div>
    ${body}
  </div>`;
}

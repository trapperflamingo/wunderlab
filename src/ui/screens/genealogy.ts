import { filterChip } from '../components/filter-chip';
import { amountText } from '../../lab/units';
import { stageKeys, stageLabel } from '../../lab/stages';
import { customCellsHtml, customColumnCount, customHeadHtml } from '../custom-fields-ui';
import { contamKey } from '../../lab/lists';
import { listLabel } from '../list-options';
import { PAGE, firstPage, moreButton } from '../pager';
import { groupBy } from '../../data/memo';
import { getAncestorTrail } from '../../data/lookups';

import { getCulture, getRecipe } from '../../lab/cultures-recipes';
import { formatDate } from '../../core/format';
import { formatWeight } from '../../lab/units';
import { getBatch, getBatchHarvests, getStrain } from '../../data/lookups';
import { getColonizationInfo, getReadyToCheckCount, renderColonizationBadge, statusPill } from '../components/badges';
import { buildTimelineGanttHtml } from '../components/gantt';
import { svg } from '../icons';
import { flag, html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { listOptionsHtml } from '../list-options';
import { openRisks } from '../../lab/contam-risk';
import { state } from '../../data/state';
import { view } from '../view';
import { Batch } from '../../core/types';

/* =======================================================================
9. VIEW 2: GENEALOGY & BATCHES
======================================================================= */
function buildDockedBatchInspectorHtml(): SafeHtml {
  let b = view.selectedBatchId ? getBatch(view.selectedBatchId) : null;
  if (!b) {
    b =
      state.batches.find((x) => {
        const c = getColonizationInfo(x);
        return c && (c.stateType === 'overdue' || c.stateType === 'check');
      }) ||
      state.batches[0] ||
      null;
    if (b) view.selectedBatchId = b.id;
  }
  if (!b) return html``;
  const s = getStrain(b.strain_id);
  const parent = b.parent_batch_id ? getBatch(b.parent_batch_id) : null;
  const rec = b.recipe_id ? getRecipe(b.recipe_id) : null;
  const cul = b.culture_id ? getCulture(b.culture_id) : null;
  const col = getColonizationInfo(b);
  const bHarv = getBatchHarvests(b.id);
  const totalWet = bHarv.reduce((sum, h) => sum + (Number(h.wet_weight_g) || 0), 0);
  const kv = (label: string, value: SafeHtml | string, cls = '', style = '') =>
    html`<div class="inspector-kv"><span>${label}</span><strong${cls && html` class="${cls}"`}${style && html` style="${style}"`}>${value}</strong></div>`;

  return html`<aside class="docked-inspector">
    <div class="card card-pad">
      <div class="pane-label">Batch inspector // selected</div>
      <div class="row-between u-mb-8">
        <h3 class="mono u-m-0 u-heading u-strong">${b.batch_code}</h3>
        ${statusPill(b.status)}
      </div>
      <div class="row u-mb-12">
        <span class="pill pill-slate mono">G${b.generation} · ${stageLabel(b.stage)}</span
        >${renderColonizationBadge(b)}${b.contamination_type && html`<span class="pill pill-rose">${listLabel('contamination_types', contamKey(b.contamination_type))}</span>`}
      </div>
      ${
        col &&
        html`<div class="u-mb-12">
          <div class="prog-track">
            <div
              class="prog-fill ${col.stateType === 'overdue' ? 'rose' : col.stateType === 'check' ? 'amber' : ''}"
              style="width:${col.pct}%"
            ></div>
          </div>
          <div class="mono u-label u-muted u-mt-5">
            Day ${col.daysElapsed} / ${col.est} · Est. ${formatDate(col.estReadyDate)}
          </div>
        </div>`
      }
      <div class="u-mb-14">
        ${kv('Strain', s ? s.species + ' (' + s.strain_code + ')' : '—')}
        ${kv('Parent', parent ? parent.batch_code : 'Root batch', 'mono')}
        ${kv('Created', formatDate(b.created_at), 'mono')} ${rec && kv('Recipe', rec.name)}
        ${cul && kv('Culture', cul.code, 'mono')}
        ${kv('Dry weight', amountText(b.dry_weight_g, 'weight', b.typed?.dry_weight_g, { dashIfZero: true, preferLb: true }), 'mono')}
        ${kv('Material cost', '$' + Number(b.material_cost || 0).toFixed(2), 'mono')}
        ${bHarv.length > 0 && kv('Harvested', formatWeight(totalWet) + ' (' + bHarv.length + ' fl.)', 'mono', 'color:var(--cyan-hi)')}
      </div>
      <div class="stack u-gap-8">
        <button class="btn btn-emerald-soft btn-sm u-w-full" data-action="open-batch-create" data-parent="${b.id}">
          ${svg('plus', 'sm')} Transfer child batch
        </button>
        ${b.status === 'active' && html`<button class="btn btn-secondary btn-sm u-w-full" data-action="mark-colonized" data-id="${b.id}">${svg('check', 'sm')} Mark colonized</button>`}
        <button class="btn btn-secondary btn-sm u-w-full" data-action="open-batch-detail" data-id="${b.id}">
          Open full editor &amp; timeline
        </button>
      </div>
    </div>
  </aside>`;
}
export function renderGenealogy(el: HTMLElement) {
  const oldGantt = el.querySelector('.gantt-scroll');
  const gf = view.genealogyFilter;
  const readyCount = getReadyToCheckCount();
  const tab = view.genealogySubTab;
  const subHtml =
    tab === 'tree'
      ? buildLineageTreeHtml()
      : tab === 'table'
        ? buildBatchTableHtml()
        : tab === 'timeline'
          ? buildTimelineGanttHtml()
          : buildStrainsCatalogHtml();

  const showInspector = tab !== 'strains' && state.batches.length > 0;
  const mainPane = showInspector
    ? html`<div class="split-inspector-grid">
        <div class="u-min-0" data-key="${'tab-' + tab}">${subHtml}</div>
        ${buildDockedBatchInspectorHtml()}
      </div>`
    : subHtml;
  const subtab = (key: string, label: string) =>
    html`<button
      class="subtab ${tab === key ? 'active' : ''}"
      aria-pressed="${tab === key ? 'true' : 'false'}"
      data-action="set-gen-tab"
      data-tab="${key}"
    >
      ${label}
    </button>`;

  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Genealogy &amp; batches</h2>
          <p class="page-sub">Parent-child lineage trees, bulk transfers, and colonization checkpoints.</p>
        </div>
        <div class="row">
          <button class="btn btn-secondary btn-sm" data-action="open-strain-modal">
            ${svg('plus', 'sm')} Add strain</button
          ><button class="btn btn-primary btn-sm" data-action="open-batch-create">
            ${svg('plus', 'sm')} New batch
          </button>
        </div>
      </div>
      <div class="row-between">
        <div class="subtabs" role="group" aria-label="View">
          ${subtab('tree', 'Lineage')}${subtab('table', 'Table')}${subtab('timeline', 'Timeline')}${subtab('strains', 'Strains')}
        </div>
        ${
          tab !== 'strains' &&
          html`<div class="row">
            ${
              (readyCount > 0 || gf.readyOnly) &&
              filterChip(readyCount + ' ready to check', !!gf.readyOnly, html`data-action="toggle-ready-filter"`)
            }
            <select class="select select-sm u-w-auto" data-action="filter-gen-strain" aria-label="Strain">
              <option value="all">All strains</option>
              ${state.strains.map((s) => html`<option value="${s.id}" ${flag(gf.strainId === s.id, 'selected')}>${s.strain_code}</option>`)}
            </select>
          </div>`
        }
      </div>
      ${mainPane}
    </div>`,
  );
  // Phones show a narrow window of the timeline: it opens at today, not at the oldest week.
  const gantt = el.querySelector<HTMLElement>('.gantt-scroll');
  const todayLine = gantt?.querySelector<HTMLElement>('.gantt-today');
  if (gantt && gantt !== oldGantt && todayLine && isPhone())
    gantt.scrollLeft = Math.max(0, todayLine.offsetLeft - gantt.clientWidth * 0.65);
}
function buildLineageTreeHtml(): SafeHtml {
  const gf = view.genealogyFilter;
  const roots = state.batches.filter((b) => !b.parent_batch_id || !getBatch(b.parent_batch_id));
  if (!roots.length)
    return html`<div class="card empty-state">No batches yet. Click "+ New batch" to start a lineage.</div>`;

  const matchesBranch = (b: Batch) => {
    const strainOk = gf.strainId === 'all' || b.strain_id === gf.strainId;
    const info = getColonizationInfo(b);
    const readyOk = !gf.readyOnly || (info && (info.stateType === 'check' || info.stateType === 'overdue'));
    if (strainOk && readyOk) return true;
    return (groupBy(state.batches, 'parent_batch_id').get(b.id) || []).some(matchesBranch);
  };

  const visibleRoots = roots.filter(matchesBranch);
  if (!visibleRoots.length) return html`<div class="card empty-state">No batches match the active filter.</div>`;
  if (isPhone()) return lineageDrillHtml(visibleRoots, matchesBranch);

  const renderNode = (b: Batch): SafeHtml => {
    const s = getStrain(b.strain_id);
    const children = (groupBy(state.batches, 'parent_batch_id').get(b.id) || []).filter(matchesBranch);
    return html`<div class="tree-node-wrap" data-key="${b.id}">
      <div class="tree-node has-cover${view.selectedBatchId === b.id ? ' selected' : ''}">
        <button
          type="button"
          class="cover-btn"
          data-action="select-inspector-batch"
          data-id="${b.id}"
          aria-label="${'Show ' + b.batch_code + ' beside the tree'}"
          aria-pressed="${view.selectedBatchId === b.id ? 'true' : 'false'}"
        ></button>
        <div class="row">
          <span class="pill pill-slate mono">G${b.generation}</span
          ><button
            class="btn-ghost btn-xs mono u-body u-bold u-strong u-pad-2-4"
            data-action="open-batch-detail"
            data-id="${b.id}"
          >
            ${b.batch_code}</button
          >${s && html`<span class="pill pill-emerald">${s.strain_code}</span>`}<span class="pill pill-slate"
            >${stageLabel(b.stage)}</span
          >${statusPill(b.status)}${renderColonizationBadge(b)}${Number(b.dry_weight_g) > 0 && html`<span class="u-label u-muted">${amountText(b.dry_weight_g, 'weight', b.typed?.dry_weight_g, { preferLb: true })} dry</span>`}${b.status === 'contaminated' && b.contamination_type && html`<span class="pill pill-rose">${listLabel('contamination_types', contamKey(b.contamination_type))}</span>`}
        </div>
        <div class="row">
          <button class="btn btn-secondary btn-xs" data-action="open-batch-detail" data-id="${b.id}">Inspect</button
          ><button class="btn btn-emerald-soft btn-xs" data-action="open-batch-create" data-parent="${b.id}">
            + Transfer
          </button>
        </div>
      </div>
      ${children.length > 0 && html`<div class="tree-children">${children.map(renderNode)}</div>`}
    </div>`;
  };

  return html`<div class="stack">
    ${firstPage('tree-roots', visibleRoots, 20).map((r) => html`<div class="tree-root-box" data-key="${r.id}">${renderNode(r)}</div>`)}${moreButton('tree-roots', visibleRoots.length, 20)}
  </div>`;
}
/** The batches the table shows for the current filter, newest first. */
export function tableBatches(): Batch[] {
  const gf = view.genealogyFilter;
  return state.batches
    .filter((b) => {
      if (gf.strainId !== 'all' && b.strain_id !== gf.strainId) return false;
      if (gf.readyOnly) {
        const info = getColonizationInfo(b);
        if (!info || (info.stateType !== 'check' && info.stateType !== 'overdue')) return false;
      }
      return true;
    })
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}

/** Ticked batches that still exist. */
function selectedBatches(): Batch[] {
  const ids = new Set(view.selectedBatchIds);
  return state.batches.filter((b) => ids.has(b.id));
}

/** What can be done to the ticked batches. Shown only while some are ticked. */
function bulkBarHtml(): SafeHtml | false {
  const picked = selectedBatches();
  if (!picked.length) return false;
  const n = picked.length;
  return html`<div class="bulk-bar" role="toolbar" aria-label="Change the ticked batches">
    <strong>${n} ${n === 1 ? 'batch' : 'batches'} ticked</strong>
    <button type="button" class="btn btn-secondary btn-xs" data-action="bulk-colonized">
      ${svg('check', 'sm')} Mark colonized
    </button>
    <select class="select select-sm" data-action="bulk-stage" aria-label="Move the ticked batches to a stage">
      <option value="" selected>Move to stage</option>
      ${stageKeys().map((st) => html`<option value="${st}">${stageLabel(st)}</option>`)}
    </select>
    <select class="select select-sm" data-action="bulk-contam" aria-label="Mark the ticked batches contaminated">
      <option value="" selected>Mark contaminated</option>
      ${listOptionsHtml('contamination_types', null)}
      <option value="${UNKNOWN_CONTAM}">Type not known</option>
    </select>
    <button type="button" class="btn btn-rose-soft btn-xs" data-action="bulk-delete">
      ${svg('trash', 'sm')} Delete
    </button>
    <button type="button" class="btn btn-ghost btn-xs" data-action="bulk-clear">Clear ticks</button>
  </div>`;
}

export const UNKNOWN_CONTAM = '__unknown';

function batchRow(b: Batch, isTicked: boolean, isAtRisk: boolean): SafeHtml {
  const s = getStrain(b.strain_id);
  return html`<tr class="${isTicked ? 'is-ticked' : ''}" data-key="${b.id}">
    <td class="tick-col">
      <input
        type="checkbox"
        data-action="bulk-pick"
        data-id="${b.id}"
        aria-label="Tick ${b.batch_code}"
        ${flag(isTicked, 'checked')}
      />
    </td>
    <td class="mono"><strong>${b.batch_code}</strong></td>
    <td><span class="pill pill-slate mono">G${b.generation}</span></td>
    <td>${s ? s.strain_code : '—'}</td>
    <td>${stageLabel(b.stage)}</td>
    <td>
      <div class="row">
        ${statusPill(b.status)} ${renderColonizationBadge(b)}
        ${
          b.contamination_type &&
          html`<span class="u-label u-red"
            >(${listLabel('contamination_types', contamKey(b.contamination_type))})</span
          >`
        }
        ${
          isAtRisk && html`<span class="pill pill-amber" title="A related batch was marked contaminated">At risk</span>`
        }
      </div>
    </td>
    <td>
      ${amountText(b.dry_weight_g, 'weight', b.typed?.dry_weight_g, {
        dashIfZero: true,
        preferLb: true,
      })}
    </td>
    <td>$${Number(b.material_cost || 0).toFixed(2)}</td>
    <td class="mono u-label u-muted">${formatDate(b.created_at)}</td>
    ${customCellsHtml('batches', b)}
    <td class="text-right">
      <div class="row u-end">
        <button class="btn btn-secondary btn-xs" data-action="open-batch-detail" data-id="${b.id}">Inspect</button>
        <button class="btn btn-emerald-soft btn-xs" data-action="open-batch-create" data-parent="${b.id}">
          + Transfer
        </button>
      </div>
    </td>
  </tr>`;
}

function buildBatchTableHtml(): SafeHtml {
  const rows = tableBatches();
  const ticked = new Set(view.selectedBatchIds);
  const allTicked = rows.length > 0 && rows.every((b) => ticked.has(b.id));
  const cols = 10 + customColumnCount('batches');
  const atRisk = openRisks();
  return html`${bulkBarHtml()}
    <div class="card">
      <div class="table-wrap">
        <table class="stack batch-table">
          <thead>
            <tr>
              <th class="tick-col">
                <input
                  type="checkbox"
                  data-action="bulk-all"
                  aria-label="Tick every batch shown (${rows.length})"
                  title="Tick every batch shown"
                  ${flag(allTicked, 'checked')}
                />
              </th>
              <th>Batch code</th>
              <th>Gen</th>
              <th>Strain</th>
              <th>Stage</th>
              <th>Status &amp; colonization</th>
              <th>Dry weight</th>
              <th>Cost</th>
              <th>Created</th>
              ${customHeadHtml('batches')}
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? html`<tr>
                    <td colspan="${cols}" class="empty-state">No batches match your filter.</td>
                  </tr>`
                : firstPage('batch-table', rows).map((b) => batchRow(b, ticked.has(b.id), atRisk.has(b.id)))
            }
            ${moreButton('batch-table', rows.length, PAGE, 'tr', cols)}
          </tbody>
        </table>
      </div>
    </div>`;
}

function buildStrainsCatalogHtml(): SafeHtml {
  if (!state.strains.length)
    return html`<div class="card empty-state">No strains yet. Click "+ Add strain" to create one.</div>`;
  return html`<div class="grid-3">
    ${state.strains.map((s) => {
      const sBatches = groupBy(state.batches, 'strain_id').get(s.id) || [];
      const active = sBatches.filter((b) => b.status === 'active' || b.status === 'colonized').length;
      return html`<div class="card card-pad" data-key="${s.id}">
        <div class="row-between">
          <span class="pill pill-emerald">${s.strain_code}</span>
          <div class="row">
            <button class="icon-btn" data-action="open-strain-modal" data-id="${s.id}">${svg('edit', 'sm')}</button
            ><button class="icon-btn danger" data-action="delete-strain" data-id="${s.id}">
              ${svg('trash', 'sm')}
            </button>
          </div>
        </div>
        <h4 class="inspector-title">${s.species}</h4>
        <p class="u-m-0 u-label u-muted">
          Source: ${s.source || 'Unknown'} · Est. ${s.colonization_days_est || 14}d colonization
        </p>
        <div class="grid-2 u-mt-14 u-pt-12 u-line-top">
          <div>
            <div class="u-label u-muted">Active batches</div>
            <div class="u-bold u-heading">${active}</div>
          </div>
          <div>
            <div class="u-label u-muted">Total batches</div>
            <div class="u-bold u-heading">${sBatches.length}</div>
          </div>
        </div>
      </div>`;
    })}
  </div>`;
}

function isPhone(): boolean {
  return window.matchMedia('(max-width: 767px)').matches;
}

// Phones: the lineage one level at a time. Tap a batch to see what came from it.
function lineageDrillHtml(roots: Batch[], matchesBranch: (b: Batch) => boolean): SafeHtml {
  const focus = view.lineageFocus ? getBatch(view.lineageFocus) : null;
  const kidsOf = (id: string | null) =>
    (groupBy(state.batches, 'parent_batch_id').get(id || '') || []).filter(matchesBranch);
  const row = (b: Batch) => {
    const s = getStrain(b.strain_id);
    const n = kidsOf(b.id).length;
    return html`<button class="log-row lineage-row" data-key="${b.id}" data-action="lineage-focus" data-id="${b.id}">
      <span class="row-between u-nowrap"
        ><strong class="mono">${b.batch_code}</strong><span>${n ? n + ' from this ›' : '›'}</span></span
      ><span
        >${['G' + b.generation, s ? s.strain_code : '', stageLabel(b.stage), b.status].filter(Boolean).join(' · ')}</span
      >
    </button>`;
  };
  if (!focus)
    return html`<div class="log-list">
      <div class="field-label">Starting batches</div>
      ${firstPage('drill-roots', roots).map(row)}${moreButton('drill-roots', roots.length)}
    </div>`;
  const trail = getAncestorTrail(focus.id);
  const kids = kidsOf(focus.id);
  return html`<div class="log-list">
    <div class="row u-label u-gap-4 u-wrap">
      <button class="btn-ghost btn-xs" data-action="lineage-focus" data-id="">All</button>${trail.map((t) =>
        t.id === focus.id
          ? html`<span class="mono">› ${t.batch_code}</span>`
          : html`<span>›</span
              ><button class="btn-ghost btn-xs mono" data-action="lineage-focus" data-id="${t.id}">
                ${t.batch_code}
              </button>`,
      )}
    </div>
    <div class="card card-pad">
      <div class="row">
        <span class="pill pill-slate mono">G${focus.generation}</span
        ><strong class="mono u-heading">${focus.batch_code}</strong
        >${statusPill(focus.status)}${renderColonizationBadge(focus)}
      </div>
      <div class="log-grid u-mt-10">
        <button class="btn btn-secondary" data-action="open-batch-detail" data-id="${focus.id}">Details</button
        ><button class="btn btn-emerald-soft" data-action="log-open" data-id="${focus.id}">Log</button
        ><button class="btn btn-secondary" data-action="open-batch-create" data-parent="${focus.id}">+ Transfer</button>
      </div>
    </div>
    <div class="field-label">${kids.length ? 'Made from this batch' : 'Nothing made from this batch yet'}</div>
    ${firstPage('drill-kids', kids).map(row)}${moreButton('drill-kids', kids.length)}
  </div>`;
}

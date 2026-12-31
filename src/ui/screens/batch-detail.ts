// The batch window: lineage trail, contamination warnings, colonization
// progress, the edit form, timeline, reminders, harvests, photos and notes.
// Built with the html`` template, which escapes every value.
import { modalTop } from '../components/form-parts';
import { photoLabel } from '../components/photo-label';
import type { Batch } from '../../core/types';
import { formatDate } from '../../core/format';
import { getAncestorTrail, getBatch, getBatchHarvests, getStrain } from '../../data/lookups';
import { state } from '../../data/state';
import { RISK_DAYS, contaminatedAt, reasonText, relativesAtRisk, risksFor } from '../../lab/contam-risk';
import { contamKey, itemLabel } from '../../lab/lists';
import { stageChoices, stageLabel } from '../../lab/stages';
import { amountText } from '../../lab/units';
import { daysAgoISO } from '../../core/format';
import { getColonizationInfo } from '../components/badges';
import { timelineCardHtml } from '../components/timeline-card';
import { customInputsHtml } from '../custom-fields-ui';
import { openModal } from '../feedback';
import { flag, html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { listOptionsHtml } from '../list-options';
import { renderMarkdown } from '../markdown';
import { unitBoxHtml } from '../unit-box';
import { batchSourceInfoHtml } from './batch-source';
import { remindersCardHtml } from './tasks';

const STATUSES = ['active', 'colonized', 'harvested', 'contaminated'] as const;

const icon = (name: string, size?: string) => svg(name, size);
const openBatch = (b: Batch) =>
  html`<button type="button" class="link-btn mono" data-action="open-batch-detail" data-id="${b.id}">
    ${b.batch_code}
  </button>`;

/** This batch may share a relative's contamination: say which and why, with a way to clear it. */
function riskBannerHtml(b: Batch): SafeHtml | false {
  const links = risksFor(b.id);
  if (!links.length) return false;
  return html`<div class="risk-card risk-warn" role="status">
    <div class="row-between">
      <strong>${icon('alert', 'sm')} May be at risk of contamination</strong>
      <button type="button" class="btn btn-secondary btn-xs" data-action="risk-clear" data-id="${b.id}">
        ${icon('check', 'sm')} Looks clean
      </button>
    </div>
    <ul class="risk-list">
      ${links.map(
        (l) =>
          html`<li>
            ${openBatch(l.source)} was marked
            contaminated${
              l.source.contamination_type
                ? html` (${itemLabel('contamination_types', contamKey(l.source.contamination_type))})`
                : ''
            }
            on ${formatDate(l.since)}: ${reasonText(l).replace(' as ' + l.source.batch_code, '')}.
          </li>`,
      )}
    </ul>
    <p class="risk-hint">
      Check it closely. "Looks clean" clears this warning; mark it contaminated below if it isn't.
    </p>
  </div>`;
}

/** A recently contaminated batch: the relatives still going that may share the problem. */
function relativesCardHtml(b: Batch): SafeHtml | false {
  const at = contaminatedAt(b);
  if (!at || at.slice(0, 10) < daysAgoISO(RISK_DAYS)) return false;
  const links = relativesAtRisk(b);
  if (!links.length) return false;
  const open = new Set(
    links.filter((l) => risksFor(l.batch.id).some((x) => x.source.id === b.id)).map((l) => l.batch.id),
  );
  return html`<div class="risk-card risk-source">
    <strong>${icon('alert', 'sm')} Batches that may be at risk (${links.length})</strong>
    <ul class="risk-list">
      ${links.map(
        (l) =>
          html`<li>
            ${openBatch(l.batch)} <span class="dim">${reasonText(l).replace(' as ' + b.batch_code, '')}</span>
            ${
              open.has(l.batch.id)
                ? html`<span class="pill pill-amber">Not checked</span>`
                : html`<span class="pill pill-emerald">Checked clean</span>`
            }
          </li>`,
      )}
    </ul>
  </div>`;
}

function colonizationCardHtml(b: Batch): SafeHtml | false {
  const col = getColonizationInfo(b);
  if (!col) return false;
  const tone = col.stateType === 'overdue' ? 'overdue' : col.stateType === 'check' ? 'check' : 'progress';
  const label =
    col.stateType === 'overdue'
      ? ' · Overdue (+' + col.overdueBy + 'd)'
      : col.stateType === 'check'
        ? ' · Check now'
        : ' · Colonizing';
  return html`<div class="card card-pad col-card col-${tone}">
    <div class="row-between u-mb-8">
      <div class="mono col-day">Day ${col.daysElapsed} of ${col.est}${label}</div>
      <button class="btn btn-emerald-soft btn-xs" data-action="mark-colonized" data-id="${b.id}">
        ${icon('check', 'sm')} Mark colonized
      </button>
    </div>
    <div class="prog-track">
      <div
        class="prog-fill ${tone === 'overdue' ? 'rose' : tone === 'check' ? 'amber' : ''}"
        style="width:${col.pct}%"
      ></div>
    </div>
    <div class="mono col-dates">Started ${formatDate(b.created_at)} · Est. ready ${formatDate(col.estReadyDate)}</div>
  </div>`;
}

function editFormHtml(b: Batch): SafeHtml {
  return html`<form class="card card-pad u-inset" data-form="batch-edit" data-id="${b.id}">
    <div class="grid-5">
      <div>
        <label class="field-label" for="eb-stage">Stage</label>
        <select id="eb-stage" class="select select-sm">
          ${stageChoices(b.stage).map(
            (st) => html`<option value="${st}" ${flag(b.stage === st, 'selected')}>${stageLabel(st)}</option>`,
          )}
        </select>
      </div>
      <div>
        <label class="field-label" for="eb-status">Status</label>
        <select id="eb-status" class="select select-sm">
          ${STATUSES.map(
            (st) =>
              html`<option value="${st}" ${flag(b.status === st, 'selected')}>
                ${st[0].toUpperCase() + st.slice(1)}
              </option>`,
          )}
        </select>
      </div>
      <div>
        <label class="field-label" for="eb-contam">Contamination</label>
        <select id="eb-contam" class="select select-sm">
          ${listOptionsHtml('contamination_types', contamKey(b.contamination_type), 'Not recorded')}
        </select>
      </div>
      <div>
        <label class="field-label" for="eb-dry">Dry weight</label>
        ${unitBoxHtml({
          id: 'eb-dry',
          box: 'batch.dry',
          kind: 'weight',
          metric: 'g',
          imperial: 'lb',
          base: Number(b.dry_weight_g) || 0,
          typed: b.typed?.dry_weight_g,
          inputClass: 'input-sm',
          label: 'Dry weight',
        })}
      </div>
      <div>
        <label class="field-label" for="eb-cost">Cost ($)</label>
        <input
          id="eb-cost"
          type="number"
          inputmode="decimal"
          step="any"
          class="input input-sm"
          value="${b.material_cost || 0}"
        />
      </div>
    </div>
    ${customInputsHtml('batches', b)}
    <div class="row-between batch-actions">
      <button type="button" class="btn btn-rose-soft btn-xs" data-action="delete-batch" data-id="${b.id}">
        Delete batch
      </button>
      <div class="row">
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          data-action="repeat-batch"
          data-id="${b.id}"
          title="Start a new batch like this one"
        >
          ${icon('repeat', 'sm')} Repeat batch
        </button>
        <button type="button" class="btn btn-secondary btn-xs" data-action="open-batch-create" data-parent="${b.id}">
          + Transfer child
        </button>
        <button type="submit" class="btn btn-primary btn-xs">Save changes</button>
      </div>
    </div>
  </form>`;
}

function sectionHead(title: string, button: SafeHtml): SafeHtml {
  return html`<div class="row-between u-mb-8"><strong class="u-body">${title}</strong>${button}</div>`;
}

const empty = (text: string) => html`<div class="u-label u-dim">${text}</div>`;

function headHtml(b: Batch): SafeHtml {
  const s = getStrain(b.strain_id);
  const trail = getAncestorTrail(b.id);
  return modalTop(
    html`<div>
      <div class="row">
        <span class="pill pill-slate mono">G${b.generation}</span>
        <h3 class="modal-title mono">${b.batch_code}</h3>
        ${s && html`<span class="pill pill-emerald">${s.strain_code}</span>`}
      </div>
      <div class="row trail">
        ${trail.map(
          (t, idx) =>
            html`<button
                class="btn-ghost btn-xs trail-step${t.id === b.id ? ' is-here' : ''}"
                data-action="open-batch-detail"
                data-id="${t.id}"
              >
                G${t.generation} ${t.batch_code}</button
              >${idx < trail.length - 1 && html`<span>→</span>`}`,
        )}
      </div>
    </div>`,
  );
}

function harvestsHtml(b: Batch): SafeHtml {
  const harvests = getBatchHarvests(b.id);
  return html`<div>
    ${sectionHead(
      'Harvests',
      html`<button class="btn btn-emerald-soft btn-xs" data-action="open-harvest-modal" data-batch="${b.id}">
        + Log harvest
      </button>`,
    )}
    ${
      harvests.length
        ? html`<div class="grid-2">
            ${harvests.map(
              (h) =>
                html`<button
                  type="button"
                  class="card card-pad har-card"
                  data-action="edit-harvest"
                  data-id="${h.id}"
                  title="Edit this harvest"
                >
                  <div class="row-between">
                    <span
                      ><strong>Flush #${h.flush_number}</strong>
                      <span class="u-muted u-label">${formatDate(h.harvested_at)}</span></span
                    >
                    <strong class="u-cyan u-label"
                      >${amountText(h.wet_weight_g, 'weight', h.typed?.wet_weight_g)} wet</strong
                    >
                  </div>
                </button>`,
            )}
          </div>`
        : empty('No harvests recorded.')
    }
  </div>`;
}

function photosHtml(b: Batch): SafeHtml {
  const photos = state.photos
    .filter((p) => p.batch_id === b.id)
    .sort((a, c) => (a.taken_at || '').localeCompare(c.taken_at || ''));
  return html`<div>
    ${sectionHead(
      'Photos (' + photos.length + ')',
      html`<button
        class="btn btn-emerald-soft btn-xs"
        data-action="open-photo-upload"
        data-batch="${b.id}"
        data-strain="${b.strain_id || ''}"
      >
        + Upload photo
      </button>`,
    )}
    ${
      photos.length
        ? html`<div class="row">
            ${photos.map(
              (p) =>
                html`<button
                  type="button"
                  class="thumb-btn"
                  data-action="open-lightbox"
                  data-id="${p.id}"
                  aria-label="${photoLabel(p)}"
                >
                  <img
                    loading="lazy"
                    decoding="async"
                    src="${p.thumbnail_url || p.data_url}"
                    alt=""
                    class="batch-thumb"
                  />
                </button>`,
            )}
          </div>`
        : empty('No photos linked.')
    }
  </div>`;
}

function notesHtml(b: Batch): SafeHtml {
  const notes = state.notes.filter((n) => n.batch_id === b.id);
  return html`<div>
    ${sectionHead(
      'Lab notes (' + notes.length + ')',
      html`<button
        class="btn btn-emerald-soft btn-xs"
        data-action="open-note-modal"
        data-batch="${b.id}"
        data-strain="${b.strain_id || ''}"
      >
        + Add note
      </button>`,
    )}
    ${
      notes.length
        ? html`<div class="stack u-gap-8">
            ${notes.map(
              (n) =>
                html`<div class="card card-pad u-pad-10-12 u-inset">
                  <div class="row-between">
                    <strong class="u-label">${n.title}</strong>
                    <button class="btn-ghost btn-xs" data-action="open-note-modal" data-id="${n.id}">Edit</button>
                  </div>
                  <div class="md u-label u-mt-4 u-muted">${renderMarkdown(n.content, n.id)}</div>
                </div>`,
            )}
          </div>`
        : empty('No notes linked.')
    }
  </div>`;
}

export function openBatchDetailModal(batchId: string | null | undefined) {
  const b = getBatch(batchId);
  if (!b) return;
  openModal(
    html`${headHtml(b)}
      <div class="modal-body">
        ${riskBannerHtml(b)} ${relativesCardHtml(b)} ${batchSourceInfoHtml(b)} ${colonizationCardHtml(b)}
        ${editFormHtml(b)} ${timelineCardHtml(b)} ${remindersCardHtml(b)} ${harvestsHtml(b)} ${photosHtml(b)}
        ${notesHtml(b)}
      </div>`,
    'lg',
  );
}

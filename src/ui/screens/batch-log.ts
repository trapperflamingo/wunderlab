import { view } from '../view';
import { fillNames, who } from '../labs';
import { isBatchOpen, milestoneLabel } from '../../lab/timeline';
import { isBulk, isFruiting, stageLabel } from '../../lab/stages';
import { customValuesHtml } from '../custom-fields-ui';
import { contamKey, visibleItems } from '../../lab/lists';
import { listLabel } from '../list-options';
import { firstPage, moreButton } from '../pager';
import { recentBatches } from '../../lab/recent';
import { byId } from '../dom';
import { formatDate } from '../../core/format';
import { html, setHtml, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { getBatch, getStrain } from '../../data/lookups';
import { state } from '../../data/state';
import { Batch } from '../../core/types';

/* ---------- Batch log screen ---------- */
function openForLog(b: Batch) {
  return isBatchOpen(b) || (b.status === 'harvested' && isBulk(b.stage));
}
function logStatusText(b: Batch) {
  let t = stageLabel(b.stage) + ' · ' + (b.status === 'contaminated' ? 'contaminated' : b.status);
  if (b.status === 'active' && Number(b.colonization_pct)) t += ' · ' + Number(b.colonization_pct) + '%';
  return t;
}
function logListHtml(): SafeHtml {
  const q = (view.logSearch || '').trim().toLowerCase();
  const list = state.batches
    .filter((b) => (q ? String(b.batch_code).toLowerCase().indexOf(q) >= 0 : openForLog(b)))
    .sort((a, b) => String(a.batch_code).localeCompare(String(b.batch_code)));
  if (!list.length) return html`<div class="empty-state">${q ? 'No batch code matches.' : 'No open batches.'}</div>`;
  const recent = q ? [] : recentBatches().filter(openForLog).slice(0, 3);
  const row = (b: Batch) => {
    const s = getStrain(b.strain_id);
    return html`<button class="log-row" data-key="${b.id}" data-action="log-pick" data-id="${b.id}">
      <strong class="mono">${b.batch_code}</strong><span>${(s ? s.strain_code + ' · ' : '') + logStatusText(b)}</span>
    </button>`;
  };
  return html`${
    recent.length > 0 &&
    html`<div class="field-label">Recent</div>
      ${recent.map(row)}
      <div class="field-label u-mt-8">All open batches</div>`
  }${firstPage('log-list', list).map(row)}${moreButton('log-list', list.length)}`;
}
function logButton(
  b: Batch,
  action: string,
  label: string,
  attrs: { val?: string; batch?: string } = {},
  cls = '',
): SafeHtml {
  return html`<button
    class="log-btn ${cls}"
    data-action="${action}"
    data-id="${b.id}"
    ${action === 'log-col' && html` aria-pressed="${cls === 'on' ? 'true' : 'false'}"`}
    ${attrs.val !== undefined && html` data-val="${attrs.val}"`}${attrs.batch !== undefined && html` data-batch="${attrs.batch}"`}
  >
    ${label}
  </button>`;
}

const photoBox = (b: Batch, id: string, label: string, more: SafeHtml = html``): SafeHtml =>
  html`<label class="log-btn"
    >${label}<input
      id="${id}"
      class="file-pick"
      type="file"
      accept="image/*"
      ${more}
      data-action="add-log-photo"
      data-id="${b.id}"
  /></label>`;

/** One-tap changes for a batch. A contaminated one only takes photos and notes. */
function logActionsHtml(b: Batch): SafeHtml {
  if (b.status === 'contaminated')
    return html`<div class="card card-pad">
      Marked
      contaminated${b.contamination_type && html` (${listLabel('contamination_types', contamKey(b.contamination_type))})`}.
      You can still add a photo or note.
    </div>`;
  const btn = (...rest: Parameters<typeof logButton> extends [Batch, ...infer R] ? R : never) => logButton(b, ...rest);
  return html`${
      !isFruiting(b.stage) &&
      html`<div>
        <div class="field-label">Colonization</div>
        <div class="log-grid four">
          ${[25, 50, 75, 100].map((p) =>
            btn(
              'log-col',
              p + '%',
              { val: String(p) },
              (p === 100 ? b.status !== 'active' : Number(b.colonization_pct) === p) ? 'on' : '',
            ),
          )}
        </div>
      </div>`
    }
    <div class="log-grid">
      ${!isFruiting(b.stage) ? btn('log-fruit', 'Moved to fruiting') : btn('log-pins', 'Pins showing')}${btn('open-harvest-modal', 'Harvest', { batch: b.id })}
    </div>
    <div>
      <div class="field-label">Contaminated</div>
      <div class="log-grid">
        ${visibleItems('contamination_types').map((c) => btn('log-contam', c.label, { val: c.key }, 'bad'))}
      </div>
    </div>`;
}

function recentHtml(b: Batch): SafeHtml | false {
  const recent = (Array.isArray(b.timeline) ? b.timeline : []).slice(-5).reverse();
  return (
    recent.length > 0 &&
    html`<div class="card card-pad">
      <div class="field-label">Recent</div>
      ${recent.map(
        (e) =>
          html`<div class="row-between log-recent">
            <span>${e.label && e.type === 'custom' ? e.label : milestoneLabel(e, b)}</span
            ><span class="u-muted">${formatDate(e.at)}${who(e.by)}</span>
          </div>`,
      )}
    </div>`
  );
}

/** The list to pick a batch from, narrowed while typing. */
function renderLogPicker(el: HTMLInputElement): void {
  drawScreen(
    el,
    html`<div class="log-screen">
      <h2 class="page-title">Batch log</h2>
      <input
        id="log-search"
        class="input log-input"
        type="search"
        autocomplete="off"
        placeholder="Find batch code"
        value="${view.logSearch || ''}"
      />
      <div id="log-list" class="log-list">${logListHtml()}</div>
    </div>`,
  );
  byId('log-search').oninput = (ev) => {
    view.logSearch = (ev.target as HTMLInputElement).value;
    setHtml(byId('log-list'), logListHtml());
  };
}

export function renderBatchLog(el: HTMLInputElement) {
  const b = view.logBatchId ? getBatch(view.logBatchId) : null;
  if (!b) return renderLogPicker(el);
  const old = el.querySelector<HTMLTextAreaElement>('#log-note');
  const draft = old && old.getAttribute('data-batch') === b.id ? old.value : '';
  const s = getStrain(b.strain_id);
  drawScreen(
    el,
    html`<div class="log-screen">
      <button class="btn btn-secondary btn-sm" data-action="log-back">← All batches</button>
      <div>
        <h2 class="page-title mono">${b.batch_code}</h2>
        <p class="page-sub">${(s ? s.species + ' · ' : '') + logStatusText(b)}</p>
        ${customValuesHtml('batches', b)}
      </div>
      ${logActionsHtml(b)}
      <div class="log-grid">
        ${photoBox(b, 'log-camera', 'Take photo', html`capture="environment"`)}${photoBox(b, 'log-photo', 'Choose photo')}
      </div>
      <div class="row u-nowrap">
        <input
          id="log-note"
          class="input log-input"
          maxlength="500"
          placeholder="Quick note"
          data-batch="${b.id}"
        />${logButton(b, 'log-note-save', 'Save', {}, 'narrow')}
      </div>
      ${recentHtml(b)}
      <button class="btn btn-secondary btn-sm" data-action="open-batch-detail" data-id="${b.id}">Full details</button>
    </div>`,
  );
  byId('log-note') && (byId('log-note').value = draft);
  setTimeout(fillNames, 0);
}

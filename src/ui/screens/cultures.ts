import { modalFoot, modalHead, modalTop, saveButton } from '../components/form-parts';
import { customInputsHtml, customValuesHtml } from '../custom-fields-ui';
import { byId } from '../dom';
import {
  CULTURE_SOURCES,
  CULTURE_STATUS,
  CULTURE_TYPES,
  cultureType,
  SENESCENCE_AT,
  cultureBatchStats,
  cultureHealth,
  cultureTrail,
  getCulture,
} from '../../lab/cultures-recipes';
import { formatDate, todayISO } from '../../core/format';
import { flag, html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { formatWeight } from '../../lab/units';
import { getStrain } from '../../data/lookups';
import { openModal, showToast } from '../feedback';
import { svg } from '../icons';
import { openStrainModal } from './strain-modal';
import { state } from '../../data/state';
import { view } from '../view';
import { Culture } from '../../core/types';

/* ---------- Culture Library view ---------- */
export function renderCultures(el: HTMLInputElement) {
  const f = view.cultureFilter;
  const list = state.cultures
    .filter((c) => {
      if (f.strainId !== 'all' && c.strain_id !== f.strainId) return false;
      if (f.type !== 'all' && c.type !== f.type) return false;
      if (f.status === 'active' && c.status !== 'active') return false;
      return true;
    })
    .sort((a, c) => (c.created_at || '').localeCompare(a.created_at || ''));
  const active = state.cultures.filter((c) => c.status === 'active');
  const attention = active.filter((c) => cultureHealth(c).level !== 'ok');

  const kpi = (label: string, color: string, icon: string, val: number, valCls: string, sub: string) =>
    html`<div class="kpi-card">
      <div class="kpi-top"><span>${label}</span><span style="color:${color}">${svg(icon)}</span></div>
      <div class="kpi-val ${valCls}">${val}</div>
      <div class="kpi-sub">${sub}</div>
    </div>`;
  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Culture library</h2>
          <p class="page-sub">
            Spore syringes, prints, liquid cultures, plates and slants with age, source and transfer count.
          </p>
        </div>
        <button class="btn btn-primary btn-sm" data-action="open-culture-modal">
          ${svg('plus', 'sm')} New culture
        </button>
      </div>
      <div class="grid-3">
        ${kpi('Active cultures', 'var(--cyan-hi)', 'flask', active.length, 'emerald', state.cultures.length + ' in the library')}
        ${kpi('Need attention', 'var(--amber-hi)', 'alert', attention.length, attention.length ? 'amber' : '', 'Aging, expired or transferred ' + SENESCENCE_AT + '+ times')}
        ${kpi('Batches started', 'var(--sky-hi, #38bdf8)', 'git-branch', state.batches.filter((b) => b.culture_id).length, '', 'Root batches linked to a culture')}
      </div>
      <div class="row-between">
        <div class="row">
          <select class="select select-sm u-w-auto" data-action="filter-cul-strain" aria-label="Strain">
            <option value="all">All strains</option>
            ${state.strains.map((s) => html`<option value="${s.id}" ${flag(f.strainId === s.id, 'selected')}>${s.strain_code}</option>`)}</select
          ><select class="select select-sm u-w-auto" data-action="filter-cul-type" aria-label="Type">
            <option value="all">All types</option>
            ${Object.keys(CULTURE_TYPES).map((k) => html`<option value="${k}" ${flag(f.type === k, 'selected')}>${CULTURE_TYPES[k].label}</option>`)}
          </select>
        </div>
        <label class="row u-label u-muted u-gap-8 u-click"
          ><input
            class="u-tick-cyan"
            type="checkbox"
            data-action="filter-cul-active"
            ${flag(f.status === 'active', 'checked')}
          />
          Active only</label
        >
      </div>
      ${
        list.length === 0
          ? html`<div class="card">
              <div class="empty-state">
                ${state.cultures.length ? 'No cultures match these filters.' : 'No cultures yet. Add your first spore syringe, print or plate.'}
              </div>
            </div>`
          : html`<div class="cul-grid">${list.map(cultureCardHtml)}</div>`
      }
    </div>`,
  );
}
const statusPillHtml = (c: Culture) =>
  html`<span class="pill ${CULTURE_STATUS[c.status] || 'pill-slate'} u-capital">${c.status}</span>`;
const flagsHtml = (flags: { cls: string; text: string }[]) =>
  flags.map((fl) => html`<span class="pill ${fl.cls}">${fl.text}</span>`);

function cultureCardHtml(c: Culture): SafeHtml {
  const s = getStrain(c.strain_id);
  const h = cultureHealth(c);
  const st = cultureBatchStats(c);
  const t = cultureType(c.type);
  const parent = c.parent_culture_id ? getCulture(c.parent_culture_id) : null;
  const barCls = h.level === 'bad' ? 'rose' : h.level === 'warn' ? 'amber' : '';
  return html`<div class="card card-pad cul-card" data-key="${c.id}">
    <div class="cul-head">
      <div class="u-min-0">
        <div class="row">
          <button class="btn-ghost mono cul-code" data-action="open-culture-detail" data-id="${c.id}">${c.code}</button
          >${s && html`<span class="pill pill-emerald">${s.strain_code}</span>`}
        </div>
        <div class="u-label u-muted u-mt-4">
          ${t.label} · P${Number(c.transfer_count) || 0} ·
          ${CULTURE_SOURCES[c.source_type || ''] || 'Other'}${c.source_detail ? ' (' + c.source_detail + ')' : ''}
        </div>
      </div>
      ${statusPillHtml(c)}
    </div>
    <div class="u-mt-12">
      <div class="row-between u-label u-muted u-mb-5">
        <span>Age ${h.age} d</span><span>Shelf life ${h.shelf} d</span>
      </div>
      <div class="prog-track">
        <div class="prog-fill ${barCls}" style="width:${(c.status === 'active' ? h.pct : 0).toFixed(1)}%"></div>
      </div>
    </div>
    ${h.flags.length > 0 && html`<div class="row u-mt-10 u-gap-6">${flagsHtml(h.flags)}</div>`}
    <div class="cul-meta">
      <div><span>Made</span><strong>${formatDate(c.created_at)}</strong></div>
      <div><span>Stored</span><strong>${c.location || '—'}</strong></div>
      <div>
        <span>Batches</span
        ><strong>${st.total}${st.contam > 0 && html` <em class="u-red u-upright">(${st.contam} contam.)</em>`}</strong>
      </div>
    </div>
    ${customValuesHtml('cultures', c)}
    ${parent && html`<div class="u-label u-dim u-mt-8">From <button class="btn-ghost btn-xs mono u-pad-0-2 u-muted" data-action="open-culture-detail" data-id="${parent.id}">${parent.code}</button></div>`}
    <div class="row cul-actions">
      ${c.status === 'active' && html`<button class="btn btn-emerald-soft btn-xs" data-action="culture-start-batch" data-id="${c.id}">${svg('plus', 'sm')} Start batch</button><button class="btn btn-secondary btn-xs" data-action="culture-transfer" data-id="${c.id}">${svg('git-branch', 'sm')} Transfer</button>`}<button
        class="btn btn-secondary btn-xs"
        data-action="open-culture-detail"
        data-id="${c.id}"
      >
        Details
      </button>
    </div>
  </div>`;
}
/** What the window starts with: the culture being edited, or the one transferred from. */
function cultureStart(ex: Culture | null, parent: Culture | null) {
  const strainId = ex
    ? ex.strain_id
    : parent
      ? parent.strain_id
      : view.cultureFilter.strainId !== 'all'
        ? view.cultureFilter.strainId
        : state.strains[0].id;
  const type = ex
    ? ex.type
    : parent
      ? parent.type === 'spore_syringe' || parent.type === 'spore_print'
        ? 'agar'
        : parent.type
      : 'spore_syringe';
  const srcType = ex ? ex.source_type : parent ? 'transfer' : 'vendor';
  const pcount = ex ? Number(ex.transfer_count) || 0 : parent ? (Number(parent.transfer_count) || 0) + 1 : 0;
  const code = ex ? ex.code : nextCultureCode(strainId, type);
  const status = ex ? ex.status : 'active';
  return { strainId, type, srcType, pcount, code, status };
}

function cultureIdentityHtml(ex: Culture | null, parent: Culture | null): SafeHtml {
  const { strainId, type, srcType, pcount, code } = cultureStart(ex, parent);
  return html`<div class="grid-2">
      <div>
        <label class="field-label" for="cul-code">Culture code</label
        ><input id="cul-code" class="input mono" required value="${code}" />
      </div>
      <div>
        <label class="field-label" for="cul-strain">Strain</label
        ><select id="cul-strain" class="select" ${flag(parent, 'disabled')}>
          ${state.strains.map((s) => html`<option value="${s.id}" ${flag(s.id === strainId, 'selected')}>${s.strain_code} — ${s.species}</option>`)}
        </select>
      </div>
    </div>
    <div class="grid-3">
      <div>
        <label class="field-label" for="cul-type">Type</label
        ><select id="cul-type" class="select">
          ${Object.keys(CULTURE_TYPES).map((k) => html`<option value="${k}" ${flag(k === type, 'selected')}>${CULTURE_TYPES[k].label}</option>`)}
        </select>
      </div>
      <div>
        <label class="field-label" for="cul-src">Source</label
        ><select id="cul-src" class="select">
          ${Object.keys(CULTURE_SOURCES).map((k) => html`<option value="${k}" ${flag(k === srcType, 'selected')}>${CULTURE_SOURCES[k]}</option>`)}
        </select>
      </div>
      <div>
        <label class="field-label" for="cul-p">Transfers (P#)</label
        ><input id="cul-p" type="number" inputmode="decimal" min="0" class="input mono" value="${pcount}" />
      </div>
    </div>
    <div class="grid-2">
      <div>
        <label class="field-label" for="cul-src-detail">Source details</label
        ><input
          id="cul-src-detail"
          class="input"
          placeholder="Vendor, lot number, where it was found"
          value="${ex ? ex.source_detail || '' : parent ? 'From ' + parent.code : ''}"
        />
      </div>
      <div>
        <label class="field-label" for="cul-loc">Storage location</label
        ><input
          id="cul-loc"
          class="input"
          placeholder="e.g. Fridge, shelf 2"
          value="${ex ? ex.location || '' : parent ? parent.location || '' : ''}"
        />
      </div>
    </div>`;
}

function cultureDetailsHtml(ex: Culture | null, parent: Culture | null): SafeHtml {
  const { type, status } = cultureStart(ex, parent);
  return html`<div class="grid-4">
      <div>
        <label class="field-label" for="cul-date">Made / received</label
        ><input
          id="cul-date"
          type="date"
          class="input mono"
          required
          value="${ex ? String(ex.created_at).slice(0, 10) : todayISO()}"
        />
      </div>
      <div>
        <label class="field-label" for="cul-shelf">Shelf life (days)</label
        ><input
          id="cul-shelf"
          type="number"
          inputmode="decimal"
          min="1"
          class="input mono"
          placeholder="${cultureType(type).shelf}"
          value="${ex && ex.shelf_days ? ex.shelf_days : ''}"
        />
      </div>
      <div>
        <label class="field-label" for="cul-amount">Amount</label
        ><input id="cul-amount" class="input" placeholder="e.g. 10 mL" value="${ex ? ex.amount || '' : ''}" />
      </div>
      <div>
        <label class="field-label" for="cul-status">Status</label
        ><select id="cul-status" class="select">
          ${Object.keys(CULTURE_STATUS).map((k) => html`<option class="u-capital" value="${k}" ${flag(status === k, 'selected')}>${k}</option>`)}
        </select>
      </div>
    </div>
    <div>
      <label class="field-label" for="cul-notes">Notes</label
      ><textarea
        id="cul-notes"
        class="textarea"
        rows="2"
        placeholder="Growth pattern, sectoring, anything worth remembering"
      >
${ex ? ex.notes || '' : ''}</textarea>
    </div>
    <div class="field-hint">
      Leave shelf life blank to use the default for the type (syringe 180, print 730, LC 120, plate 60, slant 365 days).
    </div>`;
}

/** Keeps the code and usual shelf life in step with the type and strain, until a code is typed. */
function wireCultureForm(ex: Culture | null): void {
  const typeSel = byId('cul-type');
  const strainSel = byId('cul-strain');
  const codeIn = byId('cul-code');
  let touched = !!ex;
  codeIn.addEventListener('input', () => {
    touched = true;
  });
  const regen = () => {
    byId('cul-shelf').placeholder = String(cultureType(typeSel.value).shelf);
    if (!touched) codeIn.value = nextCultureCode(strainSel.value, typeSel.value);
  };
  typeSel.addEventListener('change', regen);
  strainSel.addEventListener('change', regen);
}

export function openCultureModal(id: string | null | undefined, opts?: { parentId?: string | null }) {
  const ex = id ? getCulture(id) : null;
  const parentId = opts?.parentId || ex?.parent_culture_id;
  const parent = parentId ? getCulture(parentId) : null;
  if (!state.strains.length) {
    showToast('Add a strain first.', 'error');
    openStrainModal();
    return;
  }
  openModal(
    html`${modalHead(
        ex ? 'Edit culture' : parent ? 'Transfer culture' : 'New culture',
        parent &&
          html`<div class="u-label u-muted">
            From <strong class="mono">${parent.code}</strong> (P${Number(parent.transfer_count) || 0})
          </div>`,
      )}
      <form
        class="modal-body"
        data-form="culture"
        data-id="${ex ? ex.id : ''}"
        data-parent="${parent ? parent.id : ''}"
      >
        ${cultureIdentityHtml(ex, parent)} ${cultureDetailsHtml(ex, parent)} ${customInputsHtml('cultures', ex)}
        ${modalFoot(saveButton(ex ? 'Save culture' : parent ? 'Create transfer' : 'Add culture'))}
      </form>`,
  );
  wireCultureForm(ex);
}
function nextCultureCode(strainId: string | null | undefined, type: string) {
  const s = getStrain(strainId);
  const prefix = (s ? s.strain_code : 'CUL') + '-' + cultureType(type).abbr;
  let max = 0;
  state.cultures.forEach((c) => {
    if (c.code && c.code.indexOf(prefix) === 0) {
      const n = parseInt(c.code.slice(prefix.length), 10);
      if (!isNaN(n)) max = Math.max(max, n);
    }
  });
  return prefix + String(max + 1).padStart(2, '0');
}
export function openCultureDetailModal(id: string | null | undefined) {
  const c = getCulture(id);
  if (!c) return;
  const s = getStrain(c.strain_id);
  const h = cultureHealth(c);
  const st = cultureBatchStats(c);
  const trail = cultureTrail(c);
  const kids = state.cultures.filter((x) => x.parent_culture_id === c.id);
  const t = cultureType(c.type);
  openModal(
    html`${modalTop(
        html`<div>
          <div class="row">
            <span class="pill pill-slate mono">P${Number(c.transfer_count) || 0}</span>
            <h3 class="modal-title mono">${c.code}</h3>
            ${s && html`<span class="pill pill-emerald">${s.strain_code}</span>`}${statusPillHtml(c)}
          </div>
          <div class="row u-mt-6 u-label u-muted">
            ${trail.map((x, i) => html`<button class="btn-ghost btn-xs mono" style="padding:1px 4px;color:${x.id === c.id ? 'var(--cyan-hi)' : 'var(--muted)'}" data-action="open-culture-detail" data-id="${x.id}">P${Number(x.transfer_count) || 0} ${x.code}</button>${i < trail.length - 1 && html`<span>→</span>`}`)}
          </div>
        </div>`,
      )}
      <div class="modal-body">
        <div class="card card-pad u-inset">
          <div class="cul-meta u-mt-0">
            <div><span>Type</span><strong>${t.label}</strong></div>
            <div><span>Source</span><strong>${CULTURE_SOURCES[c.source_type || ''] || 'Other'}</strong></div>
            <div><span>Made</span><strong>${formatDate(c.created_at)}</strong></div>
            <div><span>Age</span><strong>${h.age} of ${h.shelf} days</strong></div>
            <div><span>Stored</span><strong>${c.location || '—'}</strong></div>
            <div><span>Amount</span><strong>${c.amount || '—'}</strong></div>
          </div>
          ${c.source_detail && html`<div class="u-label u-muted u-mt-10">${c.source_detail}</div>`}
          ${h.flags.length > 0 && html`<div class="row u-mt-10 u-gap-6">${flagsHtml(h.flags)}${Number(c.transfer_count) >= SENESCENCE_AT && html`<span class="u-label u-muted">Repeated transfers can weaken a culture. Consider going back to an earlier one.</span>`}</div>`}
          ${c.notes && html`<p class="u-lead-10 u-label u-keep-lines">${c.notes}</p>`}
        </div>
        <div class="card">
          <div class="card-head">
            <h3 class="card-title">Batches from this culture</h3>
            <span class="u-label u-muted"
              >${st.total} incl. children · ${st.pct.toFixed(0)}% contaminated · ${formatWeight(st.wet)} harvested</span
            >
          </div>
          ${
            st.direct.length
              ? html`<div class="card-pad row u-gap-8">
                  ${st.direct.map((b) => html`<button class="btn btn-secondary btn-xs mono" data-action="open-batch-detail" data-id="${b.id}">${b.batch_code}</button>`)}
                </div>`
              : html`<div class="empty-state">No batches started from this culture yet.</div>`
          }
        </div>
        ${
          kids.length > 0 &&
          html`<div class="card">
            <div class="card-head"><h3 class="card-title">Transfers made from it</h3></div>
            <div class="card-pad row u-gap-8">
              ${kids.map((k) => html`<button class="btn btn-secondary btn-xs mono" data-action="open-culture-detail" data-id="${k.id}">P${Number(k.transfer_count) || 0} ${k.code}</button>`)}
            </div>
          </div>`
        }
        <div class="modal-foot u-between">
          <button type="button" class="btn btn-rose-soft btn-sm" data-action="delete-culture" data-id="${c.id}">
            ${svg('trash', 'sm')} Delete
          </button>
          <div class="row">
            ${c.status === 'active' && html`<button class="btn btn-secondary btn-sm" data-action="culture-transfer" data-id="${c.id}">Transfer</button><button class="btn btn-emerald-soft btn-sm" data-action="culture-start-batch" data-id="${c.id}">Start batch</button>`}<button
              class="btn btn-primary btn-sm"
              data-action="open-culture-modal"
              data-id="${c.id}"
            >
              ${svg('edit', 'sm')} Edit
            </button>
          </div>
        </div>
      </div>`,
    'lg',
  );
}

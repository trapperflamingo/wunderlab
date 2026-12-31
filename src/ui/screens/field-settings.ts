// Settings card: the lab's own fields on batches, harvests and cultures.
import { badField, rowError } from '../form-help';
import { nameProblem } from '../../lab/lists';
import type { CustomField } from '../../core/types';
import {
  FIELD_TARGETS,
  FIELD_TYPES,
  MAX_FIELDS,
  MAX_LABEL,
  MAX_UNIT,
  MEASURES,
  MEASURE_LABELS,
  TARGET_LABELS,
  TYPE_LABELS,
  allFields,
  fieldUsage,
} from '../../lab/custom-fields';
import { flag, html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { badges, footer, value } from './rule-settings';

const dis = (b: boolean) => flag(b, 'disabled');

/** A field's place in the settings, and what is known about it. */
interface Row {
  f: CustomField;
  /** Its place among all fields, and among those of its kind. */
  idx: number;
  pos: number;
  count: number;
  /** Records with a value for it. */
  used: number;
  saved: boolean;
}
const act = (r: Row, action: string) => html`data-action="${action}" data-idx="${r.idx}"`;
const keyOf = (r: Row, part: string) => 'fld:' + part + ':' + r.f.id;

const fixedRow = (f: CustomField): SafeHtml =>
  html`<li data-key="${f.id}" class="set-item${f.hidden ? ' is-hidden' : ''}">
    <span class="set-label-text">${f.label}</span>
    <span class="set-used"
      >${TYPE_LABELS[f.type]}${
        f.measure ? ' (' + MEASURE_LABELS[f.measure].toLowerCase() + ')' : f.unit ? ' (' + f.unit + ')' : ''
      }</span
    >
  </li>`;

/** The type can be chosen until the field is first saved. */
const typeHtml = (r: Row): SafeHtml =>
  r.saved
    ? html`<span class="pill pill-slate" title="The type is fixed once a field is saved"
        >${TYPE_LABELS[r.f.type]}</span
      >`
    : html`<select
        class="select select-sm fld-type"
        ${act(r, 'fld-type')}
        data-key="${keyOf(r, 'type')}"
        aria-label="Type"
      >
        ${FIELD_TYPES.map((t) => html`<option value="${t}" ${flag(t === r.f.type, 'selected')}>${TYPE_LABELS[t]}</option>`)}
      </select>`;

/** For numbers: what they measure, or else their unit. */
function numberHtml(r: Row): SafeHtml | false {
  const { f, used, saved } = r;
  if (f.type !== 'number') return false;
  return html`${
    saved && used > 0
      ? html`<span class="rem-small" title="Fixed once the field has values"
          >measures ${f.measure ? MEASURE_LABELS[f.measure].toLowerCase() : 'nothing in particular'}</span
        >`
      : html`<span class="rem-small">measures</span>
          <select
            class="select select-sm fld-measure"
            ${act(r, 'fld-measure')}
            data-key="${keyOf(r, 'measure')}"
            aria-label="Measures"
          >
            <option value="" ${flag(!f.measure, 'selected')}>Nothing in particular</option>
            ${MEASURES.map(
              (m) => html`<option value="${m}" ${flag(f.measure === m, 'selected')}>${MEASURE_LABELS[m]}</option>`,
            )}
          </select>`
  }
  ${
    !f.measure &&
    html`<span class="rem-small">unit</span>
      <input
        class="input input-sm rem-num"
        ${act(r, 'fld-unit')}
        data-key="${keyOf(r, 'unit')}"
        value="${f.unit || ''}"
        maxlength="${MAX_UNIT}"
        placeholder="e.g. %"
        aria-label="Unit"
      />`
  }`;
}

function choicesHtml(r: Row): SafeHtml | false {
  const { f } = r;
  if (f.type !== 'choice') return false;
  const optErrId = 'fld-opt-err-' + f.id;
  const optProblem = !(f.options || []).some((o) => o.trim()) ? 'Add at least one choice, one per line.' : '';
  return html`<label class="rem-small" for="${'fld-opt-' + f.id}">Choices, one per line</label>
    <textarea
      id="${'fld-opt-' + f.id}"
      class="textarea fld-options"
      rows="${Math.min(6, Math.max(2, (f.options || []).length + 1))}"
      ${act(r, 'fld-options')}
      data-key="${keyOf(r, 'options')}"
      ${badField(optErrId, optProblem)}
    >
${(f.options || []).join('\n')}</textarea>
    ${rowError(optErrId, optProblem)}`;
}

function rowButtonsHtml(r: Row): SafeHtml {
  const { f, pos, count, used } = r;
  const iconBtn = (action: string, icon: string, label: string, disabled = false) =>
    html`<button
      type="button"
      class="icon-btn"
      ${act(r, action)}
      aria-label="${label}"
      title="${label}"
      ${dis(disabled)}
    >
      ${svg(icon, 'sm')}
    </button>`;
  return html`<span class="set-actions">
    ${iconBtn('fld-up', 'arrow-up', 'Move up', pos === 0)}
    ${iconBtn('fld-down', 'arrow-down', 'Move down', pos === count - 1)}
    ${iconBtn('fld-hide', f.hidden ? 'eye-off' : 'eye', f.hidden ? 'Show in forms' : 'Hide from forms')}
    ${used ? iconBtn('fld-remove', 'trash', 'In use: hide it instead', true) : iconBtn('fld-remove', 'trash', 'Remove')}
  </span>`;
}

function fieldRow(r: Row): SafeHtml {
  const { f, used } = r;
  const same = value('custom_fields').fields.filter((x) => x.target === f.target);
  const errId = 'fld-err-' + f.id;
  const problem = nameProblem(
    same,
    same.findIndex((x) => x.id === f.id),
  );
  return html`<li data-key="${f.id}" class="rem-rule fld-row${f.hidden ? ' is-hidden' : ''}">
    <div class="rem-top">
      <input
        class="input input-sm rem-title"
        ${act(r, 'fld-label')}
        data-key="${keyOf(r, 'label')}"
        value="${f.label}"
        maxlength="${MAX_LABEL}"
        placeholder="Field name"
        aria-label="Field name"
        ${badField(errId, problem)}
      />
      ${typeHtml(r)}
    </div>
    ${rowError(errId, problem)}
    <div class="rem-when">
      ${numberHtml(r)}
      ${
        f.target !== 'cultures' &&
        html`<label class="rem-small rem-until"
          ><input
            type="checkbox"
            ${act(r, 'fld-table')}
            data-key="${keyOf(r, 'table')}"
            ${flag(f.in_table, 'checked')}
          />
          show as a table column</label
        >`
      }
      <span class="set-used fld-used">${used ? used + (used === 1 ? ' record' : ' records') : 'unused'}</span>
      ${rowButtonsHtml(r)}
    </div>
    ${choicesHtml(r)}
  </li>`;
}

export function fieldsCardHtml(edit: boolean): SafeHtml {
  const fields = value('custom_fields').fields;
  const savedIds = new Set(allFields().map((f) => f.id));
  const used = fieldUsage();
  return html`<section class="card card-pad set-card" id="set-fields">
    <div class="row-between">
      <div>
        <h3 class="card-title">Your own fields</h3>
        <p class="set-explain">
          Extra things to record, such as room, shelf, moisture % or "supplemented". They appear in the forms, can be
          table columns, and choice and yes/no batch fields can group results in Analytics. A field's type is fixed once
          saved; one in use can be hidden but not removed, and its values are kept.
        </p>
      </div>
      ${badges('custom_fields', allFields().length > 0, ['In use', 'None yet'])}
    </div>
    ${FIELD_TARGETS.map((t) => {
      const rows = fields.map((f, i) => ({ f, i })).filter((x) => x.f.target === t);
      return html`<div class="rem-stage">
        <div class="field-label">${TARGET_LABELS[t]}</div>
        <ul class="set-list">
          ${
            rows.length
              ? rows.map(({ f, i }, pos) =>
                  edit
                    ? fieldRow({
                        f,
                        idx: i,
                        pos,
                        count: rows.length,
                        used: used.get(f.id) || 0,
                        saved: savedIds.has(f.id),
                      })
                    : fixedRow(f),
                )
              : html`<li class="set-used">No fields yet.</li>`
          }
        </ul>
        ${
          edit &&
          html`<button
            type="button"
            class="btn btn-ghost btn-sm rem-add"
            data-action="fld-add"
            data-target="${t}"
            ${dis(rows.length >= MAX_FIELDS)}
          >
            ${svg('plus', 'sm')} Add a field
          </button>`
        }
      </div>`;
    })}
    ${edit && footer('custom_fields', false, false)}
  </section>`;
}

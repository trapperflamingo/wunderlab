// Inputs and displays for the lab's own fields, shared by every form.
import type { BaseRecord, CustomField, CustomValue, FieldTarget } from '../core/types';
import type { TypedAmount } from '../core/measure';
import { fieldsFor, mergeValues, tableFields, valueText } from '../lab/custom-fields';
import { flag, html, type SafeHtml } from './html';
import { DEVICE_UNITS, readUnitBox, unitBoxHtml } from './unit-box';

const NAME = 'cf:';

function input(f: CustomField, v: CustomValue | undefined, typed?: TypedAmount): SafeHtml {
  const name = NAME + f.id;
  const id = 'cf-' + f.id;
  switch (f.type) {
    case 'number':
      if (f.measure)
        return unitBoxHtml({
          id,
          name,
          box: 'field.' + f.id,
          kind: f.measure,
          ...DEVICE_UNITS[f.measure],
          base: typeof v === 'number' ? v : null,
          typed,
          inputClass: 'input-sm',
          label: f.label,
        });
      return html`<span class="cf-num"
        ><input
          id="${id}"
          name="${name}"
          type="number"
          inputmode="decimal"
          step="any"
          class="input input-sm"
          value="${v === undefined ? '' : String(v)}"
        />${f.unit && html`<span class="cf-unit">${f.unit}</span>`}</span
      >`;
    case 'date':
      return html`<input
        id="${id}"
        name="${name}"
        type="date"
        class="input input-sm"
        value="${v === undefined ? '' : String(v)}"
      />`;
    case 'yesno':
      return html`<select id="${id}" name="${name}" class="select select-sm">
        <option value="" ${flag(v === undefined, 'selected')}>—</option>
        <option value="yes" ${flag(v === true, 'selected')}>Yes</option>
        <option value="no" ${flag(v === false, 'selected')}>No</option>
      </select>`;
    case 'choice': {
      const opts = [...(f.options || [])];
      // A value from before the choices changed stays offered, so saving never drops it.
      if (typeof v === 'string' && v && !opts.includes(v)) opts.push(v);
      return html`<select id="${id}" name="${name}" class="select select-sm">
        <option value="">—</option>
        ${opts.map((o) => html`<option value="${o}" ${flag(o === v, 'selected')}>${o}</option>`)}
      </select>`;
    }
    default:
      return html`<input
        id="${id}"
        name="${name}"
        type="text"
        maxlength="200"
        class="input input-sm"
        value="${v === undefined ? '' : String(v)}"
      />`;
  }
}

/** Inputs for a kind of record's fields, or '' when the lab has none. */
export function customInputsHtml(target: FieldTarget, rec?: BaseRecord | null): SafeHtml {
  const fields = fieldsFor(target);
  if (!fields.length) return html``;
  const values = (rec && rec.custom) || {};
  return html`<div class="cf-grid">
    ${fields.map(
      (f) =>
        html`<div class="cf-field">
          <label class="field-label" for="${'cf-' + f.id}">${f.label}</label
          >${input(f, values[f.id], rec?.typed?.[NAME + f.id])}
        </div>`,
    )}
  </div>`;
}

/** The record's custom values after the form, keeping values of fields not shown. */
export function readCustomInputs(
  form: HTMLElement,
  target: FieldTarget,
  existing?: Record<string, CustomValue>,
): Record<string, CustomValue> | undefined {
  const input: Record<string, unknown> = {};
  form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name^="' + NAME + '"]').forEach((el) => {
    // A box with its own unit gives grams, millilitres or °C.
    const base = el instanceof HTMLInputElement && el.dataset.unitBox !== undefined ? readUnitBox(el) : undefined;
    input[el.name.slice(NAME.length)] = base === undefined ? el.value : base === null ? '' : String(base);
  });
  return mergeValues(existing, fieldsFor(target), input);
}

/** The unit boxes of measured fields in a form, by typed-amount name ('cf:<id>'). */
export function customTypedBoxes(form: HTMLElement): Record<string, HTMLInputElement> {
  const out: Record<string, HTMLInputElement> = {};
  form.querySelectorAll<HTMLInputElement>('input[data-unit-box][name^="' + NAME + '"]').forEach((el) => {
    out[el.name] = el;
  });
  return out;
}

/** A record's values as "Label: value" pills, for cards and details. */
export function customValuesHtml(target: FieldTarget, rec: BaseRecord): SafeHtml {
  const vals = rec.custom || {};
  const shown = fieldsFor(target).filter((f) => valueText(f, vals[f.id]) !== '');
  if (!shown.length) return html``;
  return html`<div class="cf-values">
    ${shown.map(
      (f) =>
        html`<span class="cf-value"
          ><span>${f.label}</span> ${valueText(f, vals[f.id], rec.typed?.[NAME + f.id])}</span
        >`,
    )}
  </div>`;
}

/** Table header cells for fields shown as columns. */
export function customHeadHtml(target: FieldTarget): SafeHtml {
  return html`${tableFields(target).map((f) => html`<th>${f.label}</th>`)}`;
}

export function customCellsHtml(target: FieldTarget, rec: BaseRecord): SafeHtml {
  const vals = rec.custom || {};
  return html`${tableFields(target).map((f) => html`<td>${valueText(f, vals[f.id], rec.typed?.[NAME + f.id]) || '—'}</td>`)}`;
}

export function customColumnCount(target: FieldTarget): number {
  return tableFields(target).length;
}

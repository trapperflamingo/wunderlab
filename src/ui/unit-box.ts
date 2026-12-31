// A number box with its own unit: the amount is typed in whichever unit the
// person picks from the button at its end, and saved as grams, millilitres or
// °C. Switching the unit converts the amount already there. Each box
// remembers its unit on this device; a box never switched follows the
// device's units (Settings → This device).
import {
  BASE_UNIT,
  UNITS,
  UNITS_OF,
  fromBase,
  isUnit,
  storeRound,
  toBase,
  typedMatches,
  unitKind,
} from '../core/measure';
import type { TypedAmount } from '../core/measure';
import type { MeasureKind } from '../core/measure';
import { boxUnit, prefs, rememberBoxUnit } from '../data/prefs';
import { flag, html, type SafeHtml } from './html';

export interface UnitBoxOptions {
  /** Element id of the input. */
  id: string;
  /** Name the remembered unit is kept under, such as 'harvest.wet'. */
  box: string;
  kind: MeasureKind;
  /** The units this box starts in on a metric or an imperial device. */
  metric: string;
  imperial: string;
  /** Stored value (g, mL, °C) to show, if any. */
  base?: number | null;
  /** An example amount, in base units, shown when the box is empty. */
  exampleBase?: number;
  required?: boolean;
  /** − and + buttons either side. */
  stepper?: boolean;
  /** Extra classes on the input, such as 'input-sm'. */
  inputClass?: string;
  /** Accessible name for the box. */
  label: string;
  /** Form field name, when the form is read by name. */
  name?: string;
  /** The amount as it was last typed: the box reopens in that unit, showing that number. */
  typed?: TypedAmount | null;
}

/** The units a kind of box starts in on a metric or an imperial device. */
export const DEVICE_UNITS: Record<MeasureKind, { metric: string; imperial: string }> = {
  weight: { metric: 'g', imperial: 'oz' },
  volume: { metric: 'mL', imperial: 'fl oz' },
  temperature: { metric: '°C', imperial: '°F' },
};

/** The device's unit for a kind of box. */
function deviceUnit(kind: MeasureKind, metric: string, imperial: string): string {
  const u = prefs().units;
  const imp = kind === 'temperature' ? u.temperature === 'F' : u[kind] === 'imperial';
  return imp ? imperial : metric;
}

/** The unit a box opens in: the one it was last switched to, else the device's. */
function boxStartUnit(box: string, kind: MeasureKind, metric: string, imperial: string): string {
  const saved = boxUnit(box);
  return saved && unitKind(saved) === kind ? saved : deviceUnit(kind, metric, imperial);
}

const shown = (base: number | null | undefined, unit: string): string =>
  base === null || base === undefined || !Number.isFinite(Number(base)) || base === ('' as unknown)
    ? ''
    : String(fromBase(Number(base), unit));

export function unitBoxHtml(o: UnitBoxOptions): SafeHtml {
  const asTyped = typedMatches(o.typed, o.base, o.kind) ? o.typed : null;
  const unit = asTyped ? asTyped.u : boxStartUnit(o.box, o.kind, o.metric, o.imperial);
  const example = o.exampleBase === undefined ? '' : String(fromBase(o.exampleBase, unit));
  const step = (sign: '-' | '+', words: string) =>
    html`<button
      type="button"
      class="stepper-btn"
      data-action="step-input"
      data-target="${o.id}"
      data-delta="${sign}1"
      aria-label="${words} ${o.label.toLowerCase()}"
    >
      ${sign === '-' ? '−' : '+'}
    </button>`;
  const options = UNITS_OF[o.kind].map((u) => html`<option value="${u}" ${flag(u === unit, 'selected')}>${u}</option>`);
  return html`<div class="measure-box${o.stepper ? ' stepper-row' : ''}">
    ${o.stepper && step('-', 'Decrease')}
    <div class="unit-field">
      <input
        id="${o.id}"
        type="number"
        inputmode="decimal"
        min="0"
        step="any"
        class="input mono ${o.stepper ? 'stepper-input ' : ''}${o.inputClass || ''}"
        data-unit-box="${o.box}"
        ${o.name && html` name="${o.name}"`}
        data-kind="${o.kind}"
        data-unit="${unit}"
        ${o.exampleBase !== undefined && html` data-example-base="${o.exampleBase}"`}
        placeholder="${example}"
        value="${asTyped ? String(asTyped.v) : shown(o.base, unit)}"
        aria-label="${o.label}"
        ${flag(o.required, 'required')}
      /><select
        class="unit-pick"
        data-action="unit-pick"
        data-for="${o.id}"
        aria-label="Unit for ${o.label.toLowerCase()}"
      >
        ${options}
      </select>
    </div>
    ${o.stepper && step('+', 'Increase')}
  </div>`;
}

function box(idOrEl: string | HTMLInputElement | null): HTMLInputElement | null {
  const el = typeof idOrEl === 'string' ? (document.getElementById(idOrEl) as HTMLInputElement | null) : idOrEl;
  return el && el.dataset.unitBox !== undefined ? el : null;
}

/** The amount in a box, in grams, millilitres or °C; null when it's empty. */
export function readUnitBox(idOrEl: string | HTMLInputElement | null): number | null {
  const el = box(idOrEl);
  if (!el || el.value.trim() === '') return null;
  const kind = (el.dataset.kind || 'weight') as MeasureKind;
  const v = toBase(Number(el.value), el.dataset.unit || BASE_UNIT[kind]);
  return Number.isFinite(v) ? storeRound(v, kind) : null;
}

/** Switches a box's unit, converting what is in it, and remembers the choice. */
export function switchUnit(el: HTMLInputElement, unit: string): void {
  const from = el.dataset.unit || '';
  if (!isUnit(unit) || unitKind(unit) !== unitKind(from) || unit === from) return;
  if (el.value.trim() !== '' && Number.isFinite(Number(el.value)))
    el.value = String(fromBase(toBase(Number(el.value), from), unit));
  const ex = Number(el.dataset.exampleBase);
  if (el.dataset.exampleBase !== undefined && Number.isFinite(ex)) el.placeholder = String(fromBase(ex, unit));
  el.dataset.unit = unit;
  if (el.dataset.unitBox) rememberBoxUnit(el.dataset.unitBox, unit);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** How far − and + move a box: by its unit's usual step. */
export function stepUnitBox(el: HTMLInputElement, direction: number): boolean {
  const unit = el.dataset.unit;
  if (!unit || !isUnit(unit)) return false;
  const { step, places } = UNITS[unit];
  const f = 10 ** Math.max(places, 2);
  const next = Math.round(((Number(el.value) || 0) + Math.sign(direction) * step) * f) / f;
  el.value = String(unit.startsWith('°') ? next : Math.max(0, next));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/** The amount in a box as typed, in the unit it was typed in; null when empty. */
function readTyped(idOrEl: string | HTMLInputElement | null): TypedAmount | null {
  const el = box(idOrEl);
  if (!el || el.value.trim() === '' || !Number.isFinite(Number(el.value)) || !isUnit(el.dataset.unit)) return null;
  return { v: Number(el.value), u: el.dataset.unit as string };
}

/**
 * A record's typed amounts after a form is saved: each named box's amount as
 * typed, or none when the box is empty. Amounts the form didn't show are kept.
 */
export function typedFrom(
  existing: Record<string, TypedAmount> | undefined,
  boxes: Record<string, string | HTMLInputElement | null>,
): Record<string, TypedAmount> | undefined {
  const out: Record<string, TypedAmount> = { ...(existing || {}) };
  for (const [field, idOrEl] of Object.entries(boxes)) {
    const t = readTyped(idOrEl);
    if (t && t.v !== 0) out[field] = t;
    else delete out[field];
  }
  return Object.keys(out).length ? out : undefined;
}

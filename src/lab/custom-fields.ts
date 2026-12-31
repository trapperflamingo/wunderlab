// Fields a lab adds to its batches, harvests and cultures: room, shelf,
// moisture %, "supplemented", and so on. Definitions are one lab setting
// ('custom_fields'); each record keeps its values in `custom`, by field id.
//
// A field's id and type never change once saved, so stored values always
// match. A field in use can be hidden but not removed; its values are kept.
import { amountText } from './units';
import type { TypedAmount } from '../core/measure';
import { formatDate } from '../core/format';
import type {
  Batch,
  BaseRecord,
  CustomField,
  CustomFieldSettings,
  CustomValue,
  FieldTarget,
  FieldType,
} from '../core/types';
import { StoreDB } from '../data/store';
import { state } from '../data/state';

type Measure = NonNullable<CustomField['measure']>;
/** What a number field can measure; its values are then stored in g, mL or °C. */
export const MEASURES: Measure[] = ['weight', 'volume', 'temperature'];
export const MEASURE_LABELS: Record<Measure, string> = {
  weight: 'Weight',
  volume: 'Volume',
  temperature: 'Temperature',
};

export const FIELD_TARGETS: FieldTarget[] = ['batches', 'harvests', 'cultures'];
export const FIELD_TYPES: FieldType[] = ['number', 'text', 'choice', 'date', 'yesno'];
export const TARGET_LABELS: Record<FieldTarget, string> = {
  batches: 'Batches',
  harvests: 'Harvests',
  cultures: 'Cultures',
};
export const TYPE_LABELS: Record<FieldType, string> = {
  number: 'Number',
  text: 'Text',
  choice: 'Choice',
  date: 'Date',
  yesno: 'Yes / no',
};
export const MAX_FIELDS = 20;
export const MAX_LABEL = 40;
const MAX_TEXT = 200;
const MAX_OPTIONS = 30;
const MAX_OPTION = 40;
export const MAX_UNIT = 12;

/** A new field id: letters and digits only, so record cleaning never touches it. */
export function newFieldId(): string {
  return 'cf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

const str = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Makes stored definitions safe to use; broken entries are dropped. */
export function cleanFields(list: unknown): CustomField[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: CustomField[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const id = String(r.id || '');
    if (!/^[a-z0-9]{3,40}$/i.test(id) || seen.has(id)) continue;
    const target = r.target as FieldTarget;
    const type = r.type as FieldType;
    if (!FIELD_TARGETS.includes(target) || !FIELD_TYPES.includes(type)) continue;
    seen.add(id);
    const f: CustomField = { id, target, type, label: str(r.label, MAX_LABEL) };
    if (type === 'choice')
      f.options = [
        ...new Set((Array.isArray(r.options) ? r.options : []).map((o) => str(o, MAX_OPTION)).filter(Boolean)),
      ].slice(0, MAX_OPTIONS);
    if (type === 'number' && MEASURES.includes(r.measure as Measure)) f.measure = r.measure as Measure;
    else if (type === 'number' && r.unit) f.unit = str(r.unit, MAX_UNIT);
    if (r.in_table && target !== 'cultures') f.in_table = true;
    if (r.hidden) f.hidden = true;
    out.push(f);
  }
  return out;
}

function stored(): CustomFieldSettings | undefined {
  return (state.lab_lists || []).find((l) => l.id === 'custom_fields') as CustomFieldSettings | undefined;
}

/** Every field the lab has defined, hidden ones included. */
export function allFields(): CustomField[] {
  const s = stored();
  return s ? cleanFields(s.fields) : [];
}

/** The fields to show for a kind of record. */
export function fieldsFor(target: FieldTarget, opts: { includeHidden?: boolean } = {}): CustomField[] {
  return allFields().filter((f) => f.target === target && (opts.includeHidden || !f.hidden));
}

export function tableFields(target: FieldTarget): CustomField[] {
  return fieldsFor(target).filter((f) => f.in_table);
}

/** A value as the field stores it, or undefined to leave it empty. */
export function cleanValue(f: CustomField, raw: unknown): CustomValue | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  switch (f.type) {
    case 'number': {
      const n = Number(raw);
      return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : undefined;
    }
    case 'yesno':
      if (raw === true || raw === 'yes' || raw === 'true') return true;
      if (raw === false || raw === 'no' || raw === 'false') return false;
      return undefined;
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? String(raw) : undefined;
    case 'choice':
    case 'text': {
      const t = str(raw, f.type === 'choice' ? MAX_OPTION : MAX_TEXT);
      return t || undefined;
    }
  }
  return undefined;
}

/** A value in words, for screens; '' when empty. */
export function valueText(f: CustomField, v: CustomValue | undefined, typed?: TypedAmount): string {
  if (v === undefined || v === null || v === '') return '';
  if (f.type === 'yesno') return v === true ? 'Yes' : v === false ? 'No' : String(v);
  if (f.type === 'date') return formatDate(String(v));
  if (f.type === 'number' && f.measure && typeof v === 'number') return amountText(v, f.measure, typed);
  if (f.type === 'number') return String(v) + (f.unit ? ' ' + f.unit : '');
  return String(v);
}

/**
 * A record's custom values after an edit. Values of fields not being edited
 * (hidden, removed, or for another kind of record) are kept as they were.
 */
export function mergeValues(
  existing: Record<string, CustomValue> | undefined,
  fields: CustomField[],
  input: Record<string, unknown>,
): Record<string, CustomValue> | undefined {
  const out: Record<string, CustomValue> = { ...(existing || {}) };
  for (const f of fields) {
    if (!(f.id in input)) continue;
    const v = cleanValue(f, input[f.id]);
    if (v === undefined) delete out[f.id];
    else out[f.id] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

function recordsOf(target: FieldTarget): BaseRecord[] {
  return target === 'batches' ? state.batches : target === 'harvests' ? state.harvests : state.cultures;
}

/** How many records have a value for each field. */
export function fieldUsage(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of FIELD_TARGETS)
    for (const r of recordsOf(t))
      for (const [k, v] of Object.entries(r.custom || {}))
        if (v !== '' && v !== undefined && v !== null) counts.set(k, (counts.get(k) || 0) + 1);
  return counts;
}

/** Problems with fields about to be saved; empty when they can be saved. */
export function checkFields(fields: CustomField[]): string[] {
  const out: string[] = [];
  for (const t of FIELD_TARGETS) {
    const list = fields.filter((f) => f.target === t);
    if (list.length > MAX_FIELDS) out.push(TARGET_LABELS[t] + ' can have at most ' + MAX_FIELDS + ' fields.');
    const seen = new Set<string>();
    for (const f of list) {
      const l = f.label.trim().toLowerCase();
      if (!l) out.push('Every field needs a name.');
      else if (seen.has(l)) out.push(TARGET_LABELS[t] + ': "' + f.label.trim() + '" is there twice.');
      seen.add(l);
      if (f.type === 'choice' && !(f.options || []).some((o) => o.trim()))
        out.push('"' + (f.label || 'A choice field') + '" needs at least one choice.');
    }
  }
  return [...new Set(out)];
}

export async function saveFields(fields: CustomField[]): Promise<void> {
  await StoreDB.put('lab_lists', { id: 'custom_fields', fields: cleanFields(fields) } as CustomFieldSettings);
}

/** Batch fields that make sense for grouping in Analytics. */
export function groupableFields(): CustomField[] {
  return fieldsFor('batches').filter((f) => f.type === 'choice' || f.type === 'yesno');
}

export interface GroupRow {
  value: string;
  batches: number;
  contaminated: number;
  /** Batches that ended, one way or another: harvested or contaminated. */
  finished: number;
  dryGrams: number;
  harvestedBatches: number;
}

/** Contamination and dry yield by a batch field's values. */
export function groupBatchesBy(f: CustomField, dryByBatch: (b: Batch) => number): GroupRow[] {
  const rows = new Map<string, GroupRow>();
  const keyOf = (b: Batch) => {
    const v = b.custom ? b.custom[f.id] : undefined;
    return v === undefined || v === '' ? '' : valueText(f, v);
  };
  for (const b of state.batches) {
    const k = keyOf(b);
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { value: k, batches: 0, contaminated: 0, finished: 0, dryGrams: 0, harvestedBatches: 0 }));
    r.batches++;
    if (b.status === 'contaminated') r.contaminated++;
    if (b.status === 'contaminated' || b.status === 'harvested') r.finished++;
    const dry = dryByBatch(b);
    if (dry > 0) {
      r.dryGrams += dry;
      r.harvestedBatches++;
    }
  }
  // The field's own order first, then anything else, then "not recorded".
  const order = f.type === 'yesno' ? ['Yes', 'No'] : f.options || [];
  return [...rows.values()].sort((a, b) => {
    const ia = a.value === '' ? 1e9 : order.indexOf(a.value) === -1 ? 1e6 : order.indexOf(a.value);
    const ib = b.value === '' ? 1e9 : order.indexOf(b.value) === -1 ? 1e6 : order.indexOf(b.value);
    return ia - ib || a.value.localeCompare(b.value);
  });
}

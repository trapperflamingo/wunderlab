import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import {
  checkFields,
  cleanFields,
  cleanValue,
  fieldUsage,
  fieldsFor,
  groupBatchesBy,
  mergeValues,
  newFieldId,
  valueText,
} from '../../src/lab/custom-fields';
import { scrub } from '../../src/data/sanitize';
import type { Batch, CustomField, CustomFieldSettings } from '../../src/core/types';

const room: CustomField = { id: 'cfroom', target: 'batches', label: 'Room', type: 'choice', options: ['A', 'B'] };
const moist: CustomField = { id: 'cfmoist', target: 'batches', label: 'Moisture', type: 'number', unit: '%' };
const supp: CustomField = { id: 'cfsupp', target: 'batches', label: 'Supplemented', type: 'yesno', in_table: true };
const old: CustomField = { id: 'cfold', target: 'batches', label: 'Old', type: 'text', hidden: true };

beforeEach(() => {
  state.lab_lists = [{ id: 'custom_fields', fields: [room, moist, supp, old] } as CustomFieldSettings];
  state.batches = [];
  state.harvests = [];
  state.cultures = [];
});

describe('custom fields', () => {
  it('make ids that record cleaning leaves alone', () => {
    const id = newFieldId();
    expect(id).toMatch(/^cf[a-z0-9]+$/);
    expect(scrub({ custom: { [id]: 'Shelf 3', cfroom: 'A' } }, '')).toEqual({
      custom: { [id]: 'Shelf 3', cfroom: 'A' },
    });
  });

  it('list visible fields for a kind of record, hidden ones on request', () => {
    expect(fieldsFor('batches').map((f) => f.id)).toEqual(['cfroom', 'cfmoist', 'cfsupp']);
    expect(fieldsFor('batches', { includeHidden: true })).toHaveLength(4);
    expect(fieldsFor('harvests')).toEqual([]);
  });

  it('store values in the field\u2019s own type, and keep values of fields not being edited', () => {
    expect(cleanValue(moist, '62.5')).toBe(62.5);
    expect(cleanValue(moist, 'wet')).toBeUndefined();
    expect(cleanValue(supp, 'yes')).toBe(true);
    expect(cleanValue({ ...room, type: 'date' }, '2026-12-24')).toBe('2026-12-24');
    expect(cleanValue({ ...room, type: 'date' }, '24/12/2026')).toBeUndefined();
    const merged = mergeValues({ cfold: 'kept', cfmoist: 60 }, fieldsFor('batches'), { cfroom: 'B', cfmoist: '' });
    expect(merged).toEqual({ cfold: 'kept', cfroom: 'B' });
    expect(mergeValues(undefined, fieldsFor('batches'), { cfroom: '' })).toBeUndefined();
    expect(valueText(moist, 62)).toBe('62 %');
    expect(valueText(supp, false)).toBe('No');
  });

  it('clean stored definitions and check new ones', () => {
    const c = cleanFields([
      { id: 'bad id', target: 'batches', type: 'text', label: 'x' },
      { id: 'cfok', target: 'cultures', type: 'number', label: '  Spore  count ', in_table: true, unit: 'per mL' },
      { id: 'cfok', target: 'batches', type: 'text', label: 'dupe' },
      { id: 'cfch', target: 'batches', type: 'choice', label: 'C', options: ['a', 'a', ' ', 'b'] },
    ]);
    expect(c).toEqual([
      { id: 'cfok', target: 'cultures', type: 'number', label: 'Spore count', unit: 'per mL' },
      { id: 'cfch', target: 'batches', type: 'choice', label: 'C', options: ['a', 'b'] },
    ]);
    expect(checkFields([{ ...room, options: [] }])).toContain('"Room" needs at least one choice.');
    expect(checkFields([room, { ...moist, label: 'room' }])).toContain('Batches: "room" is there twice.');
    expect(checkFields([room, moist])).toEqual([]);
  });

  it('count usage and group contamination and yield by a field', () => {
    state.batches = [
      { id: 'b1', status: 'contaminated', custom: { cfroom: 'A' } },
      { id: 'b2', status: 'harvested', custom: { cfroom: 'A' } },
      { id: 'b3', status: 'harvested', custom: { cfroom: 'B', cfsupp: true } },
      { id: 'b4', status: 'active' },
    ] as unknown as Batch[];
    expect(fieldUsage().get('cfroom')).toBe(3);
    const dry: Record<string, number> = { b2: 100, b3: 300 };
    const rows = groupBatchesBy(room, (b) => dry[b.id] || 0);
    expect(rows.map((r) => [r.value, r.batches, r.contaminated, r.finished, r.dryGrams])).toEqual([
      ['A', 2, 1, 2, 100],
      ['B', 1, 0, 1, 300],
      ['', 1, 0, 0, 0],
    ]);
  });
});

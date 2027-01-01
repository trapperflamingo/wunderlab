import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { toCsv, toXlsx } from '../../src/core/sheet';
import { readSheets, type RawCell } from '../../src/core/sheet-read';
import type {
  Batch,
  BaseRecord,
  Culture,
  CustomFieldSettings,
  Harvest,
  InventoryItem,
  StoreName,
  Strain,
} from '../../src/core/types';
import { loadState } from '../../src/data/load';
import { setAllUnits } from '../../src/data/prefs';
import { state } from '../../src/data/state';
import { STORES, StoreDB } from '../../src/data/store';
import { Undo } from '../../src/data/undo';
import { undoLast } from '../../src/data/undo-last';
import { exportTables } from '../../src/lab/export-tables';
import { type ImportTarget } from '../../src/lab/import-columns';
import { headerUnit, matchColumns, setUpFile, setUpSheet } from '../../src/lab/import-fields';
import { applyImport, countResults, planImport } from '../../src/lab/import-plan';
import type { ImportPlan } from '../../src/lab/import-types';

const D = '2026-03-01';
const lab: Partial<Record<StoreName, BaseRecord[]>> = {
  strains: [
    {
      id: 'str_1',
      strain_code: 'PO',
      species: 'Pleurotus ostreatus',
      colonization_days_est: 14,
      fruiting_days_est: 10,
    } as Strain,
  ],
  cultures: [
    {
      id: 'cul_1',
      code: 'PO-LC1',
      strain_id: 'str_1',
      type: 'lc',
      status: 'active',
      source_type: 'vendor',
      source_detail: 'Lot 4',
      transfer_count: 2,
      shelf_days: null,
      location: 'Fridge',
      amount: '10 mL',
      notes: 'Fast',
      created_at: D,
    } as Culture,
  ],
  batches: [
    {
      id: 'bat_1',
      batch_code: 'PO-GR01',
      strain_id: 'str_1',
      stage: 'grain',
      generation: 1,
      parent_batch_id: null,
      status: 'colonized',
      colonization_pct: 100,
      dry_weight_g: 907.18,
      material_cost: 1.476,
      created_at: D,
      custom: { cfroom: 'A', cfwet: 58.25, cftemp: 21.3 },
    } as unknown as Batch,
    {
      id: 'bat_2',
      batch_code: 'PO-SB01',
      strain_id: 'str_1',
      stage: 'substrate',
      generation: 2,
      parent_batch_id: 'bat_1',
      status: 'contaminated',
      contamination_type: 'Trichoderma',
      dry_weight_g: 2267.96,
      created_at: '2026-03-20',
    } as unknown as Batch,
    {
      id: 'bat_3',
      batch_code: 'PO-FR01',
      strain_id: 'str_1',
      stage: 'fruiting',
      generation: 2,
      parent_batch_id: 'bat_1',
      status: 'harvested',
      created_at: '2026-03-21',
    } as unknown as Batch,
  ],
  harvests: [
    {
      id: 'har_1',
      batch_id: 'bat_3',
      flush_number: 1,
      harvested_at: '2026-04-10',
      wet_weight_g: 1540,
      dry_weight_g: 154.3,
    } as Harvest,
  ],
  inventory_items: [
    {
      id: 'inv_1',
      name: 'Oak pellets',
      category: 'substrate',
      stock_qty: 80,
      base_qty: 80,
      unit: 'kg',
      cost_per_unit: 0.4512,
      reorder_threshold: 25,
    } as InventoryItem,
  ],
  lab_lists: [
    {
      id: 'custom_fields',
      fields: [
        { id: 'cfroom', target: 'batches', label: 'Room', type: 'choice', options: ['A', 'B'] },
        { id: 'cfwet', target: 'batches', label: 'Moisture', type: 'number', unit: '%' },
        { id: 'cftemp', target: 'batches', label: 'Peak temp', type: 'number', measure: 'temperature' },
      ],
    } as CustomFieldSettings,
  ],
};

async function open(records: typeof lab): Promise<void> {
  STORES.forEach((s) => StoreDB.setList(s, structuredClone(records[s] || [])));
  Undo.stack = [];
  Undo.cur = null;
  await loadState();
}
const sheet = (name: string, rows: RawCell[][], t: ImportTarget) => setUpSheet({ name, rows }, t, 0);
const lines = (p: ImportPlan, i = 0) => p.sheets[i].rows.map((r) => [r.result, r.title, r.text]);

beforeEach(async () => {
  setAllUnits('metric');
  await open(lab);
});

describe('matching columns', () => {
  it('finds fields under other names, and units in headings', () => {
    const m = matchColumns(
      ['Block ID', 'Mushroom', 'Phase', 'Date inoculated', 'Substrate weight (lbs)', 'Outcome', 'Colour'],
      'batches',
    );
    expect([m.cols.code, m.cols.strain, m.cols.stage, m.cols.started, m.cols.dry, m.cols.status]).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(Object.values(m.cols)).not.toContain(6);
    expect(headerUnit('Wet wt [Grams]')).toBe('g');
    expect(headerUnit('weight oz')).toBe('oz');
    expect(headerUnit('Weight')).toBeNull();
  });

  it('matches every sheet and column of our own export', () => {
    const files = [readSheets(toXlsx(exportTables()), 'x.xlsx')];
    for (const sheets of files) {
      const s = setUpFile(sheets);
      expect(Object.fromEntries(s.map((x) => [x.sheet.name, x.target]))).toEqual({
        Summary: '',
        Strains: 'strains',
        Cultures: 'cultures',
        Batches: 'batches',
        Harvests: 'harvests',
        Stock: 'stock',
        Recipes: '',
        Reminders: '',
        Notes: '',
      });
      for (const x of s)
        if (x.target)
          expect(
            Object.entries(x.cols).filter(([k, c]) => c < 0 && !(k === 'species' && x.target === 'cultures')),
            x.sheet.name,
          ).toEqual([]);
    }
  });
});

describe('our own export coming back', () => {
  it.each(['metric', 'imperial'] as const)('changes nothing when nothing was edited (%s)', async (u) => {
    setAllUnits(u);
    for (const table of exportTables()) {
      if (/Summary|Recipes|Reminders|Notes/.test(table.name)) continue;
      const csv = setUpFile(readSheets(new TextEncoder().encode(toCsv(table)), 'WunderLab ' + table.name + '.csv'));
      const p = planImport(csv, 'update');
      expect(countResults(p.sheets[0].rows).same, table.name + JSON.stringify(p.sheets[0].rows)).toBe(
        table.rows.length,
      );
      expect(Object.values(p.puts).flat()).toEqual([]);
    }
    const p = planImport(setUpFile(readSheets(toXlsx(exportTables()), 'x.xlsx')), 'update');
    expect(p.sheets.flatMap((s) => s.rows).every((r) => r.result === 'same' && !r.notes.length)).toBe(true);
  });

  it('rebuilds the lab when brought into an empty one', async () => {
    const bytes = toXlsx(exportTables());
    await open({ lab_lists: lab.lab_lists });
    await applyImport(planImport(setUpFile(readSheets(bytes, 'x.xlsx')), 'skip'));
    await loadState();
    const by = (code: string) => state.batches.find((b) => b.batch_code === code)!;
    expect([
      state.strains.length,
      state.cultures.length,
      state.batches.length,
      state.harvests.length,
      state.inventory_items.length,
    ]).toEqual([1, 1, 3, 1, 1]);
    expect(by('PO-SB01')).toMatchObject({
      parent_batch_id: by('PO-GR01').id,
      generation: 2,
      status: 'contaminated',
      contamination_type: 'Trichoderma',
    });
    expect(by('PO-GR01')).toMatchObject({
      status: 'colonized',
      dry_weight_g: 907.2,
      custom: { cfroom: 'A', cfwet: 58.25, cftemp: 21.3 },
    });
    expect(state.harvests[0]).toMatchObject({ batch_id: by('PO-FR01').id, wet_weight_g: 1540, dry_weight_g: 154.3 });
    expect(state.inventory_items[0]).toMatchObject({ stock_qty: 80, unit: 'kg', category: 'substrate' });
    // One change, taken back whole.
    expect(Undo.stack).toHaveLength(0);
    Undo.close('Import');
    await undoLast();
    expect([state.strains.length, state.batches.length, state.harvests.length, state.inventory_items.length]).toEqual([
      0, 0, 0, 0,
    ]);
  });

  it('updates what was edited, also when the code itself was changed', async () => {
    const t = exportTables(['batches'])[0];
    t.rows[0][0] = 'PO-GR99';
    t.rows[0][6] = 'Contaminated';
    t.rows[0][8] = 'Cobweb';
    t.rows[1][10] = null; // blank: leaves the weight alone
    const p = planImport(setUpFile(readSheets(toXlsx([t]), 'x.xlsx')), 'update');
    expect(lines(p)).toEqual([
      ['change', 'PO-GR99', 'Code, Status, Contamination'],
      ['same', 'PO-SB01', ''],
      ['same', 'PO-FR01', ''],
    ]);
    await applyImport(p);
    await loadState();
    const b = state.batches.find((x) => x.id === 'bat_1')!;
    expect(b).toMatchObject({ batch_code: 'PO-GR99', status: 'contaminated', contamination_type: 'Cobweb' });
    expect(b.timeline!.at(-1)).toMatchObject({ type: 'contaminated', label: 'Cobweb' });
    expect(state.tasks.some((x) => x.batch_id === 'bat_1' && x.kind === 'dispose')).toBe(true);
    // Leaving matches alone does just that.
    expect(planImport(setUpFile(readSheets(toXlsx([t]), 'x.xlsx')), 'skip').puts.batches).toEqual([]);
  });

  it('counts a stock correction as a stock change', async () => {
    const t = exportTables(['stock'])[0];
    t.rows[0][2] = 71.5;
    await applyImport(planImport(setUpFile(readSheets(toXlsx([t]), 'x.xlsx')), 'update'));
    await loadState();
    expect(state.inventory_items[0]).toMatchObject({ stock_qty: 71.5, base_qty: 80 });
    expect(StoreDB.mem.stock_log).toHaveLength(1);
  });
});

describe("someone's own spreadsheet", () => {
  const read = () =>
    setUpFile(readSheets(new Uint8Array(readFileSync('tests/fixtures/grow-log-libreoffice.xlsx')), 'log.xlsx'));

  it('is understood, and says what it could not use', async () => {
    await open({});
    const setups = read();
    expect(setups.map((s) => [s.target, s.head])).toEqual([
      ['batches', 2],
      ['harvests', 0],
      ['stock', 0],
    ]);
    const p = planImport(setups, 'skip');
    expect(lines(p)).toEqual([
      ['new', 'B-101', ''],
      ['new', 'B-102', ''],
      ['new', 'G-20', ''],
      ['problem', 'B-103', 'Stage: "Casing" needs a match.'],
      ['problem', 'B-101', 'The same as row 4.'],
      ['problem', '', 'The code is missing.'],
      ['problem', 'Total', 'It looks like a total, not a record.'],
    ]);
    expect(p.unknown.map((u) => [u.field, u.words])).toEqual([
      ['stage', ['Casing']],
      ['unit', ['boxes']],
    ]);
    // Once the words are explained, the rows are usable.
    setups[0].words.stage = { casing: 'fruiting' };
    setups[2].words.unit = { boxes: 'packs' };
    const q = planImport(setups, 'skip');
    expect(q.sheets.map((s) => countResults(s.rows).new)).toEqual([4, 4, 3]);
    expect(q.sheets[1].rows[3]).toMatchObject({ result: 'problem', title: 'B-999' });
    expect(q.listAdds).toEqual([{ list: 'stock_categories', key: 'Safety', label: 'Safety' }]);
    await applyImport(q);
    await loadState();
    const by = (code: string) => state.batches.find((b) => b.batch_code === code)!;
    expect(state.strains.map((s) => [s.strain_code, s.species])).toEqual([
      ['PO', 'Pleurotus ostreatus'],
      ['LSM', "Lion's Mane"],
    ]);
    // Linked to a parent further down the file, a generation on from it.
    expect(by('B-101')).toMatchObject({
      parent_batch_id: by('G-20').id,
      generation: 2,
      stage: 'substrate',
      status: 'harvested',
      dry_weight_g: 2267.96,
      material_cost: 3.5,
      created_at: '2025-03-04',
    });
    expect(by('B-101').typed).toEqual({ dry_weight_g: { v: 5, u: 'lb' } });
    expect(by('B-102')).toMatchObject({
      status: 'contaminated',
      contamination_type: 'Trichoderma',
      dry_weight_g: 2500,
    });
    // A harvest marks its batch harvested; one without a flush number gets the next.
    expect(by('B-103')).toMatchObject({ status: 'harvested', stage: 'fruiting' });
    expect(
      state.harvests
        .filter((h) => h.batch_id === by('B-101').id)
        .map((h) => [h.flush_number, h.wet_weight_g, h.dry_weight_g]),
    ).toEqual([
      [1, 921.36, 90],
      [2, 439.42, 0],
      [3, 226.8, 0],
    ]);
    expect(state.inventory_items.map((i) => [i.name, i.stock_qty, i.unit, i.category])).toEqual([
      ['Oak pellets', 40, 'lb', 'substrate'],
      ['Gloves', 3, 'packs', 'Safety'],
      ['Rye', 12.5, 'kg', 'grain'],
    ]);
    // Nothing new the second time.
    const again = planImport(setups, 'skip');
    expect(again.sheets.flatMap((s) => s.rows).some((r) => r.result === 'new' || r.result === 'change')).toBe(false);
  });

  it('keeps bad values out without losing the row', () => {
    const p = planImport(
      [
        sheet(
          'b',
          [
            ['Code', 'Strain', 'Started', 'Dry weight', 'Cost', 'Generation'],
            ['N-1', 'po', 'soon', 'heavy', -4, 2.0],
          ],
          'batches',
        ),
      ],
      'skip',
    );
    expect(p.sheets[0].rows[0].result).toBe('new');
    expect(p.sheets[0].rows[0].notes).toHaveLength(4);
    expect(p.puts.batches[0]).toMatchObject({ strain_id: 'str_1', generation: 2, dry_weight_g: 0, material_cost: 0 });
    expect(p.strainsAdded).toEqual([]);
  });

  it('never links a batch to itself or in a circle, or to one that cannot be saved', () => {
    const rows: RawCell[][] = [
      ['Code', 'Strain', 'Parent'],
      ['A', 'PO', 'B'],
      ['B', 'PO', 'A'],
      ['C', 'PO', 'C'],
      ['D', 'PO', 'E'],
      ['E', null, 'nobody'],
    ];
    const p = planImport([sheet('b', rows, 'batches')], 'skip');
    const b = p.puts.batches as Batch[];
    const by = (c: string) => b.find((x) => x.batch_code === c)!;
    expect(by('A').parent_batch_id).toBe(by('B').id);
    expect(by('B').parent_batch_id).toBeNull();
    expect(by('C').parent_batch_id).toBeNull();
    expect(by('D').parent_batch_id).toBeNull();
    expect(lines(p)[4]).toEqual(['problem', 'E', 'The strain is missing.']);
  });

  it('takes a strain and a generation from the parents, in any order', () => {
    const rows: RawCell[][] = [
      ['Code', 'Strain', 'Parent'],
      ['Z', null, 'Y'],
      ['Y', null, 'X'],
      ['X', 'PO', 'PO-GR01'],
    ];
    const b = planImport([sheet('b', rows, 'batches')], 'skip').puts.batches as Batch[];
    expect(b.map((x) => [x.batch_code, x.generation, x.strain_id])).toEqual([
      ['Z', 4, 'str_1'],
      ['Y', 3, 'str_1'],
      ['X', 2, 'str_1'],
    ]);
  });

  it('does not save harvests of a batch that cannot be saved, or guess between two strains', () => {
    state.strains.push({ id: 'str_2', strain_code: 'PO2', species: 'Pleurotus ostreatus' } as Strain);
    const p = planImport(
      [
        sheet(
          'b',
          [
            ['Code', 'Strain'],
            ['Q', 'Pleurotus ostreatus'],
          ],
          'batches',
        ),
        sheet(
          'h',
          [
            ['Batch', 'Date', 'Wet (g)', 'Flush'],
            ['Q', { d: D }, 5],
            ['PO-FR01', { d: '2026-04-10' }, 900, 1],
          ],
          'harvests',
        ),
      ],
      'skip',
    );
    expect(lines(p)[0][2]).toMatch(/More than one strain/);
    expect(p.puts).toMatchObject({ strains: [], batches: [], harvests: [] });
    expect(lines(p, 1)[1]).toEqual(['skip', 'PO-FR01 · flush 1', 'Same batch, flush and day, but another wet weight.']);
  });

  it('converts stock counted in another unit, and refuses one that does not compare', () => {
    const p = planImport(
      [
        sheet(
          's',
          [
            ['Item', 'Qty', 'Unit', 'Price'],
            ['oak pellets', 100, 'lb', 1],
          ],
          'stock',
        ),
      ],
      'update',
    );
    expect(p.puts.inventory_items[0]).toMatchObject({
      id: 'inv_1',
      unit: 'kg',
      stock_qty: 45.3592,
      cost_per_unit: 2.20462262,
    });
    const q = planImport(
      [
        sheet(
          's',
          [
            ['Item', 'Qty', 'Unit'],
            ['Oak pellets', 4, 'bags'],
          ],
          'stock',
        ),
      ],
      'update',
    );
    expect(lines(q)[0]).toEqual(['problem', 'Oak pellets', 'It is counted in kg in the lab, and in bags here.']);
  });
});

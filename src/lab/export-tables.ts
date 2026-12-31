// The lab as spreadsheet tables, one per kind of record, and a summary by
// strain. Values are what people see on screen (labels, not internal
// keys); weights are in this device's weight unit; the lab's own fields are
// extra columns. Written as files by core/sheet.ts.
import { CONV } from '../core/constants';
import { stageLabel } from './stages';
import { addDaysISO } from './timeline';
import type { Cell, Column, Table } from '../core/sheet';
import type { BaseRecord, Batch, FieldTarget, Harvest } from '../core/types';
import { groupBy } from '../data/memo';
import { getBatch, getInventory, getStrain } from '../data/lookups';
import { state } from '../data/state';
import { CULTURE_SOURCES, CULTURE_TYPES, RECIPE_KINDS, STERILIZE, cultureShelf } from './cultures-recipes';
import { localDateISO } from '../core/format';
import { fieldsFor } from './custom-fields';
import { contamKey, itemLabel } from './lists';
import { isImperial, isImperialVolume, tempUnit } from './units';
import { fromBase } from '../core/measure';
import { ID_HEADER } from './import-fields';

export const EXPORT_TABLES = [
  'summary',
  'strains',
  'cultures',
  'batches',
  'harvests',
  'stock',
  'recipes',
  'reminders',
  'notes',
] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number];
export const EXPORT_TITLES: Record<ExportTable, string> = {
  summary: 'Summary',
  strains: 'Strains',
  recipes: 'Recipes',
  notes: 'Notes',
  batches: 'Batches',
  harvests: 'Harvests',
  cultures: 'Cultures',
  stock: 'Stock',
  reminders: 'Reminders',
};

/** Days to keep, both ends included; either may be left open. */
export interface ExportRange {
  from?: string;
  to?: string;
}
/** Tables a date range applies to, with the date it looks at. The others are always whole. */
export const RANGE_DATES: Partial<Record<ExportTable, string>> = {
  summary: 'batches started and harvests picked',
  cultures: 'made',
  batches: 'started',
  harvests: 'harvested',
  reminders: 'due',
  notes: 'written',
};
const within = (d: unknown, r: ExportRange): boolean => {
  if (!r.from && !r.to) return true;
  const t = String(d || '').slice(0, 10);
  return !!t && (!r.from || t >= r.from) && (!r.to || t <= r.to);
};

/** Our own record ids: an edited export coming back finds its records even if a code changed. */
const ID_COLUMN: Column = { header: ID_HEADER, type: 'text', width: 14 };

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** Grams in this device's unit: grams, or ounces when weights are imperial. */
function weight(g: unknown): number | null {
  const n = Number(g);
  if (!Number.isFinite(n) || g === null || g === undefined || g === '') return null;
  return isImperial() ? round(n / CONV.G_PER_OZ) : round(n, 1);
}
const wUnit = () => (isImperial() ? 'oz' : 'g');
const day = (v: unknown) => (v ? String(v).slice(0, 10) : null);
const stageName = (s: string) => stageLabel(s);
/** A status key as the screens show it: active → Active. */
const statusName = (s: string | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const strainCode = (id: string | null | undefined) => getStrain(id)?.strain_code || '';

/** The unit measured fields are exported in: this device's, like the other columns. */
function measureUnit(kind: 'weight' | 'volume' | 'temperature'): string {
  if (kind === 'weight') return wUnit();
  if (kind === 'volume') return isImperialVolume() ? 'fl oz' : 'mL';
  return tempUnit() === 'F' ? '°F' : '°C';
}

/** The lab's own fields for a kind of record, hidden ones included, as columns. */
function fieldColumns(target: FieldTarget): { cols: Column[]; cells: (r: BaseRecord) => Cell[] } {
  const fields = fieldsFor(target, { includeHidden: true });
  return {
    cols: fields.map((f) => ({
      header:
        f.label +
        (f.type === 'number' && f.measure
          ? ' (' + measureUnit(f.measure) + ')'
          : f.type === 'number' && f.unit
            ? ' (' + f.unit + ')'
            : ''),
      type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text',
      width: Math.max(10, f.label.length + 2),
    })),
    cells: (r) =>
      fields.map((f) => {
        const v = r.custom ? r.custom[f.id] : undefined;
        if (v === undefined) return null;
        if (f.type === 'yesno') return v === true ? 'Yes' : v === false ? 'No' : String(v);
        if (f.measure && typeof v === 'number') return fromBase(v, measureUnit(f.measure));
        return v as Cell;
      }),
  };
}

function batches(range: ExportRange): Table {
  const byBatch = groupBy(state.harvests, 'batch_id');
  const extra = fieldColumns('batches');
  return {
    name: 'Batches',
    columns: [
      { header: 'Code', type: 'text', width: 18 },
      { header: 'Strain', type: 'text', width: 12 },
      { header: 'Species', type: 'text', width: 22 },
      { header: 'Stage', type: 'text', width: 16 },
      { header: 'Generation', type: 'number' },
      { header: 'Parent', type: 'text', width: 18 },
      { header: 'Status', type: 'text', width: 13 },
      { header: 'Colonized %', type: 'number' },
      { header: 'Contamination', type: 'text', width: 16 },
      { header: 'Started', type: 'date', width: 12 },
      { header: 'Substrate dry weight (' + wUnit() + ')', type: 'number', width: 14 },
      { header: 'Material cost', type: 'number' },
      { header: 'Harvests', type: 'number' },
      { header: 'Total wet harvest (' + wUnit() + ')', type: 'number', width: 14 },
      { header: 'Total dry harvest (' + wUnit() + ')', type: 'number', width: 14 },
      ...extra.cols,
      ID_COLUMN,
    ],
    rows: state.batches
      .filter((x) => within(x.created_at, range))
      .map((b) => {
        const hs = byBatch.get(b.id) || [];
        const wet = hs.reduce((t, h) => t + (Number(h.wet_weight_g) || 0), 0);
        const dry = hs.reduce((t, h) => t + (Number(h.dry_weight_g) || 0), 0);
        const s = getStrain(b.strain_id);
        return [
          b.batch_code,
          s?.strain_code || '',
          s?.species || '',
          stageName(b.stage),
          Number(b.generation) || null,
          getBatch(b.parent_batch_id)?.batch_code || '',
          statusName(b.status),
          b.colonization_pct ?? null,
          b.contamination_type ? itemLabel('contamination_types', contamKey(b.contamination_type)) : '',
          day(b.created_at),
          weight(b.dry_weight_g),
          b.material_cost !== undefined ? round(Number(b.material_cost) || 0) : null,
          hs.length,
          hs.length ? weight(wet) : null,
          hs.length ? weight(dry) : null,
          ...extra.cells(b),
          b.id,
        ];
      }),
  };
}

function harvests(range: ExportRange): Table {
  const extra = fieldColumns('harvests');
  return {
    name: 'Harvests',
    columns: [
      { header: 'Batch', type: 'text', width: 18 },
      { header: 'Strain', type: 'text', width: 12 },
      { header: 'Flush', type: 'number' },
      { header: 'Harvested', type: 'date', width: 12 },
      { header: 'Wet weight (' + wUnit() + ')', type: 'number', width: 13 },
      { header: 'Dry weight (' + wUnit() + ')', type: 'number', width: 13 },
      ...extra.cols,
      ID_COLUMN,
    ],
    rows: state.harvests
      .filter((h) => within(h.harvested_at, range))
      .sort((a, b) => String(a.harvested_at).localeCompare(String(b.harvested_at)))
      .map((h) => {
        const b = getBatch(h.batch_id);
        return [
          b?.batch_code || '',
          strainCode(b?.strain_id),
          Number(h.flush_number) || null,
          day(h.harvested_at),
          weight(h.wet_weight_g),
          weight(h.dry_weight_g),
          ...extra.cells(h),
          h.id,
        ];
      }),
  };
}

function cultures(range: ExportRange): Table {
  const extra = fieldColumns('cultures');
  return {
    name: 'Cultures',
    columns: [
      { header: 'Code', type: 'text', width: 16 },
      { header: 'Strain', type: 'text', width: 12 },
      { header: 'Type', type: 'text', width: 14 },
      { header: 'Status', type: 'text', width: 12 },
      { header: 'Source', type: 'text', width: 16 },
      { header: 'Source detail', type: 'text', width: 22 },
      { header: 'Made from', type: 'text', width: 16 },
      { header: 'Transfers', type: 'number' },
      { header: 'Made', type: 'date', width: 12 },
      { header: 'Use by', type: 'date', width: 12 },
      { header: 'Stored', type: 'text', width: 16 },
      { header: 'Amount', type: 'text', width: 12 },
      { header: 'Notes', type: 'text', width: 30 },
      ...extra.cols,
      ID_COLUMN,
    ],
    rows: state.cultures
      .filter((x) => within(x.created_at, range))
      .map((c) => {
        const made = day(c.created_at);
        return [
          c.code,
          strainCode(c.strain_id),
          CULTURE_TYPES[c.type]?.label || c.type,
          statusName(c.status),
          CULTURE_SOURCES[c.source_type || ''] || c.source_type || '',
          c.source_detail || '',
          state.cultures.find((p) => p.id === c.parent_culture_id)?.code || '',
          c.transfer_count ?? null,
          made,
          made ? addDaysISO(made, cultureShelf(c)) : null,
          c.location || '',
          c.amount || '',
          c.notes || '',
          ...extra.cells(c),
          c.id,
        ];
      }),
  };
}

function stock(): Table {
  return {
    name: 'Stock',
    columns: [
      { header: 'Item', type: 'text', width: 24 },
      { header: 'Category', type: 'text', width: 14 },
      { header: 'In stock', type: 'number' },
      { header: 'Unit', type: 'text' },
      { header: 'Reorder at', type: 'number' },
      { header: 'Cost per unit', type: 'number' },
      ID_COLUMN,
    ],
    rows: state.inventory_items.map((i) => [
      i.name,
      itemLabel('stock_categories', i.category),
      round(Number(i.stock_qty) || 0, 3),
      i.unit,
      i.reorder_threshold !== undefined ? round(Number(i.reorder_threshold) || 0, 3) : null,
      i.cost_per_unit !== undefined ? round(Number(i.cost_per_unit) || 0, 4) : null,
      i.id,
    ]),
  };
}

function reminders(range: ExportRange): Table {
  return {
    name: 'Reminders',
    columns: [
      { header: 'Reminder', type: 'text', width: 40 },
      { header: 'Batch', type: 'text', width: 18 },
      { header: 'Due', type: 'date', width: 12 },
      { header: 'Done', type: 'date', width: 12 },
      { header: 'Repeats every (days)', type: 'number', width: 12 },
      { header: 'Notes', type: 'text', width: 30 },
    ],
    rows: state.tasks
      .filter((t) => within(t.due, range))
      .sort((a, b) => String(a.due).localeCompare(String(b.due)))
      .map((t) => [
        t.title,
        getBatch(t.batch_id)?.batch_code || '',
        day(t.due),
        day(t.done_at),
        t.every || null,
        t.notes || '',
      ]),
  };
}

function strains(): Table {
  return {
    name: 'Strains',
    columns: [
      { header: 'Code', type: 'text', width: 12 },
      { header: 'Species', type: 'text', width: 30 },
      { header: 'Source', type: 'text', width: 24 },
      { header: 'Days to colonize', type: 'number' },
      { header: 'Days to first harvest', type: 'number' },
      ID_COLUMN,
    ],
    rows: state.strains.map((s) => [
      s.strain_code,
      s.species,
      s.source || '',
      Number(s.colonization_days_est) || null,
      Number(s.fruiting_days_est) || null,
      s.id,
    ]),
  };
}

function recipes(): Table {
  const water = measureUnit('volume');
  return {
    name: 'Recipes',
    columns: [
      { header: 'Recipe', type: 'text', width: 26 },
      { header: 'Used for', type: 'text', width: 16 },
      { header: 'One run makes', type: 'number' },
      { header: 'Unit name', type: 'text', width: 12 },
      { header: 'Ingredients', type: 'text', width: 60 },
      { header: 'Water (' + water + ')', type: 'number' },
      { header: 'Sterilization', type: 'text', width: 18 },
      { header: 'Minutes', type: 'number' },
      { header: 'Pressure / temperature', type: 'text', width: 16 },
      { header: 'Notes', type: 'text', width: 40 },
    ],
    rows: state.recipes.map((r) => [
      r.name,
      RECIPE_KINDS[r.kind] || r.kind,
      Number(r.units_per_run) || null,
      r.unit_label || '',
      (r.ingredients || [])
        .map((x) => {
          const i = getInventory(x.item_id);
          return round(Number(x.qty) || 0, 3) + ' ' + (i?.unit || x.unit || '') + ' ' + (i?.name || x.name || '');
        })
        .map((t) => t.replace(/\s+/g, ' ').trim())
        .join('; '),
      r.water_ml ? fromBase(Number(r.water_ml), water) : null,
      STERILIZE[r.sterilization?.method || ''] || '',
      Number(r.sterilization?.minutes) || null,
      r.sterilization?.detail || '',
      r.notes || '',
    ]),
  };
}

/** A note's day where this device is; older notes hold a plain date. */
const writtenOn = (t?: string) => (!t ? null : t.length > 10 ? localDateISO(new Date(t)) : t);

function notes(range: ExportRange): Table {
  return {
    name: 'Notes',
    columns: [
      { header: 'Written', type: 'date', width: 12 },
      { header: 'Title', type: 'text', width: 34 },
      { header: 'Note', type: 'text', width: 60 },
      { header: 'Tags', type: 'text', width: 20 },
      { header: 'Pinned', type: 'text' },
      { header: 'Strain', type: 'text', width: 12 },
      { header: 'Batch', type: 'text', width: 18 },
      { header: 'Stock item', type: 'text', width: 20 },
    ],
    rows: state.notes
      .filter((n) => within(writtenOn(n.created_at), range))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((n) => [
        writtenOn(n.created_at),
        n.title,
        n.content || '',
        (n.tags || []).join(', '),
        n.pinned ? 'Yes' : '',
        strainCode(n.strain_id),
        getBatch(n.batch_id)?.batch_code || '',
        state.inventory_items.find((i) => i.id === n.inventory_item_id)?.name || '',
      ]),
  };
}

/** Yield and contamination by strain, with the lab's totals last. */
function summary(range: ExportRange): Table {
  const bs = state.batches.filter((b) => within(b.created_at, range));
  const hs = state.harvests.filter((h) => within(h.harvested_at, range));
  const strainOf = new Map(state.batches.map((b) => [b.id, b.strain_id]));
  const line = (code: string, species: string, mine: Batch[], picks: Harvest[]): Cell[] => {
    const bad = mine.filter((b) => b.status === 'contaminated').length;
    const sum = (k: 'wet_weight_g' | 'dry_weight_g') => picks.reduce((t, h) => t + (Number(h[k]) || 0), 0);
    const cropped = new Set(picks.map((h) => h.batch_id)).size;
    const dates = picks.map((h) => String(h.harvested_at).slice(0, 10)).sort();
    return [
      code,
      species,
      mine.length,
      bad,
      mine.length ? round((bad / mine.length) * 100, 1) : null,
      cropped,
      picks.length,
      picks.length ? weight(sum('wet_weight_g')) : null,
      picks.length ? weight(sum('dry_weight_g')) : null,
      cropped ? weight(sum('wet_weight_g') / cropped) : null,
      cropped ? weight(sum('dry_weight_g') / cropped) : null,
      dates[dates.length - 1] || null,
    ];
  };
  const rows = state.strains
    .map((s) => ({
      s,
      mine: bs.filter((b) => b.strain_id === s.id),
      picks: hs.filter((h) => strainOf.get(h.batch_id) === s.id),
    }))
    .filter((x) => x.mine.length || x.picks.length)
    .map((x) => line(x.s.strain_code, x.s.species, x.mine, x.picks));
  return {
    name: 'Summary',
    columns: [
      { header: 'Strain', type: 'text', width: 12 },
      { header: 'Species', type: 'text', width: 28 },
      { header: 'Batches', type: 'number' },
      { header: 'Contaminated', type: 'number', width: 13 },
      { header: 'Contaminated %', type: 'number', width: 15 },
      { header: 'Batches harvested', type: 'number', width: 17 },
      { header: 'Harvests', type: 'number' },
      { header: 'Total wet (' + wUnit() + ')', type: 'number', width: 14 },
      { header: 'Total dry (' + wUnit() + ')', type: 'number', width: 14 },
      { header: 'Wet per harvested batch (' + wUnit() + ')', type: 'number', width: 27 },
      { header: 'Dry per harvested batch (' + wUnit() + ')', type: 'number', width: 27 },
      { header: 'Last harvest', type: 'date', width: 13 },
    ],
    rows: [...rows, line('All strains', '', bs, hs)],
  };
}

export function exportTable(which: ExportTable, range: ExportRange = {}): Table {
  switch (which) {
    case 'summary':
      return summary(range);
    case 'strains':
      return strains();
    case 'cultures':
      return cultures(range);
    case 'batches':
      return batches(range);
    case 'harvests':
      return harvests(range);
    case 'stock':
      return stock();
    case 'recipes':
      return recipes();
    case 'reminders':
      return reminders(range);
    case 'notes':
      return notes(range);
  }
}

export function exportTables(which: readonly ExportTable[] = EXPORT_TABLES, range: ExportRange = {}): Table[] {
  return which.map((t) => exportTable(t, range));
}

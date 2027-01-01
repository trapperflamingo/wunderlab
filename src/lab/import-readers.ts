// One reader per kind of record: turns a row into a new record or a change to
// one in the lab. Each returns the problem when the row can't be used.
import { convertAmount, parseAmount } from '../core/cell-values';
import { todayISO } from '../core/format';
import { uid } from '../core/ids';
import type { Batch, Culture, Harvest, InventoryItem, Strain } from '../core/types';
import { state } from '../data/state';
import { cultureShelf } from './cultures-recipes';
import type { ImportTarget } from './import-columns';
import { findChoice, low, type Row } from './import-row';
import { Draft, makeStrainCode, type ImportRun } from './import-run';
import type { PlanRow } from './import-types';
import { fruitingStageAfter } from './stages';
import { dayDiff, ensureTimeline } from './timeline';

/** `id`: our own id from the file, if any. `seen`: records already met in this sheet. */
type RowReader = (run: ImportRun, row: Row, out: PlanRow, id: string, seen: Map<string, number>) => string | void;

const round = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 10000) / 10000);

const strain: RowReader = (run, row, out, id, seen) => {
  let code = row.text('code', 60);
  const sp = row.text('species', 120);
  if (!code && !sp) return 'It has neither a code nor a run.species.';
  const was = run.strains.byId(id) || run.strains.find(code) || (!code ? run.species.get(low(sp)) || null : null);
  if (!code) code = was?.strain_code || makeStrainCode(sp, (c) => !!run.strains.find(c), run.lastCode);
  out.title = code;
  const dupe = run.again(seen, low(code), out.row);
  if (dupe) return dupe;
  const clash = run.strains.find(code);
  if (was && clash && clash.id !== was.id) return 'Another strain already uses the code ' + code + '.';
  const d = new Draft<Strain>(was, {
    id: uid('str'),
    strain_code: code,
    species: sp || code,
    source: '',
    colonization_days_est: 14,
    fruiting_days_est: 10,
  });
  // Made a moment ago because a row named it: this row has its details.
  d.set('strain_code', code, 'Code');
  d.set('species', sp || undefined, 'Species');
  d.set('source', row.text('source') || undefined, 'Source');
  d.set('colonization_days_est', row.number('col_days') || undefined, 'Days to colonize');
  d.set('fruiting_days_est', row.number('fruit_days') || undefined, 'Days to first harvest');
  run.finish(out, d, 'strains', () => {
    run.strains.add(d.rec);
    run.noteSpecies(d.rec);
  });
};

const culture: RowReader = (run, row, out, id, seen) => {
  const code = row.text('code', 60);
  out.title = code;
  if (!code) return 'The code is missing.';
  const was = run.cultures.byId(id) || run.cultures.find(code);
  const dupe = run.again(seen, low(code), out.row);
  if (dupe) return dupe;
  const clash = run.cultures.find(code);
  if (was && clash && clash.id !== was.id) return 'Another culture already uses the code ' + code + '.';
  if (was && run.mode === 'skip') return void (out.result = 'skip');
  const type = row.choice('type', !was);
  const status = row.choice('status', !was);
  if (type === null) return 'Type: "' + row.text('type', 30) + '" needs a match.';
  if (status === null) return 'Status: "' + row.text('status', 30) + '" needs a match.';
  const named = row.text('strain') || row.text('species') || !was;
  const strain = named ? run.strainFor(row) : null;
  if (named && !strain) return row.strainProblem;
  const made = row.date('made');
  const d = new Draft<Culture>(was, {
    id: uid('cul'),
    code,
    strain_id: strain?.id || '',
    type: type || 'agar',
    status: status || 'active',
    source_type: 'other',
    source_detail: '',
    parent_culture_id: null,
    transfer_count: 0,
    shelf_days: null,
    location: '',
    amount: '',
    notes: '',
    created_at: made || todayISO(),
  });
  if (!was && !made) row.notes.push('No date made, so today is used.');
  d.set('code', code, 'Code');
  d.set('strain_id', strain?.id, 'Strain');
  d.set('type', type, 'Type');
  d.set('status', status, 'Status');
  const src = row.choice('source');
  if (src === null) row.notes.push('Source: "' + row.text('source', 30) + '" is not known, so it is left out.');
  d.set('source_type', src || undefined, 'Source');
  d.set('source_detail', row.text('source_detail') || undefined, 'Source detail');
  d.set('transfer_count', row.number('transfers'), 'Transfers');
  if (made && made !== String(d.rec.created_at || '').slice(0, 10)) d.set('created_at', made, 'Made');
  const until = row.date('use_by');
  if (until) {
    const days = dayDiff(String(d.rec.created_at).slice(0, 10), until);
    const shelf = cultureShelf(d.rec);
    if (days < 1) row.notes.push('Use by is not after the date made, so it is left out.');
    else if (days !== shelf) d.set('shelf_days', days, 'Use by');
  }
  d.set('location', row.text('location') || undefined, 'Stored');
  d.set('amount', row.text('amount') || undefined, 'Amount');
  d.set('notes', row.text('notes', 5000) || undefined, 'Notes');
  d.own(row);
  const parent = row.text('parent', 60);
  if (parent)
    run.links.push(() => {
      const p = run.cultures.find(parent);
      if (!p || p.id === d.rec.id) out.notes.push('Made from: ' + parent + ' was not found, so it is not linked.');
      else d.set('parent_culture_id', p.id, 'Made from');
    });
  run.finish(out, d, 'cultures', () => run.cultures.add(d.rec));
};

const batch: RowReader = (run, row, out, id, seen) => {
  const code = row.text('code', 60);
  out.title = code;
  if (!code) return 'The code is missing.';
  const was = run.batches.byId(id) || run.batches.find(code);
  const dupe = run.again(seen, low(code), out.row);
  if (dupe) return dupe;
  const clash = run.batches.find(code);
  if (was && clash && clash.id !== was.id) return 'Another batch already uses the code ' + code + '.';
  if (was && run.mode === 'skip') return void (out.result = 'skip');
  const stage = row.choice('stage', !was);
  const status = row.choice('status', !was);
  if (stage === null) return 'Stage: "' + row.text('stage', 30) + '" needs a match.';
  if (status === null) return 'Status: "' + row.text('status', 30) + '" needs a match.';
  const named = row.text('strain') || row.text('species') || !was;
  const strain = named ? run.strainFor(row) : null;
  const parent = row.text('parent', 60);
  if (named && !strain && (!parent || row.text('strain') || row.text('species'))) return row.strainProblem;
  const started = row.date('started');
  const d = new Draft<Batch>(was, {
    id: uid('bat'),
    batch_code: code,
    parent_batch_id: null,
    strain_id: strain?.id || '',
    stage: stage || 'agar',
    generation: 1,
    status: status || 'active',
    dry_weight_g: 0,
    material_cost: 0,
    contamination_type: null,
    created_at: started || todayISO(),
    auto_tasks: true,
  });
  if (!was && !started) row.notes.push('No start date, so today is used.');
  d.set('batch_code', code, 'Code');
  d.set('strain_id', strain?.id, 'Strain');
  d.set('stage', stage, 'Stage');
  const contam = row.choice('contamination') || undefined;
  // A contaminant named with no status column: the batch is contaminated.
  const st = contam && !row.text('status') && !was ? 'contaminated' : status;
  if (was && st && st !== was.status) {
    d.rec.timeline = ensureTimeline({ ...was }).slice();
    run.plan.statusChanges.push({ id: was.id, from: was.status });
  }
  d.set('status', st, 'Status');
  d.set('contamination_type', contam, 'Contamination');
  const gen = row.number('generation');
  d.set('generation', gen || undefined, 'Generation');
  const pct = row.number('colonized');
  d.set(
    'colonization_pct',
    pct === undefined ? undefined : Math.round(row.r.fractions ? pct * 100 : pct),
    'Colonized %',
  );
  if (started && started !== String(d.rec.created_at || '').slice(0, 10)) d.set('created_at', started, 'Started');
  d.measured('dry_weight_g', row, 'dry');
  d.set('material_cost', row.number('cost'), 'Material cost', 0.005);
  d.own(row);
  if (parent)
    run.links.push(() => {
      const p = run.batches.find(parent);
      // Following the parents up must never lead back here.
      let up = p;
      for (let n = 0; up && up.id !== d.rec.id && n < 200; n++)
        up = up.parent_batch_id ? run.batches.byId(up.parent_batch_id) : null;
      if (!p || up) {
        out.notes.push(
          'Parent: ' + parent + (p ? ' comes from this batch' : ' was not found') + ', so it is not linked.',
        );
        return;
      }
      d.set('parent_batch_id', p.id, 'Parent');
      if (!was && !gen) run.nextGen.add(d.rec.id);
    });
  run.checks.push(() => {
    d.rec.strain_id ||= run.fromParents(d.rec)?.strain_id || '';
    if (run.nextGen.has(d.rec.id)) d.rec.generation = run.genOf(d.rec);
  });
  run.finish(
    out,
    d,
    'batches',
    () => run.batches.add(d.rec),
    () => (d.rec.strain_id ? null : 'The strain is missing.'),
  );
};

const harvest: RowReader = (run, row, out, id, seen) => {
  const code = row.text('batch', 60);
  out.title = code;
  if (!code) return 'The batch is missing.';
  const b = run.batches.find(code);
  if (!b) return 'Batch ' + code + ' is not in the lab or in this file. Import or add the batch first.';
  const date = row.date('date');
  if (!date) return 'The harvest date is missing.';
  const wet = row.measure('wet');
  const dry = row.measure('dry');
  if (!wet && !dry) return 'It has no weight.';
  const mine = run.harvestsOf.get(b.id) || [];
  const said = row.number('flush') || undefined;
  const onDay = mine.filter((h) => String(h.harvested_at).slice(0, 10) === date && (!said || h.flush_number === said));
  const was =
    run.harvestIds.get(id) ||
    (said ? onDay[0] : onDay.find((h) => !wet || Math.abs(h.wet_weight_g - wet.base) <= wet.slack)) ||
    null;
  const flush = said || was?.flush_number || Math.max(0, ...mine.map((h) => h.flush_number || 0)) + 1;
  out.title = code + ' · flush ' + flush;
  // Two pickings of a flush in one day are fine; the same line twice is not.
  const dupe = run.again(seen, [b.id, said || '', date, wet?.base, dry?.base, id].join('|'), out.row);
  if (dupe) return dupe;
  const alike = (h: Harvest) => !wet || Math.abs(h.wet_weight_g - wet.base) <= wet.slack;
  if (was && !run.harvestIds.has(was.id) && alike(was)) return 'It is in another sheet of this file too.';
  if (was && run.harvestIds.has(was.id) && run.mode === 'skip') {
    if (!alike(was)) out.text = 'Same batch, flush and day, but another wet weight.';
    return void (out.result = 'skip');
  }
  const old = was && run.harvestIds.has(was.id) ? was : null;
  const d = new Draft<Harvest>(old, {
    id: uid('har'),
    batch_id: b.id,
    flush_number: flush,
    harvested_at: date,
    wet_weight_g: 0,
    dry_weight_g: 0,
  });
  d.set('batch_id', b.id, 'Batch');
  d.set('flush_number', said, 'Flush');
  if (date !== String(d.rec.harvested_at || '').slice(0, 10)) d.set('harvested_at', date, 'Harvested');
  d.measured('wet_weight_g', row, 'wet');
  d.measured('dry_weight_g', row, 'dry');
  row.notes = [...new Set(row.notes)];
  if (!old && !wet) row.notes.push('No wet weight, so it is saved as 0.');
  d.own(row);
  run.finish(
    out,
    d,
    'harvests',
    () => {
      if (!old) run.noteHarvest(d.rec);
    },
    () => (run.hasBatch(b.id) ? null : 'Batch ' + code + ' can\u2019t be imported, so its harvest can\u2019t either.'),
  );
  if (!old && (b.status === 'active' || b.status === 'colonized')) {
    // As when a harvest is logged by hand: the batch is harvested, and fruiting.
    // The lab's own copy is never touched; one from this file is changed as it is.
    const nb: Batch = state.batches.includes(b) ? { ...b, timeline: ensureTimeline({ ...b }).slice() } : b;
    nb.status = 'harvested';
    nb.stage = fruitingStageAfter(nb.stage);
    run.batches.add(nb);
    run.put('batches', nb);
    run.plan.harvestedBatches.push(nb.batch_code);
  }
};

const stockItem: RowReader = (run, row, out, id, seen) => {
  const name = row.text('name', 120);
  out.title = name;
  if (!name) return 'The item name is missing.';
  const was = run.stock.byId(id) || run.stock.find(name);
  const dupe = run.again(seen, low(name), out.row);
  if (dupe) return dupe;
  const clash = run.stock.find(name);
  if (was && clash && clash.id !== was.id) return 'Another item is already called ' + name + '.';
  if (was && run.mode === 'skip') return void (out.result = 'skip');
  const unitText = row.text('unit', 30);
  const amount = parseAmount(row.cell('qty'), row.r.comma.has('qty'));
  const unitField = row.field('unit');
  const beside = !unitText && amount?.u ? findChoice(unitField, amount.u) : undefined;
  const unit = beside || row.choice('unit', !was);
  if (unit === null) return 'Unit: "' + unitText + '" needs a match.';
  // An item keeps its unit; amounts given in another are converted.
  const keep = was?.unit || unit || 'kg';
  const conv = (n: number | undefined) => (n === undefined || !unit ? n : convertAmount(n, unit, keep));
  if (was && unit && Number.isNaN(convertAmount(1, unit, keep)))
    return 'It is counted in ' + keep + ' in the lab, and in ' + unit + ' here.';
  const d = new Draft<InventoryItem>(was, {
    id: uid('inv'),
    name,
    category: 'consumable',
    stock_qty: 0,
    unit: keep,
    cost_per_unit: 0,
    reorder_threshold: 0,
  });
  const cost = row.number('cost');
  const slack = unit && unit !== keep ? 0.01 : 0.0005;
  d.set('name', name, 'Item');
  d.set('category', row.choice('category', !was) || undefined, 'Category');
  d.set('stock_qty', round(conv(row.number('qty'))), 'In stock', slack);
  d.set('reorder_threshold', round(conv(row.number('reorder'))), 'Reorder at', slack);
  d.set(
    'cost_per_unit',
    cost === undefined ? undefined : Number((cost / (conv(1) || 1)).toFixed(8)),
    'Cost per unit',
    1e-7,
  );
  run.finish(out, d, 'inventory_items', () => run.stock.add(d.rec));
};

export const READERS: Record<ImportTarget, RowReader> = {
  strains: strain,
  cultures: culture,
  batches: batch,
  harvests: harvest,
  stock: stockItem,
};

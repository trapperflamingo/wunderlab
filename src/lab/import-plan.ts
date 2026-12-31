// Works out exactly what an import would do, without doing it: which rows are
// new, which are already in the lab, what would change, and which rows can't
// be used and why. The preview shows this plan, and applyImport() saves it as
// one change that can be undone.
//
// A row is matched to a record by our own id column if the file has one, else
// by its code (batches, cultures, strains), name (stock), or batch, flush and
// date (harvests). In an update only filled cells count: a blank cell never
// clears anything.
// The rows themselves are read in import-readers.ts, with import-row.ts for
// the cells and import-run.ts for everything the rows share.
import { cellText } from '../core/cell-values';
import { todayISO } from '../core/format';
import { uid } from '../core/ids';
import { byMe } from '../data/lab-access';
import { scrubList } from '../data/sanitize';
import { StoreDB } from '../data/store';
import { Undo } from '../data/undo';
import { IMPORT_TARGETS, type ImportTarget } from './import-columns';
import { type SheetSetup } from './import-fields';
import { READERS } from './import-readers';
import { readerFor, Row } from './import-row';
import { ImportRun } from './import-run';
import type { ImportMode, ImportPlan, ImportStore, PlanRow, PlanSheet, RowResult } from './import-types';
import { allItems, saveList } from './lists';
import { onBatchMilestone } from './tasks';
import { ensureTimeline } from './timeline';

const TOTALS = /^(grand |sub ?)?totals?:?$/i;
const KEY_FIELD: Record<ImportTarget, string> = {
  strains: 'code',
  cultures: 'code',
  batches: 'code',
  harvests: 'batch',
  stock: 'name',
};

export function planImport(setups: SheetSetup[], mode: ImportMode): ImportPlan {
  const run = new ImportRun(mode);
  const order = setups.map((s, i) => ({ s, i })).filter((x) => x.s.target);
  order.sort(
    (a, b) => IMPORT_TARGETS.indexOf(a.s.target as ImportTarget) - IMPORT_TARGETS.indexOf(b.s.target as ImportTarget),
  );
  for (const { s, i } of order) {
    const target = s.target as ImportTarget;
    const reader = readerFor(s);
    const seen = new Map<string, number>();
    const sheet: PlanSheet = { name: s.sheet.name, target, rows: [] };
    run.plan.sheets.push(sheet);
    for (let n = s.head + 1; n < s.sheet.rows.length; n++) {
      const cells = s.sheet.rows[n];
      // Rows with nothing in any matched column (blank lines, totals beside the table).
      if (!Object.values(s.cols).some((c) => c >= 0 && cellText(cells[c]))) continue;
      const row = new Row(reader, cells, run.plan, i);
      const out: PlanRow = { row: n + 1, result: 'new', title: '', text: '', notes: row.notes };
      sheet.rows.push(out);
      run.noteAddedStrains();
      if (TOTALS.test(row.text(KEY_FIELD[target], 40))) {
        out.result = 'problem';
        out.title = row.text(KEY_FIELD[target], 40);
        out.text = 'It looks like a total, not a record.';
        continue;
      }
      const problem = READERS[target](run, row, out, s.id >= 0 ? cellText(cells[s.id]) : '', seen);
      out.notes = row.notes;
      if (problem) {
        out.result = 'problem';
        out.text = problem;
      }
    }
  }
  run.settleAll();
  return run.plan;
}

export function countResults(rows: PlanRow[]): Record<RowResult, number> {
  const n: Record<RowResult, number> = { new: 0, change: 0, same: 0, skip: 0, problem: 0 };
  rows.forEach((r) => n[r.result]++);
  return n;
}

export const planSize = (p: ImportPlan): number => Object.values(p.puts).reduce((n, l) => n + l.length, 0);

/** Saves a plan as one change that Undo takes back whole. */
export async function applyImport(plan: ImportPlan, step?: (done: number, total: number) => void): Promise<void> {
  Undo.close();
  Undo.held++;
  try {
    const lists = [...new Set(plan.listAdds.map((a) => a.list))];
    for (const l of lists)
      await saveList(l, [
        ...allItems(l),
        ...plan.listAdds.filter((a) => a.list === l).map((a) => ({ key: a.key, label: a.label })),
      ]);
    const total = planSize(plan);
    let done = 0;
    for (const store of ['strains', 'cultures', 'batches', 'harvests', 'inventory_items'] as ImportStore[]) {
      const list = scrubList(plan.puts[store], store);
      for (let i = 0; i < list.length; i += 200) {
        await StoreDB.bulkPut(store, list.slice(i, i + 200));
        step?.((done += Math.min(200, list.length - i)), total);
      }
    }
    // A batch whose status changed: logged on its timeline, and its reminders follow, as when edited by hand.
    for (const c of plan.statusChanges) {
      const b = StoreDB.mem.batches.find((x) => x.id === c.id);
      if (!b || b.status === c.from) continue;
      const kind = b.status === 'colonized' || b.status === 'contaminated' ? b.status : null;
      if (kind) {
        const label = kind === 'contaminated' ? b.contamination_type : null;
        const ev = { id: uid('ev'), type: kind, at: todayISO(), label, ...byMe() };
        await StoreDB.put('batches', { ...b, timeline: [...ensureTimeline(b), ev] });
      }
      await onBatchMilestone(b, kind || (b.status === 'harvested' ? 'finished' : 'reactivated'), todayISO(), {});
    }
  } finally {
    Undo.held--;
  }
}

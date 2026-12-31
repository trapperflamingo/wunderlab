// Saving the lab as a spreadsheet: an Excel workbook of every table, or one
// table as CSV. The desktop app shows a save dialog; the hosted app offers a
// download.
import { hostDownloads } from './downloads';
import { strToU8 } from 'fflate';
import { errorText, todayISO, wasDeclined } from '../core/format';
import { toCsv, toXlsx } from '../core/sheet';
import { Persist } from '../data/persist-bridge';
import { EXPORT_TITLES, exportTable, exportTables, type ExportRange, type ExportTable } from '../lab/export-tables';
import { fieldsOf, IMPORT_TARGETS, TARGET_TITLES } from '../lab/import-columns';
import { deviceUnit } from '../lab/import-fields';
import { showProblem, showToast } from './feedback';

async function save(fileName: string, data: Uint8Array, kind: 'xlsx' | 'csv'): Promise<boolean> {
  if (Persist?.saveSheet) {
    const where = await Persist.saveSheet(fileName, data, kind);
    if (where) showToast('Saved ' + where.split(/[\\/]/).pop());
    return !!where;
  }
  if (hostDownloads) {
    const downloads = await hostDownloads;
    if (!downloads) throw new Error('saving files is not available in this view');
    await downloads.save({ filename: fileName, data });
    return true;
  }
  const blob = new Blob([data as BlobPart], {
    type: kind === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** The chosen tables as one workbook, or the first of them as CSV. True once it was saved. */
export async function exportSpreadsheet(
  format: 'xlsx' | 'csv',
  tables: readonly ExportTable[],
  range: ExportRange = {},
): Promise<boolean> {
  const table = tables[0];
  try {
    if (format === 'xlsx')
      return await save('WunderLab ' + todayISO() + '.xlsx', toXlsx(exportTables(tables, range)), 'xlsx');
    return await save(
      'WunderLab ' + EXPORT_TITLES[table].toLowerCase() + ' ' + todayISO() + '.csv',
      strToU8(toCsv(exportTable(table, range))),
      'csv',
    );
  } catch (e) {
    if (!wasDeclined(e))
      showProblem('file', 'Spreadsheet export failed', e, 'Could not save the file: ' + errorText(e));
    return false;
  }
}

/** An empty workbook with the headings the import knows, to fill in. */
export async function saveTemplate(): Promise<void> {
  try {
    const tables = IMPORT_TARGETS.map((t) => ({
      name: TARGET_TITLES[t],
      columns: fieldsOf(t).map((f) => ({
        header: f.label + (f.measure ? ' (' + deviceUnit(f.measure) + ')' : ''),
        type: f.kind === 'date' ? ('date' as const) : ('text' as const),
        width: Math.max(12, f.label.length + 6),
      })),
      rows: [],
    }));
    await save('WunderLab blank sheet.xlsx', toXlsx(tables), 'xlsx');
  } catch (e) {
    if (!wasDeclined(e))
      showProblem('file', 'Spreadsheet export failed', e, 'Could not save the file: ' + errorText(e));
  }
}

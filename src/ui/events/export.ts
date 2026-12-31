// The spreadsheet export window: the ticked tables as one Excel workbook, for
// all time or a range of dates, or one table as CSV.
import { modalHead } from '../components/form-parts';
import { EXPORT_TABLES, EXPORT_TITLES, RANGE_DATES, type ExportRange, type ExportTable } from '../../lab/export-tables';
import { isImperial } from '../../lab/units';
import { state } from '../../data/state';
import { onActions } from '../actions';
import { byId } from '../dom';
import { closeModal, openModal } from '../feedback';
import { stopAt } from '../form-help';
import { flag, html } from '../html';
import { svg } from '../icons';
import { exportSpreadsheet } from '../spreadsheet-export';
import { withWait } from '../waiting';

const COUNTS: Record<ExportTable, () => number> = {
  summary: () => state.strains.length,
  strains: () => state.strains.length,
  cultures: () => state.cultures.length,
  batches: () => state.batches.length,
  harvests: () => state.harvests.length,
  stock: () => state.inventory_items.length,
  recipes: () => state.recipes.length,
  reminders: () => state.tasks.length,
  notes: () => state.notes.length,
};

/** Tables left out last time, until the app closes. */
const left = new Set<ExportTable>();

export function openExportModal(): void {
  const rows = EXPORT_TABLES.map(
    (t) =>
      html`<div class="export-row">
        <label class="tick-area export-tick">
          <input type="checkbox" data-action="export-tick" data-table="${t}" ${flag(!left.has(t), 'checked')} />
          <span
            >${EXPORT_TITLES[t]}
            <span class="dim">· ${t === 'summary' ? 'yield and contamination by strain' : COUNTS[t]()}</span></span
          >
        </label>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-action="export-csv"
          data-table="${t}"
          aria-label="${EXPORT_TITLES[t]} as CSV"
        >
          ${svg('download', 'sm')} CSV
        </button>
      </div>`,
  );
  openModal(
    html`${modalHead('Export to a spreadsheet')}
      <div class="modal-body">
        <p class="set-explain u-m-0">
          Each ticked table gets its own sheet. The file opens in Excel, LibreOffice and Google Sheets. Weights are in
          ${isImperial() ? 'ounces' : 'grams'}, as set for this device.
        </p>
        <div class="export-rows" role="group" aria-label="Tables">${rows}</div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="exp-from">From (optional)</label>
            <input id="exp-from" type="date" class="input" />
          </div>
          <div>
            <label class="field-label" for="exp-to">To (optional)</label>
            <input id="exp-to" type="date" class="input" />
          </div>
        </div>
        <p class="field-hint u-m-0">
          Dates pick ${RANGE_DATES.summary}, and cultures, reminders and notes from those days. Strains, stock and
          recipes are always complete.
        </p>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-import">Import instead</button>
          <button type="button" class="btn btn-primary btn-sm" id="exp-xlsx" data-action="export-xlsx">
            ${svg('download', 'sm')} Excel workbook
          </button>
        </div>
      </div>`,
  );
}

const ticked = () => EXPORT_TABLES.filter((t) => !left.has(t));

/** The chosen dates, or null when they are the wrong way round. */
function readRange(): ExportRange | null {
  const from = byId('exp-from').value;
  const to = byId('exp-to').value;
  if (from && to && from > to) {
    stopAt(byId('exp-to'), 'Choose a date on or after the first one.');
    return null;
  }
  return { from, to };
}

onActions('change', {
  'export-tick': async (el) => {
    const t = el.getAttribute('data-table') as ExportTable;
    if (el.checked) left.delete(t);
    else left.add(t);
    byId('exp-xlsx').disabled = !ticked().length;
  },
});

onActions('click', {
  'open-export': async () => openExportModal(),
  'export-xlsx': async (el) => {
    const range = readRange();
    const tables = ticked();
    if (!range || !tables.length) return;
    const ran = await withWait('Saving the workbook', () => exportSpreadsheet('xlsx', tables, range), {
      button: el,
      size: tables.reduce((n, t) => n + COUNTS[t](), 0),
    });
    if (ran && el.isConnected) closeModal();
  },
  'export-csv': async (el) => {
    const t = el.getAttribute('data-table') as ExportTable;
    const range = readRange();
    if (range && EXPORT_TABLES.includes(t))
      await withWait('Saving ' + EXPORT_TITLES[t].toLowerCase(), () => exportSpreadsheet('csv', [t], range), {
        button: el,
        size: COUNTS[t](),
      });
  },
});

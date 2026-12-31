// Choices and buttons in the spreadsheet import window (screens/import-modal.ts).
import { errorText } from '../../core/format';
import { UNITS_OF } from '../../core/measure';
import { loadState } from '../../data/load';
import { viewOnly } from '../../data/lab-access';
import { fieldsOf, IMPORT_TARGETS, type ImportTarget } from '../../lab/import-columns';
import { setUnit, setUpSheet } from '../../lab/import-fields';
import { applyImport, planImport, planSize } from '../../lab/import-plan';
import { onActions } from '../actions';
import { closeModal, showProblem, showToast } from '../feedback';
import { renderView } from '../render';
import { drawImport, openImportModal, takeFile, work } from '../screens/import-modal';
import { saveTemplate } from '../spreadsheet-export';
import { withWait } from '../waiting';

const sheetOf = (el: Element) => work.sheets[Number(el.getAttribute('data-s'))];
const fieldOf = (el: Element) => {
  const s = sheetOf(el);
  return s?.target ? fieldsOf(s.target).find((f) => f.key === el.getAttribute('data-f')) : undefined;
};

onActions('change', {
  'imp-file': async (el) => {
    const f = el.files?.[0];
    if (f) await withWait('Reading the file', () => takeFile(f), { size: f.size > 300000 ? 1e6 : 0 });
    // The same file can be chosen again after it was corrected.
    el.value = '';
  },
  'imp-target': async (el) => {
    const i = Number(el.getAttribute('data-s'));
    const s = work.sheets[i];
    const t = IMPORT_TARGETS.includes(el.value as ImportTarget) ? (el.value as ImportTarget) : '';
    if (!s) return;
    work.sheets[i] = setUpSheet(s.sheet, t, s.head);
    if (t) work.open.add(i);
    drawImport();
  },
  'imp-head': async (el) => {
    const i = Number(el.getAttribute('data-s'));
    const s = work.sheets[i];
    if (s) work.sheets[i] = setUpSheet(s.sheet, s.target, Number(el.value) || 0);
    drawImport();
  },
  'imp-col': async (el) => {
    const s = sheetOf(el);
    const f = fieldOf(el);
    if (!s || !f) return;
    const col = Number(el.value);
    // A column says one thing: taking it here frees it elsewhere.
    if (col >= 0) for (const k of Object.keys(s.cols)) if (s.cols[k] === col) s.cols[k] = -1;
    s.cols[f.key] = col;
    delete s.words[f.key];
    if (f.measure) setUnit(s, f);
    if (f.kind === 'date') {
      const again = setUpSheet(s.sheet, s.target, s.head);
      if (!again.orderUnsure) s.order = again.order;
    }
    drawImport();
  },
  'imp-unit': async (el) => {
    const s = sheetOf(el);
    const f = fieldOf(el);
    if (s && f?.measure && UNITS_OF[f.measure].includes(el.value)) s.units[f.key] = el.value;
    drawImport();
  },
  'imp-fallback': async (el) => {
    const s = sheetOf(el);
    const f = fieldOf(el);
    if (s && f) s.fallback[f.key] = el.value;
    drawImport();
  },
  'imp-order': async (el) => {
    const s = sheetOf(el);
    if (s) s.order = el.value === 'dmy' ? 'dmy' : 'mdy';
    drawImport();
  },
  'imp-word': async (el) => {
    const s = sheetOf(el);
    const f = fieldOf(el);
    const w = (el.getAttribute('data-w') || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!s || !f || !w) return;
    const words = (s.words[f.key] ??= {});
    if (el.value === '?' || el.value === '+') delete words[w];
    else words[w] = el.value;
    drawImport();
  },
  'imp-mode': async (el) => {
    work.mode = el.value === 'update' ? 'update' : 'skip';
    drawImport();
  },
});

onActions('click', {
  'open-import': async () => {
    if (viewOnly()) return showToast('You can look at this lab but not change it.', 'info');
    openImportModal();
  },
  'imp-template': async (el) => {
    await withWait('Saving the blank sheet', saveTemplate, { button: el });
  },
  'imp-open': async (el) => {
    const i = Number(el.getAttribute('data-s'));
    if (!work.open.delete(i)) work.open.add(i);
    drawImport();
  },
  'imp-back': async () => {
    work.step = work.step === 'check' ? 'match' : 'file';
    drawImport();
  },
  'imp-next': async () => {
    work.step = 'check';
    drawImport();
  },
  'imp-run': async (el) => {
    // Worked out again: the lab may have changed since the preview was drawn.
    const plan = planImport(work.sheets, work.mode);
    const n = planSize(plan);
    if (!n) return drawImport();
    try {
      const done = await withWait('Importing', (wait) => applyImport(plan, wait.step).then(() => true), {
        button: el,
        size: n,
      });
      if (!done) return;
    } catch (e) {
      await loadState();
      renderView();
      showProblem(
        'file',
        'Spreadsheet import stopped part way',
        e,
        'The import stopped part way: ' + errorText(e) + '. Undo in the menu takes back what was saved.',
      );
      return;
    }
    if (el.isConnected) closeModal();
    await loadState();
    renderView();
    showToast('Imported ' + n.toLocaleString() + (n === 1 ? ' record.' : ' records.'));
  },
});

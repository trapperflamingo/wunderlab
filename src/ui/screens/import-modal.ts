// The spreadsheet import window, in three steps: choose a file, match its
// columns, check what will happen. Nothing is saved before the last button.
// The reading and planning are in core/sheet-read.ts and lab/import-*.ts.
import { modalHead } from '../components/form-parts';
import { noteProblem } from '../../core/problems';
import { cellText } from '../../core/cell-values';
import { errorText, formatDate } from '../../core/format';
import { UNITS_OF } from '../../core/measure';
import { isDateCell, readSheets, type RawCell } from '../../core/sheet-read';
import { canEditSettings } from '../../data/lab-access';
import { state } from '../../data/state';
import { fieldsOf, IMPORT_TARGETS, TARGET_NOUNS, TARGET_TITLES, type ImportField } from '../../lab/import-columns';
import { headersOf, setUpFile, type SheetSetup } from '../../lab/import-fields';
import { countResults, planImport, planSize } from '../../lab/import-plan';
import type { ImportMode, ImportPlan, PlanRow } from '../../lab/import-types';
import { LIST_INFO } from '../../lab/lists';
import { byId } from '../dom';
import { openModal } from '../feedback';
import { flag, fragment, html, joinHtml, type SafeHtml } from '../html';
import { svg } from '../icons';
import { morphChildren } from '../morph';

type Step = 'file' | 'match' | 'check';
/** What the window is working on; a fresh one each time it opens. */
export const work = {
  step: 'file' as Step,
  fileName: '',
  problem: '',
  sheets: [] as SheetSetup[],
  /** Sheets whose columns are shown. */
  open: new Set<number>(),
  mode: 'skip' as ImportMode,
  plan: null as ImportPlan | null,
};

const count = (n: number, w: [string, string]) => n.toLocaleString() + ' ' + (n === 1 ? w[0] : w[1]);
const andList = (l: string[]) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);

export function openImportModal(): void {
  Object.assign(work, { step: 'file', fileName: '', problem: '', sheets: [], mode: 'skip', plan: null });
  work.open = new Set();
  openModal(
    html`${modalHead('Import a spreadsheet')}
      <div class="modal-body" id="imp-body"></div>`,
    'imp-box',
  );
  drawImport();
  const body = byId('imp-body');
  body.addEventListener('dragover', (ev) => {
    if (work.step !== 'file') return;
    ev.preventDefault();
    document.getElementById('imp-drop')?.classList.add('dragover');
  });
  body.addEventListener('dragleave', () => document.getElementById('imp-drop')?.classList.remove('dragover'));
  body.addEventListener('drop', (ev) => {
    if (work.step !== 'file') return;
    ev.preventDefault();
    const f = ev.dataTransfer?.files[0];
    if (f) void takeFile(f);
  });
}

/** Redraws in place, so focus and scroll stay while choices are made. */
export function drawImport(): void {
  const body = document.getElementById('imp-body');
  if (!body) return;
  const content = work.step === 'file' ? fileStep() : work.step === 'match' ? matchStep() : checkStep();
  const stepChanged = body.dataset.step !== work.step;
  body.dataset.step = work.step;
  if (stepChanged) {
    body.replaceChildren(fragment(content));
    body.scrollTop = 0;
    if (work.step !== 'file') body.querySelector<HTMLElement>('.imp-lead')?.focus();
  } else morphChildren(body, fragment(content));
}

export async function takeFile(file: File): Promise<void> {
  work.problem = '';
  try {
    if (file.size > 30 * 1024 * 1024) throw new Error('This file is over 30 MB, too large to import.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    work.sheets = setUpFile(readSheets(bytes, file.name));
    work.fileName = file.name;
    work.open = new Set(work.sheets.flatMap((s, i) => (needsLook(s) ? [i] : [])));
    // One sheet: show how it was understood.
    if (work.sheets.length === 1) work.open.add(0);
    work.step = 'match';
  } catch (e) {
    // Without the sheet's name, which the message gives the person.
    noteProblem('file', 'A spreadsheet could not be read', errorText(e).replace(/^".*" has more/s, 'A sheet has more'));
    work.problem = errorText(e);
  }
  drawImport();
}

// ---- Step 1

const fileStep = () =>
  html`<label class="dropzone" id="imp-drop"
      ><input
        id="imp-file"
        type="file"
        class="file-pick"
        accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        data-action="imp-file"
      />
      <div class="u-cyan u-mb-6">${svg('upload', 'lg')}</div>
      <div class="u-semibold u-strong">Drop an Excel or CSV file here or click to choose</div>
      <div class="u-label u-muted u-mt-3">Nothing is saved until you have checked it</div></label
    >
    ${work.problem && html`<p class="field-error u-m-0" role="alert">${work.problem}</p>`}
    <p class="set-explain u-m-0">
      Brings in strains, cultures, batches, harvests and stock. Any layout works, as long as each sheet has a row of
      headings: you match the columns next. A file exported from WunderLab is matched by itself.
    </p>
    <div class="modal-foot">
      <button type="button" class="btn btn-secondary btn-sm" data-action="imp-template">
        ${svg('download', 'sm')} Blank sheet to fill in
      </button>
      <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
    </div>`;

// ---- Step 2

const missing = (s: SheetSetup): ImportField[] =>
  s.target
    ? fieldsOf(s.target).filter(
        (f) =>
          f.required &&
          !(s.cols[f.key] >= 0) &&
          !(f.key === 'strain' && (s.fallback.strain || s.cols.species >= 0 || s.cols.parent >= 0)),
      )
    : [];
/** A strain sheet needs a code or a species. */
const lacks = (s: SheetSetup): string[] =>
  s.target === 'strains' && !(s.cols.code >= 0) && !(s.cols.species >= 0)
    ? ['Code or Species']
    : missing(s).map((f) => f.label);
const needsLook = (s: SheetSetup) => !!s.target && (lacks(s).length > 0 || s.orderUnsure);
const rowsIn = (s: SheetSetup) => s.sheet.rows.slice(s.head + 1).filter((r) => r.some((c) => cellText(c))).length;

const shown = (c: RawCell): string => (isDateCell(c) ? formatDate(c.d) : cellText(c));

/** The first filled cell of a column, as an example. */
function sample(s: SheetSetup, col: number): string {
  for (const r of s.sheet.rows.slice(s.head + 1)) {
    const t = shown(r[col] ?? null);
    if (t) return t.length > 28 ? t.slice(0, 27) + '…' : t;
  }
  return '';
}

function fieldRow(s: SheetSetup, i: number, f: ImportField, headers: string[]): SafeHtml {
  const col = s.cols[f.key] ?? -1;
  const id = 'imp-' + i + '-' + f.key.replace(':', '-');
  const eg = col >= 0 ? sample(s, col) : '';
  // What to use where the file says nothing.
  const choices =
    f.key === 'strain'
      ? state.strains.map((x) => ({ key: x.strain_code, label: x.strain_code + ' · ' + x.species }))
      : f.fallback !== undefined
        ? f.choices || []
        : [];
  return html`<div class="imp-field" data-key="${f.key}">
    <label for="${id}">${f.label}${f.required && html`<span class="req-mark" aria-hidden="true"> *</span>`}</label>
    <div class="imp-pick">
      <select id="${id}" class="select select-sm" data-action="imp-col" data-s="${i}" data-f="${f.key}">
        <option value="-1">Not in the file</option>
        ${headers.map(
          (h, c) => html`<option value="${c}" ${flag(c === col, 'selected')}>${h || 'Column ' + colLetter(c)}</option>`,
        )}
      </select>
      ${
        col >= 0 &&
        f.measure &&
        html`<select
          class="select select-sm imp-unit"
          data-action="imp-unit"
          data-s="${i}"
          data-f="${f.key}"
          aria-label="${f.label + ' unit'}"
        >
          ${UNITS_OF[f.measure].map((u) => html`<option value="${u}" ${flag(s.units[f.key] === u, 'selected')}>${u}</option>`)}
        </select>`
      }
      ${
        col < 0 &&
        choices.length > 0 &&
        html`<select
          class="select select-sm"
          data-action="imp-fallback"
          data-s="${i}"
          data-f="${f.key}"
          aria-label="${f.label + ' for every row'}"
        >
          ${f.key === 'strain' && html`<option value="">Choose for every row</option>`}
          ${choices.map(
            (c) =>
              html`<option value="${c.key}" ${flag((s.fallback[f.key] || '') === c.key, 'selected')}>
                Every row: ${c.label}
              </option>`,
          )}
        </select>`
      }
    </div>
    ${eg && html`<div class="imp-eg">e.g. ${eg}</div>`}
  </div>`;
}

function colLetter(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetCard(s: SheetSetup, i: number): SafeHtml {
  const headers = headersOf(s);
  const lack = lacks(s);
  const open = work.open.has(i);
  const used = new Set(Object.values(s.cols).filter((c) => c >= 0));
  const unused = headers.filter((h, c) => h && !used.has(c) && c !== s.id);
  const fields = s.target ? fieldsOf(s.target) : [];
  const status = !s.target
    ? html`<span class="imp-status">Left out</span>`
    : lack.length
      ? html`<span class="imp-status bad">Needs a column for ${andList(lack)}</span>`
      : html`<span class="imp-status ok">${svg('check', 'sm')} ${used.size} of ${fields.length} matched</span>`;
  return html`<section class="imp-sheet" data-key="${'s' + i}">
    <div class="imp-sheet-head">
      <div class="imp-name">${s.sheet.name} <span class="dim">· ${count(rowsIn(s), ['row', 'rows'])}</span></div>
      <select
        class="select select-sm"
        data-action="imp-target"
        data-s="${i}"
        aria-label="${s.sheet.name + ': import as'}"
      >
        <option value="">Leave out</option>
        ${IMPORT_TARGETS.map(
          (t) =>
            html`<option value="${t}" ${flag(s.target === t, 'selected')}>
              Import as ${TARGET_TITLES[t].toLowerCase()}
            </option>`,
        )}
      </select>
    </div>
    ${
      s.target &&
      html`<div class="imp-sheet-line">
        ${status}
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          data-action="imp-open"
          data-s="${i}"
          aria-expanded="${open ? 'true' : 'false'}"
        >
          ${open ? 'Hide columns' : 'Show columns'}
        </button>
      </div>`
    }
    ${
      s.target &&
      s.orderUnsure &&
      html`<div class="imp-field">
        <label for="${'imp-order-' + i}">Dates such as 3/4/2026 mean</label>
        <select id="${'imp-order-' + i}" class="select select-sm" data-action="imp-order" data-s="${i}">
          <option value="mdy" ${flag(s.order === 'mdy', 'selected')}>March 4 (month first)</option>
          <option value="dmy" ${flag(s.order === 'dmy', 'selected')}>3 April (day first)</option>
        </select>
      </div>`
    }
    ${
      s.target &&
      open &&
      html`<div class="imp-fields">
        ${
          s.sheet.rows.length > 1 &&
          html`<div class="imp-field" data-key="head">
            <label for="${'imp-head-' + i}">Headings are in</label>
            <select id="${'imp-head-' + i}" class="select select-sm" data-action="imp-head" data-s="${i}">
              ${s.sheet.rows
                .slice(0, Math.max(15, s.head + 1))
                .flatMap((r, n) =>
                  r.some((c) => cellText(c))
                    ? [
                        html`<option value="${n}" ${flag(n === s.head, 'selected')}>
                          Row ${n + 1}: ${r.map(cellText).filter(Boolean).slice(0, 3).join(', ').slice(0, 40)}
                        </option>`,
                      ]
                    : [],
                )}
            </select>
          </div>`
        }
        ${fields.map((f) => fieldRow(s, i, f, headers))}
        ${
          unused.length > 0 &&
          html`<p class="field-hint u-m-0">
            Not imported:
            ${unused.slice(0, 12).join(', ')}${unused.length > 12 ? ' and ' + (unused.length - 12) + ' more' : ''}.
          </p>`
        }
      </div>`
    }
  </section>`;
}

function matchStep(): SafeHtml {
  const on = work.sheets.filter((s) => s.target);
  const ready = on.length > 0 && on.every((s) => !lacks(s).length);
  return html`<p class="set-explain imp-lead u-m-0" tabindex="-1">
      <strong>${work.fileName}</strong>. Check that each sheet is read as the right thing.
    </p>
    ${work.sheets.map(sheetCard)}
    ${!on.length && html`<p class="field-hint u-m-0">Choose what to import at least one sheet as.</p>`}
    <div class="modal-foot">
      <button type="button" class="btn btn-secondary btn-sm" data-action="imp-back">Back</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="imp-next" ${flag(!ready, 'disabled')}>
        Check the rows
      </button>
    </div>`;
}

// ---- Step 3

const LIST_LIMIT = 40;

function rowList(title: string, rows: PlanRow[], cls: string): SafeHtml {
  return html`<div class="imp-list ${cls}">
    <h4>${title}</h4>
    <ul>
      ${rows
        .slice(0, LIST_LIMIT)
        .map(
          (r) =>
            html`<li>
              <span class="mono">Row ${r.row}</span> ${r.title && html`<strong>${r.title}</strong>: `}${r.text}
            </li>`,
        )}
      ${rows.length > LIST_LIMIT && html`<li>and ${(rows.length - LIST_LIMIT).toLocaleString()} more</li>`}
    </ul>
  </div>`;
}

function wordsCard(p: ImportPlan): SafeHtml[] {
  return p.unknown.map((u) => {
    const s = work.sheets[u.sheet];
    const f = fieldsOf(s.target || 'batches').find((x) => x.key === u.field)!;
    const must = f.fallback !== undefined && !f.list;
    return html`<div class="imp-words" data-key="${'w' + u.sheet + u.field}">
      <h4>${u.label}: words WunderLab doesn’t know</h4>
      ${u.words.slice(0, 30).map((w, n) => {
        const id = 'imp-w-' + u.sheet + '-' + u.field + '-' + n;
        const said = s.words[u.field]?.[w.toLowerCase().replace(/\s+/g, ' ').trim()];
        return html`<div class="imp-field" data-key="${w}">
          <label for="${id}">“${w}”</label>
          <select
            id="${id}"
            class="select select-sm"
            data-action="imp-word"
            data-s="${u.sheet}"
            data-f="${u.field}"
            data-w="${w}"
          >
            ${
              f.list
                ? html`<option value="+">
                    ${canEditSettings() ? 'Add to ' + LIST_INFO[f.list].title.toLowerCase() : 'Keep as written'}
                  </option>`
                : must && html`<option value="?" ${flag(said === undefined, 'selected')}>Choose what it means</option>`
            }
            ${(f.choices || []).map((c) => html`<option value="${c.key}" ${flag(said === c.key, 'selected')}>${c.label}</option>`)}
            ${!must && html`<option value="" ${flag(said === '', 'selected')}>Leave empty</option>`}
          </select>
        </div>`;
      })}
    </div>`;
  });
}

function checkStep(): SafeHtml {
  const p = (work.plan = planImport(work.sheets, work.mode));
  const all = p.sheets.flatMap((s) => s.rows);
  // How many rows match something in the lab does not depend on what is done with them.
  const matches = all.filter((r) => r.result === 'skip' || r.result === 'change' || r.result === 'same').length;
  const n = planSize(p);
  const totals = countResults(all);
  const notes = p.sheets.flatMap((s) => s.rows.flatMap((r) => r.notes.map((text) => ({ ...r, text }))));
  const line = (r: number, text: string) => (r ? [text] : []);
  return html`<p class="set-explain imp-lead u-m-0" tabindex="-1">
      Nothing is saved yet. This is what the import will do:
    </p>
    <div class="imp-results">
      ${p.sheets.map((s) => {
        const c = countResults(s.rows);
        const noun = TARGET_NOUNS[s.target];
        const parts = [
          ...line(c.new, 'add ' + count(c.new, noun)),
          ...line(c.change, 'change ' + count(c.change, noun)),
          ...line(c.same, c.same.toLocaleString() + ' already the same'),
          ...line(c.skip, 'skip ' + c.skip.toLocaleString() + ' already in the lab'),
          ...line(c.problem, c.problem.toLocaleString() + ' can’t be used'),
        ];
        return html`<div class="imp-result">
          <strong>${s.name}</strong><span>${parts.length ? parts.join(' · ') : 'no rows'}</span>
        </div>`;
      })}
    </div>
    ${wordsCard(p)}
    ${
      matches > 0 &&
      html`<div class="imp-mode" role="group" aria-label="Rows already in the lab">
        <h4>${count(matches, ['row matches', 'rows match'])} something already in the lab</h4>
        <label class="tick-area"
          ><input
            type="radio"
            name="imp-mode"
            value="skip"
            data-action="imp-mode"
            ${flag(work.mode === 'skip', 'checked')}
          />
          <span>Leave the lab’s copy as it is</span></label
        >
        <label class="tick-area"
          ><input
            type="radio"
            name="imp-mode"
            value="update"
            data-action="imp-mode"
            ${flag(work.mode === 'update', 'checked')}
          />
          <span>Update it from the file <span class="dim">(blank cells change nothing)</span></span></label
        >
      </div>`
    }
    ${extras(p).map((t) => html`<p class="field-hint u-m-0">${t}</p>`)}
    ${totals.problem > 0 && listBySheet(p, 'problem', 'Can’t be used', 'bad')}
    ${totals.change > 0 && listBySheet(p, 'change', 'Will change', '')}
    ${notes.length > 0 && rowList('Good to know', notes, 'warn')}
    <div class="modal-foot">
      <button type="button" class="btn btn-secondary btn-sm" data-action="imp-back">Back</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="imp-run" ${flag(!n, 'disabled')}>
        ${n ? 'Import ' + count(n, ['record', 'records']) : 'Nothing to import'}
      </button>
    </div>`;
}

const listBySheet = (p: ImportPlan, result: PlanRow['result'], title: string, cls: string): SafeHtml =>
  joinHtml(
    p.sheets.flatMap((s) => {
      const rows = s.rows.filter((r) => r.result === result);
      return rows.length ? [rowList(title + (p.sheets.length > 1 ? ': ' + s.name : ''), rows, cls)] : [];
    }),
  );

/** What the import does besides the rows themselves. */
function extras(p: ImportPlan): string[] {
  const out: string[] = [];
  const some = (l: string[]) =>
    l.length > 8 ? l.slice(0, 8).join(', ') + ' and ' + (l.length - 8) + ' more' : andList(l);
  if (p.strainsAdded.length)
    out.push(
      count(p.strainsAdded.length, ['strain is', 'strains are']) +
        ' added because rows name ' +
        (p.strainsAdded.length === 1 ? 'it' : 'them') +
        ': ' +
        some(p.strainsAdded) +
        '.',
    );
  if (p.listAdds.length) out.push('Added to the lab’s lists: ' + some(p.listAdds.map((a) => a.label)) + '.');
  if (p.harvestedBatches.length)
    out.push('Marked harvested, as they now have a harvest: ' + some([...new Set(p.harvestedBatches)]) + '.');
  if (p.sheets.some((s) => s.target === 'batches' && s.rows.some((r) => r.result === 'new')))
    out.push('Imported batches start without reminders.');
  return out;
}

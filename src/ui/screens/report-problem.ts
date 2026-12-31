// The "Report a problem" window: shows the whole report, to copy, save or clear.
import { PROJECT_PAGE } from '../../core/constants';
import type { LogEntry } from '../../core/problems';
import { readProblemLog } from '../../data/problem-log';
import { modalHead } from '../components/form-parts';
import { byId } from '../dom';
import { openModalOver } from '../feedback';
import { html } from '../html';
import { svg } from '../icons';
import { IN_REPORT, reportText } from '../report-text';

let entries: LogEntry[] = [];

const note = () => byId('rp-note')?.value || '';
export const currentReport = (most?: number) => reportText(entries, note(), most);
export const reportEntries = () => entries;
export const reportNote = note;

export function drawReport(): void {
  const box = byId('rp-text');
  if (box) box.textContent = currentReport();
}

function summary(): string {
  if (!entries.length) return 'Nothing has gone wrong since the log was last cleared.';
  const n = entries.length === 1 ? 'One problem noted.' : entries.length + ' problems noted.';
  return entries.length > IN_REPORT ? `${n} The newest ${IN_REPORT} are shown; a saved file holds them all.` : n;
}

/** After the log was cleared, with the window still open. */
export function emptyReport(): void {
  entries = [];
  drawReport();
  byId('rp-count').textContent = summary();
  document.querySelector('[data-action=report-clear]')?.remove();
}

export async function openReportModal(): Promise<void> {
  ({ entries } = await readProblemLog());
  openModalOver(
    html`${modalHead('Report a problem')}
      <div class="modal-body">
        <p class="u-m-0 u-muted u-body">
          The app notes on this device when something goes wrong. Nothing is sent by itself: copy or save the report and
          share it as you like. It leaves out names, codes, notes and photos from your lab.
        </p>
        <div>
          <label class="field-label" for="rp-note">What were you doing when it went wrong?</label>
          <textarea id="rp-note" class="textarea" rows="3" data-action="report-note"></textarea>
        </div>
        <div>
          <div class="field-label" id="rp-title">The report</div>
          <pre id="rp-text" class="report-text" tabindex="0" role="region" aria-labelledby="rp-title"></pre>
          <div class="field-hint" id="rp-count">${summary()}</div>
        </div>
        <div class="row u-gap-8 u-wrap">
          <button type="button" class="btn btn-primary btn-sm" data-action="report-copy">
            ${svg('clipboard', 'sm')} Copy report
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="report-save">
            ${svg('download', 'sm')} Save as a file
          </button>
          ${
            PROJECT_PAGE &&
            html`<button type="button" class="btn btn-secondary btn-sm" data-action="report-github">
              Open a report on GitHub
            </button>`
          }
          ${
            entries.length > 0 &&
            html`<button type="button" class="btn btn-secondary btn-sm" data-action="report-clear">
              Clear the log
            </button>`
          }
        </div>
      </div>`,
    'lg',
  );
  drawReport();
}

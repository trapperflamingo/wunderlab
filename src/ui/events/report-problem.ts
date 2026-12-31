// Clicks in the "Report a problem" window.
import { PROJECT_PAGE } from '../../core/constants';
import { errorText, todayISO, wasDeclined } from '../../core/format';
import { Persist } from '../../data/persist-bridge';
import { clearProblemLog, KEEP } from '../../data/problem-log';
import { onActions } from '../actions';
import { byId } from '../dom';
import { downloadText } from '../downloads';
import { showToast } from '../feedback';
import { issueLink } from '../report-text';
import {
  currentReport,
  drawReport,
  emptyReport,
  openReportModal,
  reportEntries,
  reportNote,
} from '../screens/report-problem';

/** Some views don't let a page use the clipboard directly; selecting and copying still works there. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    getSelection()?.selectAllChildren(byId('rp-text'));
    return document.execCommand('copy');
  }
}

onActions('input', { 'report-note': drawReport });

onActions('click', {
  'report-problem': openReportModal,
  'report-copy': async () => {
    if (await copy(currentReport())) showToast('Report copied.', 'info');
    else showToast('Copying is blocked here. The report is selected: press Ctrl+C, or save it as a file.', 'info');
  },
  'report-save': async () => {
    const name = 'wunderlab-problem-report-' + todayISO() + '.txt';
    try {
      if (Persist?.saveFile) {
        const path = await Persist.saveFile(name, currentReport(KEEP));
        if (path) showToast('Report saved to ' + path, 'info');
        return;
      }
      await downloadText(name, currentReport(KEEP), 'text/plain');
      showToast('Report saved.', 'info');
    } catch (err) {
      if (!wasDeclined(err)) showToast('Could not save the report: ' + errorText(err) + '. Copy it instead.', 'error');
    }
  },
  'report-github': async () => {
    const link = issueLink(PROJECT_PAGE, reportEntries(), reportNote());
    if (Persist?.problems) await Persist.problems.openIssue(link);
    else window.open(link, '_blank', 'noopener');
  },
  'report-clear': async () => {
    await clearProblemLog();
    emptyReport();
    showToast('Problem log cleared.', 'info');
  },
});

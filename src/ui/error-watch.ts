// Catches errors nothing else handled: writes them to the problem log and
// tells the person, once in a while rather than for each one.
import { wasDeclined } from '../core/format';
import { noteProblem } from '../core/problems';
import { readProblemLog, startProblemLog } from '../data/problem-log';
import { showMessage } from './messages';
import { view } from './view';

const QUIET_MS = 30000;
let told = -QUIET_MS;

/** Not faults: a browser notice about layout, and errors from scripts that aren't ours. */
const harmless = (text: string) => /ResizeObserver loop|^Script error\.?$/.test(text);

function caught(what: string, err: unknown, text: string): void {
  if (harmless(text)) return;
  noteProblem('error', what, err ?? text);
  if (performance.now() - told < QUIET_MS) return;
  told = performance.now();
  showMessage({
    text: 'Something went wrong. Check that your last change is there.',
    kind: 'error',
    report: true,
  });
}

export function watchErrors(): void {
  startProblemLog(() => view.currentView);
  window.addEventListener('error', (ev) => caught('Unexpected error', ev.error, String(ev.message || '')));
  window.addEventListener('unhandledrejection', (ev) => {
    // The person said no to the host's own question: nothing is wrong.
    if (wasDeclined(ev.reason)) return;
    caught('Unexpected error in the background', ev.reason, String((ev.reason as Error | null)?.message || ''));
  });
}

/** After start-up: says so if the app stopped without warning last time. */
export async function mentionCrash(): Promise<void> {
  const { crashed } = await readProblemLog();
  if (crashed) showMessage({ text: 'WunderLab closed unexpectedly last time.', kind: 'info', report: true });
}

// "A newer version is out" (desktop app). The app never goes online by itself
// unless the person allowed it: it asks once, and the answer is in Settings →
// This device. A check asks GitHub for the newest version number and sends
// nothing else; src-tauri/src/updates.rs makes it.
import { isNewer } from '../core/version';
import { Persist, safeStorage } from '../data/persist-bridge';
import { prefs, setPrefs } from '../data/prefs';
import { hasLabData } from './backup-run';
import { openUpdateQuestion } from './screens/update-question';
import { showMessage } from './messages';

const LAST_CHECK_KEY = 'wunderlab_update_check';
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
/** After start-up, so the question doesn't come before the lab is on screen. */
const START_WAIT = 3000;

/** The newest version the last check found, and when that was. */
function lastCheck(): { at: number; newest: string } {
  try {
    const c = JSON.parse(safeStorage.get(LAST_CHECK_KEY, '{}'));
    return { at: Number(c.at) || 0, newest: String(c.newest || '') };
  } catch {
    return { at: 0, newest: '' };
  }
}

/** The version that could be installed instead of this one, or ''. */
export function versionWaiting(): string {
  const { newest } = lastCheck();
  return isNewer(newest, __APP_VERSION__) ? newest : '';
}

/** Asks GitHub now. Resolves to a newer version, or ''. Fails when GitHub can't be reached. */
export async function checkForUpdate(): Promise<string> {
  const newest = (await Persist?.newestVersion?.()) || '';
  safeStorage.set(LAST_CHECK_KEY, JSON.stringify({ at: Date.now(), newest }));
  return versionWaiting();
}

function tell(version: string): void {
  showMessage({
    text: 'WunderLab ' + version + ' is out. You have ' + __APP_VERSION__ + '.',
    kind: 'info',
    page: { text: "See what's new", path: '/releases/latest' },
  });
}

async function checkIfDue(): Promise<void> {
  const since = Date.now() - lastCheck().at;
  // A clock that was set back must not stop the checks.
  if (since >= 0 && since < DAY) return;
  try {
    const newer = await checkForUpdate();
    if (newer) tell(newer);
  } catch {
    // Offline is normal in a grow room: try again in an hour, and say nothing.
  }
}

const busy = () =>
  !!document.querySelector('#modal-root:not(.hidden), #confirm-root:not(.hidden)') ||
  !!document.activeElement?.matches('input, select, textarea');

function step(): void {
  const choice = prefs().updates;
  if (choice === 'on') void checkIfDue();
  // A new person has other things to look at first.
  else if (choice === 'ask' && hasLabData() && !busy()) {
    // Asked once: closing the window without an answer means no.
    setPrefs((p) => {
      p.updates = 'off';
    });
    openUpdateQuestion();
  }
}

export function startUpdateClock(): void {
  if (!Persist?.newestVersion) return;
  setTimeout(step, START_WAIT);
  setInterval(step, HOUR);
}

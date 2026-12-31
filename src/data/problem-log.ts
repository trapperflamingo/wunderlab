// The problem log: what went wrong on this device, kept to help find bugs.
// It stays here: it is not synced, not in backups, and never sent by the app.
import { onProblem, onStep, recentSteps, type LogEntry, type Problem } from '../core/problems';
import { Persist } from './persist-bridge';
import { cleanText, readError, typedTexts } from './problem-text';
import { state } from './state';

const KEY = 'wl_problem_log';
export const KEEP = 200;
/** A fault that repeats without end must not fill the log. */
const PER_SESSION = 100;

// Without a log of its own (the desktop app has one), this browser keeps it.
const inBrowser = {
  read(): LogEntry[] {
    try {
      const list = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },
  write(list: LogEntry[]): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  },
};
/** Kept for this session when the browser stores nothing. */
let unsaved: LogEntry[] = [];

let screenName = () => '';
const seen = new Map<string, number>();
let written = 0;

function keep(p: Problem): void {
  try {
    const { message, stack } = readError(p.err, typedTexts(state));
    const same = [p.kind, p.what, message, stack[0]].join('|');
    const times = (seen.get(same) || 0) + 1;
    seen.set(same, times);
    // The 1st, 2nd, 10th, 100th time…: enough to see that it repeats.
    if (written >= PER_SESSION || (times > 2 && !/^10+$/.test(String(times)))) return;
    written++;
    add({
      at: p.at,
      version: __APP_VERSION__,
      kind: p.kind,
      what: p.what,
      message,
      stack,
      screen: screenName(),
      steps: recentSteps(),
      ...(times > 1 && { times }),
    });
  } catch {
    // Writing down a problem must never cause another.
  }
}

function add(entry: LogEntry): void {
  if (Persist?.problems) {
    Persist.problems.add(entry).catch(() => unsaved.push(entry));
    return;
  }
  const list = [...inBrowser.read(), entry].slice(-KEEP);
  if (!inBrowser.write(list) && !inBrowser.write(list.slice(-KEEP / 4))) unsaved = [...unsaved, entry].slice(-KEEP);
}

/** Starts keeping what goes wrong; `screen` names the screen that is open. */
export function startProblemLog(screen: () => string): void {
  screenName = screen;
  onProblem(keep);
  onStep((all) => void Persist?.problems?.steps(all).catch(() => {}));
}

/** The log, newest first, and whether the app stopped unexpectedly last time. */
export async function readProblemLog(): Promise<{ entries: LogEntry[]; crashed: boolean }> {
  const stored = await Persist?.problems?.read().catch(() => null);
  const typed = typedTexts(state);
  const entries = [...(stored?.entries ?? inBrowser.read()), ...unsaved]
    .slice(-KEEP)
    // The desktop part writes some itself, without knowing the lab.
    .map((e) => ({ ...e, message: cleanText(e.message || '', typed), stack: e.stack || [] }))
    .sort((a, b) => b.at.localeCompare(a.at));
  return { entries, crashed: !!stored?.crashed };
}

export async function clearProblemLog(): Promise<void> {
  unsaved = [];
  seen.clear();
  written = 0;
  if (Persist?.problems) await Persist.problems.clear();
  else inBrowser.write([]);
}

// The bug report as plain text: what a person sees is exactly what they share.
import { ALL_STORES } from '../core/types';
import type { LogEntry } from '../core/problems';
import { Persist } from '../data/persist-bridge';
import { state } from '../data/state';
import { StoreDB } from '../data/store';

/** How many of the newest problems a copied report holds. */
export const IN_REPORT = 20;

const where = () =>
  Persist?.place === 'computer' ? 'Desktop app' : Persist ? 'Hosted on Claude' : 'Web page, nothing saved';

/** About the app and the device: numbers and settings, no records. */
function facts(): string[] {
  const counts = ALL_STORES.map((s) => s.replace('_', ' ') + ' ' + state[s].length).join(', ');
  return [
    'Version: ' + __APP_VERSION__,
    'App: ' + where(),
    'Browser: ' + navigator.userAgent,
    `Window: ${innerWidth} × ${innerHeight}, scale ${Math.round(devicePixelRatio * 100) / 100}`,
    'Saving: ' +
      (StoreDB.mode === 'device' ? 'on' : 'off') +
      (Persist ? `, ${Persist.pendingCount} waiting, ${Persist.failedCount} failed` : ''),
    'Records: ' + counts,
  ];
}

function entryText(e: LogEntry): string {
  return [
    `${e.at}  ${e.what}${e.times ? ` (${e.times} times)` : ''}`,
    e.message && '  ' + e.message,
    ...e.stack.map((l) => '    ' + l),
    e.screen && '  Screen: ' + e.screen,
    e.steps?.length && '  Buttons pressed: ' + e.steps.join(', '),
    e.version !== __APP_VERSION__ && '  Version: ' + e.version,
  ]
    .filter(Boolean)
    .join('\n');
}

export function reportText(entries: readonly LogEntry[], note: string, most = IN_REPORT): string {
  const shown = entries.slice(0, most);
  return [
    'WunderLab problem report',
    '',
    'What I was doing:',
    note.trim() || '(not filled in)',
    '',
    ...facts(),
    '',
    shown.length < entries.length
      ? `Problems, newest first (${shown.length} of ${entries.length}):`
      : 'Problems, newest first:',
    '',
    shown.length ? shown.map(entryText).join('\n\n') : 'None noted.',
    '',
  ].join('\n');
}

const MAX_LINK = 6000;
/** A new bug report on the project's page, filled in. Older problems are left out when it gets too long. */
export function issueLink(page: string, entries: readonly LogEntry[], note: string): string {
  for (let most = 5; ; most--) {
    const body = '```text\n' + reportText(entries, note, most) + '```\n';
    const link = page + '/issues/new?' + new URLSearchParams({ labels: 'bug', body });
    if (link.length <= MAX_LINK || most === 0) return link.slice(0, 8000).replace(/%[0-9A-F]?$/, '');
  }
}

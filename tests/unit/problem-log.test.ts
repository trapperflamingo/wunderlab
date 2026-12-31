// The problem log: what it keeps, and above all what it leaves out.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noteProblem, noteStep, recentSteps, type LogEntry } from '../../src/core/problems';
import { clearProblemLog, KEEP, readProblemLog, startProblemLog } from '../../src/data/problem-log';
import { cleanText, readError, typedTexts } from '../../src/data/problem-text';
import { state } from '../../src/data/state';
import { issueLink, reportText } from '../../src/ui/report-text';

const lab = {
  strains: [{ id: 'str_1', name: 'Golden Teacher Ann', species: 'P. cubensis' }],
  batches: [
    {
      id: 'bat_1',
      batch_code: 'GR-0042',
      stage: 'grain',
      notes: 'Line one\nSmells of apple',
      custom: { f1: 'Mars hybrid' },
    },
  ],
  notes: [{ id: 'n1', title: 'Ann', content: 'private', tags: ['closet'] }],
} as unknown as Partial<typeof state>;

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.clear();
  startProblemLog(() => 'inventory');
  await clearProblemLog();
  Object.assign(state, lab);
});

describe('what is left out', () => {
  const clean = (t: string) => cleanText(t, typedTexts(state));
  it('anything typed into the lab, in whole words', () => {
    expect(clean('Cannot save GR-0042 of Golden Teacher Ann')).toBe('Cannot save [lab text] of [lab text]');
    expect(clean('no field Mars hybrid in closet, Smells of apple')).toBe(
      'no field [lab text] in [lab text], [lab text]',
    );
    expect(clean('stage grain is not known')).toBe('stage grain is not known');
  });
  it('quoted text, unless it is a name in the code', () => {
    expect(clean(`Unexpected token 'B', "Blue Oyster 7"... is not valid JSON`)).toBe(
      'Unexpected token "[text]", "[text]"... is not valid JSON',
    );
    expect(clean("Cannot read properties of undefined (reading 'batch_code')")).toContain("'batch_code'");
    expect(clean("It can't be read and won't open")).toBe("It can't be read and won't open");
  });
  it('folders, accounts, addresses and pictures', () => {
    expect(clean('open /home/maria/My Lab/backup.json: denied')).toBe('open [file .json]: denied');
    expect(clean('open /run/media/maria/USB/x: denied')).toBe('open [file]: denied');
    expect(clean('C:\\Users\\maria\\lab.db: locked')).toBe('[file .db]: locked');
    expect(clean('data/users/u_abc123/mine/batches/x failed')).not.toContain('u_abc123');
    expect(clean('from maria@example.com')).toBe('from [email]');
    expect(clean('bad data:image/png;base64,iVBORw0KGgo= here')).toBe('bad [data] here');
    expect(clean('GET https://host.example/u/maria/file.js?token=abc:4:20 failed')).toBe('GET file.js:4:20 failed');
  });
});

it('reads the place in the code from both kinds of browser, not the message', () => {
  const chrome = Object.assign(new TypeError('x is bad\nfor GR-0042'), {});
  chrome.stack =
    'TypeError: x is bad\nfor GR-0042\n    at save (https://h.example/a/index-Ab1.js:1:234)\n    at async https://h.example/a/index-Ab1.js:2:5';
  const r = readError(chrome, typedTexts(state));
  expect(r.message).toBe('TypeError: x is bad\nfor [lab text]');
  expect(r.stack).toEqual(['at save (index-Ab1.js:1:234)', 'at async index-Ab1.js:2:5']);
  const webkit = {
    name: 'TypeError',
    message: 'no',
    stack: 'save@tauri://localhost/assets/index-Ab1.js:1:234\n[native code]',
  };
  expect(readError(webkit, []).stack).toEqual(['save@index-Ab1.js:1:234']);
  expect(readError('plain words from the desktop part', []).message).toBe('plain words from the desktop part');
});

it('keeps an entry with the screen and the last buttons', async () => {
  noteStep('nav', 'inventory');
  noteStep('open-inv-modal');
  noteStep('Golden Teacher'); // not a button's name
  noteProblem('save', 'Saving failed: batches', new Error('disk full'));
  const { entries, crashed } = await readProblemLog();
  expect(crashed).toBe(false);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    what: 'Saving failed: batches',
    message: 'Error: disk full',
    screen: 'inventory',
  });
  expect(entries[0].steps!.slice(-2)).toEqual(['nav inventory', 'open-inv-modal']);
  for (let i = 0; i < 50; i++) noteStep('undo');
  expect(recentSteps()).toHaveLength(20);
});

it('does not fill up when one fault repeats, and keeps the newest', async () => {
  const same = new Error('again');
  for (let i = 0; i < 1000; i++) noteProblem('error', 'Unexpected error', same);
  expect((await readProblemLog()).entries.map((e) => e.times ?? 1).sort((a, b) => a - b)).toEqual([
    1, 2, 10, 100, 1000,
  ]);
  await clearProblemLog();
  expect((await readProblemLog()).entries).toEqual([]);
  const old = Array.from({ length: KEEP }, (_, i) => ({ at: '2026-01-01', what: 'old ' + i, message: '', stack: [] }));
  localStorage.setItem('wl_problem_log', JSON.stringify(old));
  noteProblem('error', 'new one', same);
  const { entries } = await readProblemLog();
  expect(entries).toHaveLength(KEEP);
  expect(entries[0].what).toBe('new one');
});

it('still works when the browser stores nothing or the log is damaged', async () => {
  localStorage.setItem('wl_problem_log', '{oops');
  expect((await readProblemLog()).entries).toEqual([]);
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  noteProblem('error', 'kept for now', new Error('x'));
  set.mockRestore();
  expect((await readProblemLog()).entries[0].what).toBe('kept for now');
});

it('a report says which app and device, with counts but no records', () => {
  const entry = {
    at: '2026-12-29T10:00:00Z',
    version: '0.0.9',
    kind: 'error',
    what: 'W',
    message: 'M',
    stack: ['at a (i.js:1:2)'],
  };
  const text = reportText(Array(30).fill(entry) as LogEntry[], ' I pressed save ');
  expect(text).toContain('What I was doing:\nI pressed save');
  expect(text).toContain('batches 1');
  expect(text).toContain('20 of 30');
  expect(text).toContain('Version: 0.0.9');
  expect(text).not.toMatch(/GR-0042|Golden|closet/);
  const link = issueLink(
    'https://github.com/a/b',
    Array(30).fill({ ...entry, message: 'é'.repeat(400) }) as LogEntry[],
    'x',
  );
  expect(link.length).toBeLessThanOrEqual(6000);
  expect(new URL(link).searchParams.get('body')).toContain('M'.slice(1) + 'What I was doing:');
});

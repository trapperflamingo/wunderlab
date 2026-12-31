// Screen text uses sentence case: a capital on the first word and on names
// only (Material 3 review item 19), and buttons and options have no "…" (24).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
const TITLE_CASE = /(?<![.?!:] )\b[A-Z][a-z]+(?: (?:&amp; |& |\/ )?[A-Z][a-z]+)+/g;
/** Names, and places where a second sentence or a control's name starts. */
const ALLOWED = [
  'An Excel',
  'Google Sheets',
  'Press Save',
  'Use Export',
  'Use Undo',
  'Vice City',
  'Cloud Drive',
  'Without Wi',
  'About Wunder',
  'About WunderLab',
  'Trapper Flamingo',
  'Affero General Public',
  'Affero General Public License',
  'General Public',
];

describe('wording', () => {
  const lines = [...files('src/ui'), 'index.html']
    .filter((f) => !f.endsWith('icons.ts'))
    .flatMap((f) =>
      readFileSync(f, 'utf8')
        .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|<title>.*?<\/title>/g, '')
        .split('\n')
        .filter((l) => !/^\s*(\/\/|import)/.test(l))
        .map((l) => f + ': ' + l.trim()),
    );

  it('uses sentence case', () => {
    const bad = lines.filter((l) => (l.match(TITLE_CASE) || []).some((m) => !ALLOWED.includes(m)));
    expect(bad).toEqual([]);
  });

  it('has no ellipsis on options and buttons', () => {
    expect(lines.filter((l) => /(<option|<button|placeholder=)[^\n]*(…|[a-z]\.\.\.)/.test(l))).toEqual([]);
  });
});

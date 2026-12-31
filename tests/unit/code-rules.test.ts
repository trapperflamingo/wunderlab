// House rules for the source, checked so they stay true.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}
const SRC = files(join(__dirname, '../../src')).map((p) => ({
  path: p.split('/src/')[1],
  text: readFileSync(p, 'utf8'),
}));
const offenders = (re: RegExp, allowed: string[] = [], only = '') =>
  SRC.filter((f) => !allowed.includes(f.path) && f.path.startsWith(only))
    .flatMap((f) => f.text.split('\n').map((line, i) => ({ f, line, i })))
    .filter(({ line }) => re.test(line) && !line.trim().startsWith('//') && !line.trim().startsWith('*'))
    .map(({ f, i, line }) => f.path + ':' + (i + 1) + '  ' + line.trim());

describe('source rules', () => {
  it('screens set markup only through setHtml (clearing with an empty string is fine)', () => {
    expect(offenders(/\.innerHTML\s*=(?!\s*'')/, ['ui/html.ts'])).toEqual([]);
    expect(offenders(/insertAdjacentHTML\(/, ['ui/html.ts'])).toEqual([]);
  });
  it('markup is built with the html template, not by escaping by hand', () => {
    expect(offenders(/\besc\(/, ['ui/html.ts', 'ui/markdown.ts'], 'ui/')).toEqual([]);
  });
  it('raw() is kept to the few places that build trusted markup themselves', () => {
    expect(offenders(/\braw\(/, ['ui/html.ts', 'ui/icons.ts', 'ui/markdown.ts', 'ui/today-buttons.ts'])).toEqual([]);
  });
  it('no loose any types', () => {
    expect(offenders(/:\s*any\b|\bas any\b|<any>|\bany\[\]/)).toEqual([]);
  });

  it('puts fixed styles in the style files, not on elements', () => {
    const bad = files('src/ui').flatMap((f) =>
      (readFileSync(f, 'utf8').match(/style="[^"]*"/g) || []).filter((s) => !s.includes('${')).map((s) => f + ': ' + s),
    );
    expect(bad).toEqual([]);
  });

  it('has one version number', () => {
    const web = JSON.parse(readFileSync('package.json', 'utf8')).version;
    expect(readFileSync('src-tauri/Cargo.toml', 'utf8')).toContain(`\nversion = "${web}"\n`);
    expect(JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version).toBe('../package.json');
  });
});

it('every window gets its heading and close button from form-parts.ts', () => {
  expect(offenders(/class="modal-head"/, ['ui/components/form-parts.ts', 'ui/feedback.ts'])).toEqual([]);
});

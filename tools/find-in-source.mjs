// Turns the places in a problem report (index-abc123.js:1:23456) into files and
// lines of the source. Check out the version the report names, then:
//   node tools/find-in-source.mjs report.txt
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { SourceMap } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node tools/find-in-source.mjs report.txt');
  process.exit(2);
}
const out = mkdtempSync(path.join(os.tmpdir(), 'wl-maps-'));
try {
  execFileSync('npx', ['vite', 'build', '--sourcemap', 'hidden', '--outDir', out, '--logLevel', 'error'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const maps = new Map(
    readdirSync(path.join(out, 'assets'))
      .filter((f) => f.endsWith('.js.map'))
      .map((f) => [f.slice(0, -4), new SourceMap(JSON.parse(readFileSync(path.join(out, 'assets', f), 'utf8')))]),
  );
  const other = new Set();
  const text = readFileSync(file, 'utf8').replace(/([\w.-]+\.js):(\d+):(\d+)/g, (all, name, line, col) => {
    const map = maps.get(name);
    if (!map) {
      other.add(name);
      return all;
    }
    const at = map.findEntry(Number(line) - 1, Number(col) - 1);
    if (!at.originalSource) return all;
    return (
      at.originalSource.replace(/^.*?(?=(src|node_modules)\/)/, '') +
      ':' +
      (at.originalLine + 1) +
      (at.name ? ' ' + at.name : '')
    );
  });
  console.log(text);
  if (other.size)
    console.error(
      `\nNot from this version of the source: ${[...other].join(', ')}. This one builds ${[...maps.keys()]}.`,
    );
} finally {
  rmSync(out, { recursive: true, force: true });
}

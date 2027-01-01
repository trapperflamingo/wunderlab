// Writes dist/licenses.txt: WunderLab's license and those of everything built
// into it, which their authors ask to travel with every copy. About → Licenses
// shows it, without internet. Run by the builds:
//   node tools/notices.mjs             the web part
//   node tools/notices.mjs --desktop   and the Rust libraries in the desktop app
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const MIT = `Permission is hereby granted${read('docs/THIRD-PARTY.md').split('Permission is hereby granted')[1].split('\n## ')[0]}`;

/** The license texts in a package's folder. */
function textsIn(folder) {
  return readdirSync(folder)
    .filter((f) => /^(un)?licen[sc]e|^copying|^notice|^copyright/i.test(f))
    .map((f) => join(folder, f))
    .filter((f) => statSync(f).isFile())
    .map((f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim())
    .filter(Boolean);
}

function npmPackages() {
  const lock = JSON.parse(read('package-lock.json')).packages;
  return Object.entries(lock)
    .filter(([path, p]) => path && !p.dev && !p.optional && existsSync(join(root, path)))
    .map(([path]) => {
      const p = JSON.parse(read(path + '/package.json'));
      const home = typeof p.repository === 'string' ? p.repository : p.repository?.url || p.homepage || '';
      const by = typeof p.author === 'string' ? p.author : p.author?.name || '';
      return { name: p.name, version: p.version, license: p.license, home, by, texts: textsIn(join(root, path)) };
    });
}

/** The crates the Linux app is built from: not those for tests, building or other systems. */
function crates() {
  const target = 'x86_64-unknown-linux-gnu';
  const meta = JSON.parse(
    execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', target], {
      cwd: join(root, 'src-tauri'),
      maxBuffer: 1 << 28,
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const used = new Set();
  const visit = [meta.resolve.root];
  while (visit.length) {
    const id = visit.pop();
    if (used.has(id)) continue;
    used.add(id);
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) visit.push(d.pkg);
  }
  used.delete(meta.resolve.root);
  return meta.packages
    .filter((p) => used.has(p.id))
    .map((p) => ({
      name: p.name,
      version: p.version,
      license: p.license || '',
      home: p.repository || p.homepage || '',
      by: p.authors.join(', '),
      texts: textsIn(dirname(p.manifest_path)),
    }));
}

/** Each text once, under the names of everything that has it. */
export function notices(packages) {
  const byText = new Map();
  const bare = [];
  for (const p of packages) {
    const title = `${p.name} ${p.version} (${p.license})${p.home ? '\n  ' + p.home : ''}`;
    if (p.texts.length) for (const t of p.texts) byText.set(t, [...(byText.get(t) || []), title]);
    else if (/\bMIT\b/.test(p.license))
      byText.set(`Copyright (c) ${p.by || 'the ' + p.name + ' authors'}\n\n${MIT}`.trim(), [title]);
    else
      bare.push(
        `${title}\n  By ${p.by || 'its authors'}. The text of its license is printed with other libraries above.`,
      );
  }
  const line = '='.repeat(72);
  const parts = [...byText].map(([text, names]) => `${line}\n${names.join('\n')}\n${line}\n\n${text}`);
  return [...parts, ...(bare.length ? [line + '\n' + bare.join('\n')] : [])].join('\n\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const desktop = process.argv.includes('--desktop');
  const packages = [...npmPackages(), ...(desktop ? crates() : [])].sort((a, b) => a.name.localeCompare(b.name));
  const out = [
    read('docs/THIRD-PARTY.md').trim(),
    `LIBRARIES\n\nThe source code of each is at the address under its name.${
      desktop
        ? ' The Rust standard library is under the MIT and Apache-2.0 licenses; SQLite is in the public domain.'
        : ''
    }`,
    notices(packages),
    'WUNDERLAB\n\n' + read('LICENSE').trim(),
  ].join('\n\n\n');
  writeFileSync(join(root, 'dist/licenses.txt'), out + '\n');
  console.log(`dist/licenses.txt: ${packages.length} libraries, ${Math.round(out.length / 1024)} KB`);
}

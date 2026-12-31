// Keeps the layers in order: lab rules and storage never depend on screens.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '../../src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

describe('layers', () => {
  for (const layer of ['core', 'data', 'platform', 'lab']) {
    it(`${layer}/ does not import screen code`, () => {
      const bad = files(path.join(SRC, layer)).flatMap((f) =>
        [...readFileSync(f, 'utf8').matchAll(/from '([^']+)'/g)]
          .map((m) => path.resolve(path.dirname(f), m[1]))
          .filter((t) => t.startsWith(path.join(SRC, 'ui')))
          .map((t) => path.relative(SRC, f) + ' -> ' + path.relative(SRC, t)),
      );
      expect(bad).toEqual([]);
    });
  }
  // core: types and pure rules. data: storage. lab: rules over the loaded lab.
  const ALLOWED: Record<string, string[]> = {
    core: ['core'],
    data: ['core', 'data', 'platform'],
    platform: ['core', 'data', 'platform'],
    lab: ['core', 'data', 'lab'],
  };
  for (const [layer, ok] of Object.entries(ALLOWED)) {
    it(`${layer}/ imports only from ${ok.join(', ')}`, () => {
      const bad = files(path.join(SRC, layer)).flatMap((f) =>
        [...readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)]
          .map((m) => path.relative(SRC, path.resolve(path.dirname(f), m[1])).split(path.sep)[0])
          .filter((top) => !ok.includes(top))
          .map((top) => path.relative(SRC, f) + ' -> ' + top),
      );
      expect(bad).toEqual([]);
    });
  }
  it('no file imports itself in a loop through others', () => {
    const imports = new Map(
      files(SRC).map((f) => [
        f,
        [...readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)]
          .map((m) => path.resolve(path.dirname(f), m[1]))
          .map((t) => (existsSync(t + '.ts') ? t + '.ts' : path.join(t, 'index.ts'))),
      ]),
    );
    const loops: string[] = [];
    const done = new Set<string>();
    const visit = (f: string, trail: string[]): void => {
      const at = trail.indexOf(f);
      if (at >= 0) return void loops.push([...trail.slice(at), f].map((x) => path.relative(SRC, x)).join(' -> '));
      if (done.has(f)) return;
      (imports.get(f) || []).forEach((t) => visit(t, [...trail, f]));
      done.add(f);
    };
    [...imports.keys()].forEach((f) => visit(f, []));
    expect(loops).toEqual([]);
  });
});

// Every button and form named in the markup must have a handler, and no name
// may be registered twice (the second would silently replace the first).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|html)$/.test(n) ? [p] : [];
  });
}

const sources = [...files('src'), 'index.html'].map((f) => readFileSync(f, 'utf8')).join('\n');
const named = (attr: string) =>
  new Set([...sources.matchAll(new RegExp(attr + `=\\\\?["']([a-z0-9-]+)\\\\?["']`, 'g'))].map((m) => m[1]));

let actions: typeof import('../../src/ui/actions');

beforeAll(async () => {
  actions = await import('../../src/ui/actions');
  await import('../../src/ui/events/app-shell');
  await import('../../src/ui/events/backups');
  await import('../../src/ui/events/batches');
  await import('../../src/ui/events/cultures-recipes');
  await import('../../src/ui/events/stock-notes-photos');
  await import('../../src/ui/events/inputs-and-forms');
  await import('../../src/ui/events/task-and-lab-clicks');
  await import('../../src/ui/events/settings');
  await import('../../src/ui/events/rule-settings');
  await import('../../src/ui/events/field-settings');
  await import('../../src/ui/events/stage-settings');
  await import('../../src/ui/events/batch-bulk');
  await import('../../src/ui/events/device-settings');
  await import('../../src/ui/events/export');
  await import('../../src/ui/events/import');
  await import('../../src/ui/events/report-problem');
  await import('../../src/ui/events/updates');
});

describe('action table', () => {
  it('has no name registered twice', () => {
    expect(actions.duplicateActions).toEqual([]);
  });

  it('handles every data-action in the markup', () => {
    const known = new Set([
      ...actions.registeredActions('click'),
      ...actions.registeredActions('change'),
      ...actions.registeredActions('input'),
    ]);
    // Names handled by prefix (batch log 'log-…', phone sync 'sync-…') or by
    // their own screen's listeners.
    expect(named('data-action').size).toBeGreaterThan(50);
    const missing = [...named('data-action')].filter((a) => !known.has(a) && !/^(log|sync)-/.test(a));
    expect(missing).toEqual([]);
  });

  it('handles every data-form in the markup', () => {
    expect(named('data-form').size).toBeGreaterThan(8);
    const known = new Set(actions.registeredActions('form'));
    expect([...named('data-form')].filter((f) => !known.has(f))).toEqual([]);
  });
});

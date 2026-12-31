// Records with missing, wrong or absurd values, as a hand-edited or damaged
// backup could hold: every screen and window must still open.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, records } from './lab';

const RUNS = Number(process.env.DAMAGE_RUNS || 6);
const VIEWS = ['today', 'dashboard', 'genealogy', 'cultures', 'recipes', 'inventory', 'gallery', 'notes', 'tasks'];
const MORE_VIEWS = ['log', 'settings'];
const WINDOWS =
  'open-batch-detail,open-culture-detail,open-recipe-modal,open-inv-modal,open-note-modal,open-photo-lightbox,open-task-modal,open-strain-modal,edit-harvest,open-batch-create'.split(
    ',',
  );
const GONE = Symbol('gone');
const WRONG: unknown[] = [
  GONE,
  GONE,
  null,
  0,
  -5,
  1e308,
  {},
  [],
  [null],
  '',
  'x',
  'constructor',
  '__proto__',
  'not a date',
  '9999-99-99',
  '2026-02-31',
  true,
  'z'.repeat(3000),
  { a: 1 },
];
const SETTINGS: Record<string, object> = {
  stages: { stages: [{ key: 'agar', label: 'Agar', abbr: 'AG', kind: 'agar' }] },
  custom_fields: {
    fields: [{ id: 'cfa1', target: 'batches', type: 'choice', label: 'Room', options: ['A'], in_table: true }],
  },
  reminders: {
    rules: [{ id: 'r_x1', stage: 'grain', kind: 'custom', title: 'Shake', at: { days: 2 }, until: { days: 9 } }],
    harvest_check_days: 4,
  },
  contamination_types: { items: [{ key: 'cobweb', label: 'Cobweb', color: 'rose' }] },
  batch_codes: { root: '{strain}-{nn}', child: '{parent}-{nn}' },
};

test('damaged records never stop a screen or window from opening', async ({ browser, baseURL }) => {
  test.setTimeout(20_000 + RUNS * 15_000);
  let seed = 1;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const spoil = (v: any, key: string, share: number): any => {
    if (key !== 'id' && key !== '_ord' && rnd(100) < share) return WRONG[rnd(WRONG.length)];
    if (Array.isArray(v)) return v.map((x) => spoil(x, '', share));
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v)
          .map(([k, x]) => [k, spoil(x, k, share)])
          .filter(([, x]) => x !== GONE),
      );
    return v;
  };
  const faults: string[] = [];
  for (let run = 1; run <= RUNS; run++) {
    seed = run * 7919;
    const docs: Record<string, any> = {};
    const all = { ...legacy.docs } as Record<string, any>;
    for (const [id, s] of Object.entries(SETTINGS)) all['lab_lists/' + id] = { id, ...s };
    for (const [k, v] of Object.entries(all))
      docs[k] = k.startsWith('meta/')
        ? v
        : { ...spoil({ inner: v }, 'id', run % 2 ? 4 : 15).inner, id: k.split('/')[1] };
    const host = new FakeHost();
    host.load({ docs, blobs: legacy.blobs });
    const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: run % 3 === 0 });
    let at = 'start';
    page.on('pageerror', (e) => faults.push(`run ${run} ${at}: ${e.stack?.slice(0, 500)}`));
    for (const v of [...VIEWS, ...MORE_VIEWS]) {
      at = v;
      await page.evaluate(
        async ([v, windows]) => {
          const wait = () => new Promise((r) => setTimeout(r, 30));
          document.querySelector<HTMLElement>(`[data-action=nav][data-view=${v}]`)?.click();
          await wait();
          for (const w of windows)
            for (const b of [...document.querySelectorAll<HTMLElement>(`#app-view [data-action=${w}]`)].slice(0, 3)) {
              b.click();
              await wait();
            }
          document.querySelector<HTMLElement>('#modal-root [data-action=close-modal]')?.click();
        },
        [v, WINDOWS] as const,
      );
    }
    const noted = await page.evaluate(() =>
      (JSON.parse(localStorage.getItem('wl_problem_log') || '[]') as any[]).map(
        (e) => `${e.what} on ${e.screen}: ${e.message} ${e.stack.slice(0, 4).join(' < ')}`,
      ),
    );
    faults.push(...noted.map((n) => `run ${run} ${n}`));
    await page.context().close();
  }
  expect(faults).toEqual([]);
});

test('a file says how many entries are damaged; replacing asks first where no safety copy is possible', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const file = {
    app: 'WunderLab',
    stores: { strains: [{ id: 's1', strain_code: 'S1', species: 'New' }, null, { id: '<b>' }, 'x'] },
  };
  await tap(page, '[data-action=open-restore]');
  await page.setInputFiles('#restore-file-input', {
    name: 'b.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(page.locator('#restore-summary')).toContainText('3 entries are damaged and will be left out');
  await page.locator('#btn-restore-replace').click();
  await expect(page.locator('#confirm-root .modal-title')).toHaveText('Replace everything in the lab?');
  await page.locator('#confirm-root [data-action=confirm-cancel]').last().click();
  expect(records(host, 'batches').length).toBe(10);
  await page.locator('#btn-restore-replace').click();
  await page.locator('#confirm-root [data-action=confirm-ok]').click();
  await expect.poll(() => records(host, 'batches').length).toBe(0);
  expect(records(host, 'strains').map((s) => s.id)).toEqual(['s1']);
  // And back again.
  await page.locator('.toast-undo').click();
  await expect.poll(() => records(host, 'batches').length).toBe(10);
});

test('a restore cut short leaves nothing out: new records are saved before old ones go', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const strains = Array.from({ length: 60 }, (_, i) => ({ id: 'n' + i, strain_code: 'N' + i, species: 'New' }));
  const seen: [number, number][] = [];
  const set = host.docs.delete.bind(host.docs);
  host.docs.delete = (k) => {
    seen.push([records(host, 'strains').filter((s) => s.species === 'New').length, 0]);
    return set(k);
  };
  await tap(page, '[data-action=open-restore]');
  await page.setInputFiles('#restore-file-input', {
    name: 'b.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ stores: { strains } })),
  });
  await page.locator('#btn-restore-replace').click();
  await page.locator('#confirm-root [data-action=confirm-ok]').click();
  await expect.poll(() => records(host, 'batches').length).toBe(0);
  expect(Math.min(...seen.map(([n]) => n))).toBeGreaterThanOrEqual(56); // four are saved at a time
});

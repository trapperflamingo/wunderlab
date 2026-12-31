// Text from people or files never runs as code.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, rec } from './lab';

test('a tampered backup cannot run code', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  const bad = '<img src=x onerror=window.__pwn=1>';
  const file = {
    stores: {
      strains: [{ id: 's1', species: bad, strain_code: 'S1' }],
      photos: [
        { id: 'x1', data_url: 'x" onerror="window.__pwn=1', thumbnail_url: 'x" onerror="window.__pwn=1', caption: bad },
      ],
      batches: [
        {
          id: 'x2',
          batch_code: 'E1',
          strain_id: 's1',
          generation: bad,
          status: '"><img src=x onerror=window.__pwn=1>',
          stage: 'agar',
          created_at: '2026-12-01',
        },
      ],
      harvests: [{ id: 'x3', batch_id: 'x2', flush_number: bad, wet_weight_g: 5 }],
    },
  };
  await tap(desk, '[data-action=open-restore]');
  await desk.setInputFiles('#restore-file-input', {
    name: 'b.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await tap(desk, '#modal-root button:has-text("Merge")');
  for (const view of ['dashboard', 'genealogy', 'gallery', 'notes', 'inventory', 'tasks', 'cultures', 'recipes']) {
    await tap(desk, `#sidebar-nav [data-view=${view}]`);
  }
  expect(await desk.evaluate(() => (window as any).__pwn)).toBeUndefined();
  expect(rec(host, 'batches', 'x2')).toBeTruthy();
});

// Every text a person (or a file, or another device) can put in a record or a
// lab setting is filled with markup that runs code if it is ever treated as
// markup. Every screen and window is then opened; the code must never run.
test('stored text never acts as markup on any screen or window', async ({ browser, baseURL }) => {
  const P = `"'><img src=x class=xss onerror="window.__xss=(window.__xss||0)+1"><svg onload="window.__xss=99">`;
  const keep =
    /^(id|_ord|updated_at|created_at|deleted_at|taken_at|harvested_at|done_at|due|until|at|data_url|thumbnail_url|status|stage|category|kind|type|unit|unit_label|source_type|method)$|_id$|_by$/;
  const poison = (v: any, key = ''): any => {
    if (Array.isArray(v)) return v.map((x) => poison(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poison(x, k)]));
    return typeof v === 'string' && !keep.test(key) ? v + P : v;
  };
  const fixture = JSON.parse(JSON.stringify(legacy));
  for (const [k, v] of Object.entries(fixture.docs)) if (!k.startsWith('meta/')) fixture.docs[k] = poison(v);
  // Lab settings with poisoned names, and values for the lab's own fields.
  fixture.docs['lab_lists/contamination_types'] = {
    id: 'contamination_types',
    items: [
      { key: 'trichoderma', label: 'Trich' + P },
      { key: 'cobweb', label: 'Cobweb' + P },
    ],
    updated_at: '2026-12-20T10:00:00.000Z',
  };
  fixture.docs['lab_lists/photo_categories'] = {
    id: 'photo_categories',
    items: [{ key: 'mycelium', label: 'Myc' + P }],
    updated_at: '2026-12-20T10:00:00.000Z',
  };
  fixture.docs['lab_lists/custom_fields'] = {
    id: 'custom_fields',
    fields: [
      { id: 'cfa1', target: 'batches', type: 'choice', label: 'Room' + P, options: ['A' + P, 'B'], in_table: true },
      { id: 'cfa2', target: 'harvests', type: 'text', label: 'Notes' + P, in_table: true },
      { id: 'cfa3', target: 'cultures', type: 'number', label: 'Count' + P, unit: 'u' + P },
    ],
    updated_at: '2026-12-20T10:00:00.000Z',
  };
  fixture.docs['lab_lists/stages'] = {
    id: 'stages',
    stages: [
      { key: 'agar', label: 'Agar' + P, abbr: 'AG', kind: 'agar' },
      { key: 'grain', label: 'Spawn' + P, abbr: 'SP', kind: 'grain' },
    ],
    updated_at: '2026-12-20T10:00:00.000Z',
  };
  fixture.docs['lab_lists/reminders'] = {
    id: 'reminders',
    rules: [{ id: 'r_x1', stage: 'grain', kind: 'custom', title: 'Shake {code}' + P, at: { days: 2 } }],
    harvest_check_days: 4,
    next_flush_days: 7,
    updated_at: '2026-12-20T10:00:00.000Z',
  };
  for (const [k, v] of Object.entries<any>(fixture.docs)) {
    if (k.startsWith('batches/')) v.custom = { cfa1: 'A' + P };
    if (k.startsWith('harvests/')) v.custom = { cfa2: 'note' + P };
  }
  const host = new FakeHost();
  host.load(fixture);
  for (const opts of [{}, { mobile: true }]) {
    const page = await host.open(browser, baseURL!, { id: 'u_owner' }, opts);
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('[data-action=nav]').length))
      .toBeGreaterThan(0);
    const fired = () =>
      page.evaluate(() => [(window as any).__xss || 0, document.querySelectorAll('img.xss, svg[onload]').length]);
    const click = async (sel: string) => {
      await page.evaluate((s) => document.querySelector<HTMLElement>(s)?.click(), sel);
      await page.waitForTimeout(250);
    };
    const views = [
      'today',
      'dashboard',
      'genealogy',
      'cultures',
      'recipes',
      'inventory',
      'notes',
      'gallery',
      'tasks',
      'log',
      'settings',
    ];
    for (const v of views) {
      await page.evaluate((view) => {
        const b = document.querySelector<HTMLElement>(`[data-action=nav][data-view=${view}]`);
        if (b) b.click();
      }, v);
      await page.waitForTimeout(300);
      if (v === 'genealogy')
        for (const tab of ['tree', 'table', 'timeline', 'strains'])
          await click(`[data-action=set-gen-tab][data-tab=${tab}]`);
      if (v === 'log') await click('[data-action=log-pick]');
      // Open each kind of window the screen offers, then close it.
      for (const a of [
        'open-batch-detail',
        'open-culture-detail',
        'open-culture-modal',
        'open-recipe-modal',
        'open-inv-modal',
        'open-note-modal',
        'open-task-modal',
        'open-strain-modal',
        'edit-harvest',
        'open-lightbox',
        'open-harvest-modal',
        'open-batch-create',
        'open-photo-upload',
        'open-compare-modal',
      ]) {
        const has = await page.evaluate((s) => !!document.querySelector(`#app-view [data-action=${s}]`), a);
        if (!has) continue;
        await click(`#app-view [data-action=${a}]`);
        await click('#modal-root [data-action=close-modal]');
      }
      expect(await fired(), `markup ran on ${v}`).toEqual([0, 0]);
    }
    // Windows reached from the menu.
    for (const a of ['open-export', 'open-trash', 'open-backups', 'open-labs', 'open-restore']) {
      await click('[data-action=open-more-sheet]');
      await click(`[data-action=${a}]`);
      await click('#modal-root [data-action=close-modal]');
    }
    // A batch window with everything on it.
    await page.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
    await page.waitForTimeout(300);
    expect(await fired(), 'markup ran in a window').toEqual([0, 0]);
    // The poisoned text is still shown, as text.
    await expect(page.locator('#modal-root')).toContainText('<img src=x');
  }
});

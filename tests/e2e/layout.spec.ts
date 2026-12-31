// What fits where: phones, computers, large text, touch sizes and navigation.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { FakeHost, tap } from './fake-host';
import { legacy, records } from './lab';

const uxMeasure = readFileSync(new URL('../../tools/ux-measure.js', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => !l.startsWith('//'))
  .join('\n')
  .replace(/;\s*$/, '');

test('the phone opens on Today and its quick buttons work', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect(page.locator('.today-screen .page-title')).toHaveText('Today');
  await tap(page, '.quick-grid [data-action=open-harvest-modal]');
  await expect(page.locator('#modal-root form[data-form=harvest]')).toBeVisible();
  await tap(page, '#modal-root [data-action=close-modal]');
  await tap(page, '.quick-grid [data-action=log-open]');
  await expect(page.locator('#log-search')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('on desktop, every table heading sits over its own column', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  let checked = 0;
  for (const v of ['dashboard', 'genealogy', 'inventory', 'recipes']) {
    await tap(desk, `[data-action=nav][data-view=${v}]`);
    const off = await desk.evaluate(() => {
      const bad: string[] = [];
      let tables = 0;
      document.querySelectorAll<HTMLTableElement>('table.stack').forEach((t) => {
        if (!t.getClientRects().length) return;
        const heads = [...t.querySelectorAll<HTMLElement>('thead th')];
        const cells = [...(t.querySelector('tbody tr')?.children || [])] as HTMLElement[];
        if (!heads.length || heads.length !== cells.length) return;
        tables++;
        if (getComputedStyle(t).display !== 'table') bad.push('display ' + getComputedStyle(t).display);
        heads.forEach((h, i) => {
          const a = h.getBoundingClientRect();
          const b = cells[i].getBoundingClientRect();
          if (Math.abs(a.left - b.left) > 1 || Math.abs(a.width - b.width) > 1) bad.push(h.textContent!.trim());
        });
      });
      return { bad, tables };
    });
    expect(off.bad, v).toEqual([]);
    checked += off.tables;
  }
  expect(checked).toBeGreaterThan(2);
});

test('on a narrow phone, every stock button fits inside its card', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await phone.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=inventory]')?.click());
  for (const width of [360, 390, 430]) {
    await phone.setViewportSize({ width, height: 800 });
    await phone.waitForTimeout(200);
    const out = await phone.evaluate(() => {
      const bad: string[] = [];
      const btns = [...document.querySelectorAll<HTMLElement>('[data-action=adj-stock]')];
      for (const b of btns) {
        const card = b.closest('tr')!.getBoundingClientRect();
        const r = b.getBoundingClientRect();
        if (r.left < card.left - 0.5 || r.right > card.right + 0.5 || r.right > innerWidth)
          bad.push(b.textContent!.trim() + ' at ' + Math.round(r.right));
      }
      return { n: btns.length, bad };
    });
    expect(out.n, 'buttons at ' + width).toBeGreaterThan(3);
    expect(out.bad, 'at ' + width).toEqual([]);
  }
});

test('every screen keeps text 12px or larger, readable, and touch targets 48px on a phone', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const host = new FakeHost();
  host.load(legacy);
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
  const windows: [string, string][] = [
    ['today', 'open-harvest-modal'],
    ['genealogy', 'open-batch-detail'],
    ['inventory', 'open-inv-modal'],
    ['notes', 'open-note-modal'],
    ['tasks', 'open-task-modal'],
  ];
  for (const mobile of [true, false]) {
    const page = await host.open(browser, baseURL!, { id: 'u_owner' }, mobile ? { mobile: true, touch: true } : {});
    await expect.poll(() => records(host, 'batches').length).toBe(10);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(mobile);
    const go = async (v: string) => {
      await page.evaluate(() => document.querySelector<HTMLElement>('#modal-root [data-action=close-modal]')?.click());
      await page.evaluate((view) => {
        const b = document.createElement('button');
        b.dataset.action = 'nav';
        b.dataset.view = view;
        b.hidden = true;
        document.body.appendChild(b);
        b.click();
        b.remove();
      }, v);
      await page.waitForTimeout(150);
    };
    const check = async (where: string) => {
      const found = (await page.evaluate(`(${uxMeasure})(${mobile})`)) as Record<string, unknown[]>;
      expect(found, (mobile ? 'phone ' : 'desktop ') + where).toEqual({ small: [], low: [], tiny: [] });
    };
    for (const v of views) {
      await go(v);
      await check(v);
    }
    for (const [v, a] of windows) {
      await go(v);
      await page.evaluate((act) => document.querySelector<HTMLElement>(`#app-view [data-action=${act}]`)?.click(), a);
      await page.waitForTimeout(200);
      await expect(page.locator('#modal-root')).not.toHaveClass(/hidden/);
      await check(v + ' ' + a);
    }
    if (mobile) {
      for (const [w, h] of [
        [820, 1180],
        [844, 390],
      ]) {
        await page.setViewportSize({ width: w, height: h });
        for (const v of views) {
          await go(v);
          await check(`${v} at ${w}x${h}`);
        }
        await page.evaluate(() => document.getElementById('rail-toggle')!.click());
        await check(`open rail at ${w}x${h}`);
        await page.keyboard.press('Escape');
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await go('today');
      await page.evaluate(() => document.querySelector<HTMLElement>('[data-action=open-more-sheet]')?.click());
      await page.waitForTimeout(200);
      await check('More sheet');
    }
  }
});

test('one navigation at every width: a bottom bar on phones, a side rail from 600px', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const rail = page.locator('#sidebar');
  const bar = page.locator('.mobile-dock');
  const toggle = page.locator('#rail-toggle');
  const width = async () => Math.round((await rail.boundingBox())!.width);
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

  // Exactly one of the two shows, and no screen is wider than the window.
  for (const w of [360, 599, 600, 767, 768, 844, 1023, 1024, 1280]) {
    await page.setViewportSize({ width: w, height: 800 });
    await expect(bar).toBeVisible({ visible: w < 600 });
    await expect(rail).toBeVisible({ visible: w >= 600 });
    await expect(page.locator('.mobile-header .brand-wordmark')).toBeVisible({ visible: w < 600 });
    if (w >= 600) await expect.poll(width, { message: 'rail at ' + w }).toBe(w < 1024 ? 88 : 264);
    for (const v of views) {
      await page.evaluate((x) => document.querySelector<HTMLElement>(`#sidebar-nav [data-view=${x}]`)!.click(), v);
      await page.waitForTimeout(40);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `${v} at ${w}`,
      ).toBeLessThanOrEqual(0);
      if (w >= 600) await expect(page.locator(`#sidebar-nav [data-view=${v}]`)).toBeVisible();
      await expect(page.locator('#sidebar-nav [aria-current=page]')).toHaveAttribute('data-view', v);
    }
  }

  // In between, the rail opens over the page; the page behind can't be reached.
  await page.setViewportSize({ width: 820, height: 1100 });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(width).toBe(264);
  await expect(page.locator('.main-content')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.main-content')).not.toHaveAttribute('inert', '');
  await toggle.click();
  await page.mouse.click(700, 500);
  await expect.poll(width).toBe(88);
  await toggle.click();
  await page.locator('#sidebar-nav [data-view=recipes]').click();
  await expect.poll(width).toBe(88);
  await expect(page.locator('.page-title')).toHaveText('Recipes');
  // A window opened from it gives focus back to the menu button.
  await toggle.click();
  await page.locator('#sidebar [data-action=open-trash]').click();
  await expect(page.locator('#modal-root .modal-box')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();

  // Held sideways, a phone still reaches everything.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('#sidebar-nav [data-view=today]').click();
  const last = await page.locator('#sidebar-nav [data-view=inventory]').boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(390);
  await toggle.click();
  await page.locator('#sidebar [data-action=open-backups]').first().click();
  await expect(page.locator('#modal-root .modal-box')).toBeVisible();
  await page.keyboard.press('Escape');

  // On a computer it sits beside the page, and slim is remembered.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(width).toBe(264);
  await toggle.click();
  await expect.poll(width).toBe(88);
  await page.reload();
  await expect(page.locator('.page-title').first()).toBeVisible();
  await expect.poll(width).toBe(88);
  await toggle.click();
  await expect.poll(width).toBe(264);
});

test('one main button per screen, filters as chips, tabs on one row, and More as a grouped list', async ({
  browser,
}) => {
  for (const width of [320, 390, 1366]) {
    const phone = width < 600;
    const ctx = await browser.newContext({
      baseURL: 'http://localhost:4317',
      viewport: { width, height: 844 },
      hasTouch: phone,
      isMobile: phone,
    });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-action=load-demo]')?.click());
    await tap(page, '[data-action=confirm-ok]');
    await expect.poll(() => page.locator('#app-view .page-title').count()).toBeGreaterThan(0);
    const visit = (v: string) =>
      page.evaluate((to) => document.querySelector<HTMLElement>(`[data-action=nav][data-view=${to}]`)?.click(), v);
    for (const v of [
      'today',
      'dashboard',
      'genealogy',
      'cultures',
      'recipes',
      'inventory',
      'notes',
      'gallery',
      'tasks',
      'settings',
    ]) {
      await visit(v);
      await page.waitForTimeout(150);
      const filled = await page
        .locator('#app-view .btn-primary')
        .evaluateAll((bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.textContent!.trim()));
      expect(filled.length, `${v} at ${width}: ${filled}`).toBeLessThanOrEqual(1);
      // Nothing makes the page itself scroll sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${v} at ${width}`).toBeLessThanOrEqual(
        width,
      );
    }
    // Chips: the chosen one is pressed and ticked, and filters.
    await visit('inventory');
    const chip = page.locator('.chip', { hasText: 'Grain' });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(chip.locator('svg')).toHaveCount(1);
    await expect(page.locator('.chip[aria-pressed=true]')).toHaveCount(1);
    await expect(page.locator('#app-view tbody tr')).toHaveCount(1);
    // Chips and tabs each stay on one row on a phone.
    const rows = (sel: string) =>
      page.locator(sel).evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    if (phone) expect(await rows('.chip')).toBe(1);
    await visit('genealogy');
    expect(await rows('.subtab')).toBe(1);
    const ready = page.locator('[data-action=toggle-ready-filter]');
    await ready.click();
    await expect(ready).toHaveAttribute('aria-pressed', 'true');
    await ready.click();

    if (phone) {
      await visit('inventory');
      await tap(page, '.dock-btn[data-action=open-more-sheet]');
      const sheet = page.getByRole('dialog', { name: 'More' });
      for (const g of ['Lab', 'Data', 'App'])
        await expect(sheet.getByRole('group', { name: g, exact: true })).toBeVisible();
      await expect(sheet.locator('[aria-current=page]')).toHaveText('Inventory');
      // Deleting is the last row, in a group of its own.
      await expect(sheet.locator('.menu-group').last()).toHaveText(/^\s*Delete lab data\s*$/);
      await sheet.getByRole('button', { name: 'Batch log' }).click();
      await expect(page.locator('#app-view .page-title')).toHaveText('Batch log');
    }
    await ctx.close();
  }
});

test('text at 200% fits on every screen and window, on a phone and a computer', async ({ browser }) => {
  test.setTimeout(150_000);
  const fits = readFileSync('tools/text-fit.js', 'utf8').replace(/;\s*$/, '');
  for (const size of [
    { width: 390, height: 844 },
    { width: 1366, height: 860 },
  ]) {
    const phone = size.width < 600;
    const ctx = await browser.newContext({
      baseURL: 'http://localhost:4317',
      viewport: size,
      hasTouch: phone,
      isMobile: phone,
    });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.waitForTimeout(500);
    const click = (sel: string) => page.evaluate((s) => document.querySelector<HTMLElement>(s)?.click(), sel);
    await click('[data-action=load-demo]');
    await tap(page, '[data-action=confirm-ok]');
    await expect.poll(() => page.locator('#app-view .page-title').count()).toBeGreaterThan(0);
    await click('[data-action=nav][data-view=settings]');
    await page.locator('#pref-text').selectOption('200');
    await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
    if (!phone) await expect(page.locator('body')).toHaveAttribute('data-rail', 'collapsed');
    const check = async (where: string) => {
      await page.waitForTimeout(150);
      expect(await page.evaluate(`(${fits.slice(fits.indexOf('() =>'))})()`), `${where} at ${size.width}`).toEqual([]);
    };
    for (const v of [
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
    ]) {
      await click(`[data-action=nav][data-view=${v}]`);
      await check(v);
    }
    for (const [v, a] of [
      ['today', 'open-harvest-modal'],
      ['genealogy', 'open-batch-detail'],
      ['genealogy', 'open-batch-create'],
      ['genealogy', 'open-strain-modal'],
      ['recipes', 'open-recipe-modal'],
      ['cultures', 'open-culture-modal'],
      ['inventory', 'open-inv-modal'],
      ['notes', 'open-note-modal'],
      ['tasks', 'open-task-modal'],
      ['today', 'open-more-sheet'],
      ['today', 'open-export'],
      ['today', 'open-restore'],
      ['today', 'open-import'],
    ]) {
      await click(`[data-action=nav][data-view=${v}]`);
      await click(`#app-view [data-action=${a}], [data-action=${a}]`);
      await check(a);
      await click('#modal-root [data-action=close-modal]');
    }
    await ctx.close();
  }
});

test('on a wide screen Settings is centered and boxes do not stretch', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:4317', viewport: { width: 1920, height: 1080 } });
  await page.goto('/');
  await tap(page, '[data-action=nav][data-view=settings]');
  const card = (await page.locator('#set-device').boundingBox())!;
  const main = (await page.locator('.main-content').boundingBox())!;
  expect(Math.abs(card.x + card.width / 2 - (main.x + main.width / 2))).toBeLessThan(2);
  const wide = await page
    .locator('#app-view :is(input:not([type=checkbox]), select)')
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width).filter((w) => w > 481));
  expect(wide).toEqual([]);
  await page.close();
});

test('everything in the phone\u2019s More menu can also be reached on a computer', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:4317', viewport: { width: 1366, height: 860 } });
  await page.goto('/');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-action=open-more-sheet]')!.click());
  const wanted = await page
    .locator('#modal-root .menu-row')
    .evaluateAll((rows) =>
      rows
        .filter((r) => r.getClientRects().length)
        .map((r) => r.getAttribute('data-view') || r.getAttribute('data-action')!),
    );
  expect(wanted.length).toBeGreaterThan(12);
  await page.locator('#modal-root [data-action=close-modal]').click();
  for (const w of wanted) {
    const there = page.locator(
      `.sidebar [data-action="${w}"], .sidebar [data-view="${w}"], .sidebar [data-action="${w}-open"]`,
    );
    await expect(there.first(), w).toBeVisible();
  }
  // And the import window opens from there, its file box in reach of the keyboard.
  await page.locator('.sidebar [data-action=open-import]').click();
  await page.locator('#imp-file').focus();
  await expect(page.locator('#imp-file')).toBeFocused();
  await page.close();
});

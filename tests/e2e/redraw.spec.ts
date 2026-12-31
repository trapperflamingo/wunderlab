// Screens redraw in place: typing, scrolling and pictures stay put.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, records } from './lab';

const debug = 'window.WunderLabDebug';

test('typing in a search box keeps focus and cursor while the list redraws', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=inventory]')?.click());
  const box = page.locator('[data-action=filter-inv-search]');
  await box.click();
  await page.keyboard.type('grain', { delay: 30 });
  await expect(box).toHaveValue('grain');
  await expect(box).toBeFocused();
  expect(await box.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(5);
});

test('a redraw in place keeps typing, scrolling, selected text and loaded pictures', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const go = async (v: string) => {
    await tap(phone, '.dock-btn[data-action=open-more-sheet]');
    await tap(phone, `#modal-root [data-view=${v}]`);
  };

  // A half-written name in Settings, which the app reads only when it is added.
  await go('settings');
  const add = phone.locator('form[data-form=list-add] input').first();
  await add.click();
  await phone.keyboard.type('Trich');
  await phone.keyboard.press('ArrowLeft');
  await add.evaluate((el) => ((window as any).q = el));
  await phone.evaluate(`${debug}.renderView()`);
  expect(await phone.evaluate('document.activeElement === window.q')).toBe(true);
  await phone.keyboard.type('x');
  await expect(add).toHaveValue('Tricxh');
  await phone.keyboard.press('Enter');
  await expect(add).toHaveValue('');

  // Selected text stays selected when a row is added above it.
  await go('inventory');
  await phone.evaluate(
    "getSelection().selectAllChildren(document.querySelector('#app-view tbody tr:last-child strong'))",
  );
  const words = await phone.evaluate('String(getSelection())');
  expect(words).not.toBe('');
  await phone.evaluate(`(() => {
    const s = ${debug}.state;
    s.inventory_items = [{ ...s.inventory_items[0], id: 'inv_new', name: 'AAA new item' }, ...s.inventory_items];
    ${debug}.renderView();
  })()`);
  await expect(phone.locator('#app-view')).toContainText('AAA new item');
  expect(await phone.evaluate('String(getSelection())')).toBe(words);

  // Pictures stay loaded: the same elements, still complete, when another record changes.
  await go('gallery');
  await phone.evaluate("window.pics = [...document.querySelectorAll('#app-view .photo-card img')]");
  expect(await phone.evaluate('window.pics.length')).toBeGreaterThan(1);
  await phone.evaluate(`(() => {
    const s = ${debug}.state;
    s.photos = [{ ...s.photos[0], id: 'pho_new', caption: 'Just added', taken_at: '2030-01-01' }, ...s.photos];
    ${debug}.renderView();
  })()`);
  await expect(phone.locator('#app-view')).toContainText('Just added');
  expect(await phone.evaluate('window.pics.every((p) => p.isConnected)')).toBe(true);

  // A sideways-scrolled timeline stays where it was put, and opens at today again next time.
  await tap(phone, '.dock-btn[data-view=genealogy]');
  await tap(phone, '[data-action=set-gen-tab][data-tab=timeline]');
  const left = () => phone.evaluate("document.querySelector('.gantt-scroll').scrollLeft");
  const opened = await left();
  expect(opened).toBeGreaterThan(40);
  await phone.evaluate("document.querySelector('.gantt-scroll').scrollLeft = 20");
  await phone.evaluate(`${debug}.renderView()`);
  expect(await left()).toBe(20);
  await tap(phone, '[data-action=set-gen-tab][data-tab=table]');
  await tap(phone, '[data-action=set-gen-tab][data-tab=timeline]');
  expect(await left()).toBe(opened);
});

test('ticking a batch leaves a scrolled table and its rows alone', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(desk, '[data-action=nav][data-view=genealogy]');
  await tap(desk, '[data-action=set-gen-tab][data-tab=table]');
  await desk.setViewportSize({ width: 800, height: 700 });
  await desk.evaluate(`(() => {
    window.wrap = document.querySelector('.batch-table').closest('.table-wrap');
    window.wrap.style.cssText = '';
    window.wrap.scrollLeft = 30;
    window.rows = [...document.querySelectorAll('.batch-table tbody tr')];
  })()`);
  const before = await desk.evaluate('window.wrap.scrollLeft');
  expect(before).toBeGreaterThan(0);
  await tap(desk, '[data-action=bulk-pick]');
  await expect(desk.locator('.bulk-bar')).toBeVisible();
  expect(await desk.evaluate('window.wrap.isConnected && window.wrap.scrollLeft')).toBe(before);
  expect(await desk.evaluate('window.rows.every((r) => r.isConnected)')).toBe(true);
});

test('on every screen, a redraw in place matches drawing it from scratch', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const host = new FakeHost();
  host.load(legacy);
  for (const mobile of [false, true]) {
    const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile });
    await expect.poll(() => records(host, 'batches').length).toBe(10);
    const wrong = await page.evaluate(`(async () => {
      const root = document.querySelector('#app-view'), dbg = ${debug}, wrong = [];
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const nav = async (v) => {
        const b = document.createElement('button');
        b.dataset.action = 'nav'; b.dataset.view = v;
        document.body.append(b); b.click(); b.remove();
        await wait(60);
      };
      const values = (el) => JSON.stringify([...el.querySelectorAll('input,select,textarea')].map((f) => [f.value, f.checked]));
      const lists = ['strains','batches','harvests','tasks','notes','photos','cultures','recipes','inventory_items'];
      const original = Object.fromEntries(lists.map((l) => [l, dbg.state[l]]));
      const changes = {
        reversed: (l) => l.slice().reverse(),
        'one gone': (l) => l.slice(1),
        'one added': (l) => l.length ? [{ ...l[l.length - 1], id: l[0].id + '_new' }, ...l] : l,
        changed: (l) => l.map((r, i) => i % 2 ? r : { ...r, status: r.status && 'contaminated', name: r.name && r.name + '!', title: r.title && r.title + '!', caption: 'new', stock_qty: 1 }),
        emptied: () => [],
        back: null,
      };
      const views = ['today','dashboard','genealogy:tree','genealogy:table','genealogy:timeline','genealogy:strains','cultures','recipes','inventory','notes','gallery','tasks','log','settings'];
      for (const v of views) {
        const [name, tab] = v.split(':');
        for (const [what, change] of Object.entries(changes)) {
          await nav(name);
          if (tab) { root.querySelector('[data-tab=' + tab + ']').click(); await wait(60); }
          for (const l of lists) dbg.state[l] = change ? change(original[l]) : original[l];
          dbg.renderView();
          await wait(10);
          const inPlace = root.cloneNode(true), shown = values(root);
          await nav(name === 'notes' ? 'tasks' : 'notes'); await nav(name);
          if (!root.isEqualNode(inPlace)) wrong.push(v + ' ' + what + ': markup');
          if (values(root) !== shown) wrong.push(v + ' ' + what + ': fields');
        }
      }
      return wrong;
    })()`);
    expect(wrong).toEqual([]);
  }
});

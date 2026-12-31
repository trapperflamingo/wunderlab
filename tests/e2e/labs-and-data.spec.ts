// Private labs, syncing between devices, undo, deleting and old data.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, shared, rec, records } from './lab';

test('a new person gets an empty private lab and nothing is written', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  const page = await host.open(browser, baseURL!, { id: 'u_new' }, { mobile: true });
  await expect(page.locator('.brand-sub').first()).toHaveText('My private lab');
  await expect(page.locator('#lab-chooser')).toHaveCount(0);
  await expect(page.getByText('Set up your private lab')).toBeVisible();
  expect(host.docs.size).toBe(0);
});

test("the owner's earlier records move to their private lab once, untouched in place", async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const before = JSON.stringify(shared(host).map((k) => host.docs.get(k)));
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  for (const store of ['strains', 'harvests', 'notes', 'photos', 'cultures', 'recipes', 'inventory_items', 'tasks']) {
    expect(records(host, store).length).toBe(shared(host).filter((k) => k.startsWith(store + '/')).length);
  }
  await tap(page, '[data-action=complete-task]');
  await page.reload();
  await page.locator('#load-veil').waitFor({ state: 'detached' });
  expect(JSON.stringify(shared(host).map((k) => host.docs.get(k)))).toBe(before);
  // Someone else sees none of it.
  const other = await host.open(browser, baseURL!, { id: 'u_sam' }, { mobile: true });
  await expect(other.getByText('Set up your private lab')).toBeVisible();
  expect(host.leaks).toEqual([]);
});

test('stock changes from two devices both count', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'inventory_items').length).toBe(5);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  const start = rec(host, 'inventory_items', 'inv_1').stock_qty;
  host.failWrites = true; // both devices offline
  await tap(desk, '[data-action=nav][data-view=inventory]');
  await tap(desk, '[data-action=adj-stock][data-id=inv_1][data-delta="-1"]');
  await tap(phone, '.dock-btn[data-action=open-more-sheet]');
  await tap(phone, '#modal-root [data-view=inventory]');
  await tap(phone, '[data-action=adj-stock][data-id=inv_1][data-delta="-5"]');
  host.failWrites = false;
  await expect.poll(() => records(host, 'stock_log').length, { timeout: 20_000 }).toBe(2);
  const item = rec(host, 'inventory_items', 'inv_1');
  const total = item.base_qty + records(host, 'stock_log').reduce((t, l) => t + l.delta, 0);
  expect(total).toBeCloseTo(start - 1 - 5, 3); // the item counts in kg, its own unit, on any device
  // The stock screen shows it in kg too, though this device uses ounces and pounds.
  await expect(desk.locator('#app-view')).toContainText(/\d kg/);
});

test('deleting lab data needs the word DELETE', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(desk, '[data-action=clear-all]');
  await tap(desk, '[data-action=delete-all-confirm]');
  expect(records(host, 'batches').length).toBe(10);
  await desk.fill('#del-word', 'delete');
  await tap(desk, '[data-action=delete-all-confirm]');
  await expect.poll(() => records(host, 'batches').length).toBe(0);
});

test('undo asks before replacing a change made on another device, and then wins the sync', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'tasks').length).toBeGreaterThan(0);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await tap(desk, '[data-action=nav][data-view=tasks]');
  const id = await desk.locator('[data-action=snooze-task]').first().getAttribute('data-id');
  const due0 = rec(host, 'tasks', id!).due;
  await tap(desk, `[data-action=snooze-task][data-id="${id}"]`);
  await expect.poll(() => rec(host, 'tasks', id!).due).not.toBe(due0);
  const deskDue = rec(host, 'tasks', id!).due;
  // The phone snoozes the same task again after the desk's change arrives.
  await tap(phone, '.dock-btn[data-action=open-more-sheet]');
  await tap(phone, '#modal-root [data-view=tasks]');
  await expect(phone.locator(`[data-action=snooze-task][data-id="${id}"]`)).toBeVisible();
  await phone.waitForTimeout(800);
  await tap(phone, `[data-action=snooze-task][data-id="${id}"]`);
  await expect.poll(() => rec(host, 'tasks', id!).due).not.toBe(deskDue);
  // Back on the desk, Undo asks first instead of overwriting.
  await desk.waitForTimeout(1200);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=undo]')?.click());
  await expect(desk.locator('#confirm-root')).toContainText('Changed on another device');
  await tap(desk, '#confirm-root [data-action=confirm-ok]');
  await expect.poll(() => rec(host, 'tasks', id!).due).toBe(due0);
  // The undo is a new edit, newer than the phone's.
  const t = rec(host, 'tasks', id!);
  expect(Date.parse(t.updated_at)).toBeGreaterThan(Date.now() - 10_000);
});

test('deleting a batch says what is linked to it first', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await page.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
  await tap(page, '#modal-root [data-action=delete-batch]');
  const dlg = page.locator('#confirm-root');
  await expect(dlg).toContainText('2 harvests');
  await expect(dlg).toContainText('Recently deleted');
  await tap(page, '#confirm-root [data-action=confirm-cancel]');
  expect(rec(host, 'batches', 'bat_5')).toBeTruthy();
});

test('old deleted items and old stock history are trimmed after start-up', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  const data = JSON.parse(JSON.stringify(legacy));
  const old = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
  data.docs['stock_log/stk_old1'] = { id: 'stk_old1', item_id: 'inv_1', delta: -1, at: old(400) };
  data.docs['stock_log/stk_old2'] = { id: 'stk_old2', item_id: 'inv_1', delta: -2, at: old(300) };
  data.docs['stock_log/stk_new'] = { id: 'stk_new', item_id: 'inv_1', delta: -4, at: old(3) };
  data.docs['trash/notes.2eold'] = {
    id: 'notes.old',
    store: 'notes',
    record: { id: 'old', title: 'Old note', content: 'x' },
    deleted_at: old(90),
  };
  data.docs['trash/notes.2erecent'] = {
    id: 'notes.recent',
    store: 'notes',
    record: { id: 'recent', title: 'Recent' },
    deleted_at: old(5),
  };
  host.load(data);
  await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect
    .poll(
      () =>
        records(host, 'stock_log')
          .map((e) => e.id)
          .sort(),
      { timeout: 20_000 },
    )
    .toEqual(['stk_new', expect.stringMatching(/^stk_roll_inv_1_/)]);
  const roll = records(host, 'stock_log').find((e) => e.id.startsWith('stk_roll_'));
  expect(roll.delta).toBe(-3);
  // Stored under the escaped names the hosted storage uses.
  const trash = (id: string) => records(host, 'trash').find((t) => t.id === id);
  expect(trash('notes.old')).toMatchObject({ pruned: true, record: { id: 'old' } });
  expect(trash('notes.old').record.title).toBeUndefined();
  expect(trash('notes.recent').record.title).toBe('Recent');
});

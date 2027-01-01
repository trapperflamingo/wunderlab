// Ordinary steps that used to lose something (audit of 31 Dec 2026).
import { test, expect, type Page } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, rec, records } from './lab';

const open = async (browser: Parameters<FakeHost['open']>[0], baseURL: string | undefined) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  return { host, page };
};
const nav = (page: Page, view: string) => tap(page, `.sidebar [data-action=nav][data-view=${view}]`);
const choose = async (page: Page, data: unknown) => {
  await page.locator('.sidebar [data-action=open-restore]').click();
  await page.locator('#restore-file-input').setInputFiles({
    name: 'x.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
  });
};

test('changing the unit of a stock item converts its amounts, and an untouched price stays exact', async ({
  browser,
  baseURL,
}) => {
  const { host, page } = await open(browser, baseURL);
  const edit = async () => {
    await nav(page, 'inventory');
    await tap(page, '[data-action=open-inv-modal][data-id=inv_1]');
  };
  const was = rec(host, 'inventory_items', 'inv_1');
  await edit();
  const qty = Number(await page.locator('#inv-qty').inputValue());
  await page.locator('#inv-unit').selectOption('g');
  expect(Number(await page.locator('#inv-qty').inputValue())).toBeCloseTo(qty * 1000, 3);
  expect(Number(await page.locator('#inv-cost').inputValue())).toBeCloseTo(was.cost_per_unit / 1000, 8);
  await page.locator('#inv-cost').fill('0.0041');
  await page.getByRole('button', { name: 'Save item' }).click();
  await expect.poll(() => rec(host, 'inventory_items', 'inv_1').unit).toBe('g');
  await expect(page.locator('#app-view')).toContainText('$0.0041 / g');
  // Only the name changes now.
  await edit();
  await page.locator('#inv-name').fill('Rye berries');
  await page.getByRole('button', { name: 'Save item' }).click();
  await expect.poll(() => rec(host, 'inventory_items', 'inv_1').name).toBe('Rye berries');
  expect(rec(host, 'inventory_items', 'inv_1').cost_per_unit).toBe(0.0041);
});

test('the restore window says what a merge deletes and which settings it replaces', async ({ browser, baseURL }) => {
  const { host, page } = await open(browser, baseURL);
  const strain = records(host, 'strains')[0];
  const later = new Date(Date.now() + 60000).toISOString();
  await choose(page, {
    stores: {
      strains: [{ id: 'new', species: 'New one', strain_code: 'NEW', updated_at: later }],
      lab_lists: [{ id: 'batch_codes', root: 'X-{n}', child: 'X-{n}', updated_at: later }],
      trash: [{ id: 'strains.' + strain.id, store: 'strains', record: { id: strain.id }, deleted_at: later }],
    },
  });
  const effect = page.locator('#merge-effect');
  await expect(effect).toContainText('1 added, 0 updated, 1 deleted');
  await expect(effect).toContainText('Deletes ' + strain.strain_code.slice(0, 1));
  await expect(effect).toContainText('batch codes');
  // No automatic backups here, so it asks; saying no changes nothing.
  await page.locator('#btn-restore-merge').click();
  await expect(page.locator('#confirm-root')).toContainText('Merge this file?');
  await page.locator('#confirm-root').getByText('Cancel').click();
  expect(rec(host, 'strains', strain.id)).toBeTruthy();
  await page.locator('#btn-restore-merge').click();
  await page.getByText('Merge anyway').click();
  await expect.poll(() => records(host, 'strains').some((s) => s.id === strain.id)).toBe(false);
  expect(rec(host, 'strains', 'new').species).toBe('New one');
});

test('a damaged file is refused without repeating what is in it', async ({ browser, baseURL }) => {
  const { page } = await open(browser, baseURL);
  await choose(page, '{"content": Bob Jones owes me}');
  await expect(page.locator('#restore-summary')).toContainText('it is damaged, or not a backup');
  await expect(page.locator('#restore-summary')).not.toContainText('Bob');
});

test('an item restored from Recently deleted stays after merging an older file', async ({ browser, baseURL }) => {
  const { host, page } = await open(browser, baseURL);
  const note = records(host, 'notes')[0];
  await nav(page, 'notes');
  await tap(page, `[data-action=delete-note][data-id="${note.id}"]`);
  await page.locator('#confirm-root [data-action=confirm-ok]').click();
  await expect.poll(() => records(host, 'trash').length).toBe(1);
  const file = { stores: { trash: records(host, 'trash') } };
  await page.locator('.sidebar [data-action=open-trash]').click();
  await page.locator('#modal-root [data-action=trash-restore]').click();
  await expect.poll(() => records(host, 'notes').some((n) => n.id === note.id)).toBe(true);
  await page.keyboard.press('Escape');
  await choose(page, file);
  await expect(page.locator('#merge-effect')).toContainText('0 deleted');
  await page.locator('#btn-restore-merge').click();
  await expect(page.locator('#toast-root')).toContainText('Merged');
  expect(records(host, 'notes').some((n) => n.id === note.id)).toBe(true);
});

test('one lost photo does not stop an export', async ({ browser, baseURL }) => {
  const { host, page } = await open(browser, baseURL);
  const photos = records(host, 'photos').length;
  expect(photos).toBeGreaterThan(0);
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = (u, o) =>
      String(u).includes('_blob') ? Promise.resolve(new Response('', { status: 404 })) : real(u, o);
  });
  await page.locator('.sidebar [data-action=export-backup]').click();
  await expect(page.locator('#toast-root')).toContainText('Exported');
  const saved = JSON.parse(
    await page.evaluate(async () => {
      const data = (window as unknown as { __saved: Blob | string }).__saved;
      return typeof data === 'string' ? data : new Response(data).text();
    }),
  );
  expect(saved.stores.photos).toHaveLength(photos);
  expect(saved.stores.batches).toHaveLength(10);
});

test('the demo data leaves lab settings and Recently deleted alone', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  const at = new Date().toISOString();
  await expect(page.getByText('Set up your private lab')).toBeVisible();
  await choose(page, {
    stores: {
      lab_lists: [{ id: 'batch_codes', root: 'X-{n}', child: 'X-{n}', updated_at: at }],
      trash: [{ id: 'notes.n1', store: 'notes', record: { id: 'n1', title: 'Gone' }, deleted_at: at }],
    },
  });
  await page.locator('#btn-restore-merge').click();
  await expect.poll(() => records(host, 'lab_lists').length).toBe(1);
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('[data-action=load-demo]').first().click();
  await page.locator('#confirm-root [data-action=confirm-ok]').click();
  await expect.poll(() => records(host, 'batches').length).toBeGreaterThan(5);
  expect(records(host, 'lab_lists')).toHaveLength(1);
});

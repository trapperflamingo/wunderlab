// Photo uploads and spreadsheets.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, records } from './lab';

test('uploading photos shows how far along it is and cannot be started twice', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const before = records(host, 'photos').length;
  // Reading each picture takes a while.
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (b: Blob) {
      setTimeout(() => read.call(this, b), 700);
    };
  });
  await tap(page, '[data-action=nav][data-view=gallery]');
  await tap(page, '#app-view [data-action=open-photo-upload]');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  await page
    .locator('#photo-file-input')
    .setInputFiles([1, 2, 3].map((n) => ({ name: `p${n}.png`, mimeType: 'image/png', buffer: png })));
  await page.locator('#pu-submit').click();
  await expect(page.locator('#pu-submit')).toBeDisabled();
  await page.evaluate(() => (document.querySelector('[data-form=photo-upload]') as HTMLFormElement)?.requestSubmit());
  await expect(page.locator('.wait-text')).toHaveText('Uploading photos');
  await expect(page.locator('.wait-count')).toHaveText(/^[12] of 3$/);
  await expect(page.locator('#pu-submit')).toBeVisible();
  await expect(page.locator('.wait')).toHaveCount(0, { timeout: 15_000 });
  await expect.poll(() => records(host, 'photos').length).toBe(before + 3);
});

test('a spreadsheet can be imported on a phone: match, check, import, undo; and exported by choice', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true, touch: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const count = () => ['strains', 'batches', 'harvests', 'inventory_items'].map((s) => records(host, s).length);
  const before = count();
  const sheet = page.locator('#modal-root');
  const next = (a: string) => sheet.locator(`[data-action=${a}]`).click();

  await tap(page, '[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-action=open-import]');
  // A file it can't read says why, and another can be chosen.
  await page
    .locator('#imp-file')
    .setInputFiles({ name: 'old.xls', mimeType: '', buffer: Buffer.from([0xd0, 0xcf, 1]) });
  await expect(sheet.locator('.field-error')).toContainText('older Excel file');
  await page.locator('#imp-file').setInputFiles('tests/fixtures/grow-log-libreoffice.xlsx');
  await expect(sheet.locator('.imp-sheet')).toHaveCount(3);
  await expect(sheet.getByLabel('Grow log 2025: import as')).toHaveValue('batches');

  // Columns can be looked at and changed.
  await sheet.locator('[data-action=imp-open]').first().click();
  await expect(sheet.locator('#imp-0-code')).toHaveValue('0');
  await expect(sheet.getByLabel('Substrate dry weight unit')).toHaveValue('lb');
  await expect(sheet.locator('.imp-fields')).toContainText('Not imported: Shelf');
  await sheet.locator('#imp-0-code').selectOption('-1');
  await expect(sheet.locator('.imp-status.bad')).toHaveText('Needs a column for Code');
  await expect(sheet.locator('[data-action=imp-next]')).toBeDisabled();
  await sheet.locator('#imp-0-code').selectOption('0');
  await next('imp-next');

  // The check: nothing saved yet, a word to explain, and rows that can't be used.
  await expect(sheet.locator('.imp-result').first()).toContainText('add 3 batches');
  await expect(sheet.locator('.imp-list.bad').first()).toContainText('It looks like a total');
  expect(count()).toEqual(before);
  await sheet.getByLabel('“Casing”').selectOption('fruiting');
  await sheet.getByLabel('“boxes”').selectOption('packs');
  await expect(sheet.locator('.imp-result').first()).toContainText('add 4 batches');
  await expect(sheet).toContainText('Safety');
  await next('imp-run');
  await expect(page.locator('.toast')).toContainText(/Imported \d+ records/);
  await expect(sheet).toBeHidden();
  // Two strains: a plain oyster is not the lab's named variety of it.
  await expect.poll(count).toEqual([before[0] + 2, before[1] + 4, before[2] + 4, before[3] + 3]);

  // The whole import is one step back.
  await tap(page, '.toast-undo');
  await expect.poll(count).toEqual(before);

  // Export: only what is ticked, only those dates.
  await tap(page, '[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-action=open-export]');
  for (const t of ['summary', 'stock', 'recipes', 'reminders', 'notes', 'cultures', 'harvests'])
    await sheet.locator(`[data-action=export-tick][data-table=${t}]`).uncheck();
  await page.fill('#exp-from', '2026-03-01');
  await page.fill('#exp-to', '2026-01-01');
  await next('export-xlsx');
  await expect(sheet.locator('.field-error')).toHaveText('Choose a date on or after the first one.');
  await page.fill('#exp-to', '2100-01-01');
  await next('export-xlsx');
  await expect.poll(() => page.evaluate(() => !!(window as any).__saved)).toBe(true);
  const saved = await page.evaluate(() => Array.from((window as any).__saved as Uint8Array));

  // Edited elsewhere or not, that file comes straight back as already the same.
  await tap(page, '[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-action=open-import]');
  await page.locator('#imp-file').setInputFiles({ name: 'back.xlsx', mimeType: '', buffer: Buffer.from(saved) });
  await expect(sheet.locator('.imp-sheet')).toHaveCount(2);
  await next('imp-next');
  await sheet.getByLabel(/Update it from the file/).check();
  await expect(sheet.locator('.imp-result').first()).toContainText('already the same');
  await expect(sheet.locator('[data-action=imp-run]')).toBeDisabled();
});

test('see-through pictures get a white background', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'photos').length).toBeGreaterThan(0);
  const before = new Set(records(host, 'photos').map((p) => p.id));
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    return c.toDataURL('image/png').split(',')[1];
  });
  await tap(page, '[data-action=nav][data-view=gallery]');
  await tap(page, '#app-view [data-action=open-photo-upload]');
  await page.setInputFiles('#photo-file-input', {
    name: 'clear.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await page.locator('#pu-submit').click();
  const added = () => records(host, 'photos').find((p) => !before.has(p.id));
  await expect.poll(() => !!added()).toBe(true);
  const pixel = await page.evaluate(async (src) => {
    const i = new Image();
    i.src = src;
    await i.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const g = c.getContext('2d')!;
    g.drawImage(i, 0, 0);
    return [...g.getImageData(20, 20, 1, 1).data];
  }, added().thumbnail_url);
  expect(Math.min(...pixel)).toBeGreaterThan(250);
});

test("a computer's automatic backup restored elsewhere shows previews and says so", async ({ browser, baseURL }) => {
  const host = new FakeHost();
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  const preview =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const photo = {
    id: 'pho_1',
    caption: 'Pins',
    data_url: 'wlphoto://localhost/pabc.jpg',
    thumbnail_url: preview,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
  await tap(page, '[data-action=open-restore]');
  await page.setInputFiles('#restore-file-input', {
    name: 'wunderlab-auto-x.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'WunderLab', stores: { photos: [photo] } })),
  });
  await page.locator('#btn-restore-replace').click();
  await expect(page.locator('#toast-root')).toContainText('1 photo has only a small preview');
  await expect.poll(() => records(host, 'photos').find((p) => p.id === 'pho_1')?.data_url).toBe(preview);
});

// Keyboard use, form problems and pop-up messages.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, rec, records } from './lab';

test('a window holds keyboard focus, names itself, and gives focus back when it closes', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(desk, '[data-action=nav][data-view=inventory]');
  const opener = desk.locator('[data-action=open-inv-modal][data-id]').first();
  const openerId = await opener.getAttribute('data-id');
  await opener.focus();
  await desk.keyboard.press('Enter');
  const box = desk.locator('#modal-root .modal-box');
  await expect(box).toHaveAttribute('role', 'dialog');
  await expect(box).toHaveAttribute('aria-modal', 'true');
  const name = await box.evaluate((b) => document.getElementById(b.getAttribute('aria-labelledby')!)?.textContent);
  expect(name?.trim().length).toBeGreaterThan(0);
  expect(await box.evaluate((b) => b.contains(document.activeElement))).toBe(true);
  expect(await desk.evaluate(() => document.activeElement?.tagName)).toMatch(/INPUT|SELECT|TEXTAREA/);
  await expect(desk.locator('.app-shell')).toHaveAttribute('inert', '');
  // Tab and Shift+Tab stay inside, however far they go.
  for (let i = 0; i < 40; i++) {
    await desk.keyboard.press('Tab');
    expect(await box.evaluate((b) => b.contains(document.activeElement)), 'tab ' + i).toBe(true);
  }
  for (let i = 0; i < 40; i++) {
    await desk.keyboard.press('Shift+Tab');
    expect(await box.evaluate((b) => b.contains(document.activeElement)), 'shift+tab ' + i).toBe(true);
  }
  await desk.keyboard.press('Escape');
  await expect(desk.locator('#modal-root')).toHaveClass(/hidden/);
  await expect(desk.locator('.app-shell')).not.toHaveAttribute('inert', '');
  expect(await desk.evaluate(() => (document.activeElement as HTMLElement)?.dataset.id)).toBe(openerId);

  // A confirmation on top of a window: an alert, focused, and Escape closes only it.
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
  const del = desk.locator('#modal-root [data-action=delete-batch]');
  await del.focus();
  await desk.keyboard.press('Enter');
  const confirm = desk.locator('#confirm-root .modal-box');
  await expect(confirm).toHaveAttribute('role', 'alertdialog');
  expect(await confirm.evaluate((b) => b.contains(document.activeElement))).toBe(true);
  await expect(desk.locator('#modal-root')).toHaveAttribute('inert', '');
  for (let i = 0; i < 6; i++) {
    await desk.keyboard.press('Tab');
    expect(await confirm.evaluate((b) => b.contains(document.activeElement))).toBe(true);
  }
  await desk.keyboard.press('Escape');
  await expect(desk.locator('#confirm-root')).toHaveClass(/hidden/);
  await expect(desk.locator('#modal-root')).not.toHaveClass(/hidden/);
  await expect(desk.locator('#modal-root')).not.toHaveAttribute('inert', '');
  expect(await desk.evaluate(() => (document.activeElement as HTMLElement)?.dataset.action)).toBe('delete-batch');
  expect(rec(host, 'batches', 'bat_5')).toBeTruthy();
  await desk.keyboard.press('Escape');
  await expect(desk.locator('#modal-root')).toHaveClass(/hidden/);
});

test('a problem shows under its field, says how to fix it, and goes when it is fixed', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const errors = () => page.locator('.field-error').allTextContents();

  // Required fields are marked and the mark is explained.
  const strains = records(host, 'strains').length;
  await tap(page, '[data-action=nav][data-view=genealogy]');
  await tap(page, '#app-view [data-action=open-strain-modal]');
  await expect(page.locator('#modal-root .req-note')).toHaveText('* Required');
  await expect(page.locator('label[for=str-species]')).toHaveText('Species name *');
  await expect(page.locator('label[for=str-source]')).not.toContainText('*');
  await page.locator('#modal-root [type=submit]').click();
  expect(await errors()).toEqual(['Enter the species name.', 'Enter the strain code.']);
  await expect(page.locator('#str-species')).toBeFocused();
  await expect(page.locator('#str-species')).toHaveAccessibleDescription('Enter the species name.');
  // Spaces alone are not a name.
  await page.fill('#str-species', '   ');
  await page.fill('#str-code', 'NEW-1');
  await page.fill('#str-days', '0');
  await page.locator('#modal-root [type=submit]').click();
  await page.fill('#str-days', '12');
  await page.locator('#modal-root [type=submit]').click();
  expect(await errors()).toEqual(['Enter the species name.']);
  expect(records(host, 'strains').length).toBe(strains);
  await page.fill('#str-species', 'Pleurotus djamor');
  expect(await errors()).toEqual([]);
  await page.locator('#modal-root [type=submit]').click();
  await expect.poll(() => records(host, 'strains').length).toBe(strains + 1);

  // A weight box: the message sits under the whole box, and the + button clears it.
  await page.evaluate(() => (window as any).WunderLabDebug.renderView());
  await tap(page, '[data-action=nav][data-view=dashboard]');
  await tap(page, '#app-view [data-action=open-harvest-modal]');
  await page.locator('#modal-root [type=submit]').click();
  expect(await errors()).toEqual(['Enter the wet weight.']);
  await expect(page.locator('.measure-box:has(#har-wet) + .field-error')).toBeVisible();
  await page.locator('[data-action=step-input][data-target=har-wet][data-delta="+1"]').click();
  await expect(page.locator('.field-error')).toHaveCount(0);
  await tap(page, '#modal-root [data-action=close-modal]');

  // A choice field without choices, in Settings.
  await tap(page, '[data-action=nav][data-view=settings]');
  await tap(page, '#set-fields [data-action=fld-add]');
  await page.locator('#set-fields [data-action=fld-label]').last().fill('Room');
  await page.locator('#set-fields [data-action=fld-type]').last().selectOption('choice');
  const choices = page.locator('#set-fields .fld-options').last();
  await expect(choices).toHaveAccessibleDescription('Add at least one choice, one per line.');
  await choices.fill('North');
  await expect(page.locator('#set-fields .field-error')).toHaveCount(0);

  // Deleting lab data with the wrong word.
  await tap(page, '[data-action=clear-all]');
  await tap(page, '[data-action=delete-all-confirm]');
  expect(await errors()).toEqual(['Type the word DELETE to go ahead.']);
  await expect(page.locator('#del-word')).toBeFocused();
});

test('Settings shows each problem beside its box, and a failed save goes to the first one', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await tap(page, '[data-action=nav][data-view=settings]');
  await expect(page.locator('#app-view .field-error')).toHaveCount(0);

  // Two stages with one name, and one without a short form.
  const names = page.locator('#set-stages [data-action=stg-label]');
  const second = await names.nth(1).inputValue();
  await names.nth(1).fill(await names.nth(0).inputValue());
  await expect(names.nth(1)).toHaveAccessibleDescription('Already used. Enter a different name.');
  await page.locator('#set-stages [data-action=stg-abbr]').nth(2).fill('');
  await expect(page.locator('#set-stages [data-action=stg-abbr]').nth(2)).toHaveAccessibleDescription(
    'Enter a short form: 1 to 4 letters or digits.',
  );
  await expect(page.locator('#set-stages [data-action=setting-save]')).toBeDisabled();
  await tap(page, '[data-action=list-save-all]');
  await expect(names.nth(0)).toBeFocused();
  await names.nth(1).fill(second);
  await page.locator('#set-stages [data-action=stg-abbr]').nth(2).fill('GR');
  await expect(page.locator('#set-stages .field-error')).toHaveCount(0);

  // Adding a name that is already in the list: the message goes on the next key.
  const add = page.locator('#app-view').locator('form[data-form=list-add] input').first();
  await add.fill(await page.locator('#app-view [data-action=list-label]').first().inputValue());
  await add.press('Enter');
  await expect(add).toHaveAccessibleDescription(/is already in the list/);
  await add.press('x');
  await expect(add).not.toHaveAttribute('aria-invalid');

  // A batch code pattern: the problem takes the place of the example.
  await page.fill('#code-root', '{strain}');
  await expect(page.locator('#code-root')).toHaveAccessibleDescription(/Use exactly one running number/);
  expect(crashes).toEqual([]);

  // On a phone and a computer: the problem is right under the name, and no row runs past its card.
  for (const size of [
    { width: 360, height: 800 },
    { width: 1366, height: 860 },
  ]) {
    await page.setViewportSize(size);
    const row = page.locator('#app-view .set-item.has-color').nth(1);
    await row.locator('[data-action=list-label]').fill('');
    const box = await row.locator('[data-action=list-label]').boundingBox();
    const err = await row.locator('.field-error').boundingBox();
    expect(err!.y - (box!.y + box!.height)).toBeLessThan(16);
    expect(box!.width).toBeGreaterThan(150);
    const wide = await page.locator('#app-view .set-item').evaluateAll((rows) =>
      rows.flatMap((r) => {
        const edge = r.getBoundingClientRect().right;
        return [...r.children].filter((c) => c.getBoundingClientRect().right > edge + 0.5).map((c) => c.className);
      }),
    );
    expect(wide).toEqual([]);
  }
});

test('messages show one at a time, keep Undo until closed, and stay clear of forms', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const toast = phone.locator('.toast');
  await expect(phone.locator('#toast-root')).toHaveAttribute('role', 'status');
  await tap(phone, '.dock-fab');
  await tap(phone, '#modal-root [data-action=log-open]');
  await tap(phone, '.log-row:has-text("PO-BLU-GR03")');
  // Two actions in a row: only the newer message shows.
  await tap(phone, '[data-action=log-col][data-val="25"]');
  await expect(toast.locator('.toast-undo')).toBeVisible();
  const first = await toast.textContent();
  await tap(phone, '[data-action=log-col][data-val="50"]');
  await expect(toast).not.toHaveText(first!);
  await expect(toast).toHaveCount(1);
  // It doesn't take focus, and outlasts the old seven seconds.
  expect(await phone.evaluate(() => !!document.activeElement?.closest('#toast-root'))).toBe(false);
  await phone.waitForTimeout(8000);
  await expect(toast.locator('.toast-undo')).toBeVisible();
  // Opening a window clears it, but the change can still be undone from the menu.
  await tap(phone, '.dock-fab');
  await expect(toast).toHaveCount(0);
  await tap(phone, '#modal-root [data-action=close-modal]');
  await tap(phone, '[data-action=open-more-sheet]');
  await tap(phone, '#modal-root [data-action=undo]');
  await expect.poll(() => rec(host, 'batches', 'bat_6')?.colonization_pct).toBe(25);
  await expect(toast).toContainText('Undone');
  // Closing by hand.
  await tap(phone, '[data-action=log-col][data-val="75"]');
  await tap(phone, '.toast-close');
  await expect(toast).toHaveCount(0);

  // A message while a window is open sits at the top, not over the fields.
  await tap(phone, '[data-action=log-col][data-val="25"]');
  await expect(toast).toHaveCount(1);
  await tap(phone, '.dock-fab');
  expect((await toast.boundingBox())!.y).toBeLessThan(40);
});

test('photos, tree rows and every control can be reached and used from the keyboard', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 1366, height: 860 }, reducedMotion: 'reduce' });
  await page.goto('/');
  await tap(page, '[data-action=load-demo]');
  await tap(page, '[data-action=confirm-ok]');
  await expect(page.locator('.specimen-rail-item').first()).toBeVisible();
  const visit = (v: string) => tap(page, `[data-action=nav][data-view=${v}]`);

  for (const v of [
    'today',
    'dashboard',
    'genealogy',
    'gallery',
    'notes',
    'cultures',
    'inventory',
    'tasks',
    'settings',
  ]) {
    await visit(v);
    // Nothing that acts on a click is a plain element, and no button holds another.
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('#app-view [data-action]')]
        .filter((e) => !e.matches('button, a[href], input, select, textarea') || e.querySelector('button, a, input'))
        .map((e) => e.outerHTML.slice(0, 120)),
    );
    expect(bad, v).toEqual([]);
    // Every control shows a ring when it has keyboard focus.
    await page.keyboard.press('Tab');
    const noRing = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#app-view :is(button, input, select, textarea):not(:disabled)')]
        .filter((e) => e.getClientRects().length)
        .filter((e) => {
          e.focus({ preventScroll: true });
          const s = getComputedStyle(e);
          return document.activeElement === e && (s.outlineStyle === 'none' || parseFloat(s.outlineWidth) < 2);
        })
        .map((e) => e.outerHTML.slice(0, 120)),
    );
    expect(noRing, v).toEqual([]);
  }

  // A tree row by keyboard shows its batch beside the tree, and keeps focus.
  await visit('genealogy');
  const row = page.locator('.tree-node .cover-btn').nth(2);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toBeFocused();
  // By mouse: the row selects, the buttons on it still do their own thing.
  const node = page.locator('.tree-node').nth(1);
  const box = (await node.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 4);
  await expect(node.locator('.cover-btn')).toHaveAttribute('aria-pressed', 'true');
  await node.getByRole('button', { name: 'Inspect' }).click();
  await expect(page.locator('#modal-root .modal-box')).toBeVisible();
  await page.keyboard.press('Escape');

  // A photo by keyboard; focus comes back to it.
  await visit('gallery');
  const photo = page.locator('.photo-card .cover-btn').first();
  await expect(photo).toHaveAccessibleName(/^Open photo: /);
  await photo.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal-root img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(photo).toBeFocused();

  // Less motion: no movement is animated.
  const moving = await page.evaluate(
    () =>
      [...document.querySelectorAll('body *')].filter((e) =>
        /all|transform|width|height|left|top/.test(getComputedStyle(e).transitionProperty),
      ).length,
  );
  expect(moving).toBe(0);
  await page.close();
});

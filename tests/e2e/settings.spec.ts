// Lab lists, reminder rules, codes, own fields, stages and device choices.
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { FakeHost, tap } from './fake-host';
import { legacy, rec, records } from './lab';

mkdirSync(new URL('../../test-results', import.meta.url), { recursive: true });

test('a lab can rename, hide and add contamination types, and records keep their values', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(page, '.dock-btn[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-view=settings]');
  const card = page.locator('#set-contamination_types');
  await expect(card).toContainText('Built-in');
  // Rename Trichoderma, hide Cobweb, add a new type.
  await card.locator('[data-action=list-label][data-idx="0"]').fill('Green mould');
  await tap(page, '#set-contamination_types [data-action=list-hide][data-idx="1"]');
  await card.locator('input[name=label]').fill('Lipstick mould');
  await card.locator('input[name=label]').press('Enter');
  await tap(page, '#set-contamination_types [data-action=list-save]');
  await expect(card).toContainText('Changed');
  await expect
    .poll(() =>
      records(host, 'lab_lists')
        .find((l) => l.id === 'contamination_types')
        ?.items.map((i: any) => i.label),
    )
    .toEqual(['Green mould', 'Cobweb', 'Bacterial', 'Other / unsure', 'Lipstick mould']);
  // The batch log offers the lab's types; the record stores the fixed key.
  await tap(page, '.dock-btn[data-action=nav][data-view=today]');
  await tap(page, '.quick-grid [data-action=log-open]');
  await tap(page, '.log-row >> nth=0');
  const buttons = page.locator('[data-action=log-contam]');
  await expect(buttons).toHaveText(['Green mould', 'Bacterial', 'Other / unsure', 'Lipstick mould']);
  const id = await buttons.first().getAttribute('data-id');
  await tap(page, '[data-action=log-contam][data-val="Trichoderma"]');
  await expect.poll(() => rec(host, 'batches', id!)?.contamination_type).toBe('Trichoderma');
  await expect(page.locator('.log-screen')).toContainText('Green mould');
});

test('unsaved settings survive a reload, are flagged when you leave, and save together', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(page, '.dock-btn[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-view=settings]');
  await page.locator('[data-action=list-label][data-list=stock_categories][data-idx="1"]').fill('Spawn grain');
  await page.locator('#set-photo_categories input[name=label]').fill('Fruiting body');
  await page.locator('#set-photo_categories input[name=label]').press('Enter');
  await expect(page.locator('.set-unsaved')).toContainText('photo categories, stock categories');
  // Leaving reminds; the More button is marked.
  await tap(page, '.dock-btn[data-action=nav][data-view=today]');
  await expect(page.locator('#toast-root')).toContainText('Settings has unsaved changes');
  await expect(page.locator('.dock-btn[data-action=open-more-sheet]')).toHaveClass(/has-unsaved/);
  // A reload keeps the drafts; nothing reached the lab's data.
  await page.reload();
  await page.locator('#load-veil').waitFor({ state: 'detached' });
  expect(records(host, 'lab_lists')).toEqual([]);
  await tap(page, '.dock-btn[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-view=settings]');
  await expect(page.locator('[data-action=list-label][data-list=stock_categories][data-idx="1"]')).toHaveValue(
    'Spawn grain',
  );
  await expect(page.locator('#set-stock_categories')).toContainText('Unsaved');
  await tap(page, '[data-action=list-save-all]');
  await expect.poll(() => records(host, 'lab_lists').length).toBe(2);
  await expect(page.locator('.set-unsaved')).toHaveCount(0);
  await expect(page.locator('.dock-btn[data-action=open-more-sheet]')).not.toHaveClass(/has-unsaved/);
});

test('saving a list asks first if another device changed it meanwhile', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  // The desk starts editing but doesn't save.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  await desk.locator('[data-action=list-label][data-list=stock_categories][data-idx="0"]').fill('Bulk substrate');
  // The phone saves its own change to the same list.
  await tap(phone, '.dock-btn[data-action=open-more-sheet]');
  await tap(phone, '#modal-root [data-view=settings]');
  await phone.locator('[data-action=list-label][data-list=stock_categories][data-idx="3"]').fill('Supplies');
  await tap(phone, '#set-stock_categories [data-action=list-save]');
  await expect.poll(() => records(host, 'lab_lists')[0]?.items[3].label).toBe('Supplies');
  // Still typing on the desk, so the phone's change hasn't been shown yet.
  // Save checks the latest data anyway and asks before replacing it.
  await tap(desk, '#set-stock_categories [data-action=list-save]');
  await expect(desk.locator('#confirm-root')).toContainText('Changed on another device');
  await tap(desk, '#confirm-root [data-action=confirm-cancel]');
  await expect(desk.locator('#set-stock_categories .set-conflict')).toBeVisible();
  expect(records(host, 'lab_lists')[0].items[3].label).toBe('Supplies');
  // Discard shows the phone's version.
  await tap(desk, '#set-stock_categories [data-action=list-discard]');
  await expect(desk.locator('[data-action=list-label][data-list=stock_categories][data-idx="3"]')).toHaveValue(
    'Supplies',
  );
});

test('this device can choose its start screen, Today buttons, Analytics cards and units', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(page, '.dock-btn[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-view=settings]');
  await page.locator('[data-action=pref-start]').selectOption('log');
  await page.locator('[data-action=pref-btn-add]').selectOption('stock');
  for (let i = 0; i < 4; i++) await tap(page, '[data-action=pref-btn-up][data-id=stock]');
  await tap(page, '[data-action=pref-card-toggle][data-id=totals]');
  await tap(page, '[data-action=pref-unit][data-kind=volume][data-val=metric]');
  await expect(page.locator('#mobile-unit-pill')).toHaveText('MIXED');
  const snapshot = () => JSON.stringify([...host.docs]);
  const before = snapshot();
  // After a reload: opens on the Batch log, Today has Stock first, Analytics has no totals.
  await page.reload();
  await page.locator('#load-veil').waitFor({ state: 'detached' });
  await expect(page.locator('.log-screen')).toBeVisible();
  await tap(page, '.dock-btn[data-action=nav][data-view=today]');
  await expect(page.locator('.quick-grid .quick-btn')).toHaveText(['Stock', 'Log a batch', 'Harvest', 'Photo', 'Note']);
  await tap(page, '.dock-btn[data-action=nav][data-view=dashboard]');
  await expect(page.locator('#app-view .kpi-card')).toHaveCount(0);
  await expect(page.locator('#app-view')).toContainText('Strain performance');
  // Device choices are not lab data.
  expect(snapshot()).toBe(before);
  expect(before.length).toBeGreaterThan(1000);
  // Reset brings the standard layout back.
  await tap(page, '.dock-btn[data-action=open-more-sheet]');
  await tap(page, '#modal-root [data-view=settings]');
  await tap(page, '[data-action=pref-reset]');
  await tap(page, '#confirm-root [data-action=confirm-ok]');
  await tap(page, '.dock-btn[data-action=nav][data-view=today]');
  await expect(page.locator('.quick-grid .quick-btn')).toHaveText(['Log a batch', 'Harvest', 'Photo', 'Note']);
});

test("a lab's reminder rules and code pattern shape the next batch", async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  // Grain: rename the contamination check and move it to day 2, switch off break-and-shake, add one.
  await desk.locator('[data-action=rem-title][data-idx="4"]').fill('Look over {code}');
  await tap(desk, '[data-action=rem-open][data-idx="4"]');
  await desk.locator('[data-action=rem-at][data-idx="4"]').fill('2');
  await desk.locator('[data-action=rem-toggle][data-idx="5"]').uncheck();
  await tap(desk, '[data-action=rem-add][data-stage=grain]');
  await desk
    .locator('#set-reminders .rem-rule:has([data-action=rem-remove]) [data-action=rem-title]')
    .fill('Weigh {code}');
  await desk.locator('#set-reminders .rem-rule:has([data-action=rem-remove]) [data-action=rem-at]').fill('9');
  // Codes: date and three-digit number.
  await desk.locator('#code-root').fill('{strain}-{yy}{mm}-{nnn}');
  await expect(desk.locator('#set-codes .code-example').first()).toContainText('PO-BLU-2612-001');
  await tap(desk, '[data-action=list-save-all]');
  await expect
    .poll(() =>
      records(host, 'lab_lists')
        .map((l) => l.id)
        .sort(),
    )
    .toEqual(['batch_codes', 'reminders']);
  // A new grain batch gets the patterned code and the lab's reminders.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=dashboard]')?.click());
  await tap(desk, '[data-action=open-batch-create]');
  await desk.locator('#bat-strain').selectOption('str_poblu');
  await desk.locator('#bat-stage').selectOption('grain');
  // The person's own date, as the app uses: late in the evening UTC is a day ahead.
  const now = new Date();
  const yymm = String(now.getFullYear()).slice(2) + String(now.getMonth() + 1).padStart(2, '0');
  await expect(desk.locator('#bat-code')).toHaveValue('PO-BLU-' + yymm + '-001');
  await tap(desk, '#bat-submit-btn');
  await expect.poll(() => records(host, 'batches').length).toBe(11);
  const b = records(host, 'batches').find((x) => x.batch_code === 'PO-BLU-' + yymm + '-001');
  expect(b).toBeTruthy();
  await expect
    .poll(() =>
      records(host, 'tasks')
        .filter((t) => t.batch_id === b.id)
        .map((t) => t.title)
        .sort(),
    )
    .toEqual([
      'Check PO-BLU-' + yymm + '-001 colonization',
      'Look over PO-BLU-' + yymm + '-001',
      'Weigh PO-BLU-' + yymm + '-001',
    ]);
  const look = records(host, 'tasks').find((t) => t.batch_id === b.id && t.title.startsWith('Look over'));
  const day2 = new Date(Date.parse(b.created_at.slice(0, 10)) + 2 * 86400000).toISOString().slice(0, 10);
  expect(look.due >= day2 || look.due === now.toLocaleDateString('sv')).toBe(true);
});

test('a lab can add its own fields, fill them in, and group results by them', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  // Batches: a Room choice and a Moisture % number shown as a column. Harvests: a yes/no.
  await tap(desk, '[data-action=fld-add][data-target=batches]');
  await desk.locator('#set-fields [data-action=fld-label]').last().fill('Room');
  await desk.locator('#set-fields [data-action=fld-type]').last().selectOption('choice');
  await desk.locator('#set-fields [data-action=fld-options]').last().fill('Tent A\nTent B');
  await tap(desk, '[data-action=fld-add][data-target=batches]');
  await desk.locator('#set-fields [data-action=fld-label]').last().fill('Moisture');
  await desk.locator('#set-fields [data-action=fld-type]').last().selectOption('number');
  await desk.locator('#set-fields [data-action=fld-unit]').last().fill('%');
  await desk.locator('#set-fields [data-action=fld-table]').last().check();
  await tap(desk, '[data-action=fld-add][data-target=harvests]');
  await desk.locator('#set-fields [data-action=fld-label]').last().fill('Sold');
  await desk.locator('#set-fields [data-action=fld-type]').last().selectOption('yesno');
  await tap(desk, '#set-fields [data-action=setting-save]');
  await expect.poll(() => records(host, 'lab_lists').find((l) => l.id === 'custom_fields')?.fields.length).toBe(3);
  const fields = records(host, 'lab_lists').find((l) => l.id === 'custom_fields').fields;
  const [room, moist, sold] = fields.map((f: any) => f.id);
  // Saved fields keep their type.
  await expect(desk.locator('#set-fields [data-action=fld-type]')).toHaveCount(0);

  // Fill them in on two batches and a harvest.
  for (const [id, r, m] of [
    ['bat_5', 'Tent A', '62'],
    ['bat_6', 'Tent B', '58.5'],
  ]) {
    await desk.evaluate((x) => (window as any).WunderLabDebug.openBatchDetailModal(x), id);
    await desk.locator(`#modal-root [name="cf:${room}"]`).selectOption(r);
    await desk.locator(`#modal-root [name="cf:${moist}"]`).fill(m);
    await tap(desk, '#modal-root form[data-form=batch-edit] button[type=submit]');
    await expect.poll(() => rec(host, 'batches', id)?.custom?.[room]).toBe(r);
  }
  expect(rec(host, 'batches', 'bat_6').custom[moist]).toBe(58.5);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=dashboard]')?.click());
  await tap(desk, '[data-action=open-harvest-modal]');
  await desk.locator(`#modal-root [name="cf:${sold}"]`).selectOption('yes');
  await desk.locator('#har-wet').fill('30');
  await desk.locator('#har-dry').fill('3');
  await tap(desk, '#modal-root form[data-form=harvest] button[type=submit]');
  await expect.poll(() => records(host, 'harvests').filter((h) => h.custom?.[sold] === true).length).toBe(1);

  // Analytics groups by Room; the batch table has a Moisture column.
  await expect(desk.locator('#field-results')).toContainText('Tent A');
  await expect(desk.locator('#field-results')).toContainText('Not recorded');
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=genealogy]')?.click());
  await tap(desk, '[data-action=set-gen-tab][data-tab=table]');
  await expect(desk.locator('#app-view table thead')).toContainText('Moisture');
  await expect(desk.locator('#app-view table tbody')).toContainText('58.5 %');

  // Hiding a field takes it off the forms; its values stay, and come back when shown.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  await expect(desk.locator(`#set-fields [data-action=fld-remove]`).first()).toBeDisabled();
  await tap(desk, '#set-fields [data-action=fld-hide] >> nth=0');
  await tap(desk, '#set-fields [data-action=setting-save]');
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
  await expect(desk.locator(`#modal-root [name="cf:${room}"]`)).toHaveCount(0);
  await tap(desk, '#modal-root form[data-form=batch-edit] button[type=submit]');
  await desk.waitForTimeout(500);
  expect(rec(host, 'batches', 'bat_5').custom[room]).toBe('Tent A');

  // Export: the workbook carries the fields as columns, hidden ones included.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=open-more-sheet]')?.click());
  await tap(desk, '[data-action=open-export]');
  await expect(desk.locator('#modal-root .export-row')).toHaveCount(9);
  await tap(desk, '#modal-root [data-action=export-csv][data-table=harvests]');
  await expect.poll(() => desk.evaluate(() => !!(window as any).__saved)).toBe(true);
  const csv = await desk.evaluate(() => new TextDecoder().decode((window as any).__saved));
  expect(csv.split('\r\n')[0]).toBe('Batch,Strain,Flush,Harvested,Wet weight (oz),Dry weight (oz),Sold,WunderLab ID');
  expect(csv).toContain(',30,3,Yes');
  await desk.evaluate(() => ((window as any).__saved = null));
  await tap(desk, '#modal-root [data-action=export-xlsx]');
  await expect.poll(() => desk.evaluate(() => !!(window as any).__saved)).toBe(true);
  const bytes = await desk.evaluate(() => Array.from((window as any).__saved as Uint8Array));
  writeFileSync(new URL('../../test-results/export.xlsx', import.meta.url), Buffer.from(bytes));
  expect(bytes.slice(0, 2)).toEqual([0x50, 0x4b]);
});

test('a lab can rename, hide, add and reorder stages, and batches follow', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  // Grain spawn → "Spawn" (SP); hide liquid culture; add "Casing" before fruiting.
  await desk.locator('#set-stages [data-action=stg-label][data-idx="2"]').fill('Spawn');
  await desk.locator('#set-stages [data-action=stg-abbr][data-idx="2"]').fill('sp');
  await tap(desk, '#set-stages [data-action=stg-hide][data-idx="1"]');
  await tap(desk, '#set-stages [data-action=stg-add]');
  await desk.locator('#set-stages [data-action=stg-label][data-idx="5"]').fill('Casing');
  await expect(desk.locator('#set-stages [data-action=stg-abbr][data-idx="5"]')).toHaveValue('CA');
  await tap(desk, '#set-stages [data-action=stg-up][data-idx="5"]');
  await expect(desk.locator('#set-stages [data-action=stg-label][data-idx="4"]')).toHaveValue('Casing');
  await tap(desk, '#set-stages [data-action=setting-save]');
  await expect.poll(() => records(host, 'lab_lists').find((l) => l.id === 'stages')?.stages.length).toBe(6);
  const saved = records(host, 'lab_lists').find((l) => l.id === 'stages').stages;
  expect(saved.map((d: any) => d.label)).toEqual([
    'Agar',
    'Liquid culture',
    'Spawn',
    'Bulk substrate',
    'Casing',
    'Fruiting',
  ]);
  expect(saved[1].hidden).toBe(true);
  const casing = saved[4];
  expect(casing).toMatchObject({ abbr: 'CA', kind: 'substrate' });
  // Reminders can be set for the new stage.
  await expect(desk.locator(`#set-reminders [data-action=rem-add][data-stage="${casing.key}"]`)).toBeVisible();
  // Existing grain batches now read "Spawn".
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=genealogy]')?.click());
  await tap(desk, '[data-action=set-gen-tab][data-tab=table]');
  await expect(desk.locator('#app-view table tbody')).toContainText('Spawn');
  await expect(desk.locator('#app-view table tbody')).not.toContainText('Grain spawn');

  // A new batch: liquid culture isn't offered, Casing is, and codes use SP.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=dashboard]')?.click());
  await tap(desk, '[data-action=open-batch-create]');
  const options = await desk.locator('#bat-stage option').allTextContents();
  expect(options).toEqual(['Agar', 'Spawn', 'Bulk substrate', 'Casing', 'Fruiting']);
  await desk.locator('#bat-strain').selectOption('str_poblu');
  await desk.locator('#bat-stage').selectOption('grain');
  await expect(desk.locator('#bat-code')).toHaveValue('PO-BLU-SP01');
  await desk.locator('#bat-stage').selectOption(casing.key);
  await expect(desk.locator('#bat-code')).toHaveValue('PO-BLU-CA01');
  await tap(desk, '#bat-submit-btn');
  await expect.poll(() => records(host, 'batches').length).toBe(11);
  const b = records(host, 'batches').find((x) => x.batch_code === 'PO-BLU-CA01');
  expect(b.stage).toBe(casing.key);

  // A harvest moves a casing batch on to the lab's fruiting stage.
  await tap(desk, '[data-action=open-harvest-modal]');
  await desk.locator('#har-batch-id').selectOption(b.id);
  await desk.locator('#har-wet').fill('20');
  await tap(desk, '#modal-root form[data-form=harvest] button[type=submit]');
  await expect.poll(() => rec(host, 'batches', b.id).stage).toBe('fruiting');
  expect(rec(host, 'batches', b.id).status).toBe('harvested');
  // The batch's edit form keeps a hidden stage a batch still uses.
  const lcBatch = records(host, 'batches').find((x) => x.stage === 'lc');
  await desk.evaluate((id) => (window as any).WunderLabDebug.openBatchDetailModal(id), lcBatch.id);
  await expect(desk.locator('#eb-stage')).toHaveValue('lc');
});

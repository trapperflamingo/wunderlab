// Batches, transfers, harvests, contamination and changing several at once.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, rec, records } from './lab';

test('batch log: colonization, fruiting, note, contamination and undo', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(phone, '.dock-fab');
  await tap(phone, '#modal-root [data-action=log-open]');
  await tap(phone, '.log-row:has-text("PO-BLU-GR03")');
  await tap(phone, '[data-action=log-col][data-val="50"]');
  await expect.poll(() => rec(host, 'batches', 'bat_6')?.colonization_pct).toBe(50);
  await tap(phone, '[data-action=log-col][data-val="100"]');
  await expect.poll(() => rec(host, 'batches', 'bat_6')?.status).toBe('colonized');
  await tap(phone, '[data-action=log-fruit]');
  await expect.poll(() => rec(host, 'batches', 'bat_6')?.stage).toBe('fruiting');
  await phone.fill('#log-note', 'pins soon');
  await tap(phone, '[data-action=log-note-save]');
  await expect
    .poll(() => records(host, 'notes').some((n) => n.batch_id === 'bat_6' && n.content === 'pins soon'))
    .toBe(true);
  // Both photo boxes can be reached with the keyboard, and a photo lands on the batch.
  for (const id of ['log-camera', 'log-photo'])
    expect(
      await phone.evaluate((x) => {
        document.getElementById(x)!.focus();
        return document.activeElement?.id;
      }, id),
    ).toBe(id);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const photos = records(host, 'photos').length;
  await phone.setInputFiles('#log-photo', { name: 'p.png', mimeType: 'image/png', buffer: png });
  await expect.poll(() => records(host, 'photos').length).toBe(photos + 1);
  expect(records(host, 'photos').some((p) => p.batch_id === 'bat_6' && p.category === 'lab')).toBe(true);
  await tap(phone, '[data-action=log-contam][data-val="Cobweb"]');
  await expect.poll(() => rec(host, 'batches', 'bat_6')?.contamination_type).toBe('Cobweb');
  await tap(phone, '.toast:has-text("contaminated") .toast-undo');
  await expect.poll(() => rec(host, 'batches', 'bat_6')?.status).toBe('colonized');
});

test('a batch code already in use gets the next free number', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await tap(desk, '[data-action=open-batch-create]');
  await desk.fill('#bat-code', 'PO-BLU-AG01');
  await tap(desk, '#bat-submit-btn');
  await expect.poll(() => records(host, 'batches').length).toBe(11);
  const codes = records(host, 'batches').map((b) => b.batch_code);
  expect(new Set(codes).size).toBe(codes.length);
  expect(codes).toContain('PO-BLU-AG02');
});

test('a strain still in use cannot be deleted', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'strains').length).toBe(3);
  await tap(desk, '[data-action=nav][data-view=genealogy]');
  await tap(desk, '[data-action=set-gen-tab][data-tab=strains]');
  await tap(desk, '[data-action=delete-strain]');
  await expect(desk.locator('#confirm-root')).toContainText('Strain is in use');
  await tap(desk, '[data-action=confirm-ok]');
  expect(records(host, 'strains').length).toBe(3);
});

test('transfers number by the pattern, skipping codes already used', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  await desk.locator('#code-child').fill('{parent}-{nn}-G{gen}');
  await tap(desk, '#set-codes [data-action=setting-save]');
  await expect.poll(() => records(host, 'lab_lists').length).toBe(1);
  const parent = records(host, 'batches').find((x) => x.id === 'bat_1');
  await desk.evaluate((id) => (window as any).WunderLabDebug.openBatchCreateModal?.(id), parent.id);
  if (!(await desk.locator('#bat-prefix').count())) {
    await desk.evaluate((id) => (window as any).WunderLabDebug.openBatchDetailModal(id), parent.id);
    await tap(desk, '#modal-root [data-action=open-batch-create]');
  }
  await expect(desk.locator('#bat-prefix')).toHaveValue(parent.batch_code + '-');
  await desk.locator('#bat-qty').fill('3');
  const gen = await desk.locator('#bat-gen').inputValue();
  await expect(desk.locator('#bat-preview')).toContainText(parent.batch_code + '-01-G' + gen);
  await tap(desk, '#bat-submit-btn');
  await expect.poll(() => records(host, 'batches').length).toBe(13);
  const made = records(host, 'batches')
    .filter((x) => x.parent_batch_id === parent.id && x.batch_code.endsWith('-G' + gen))
    .map((x) => x.batch_code)
    .sort();
  expect(made).toEqual(['01', '02', '03'].map((n) => parent.batch_code + '-' + n + '-G' + gen));
  // Two more, asked to start at 02: 02 and 03 are taken, so they become 04 and 05.
  await desk.evaluate((id) => (window as any).WunderLabDebug.openBatchCreateModal(id), parent.id);
  await desk.locator('#bat-qty').fill('2');
  await desk.locator('#bat-start').fill('2');
  await expect(desk.locator('#bat-collision')).toContainText('already exist');
  await tap(desk, '#bat-submit-btn');
  await expect.poll(() => records(host, 'batches').length).toBe(15);
  const all = records(host, 'batches')
    .filter((x) => x.parent_batch_id === parent.id && x.batch_code.endsWith('-G' + gen))
    .map((x) => x.batch_code)
    .sort();
  expect(all).toEqual(['01', '02', '03', '04', '05'].map((n) => parent.batch_code + '-' + n + '-G' + gen));
});

test('a harvest can be edited from the ledger and the batch, keeping its batch, and undone', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'harvests').length).toBe(4);
  const before = rec(host, 'harvests', 'har_1');
  const batchBefore = JSON.stringify(rec(host, 'batches', 'bat_5'));
  // The lab weighs in ounces: 1540 g shows as 54.32.
  await tap(desk, '[data-action=edit-harvest][data-id=har_1]');
  await expect(desk.locator('#modal-root .modal-title')).toHaveText('Edit harvest');
  await expect(desk.locator('#modal-root select#har-batch-id')).toHaveCount(0);
  await expect(desk.locator('#modal-root .har-batch-fixed')).toHaveText('PO-BLU-FR01');
  await expect(desk.locator('#har-wet')).toHaveValue('54.32');
  await expect(desk.locator('#har-flush')).toHaveValue('1');
  await desk.locator('#har-wet').fill('60');
  await desk.locator('#har-flush').fill('3');
  await desk.locator('#har-date').fill('2026-12-08');
  await tap(desk, '#modal-root form[data-form=harvest] button[type=submit]');
  await expect.poll(() => rec(host, 'harvests', 'har_1').flush_number).toBe(3);
  const after = rec(host, 'harvests', 'har_1');
  expect(after.batch_id).toBe('bat_5');
  expect(after.wet_weight_g).toBeCloseTo(60 * 28.349523125, 1);
  expect(after.dry_weight_g).toBeCloseTo(before.dry_weight_g, 0);
  expect(after.harvested_at).toBe('2026-12-08');
  expect(records(host, 'harvests').length).toBe(4);
  expect(JSON.stringify(rec(host, 'batches', 'bat_5'))).toBe(batchBefore);
  // From the batch view too.
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
  await tap(desk, '#modal-root [data-action=edit-harvest][data-id=har_2]');
  await expect(desk.locator('#modal-root .modal-title')).toHaveText('Edit harvest');
  await desk.locator('#har-dry').fill('4');
  await tap(desk, '#modal-root form[data-form=harvest] button[type=submit]');
  await expect.poll(() => Math.round(rec(host, 'harvests', 'har_2').dry_weight_g)).toBe(113);
  // Undo puts the last edit back.
  await desk.waitForTimeout(300);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=undo]')?.click());
  await expect.poll(() => rec(host, 'harvests', 'har_2').dry_weight_g).toBe(95);
  expect(rec(host, 'harvests', 'har_1').flush_number).toBe(3);
});

test('marking a batch contaminated warns about its relatives until they are checked clean', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  // HE-LM1-SB01 has a parent (HE-LM1-AG01) and a sibling (HE-LM1-FR01), both still going.
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_9'));
  await desk.locator('#eb-status').selectOption('contaminated');
  await tap(desk, '#modal-root form[data-form=batch-edit] button[type=submit]');
  await expect(desk.locator('#toast-root')).toContainText('2 related batches may be at risk');
  // Today lists them.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=today]')?.click());
  const risk = desk.locator('.risk-row');
  await expect(risk).toHaveCount(2);
  await expect(desk.locator('#app-view')).toContainText('the source of HE-LM1-SB01');
  await expect(desk.locator('#app-view')).toContainText('same parent (HE-LM1-AG01) as HE-LM1-SB01');
  // The contaminated batch names them.
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_9'));
  await expect(desk.locator('#modal-root .risk-source')).toContainText('Batches that may be at risk (2)');
  // The sibling says why, and can be checked clean.
  await tap(desk, '#modal-root .risk-source [data-action=open-batch-detail][data-id=bat_8]');
  await expect(desk.locator('#modal-root .risk-warn')).toContainText('HE-LM1-SB01 was marked contaminated');
  await tap(desk, '#modal-root [data-action=risk-clear]');
  await expect.poll(() => rec(host, 'batches', 'bat_8').risk_checked_at).toBeTruthy();
  await expect(desk.locator('#modal-root .risk-warn')).toHaveCount(0);
  await desk.evaluate(() => document.querySelector<HTMLElement>('#modal-root [data-action=close-modal]')?.click());
  await expect(desk.locator('.risk-row')).toHaveCount(1);
});

test('a batch can be repeated with the same settings', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const src = rec(host, 'batches', 'bat_6'); // PO-BLU-GR03, from PO-BLU-LC01
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_6'));
  await tap(desk, '#modal-root [data-action=repeat-batch]');
  await expect(desk.locator('#modal-root .modal-title')).toHaveText('Repeat PO-BLU-GR03');
  await expect(desk.locator('#bat-stage')).toHaveValue('grain');
  await expect(desk.locator('#bat-strain')).toHaveValue(src.strain_id);
  await expect(desk.locator('#bat-gen')).toHaveValue(String(src.generation));
  await tap(desk, '#bat-submit-btn');
  await expect.poll(() => records(host, 'batches').length).toBe(11);
  const made = records(host, 'batches').find(
    (b) => !['bat_1', 'bat_2', 'bat_3', 'bat_4', 'bat_5', 'bat_6', 'bat_7', 'bat_8', 'bat_9', 'bat_10'].includes(b.id),
  );
  expect(made).toMatchObject({
    parent_batch_id: 'bat_2',
    stage: 'grain',
    strain_id: src.strain_id,
    generation: src.generation,
  });
});

test('several batches can be ticked and changed at once, as one undo step', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=genealogy]')?.click());
  await tap(desk, '[data-action=set-gen-tab][data-tab=table]');
  await expect(desk.locator('.bulk-bar')).toHaveCount(0);
  await tap(desk, '[data-action=bulk-pick][data-id=bat_6]');
  await tap(desk, '[data-action=bulk-pick][data-id=bat_10]');
  await expect(desk.locator('.bulk-bar')).toContainText('2 batches ticked');
  // Move both to fruiting.
  await desk.locator('.bulk-bar [data-action=bulk-stage]').selectOption('fruiting');
  await expect
    .poll(() => [rec(host, 'batches', 'bat_6').stage, rec(host, 'batches', 'bat_10').stage])
    .toEqual(['fruiting', 'fruiting']);
  // Fruiting means colonizing is over, as with "Moved to fruiting" in the batch log.
  expect([rec(host, 'batches', 'bat_6').status, rec(host, 'batches', 'bat_10').status]).toEqual([
    'colonized',
    'colonized',
  ]);
  await expect(desk.locator('#toast-root')).toContainText('2 batches moved to Fruiting');
  // One undo puts both back.
  await tap(desk, '.toast:has-text("moved to Fruiting") .toast-undo');
  await expect
    .poll(() => [rec(host, 'batches', 'bat_6').stage, rec(host, 'batches', 'bat_10').stage])
    .toEqual(['grain', 'substrate']);
  expect(rec(host, 'batches', 'bat_10').status).toBe('active');
  // Mark colonized: both were active.
  await tap(desk, '.bulk-bar [data-action=bulk-colonized]');
  await expect.poll(() => rec(host, 'batches', 'bat_10').status).toBe('colonized');
  expect(rec(host, 'batches', 'bat_6').status).toBe('colonized');
  // Tick every batch shown, then clear.
  await tap(desk, '[data-action=bulk-all]');
  await expect(desk.locator('.bulk-bar')).toContainText('10 batches ticked');
  await tap(desk, '.bulk-bar [data-action=bulk-clear]');
  await expect(desk.locator('.bulk-bar')).toHaveCount(0);
  // Delete two, after confirming.
  await tap(desk, '[data-action=bulk-pick][data-id=bat_6]');
  await tap(desk, '[data-action=bulk-pick][data-id=bat_10]');
  await tap(desk, '.bulk-bar [data-action=bulk-delete]');
  await expect(desk.locator('#confirm-root')).toContainText('PO-BLU-GR03, LE-SH3-SB01');
  await tap(desk, '[data-action=confirm-ok]');
  await expect.poll(() => records(host, 'batches').length).toBe(8);
  await expect(desk.locator('.bulk-bar')).toHaveCount(0);
});

test("the batch form's stage works like Move to stage: a timeline entry and new reminders", async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const page = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const b = records(host, 'batches').find((x) => x.status === 'active' && x.stage === 'grain');
  await page.evaluate((id) => (window as any).WunderLabDebug.openBatchDetailModal(id), b.id);
  await page.selectOption('#eb-stage', 'fruiting');
  await page.evaluate(() => (document.querySelector('[data-form=batch-edit]') as HTMLFormElement).requestSubmit());
  const saved = () => records(host, 'batches').find((x) => x.id === b.id);
  await expect.poll(() => saved().stage).toBe('fruiting');
  await expect.poll(() => saved().status).toBe('colonized');
  expect(saved().timeline.at(-1).label).toMatch(/^Moved to /);
  await expect
    .poll(() => records(host, 'tasks').some((t) => t.batch_id === b.id && t.kind === 'look-pins' && !t.done_at))
    .toBe(true);
  await page.waitForTimeout(300);
  await page.evaluate(() => (document.querySelector('#modal-root [data-action=close-modal]') as HTMLElement)?.click());
  await page
    .locator('.toast [data-action=undo], [data-action=undo]')
    .first()
    .evaluate((e: HTMLElement) => e.click());
  await expect.poll(() => saved().stage).toBe('grain');
  expect(saved().timeline?.length ?? 0).toBe(b.timeline?.length ?? 0);
});

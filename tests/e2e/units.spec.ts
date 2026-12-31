// Units per box and the units a new device starts in.
import { test, expect } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, rec, records } from './lab';

test('a box can be switched to another unit, converts, remembers it, and saves grams', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'harvests').length).toBe(4);
  // This lab's device weighs in ounces.
  await tap(desk, '[data-action=open-harvest-modal]');
  const wetUnit = desk.locator('#modal-root .unit-pick[data-for=har-wet]');
  await expect(wetUnit).toHaveValue('oz');
  await desk.locator('#har-wet').fill('16');
  await wetUnit.selectOption('lb');
  await expect(desk.locator('#har-wet')).toHaveValue('1');
  await wetUnit.selectOption('g');
  await expect(desk.locator('#har-wet')).toHaveValue('453.6');
  // − and + move by the unit's own step: 10 g.
  await tap(desk, '#modal-root [data-action=step-input][data-target=har-wet][data-delta="+1"]');
  await expect(desk.locator('#har-wet')).toHaveValue('463.6');
  await desk.locator('#modal-root .unit-pick[data-for=har-dry]').selectOption('g');
  await desk.locator('#har-dry').fill('50');
  await tap(desk, '#modal-root form[data-form=harvest] button[type=submit]');
  await expect.poll(() => records(host, 'harvests').length).toBe(5);
  const h = records(host, 'harvests').find((x) => x.wet_weight_g === 463.6);
  expect(h).toBeTruthy();
  expect(h.dry_weight_g).toBe(50);
  // Kept as typed, and shown that way with the device's units after it.
  expect(h.typed).toEqual({ wet_weight_g: { v: 463.6, u: 'g' }, dry_weight_g: { v: 50, u: 'g' } });
  await expect(desk.locator('#app-view')).toContainText('463.6 g (1.02 lb)');
  // Editing it reopens the box in grams with the number as typed.
  await tap(desk, `[data-action=edit-harvest][data-id=${h.id}]`);
  await expect(desk.locator('#modal-root .unit-pick[data-for=har-wet]')).toHaveValue('g');
  await expect(desk.locator('#har-wet')).toHaveValue('463.6');
  await desk.evaluate(() => document.querySelector<HTMLElement>('#modal-root [data-action=close-modal]')?.click());
  // Next time the boxes open in grams; the batch's box still follows the device.
  await tap(desk, '[data-action=open-harvest-modal]');
  await expect(desk.locator('#modal-root .unit-pick[data-for=har-wet]')).toHaveValue('g');
  await expect(desk.locator('#modal-root .unit-pick[data-for=har-dry]')).toHaveValue('g');
  await desk.evaluate(() => document.querySelector<HTMLElement>('#modal-root [data-action=close-modal]')?.click());
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
  await expect(desk.locator('#modal-root .unit-pick[data-for=eb-dry]')).toHaveValue('lb');
  await desk.evaluate(() => document.querySelector<HTMLElement>('#modal-root [data-action=close-modal]')?.click());
  // Choosing the device's weight unit puts weight boxes back on it.
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  await expect(desk.locator('[data-action=pref-box-units-reset]')).toContainText('Put 2 switched boxes back');
  await tap(desk, '[data-action=pref-unit][data-kind=weight][data-val=imperial]');
  await expect(desk.locator('[data-action=pref-box-units-reset]')).toHaveCount(0);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=dashboard]')?.click());
  await tap(desk, '[data-action=open-harvest-modal]');
  await expect(desk.locator('#modal-root .unit-pick[data-for=har-wet]')).toHaveValue('oz');
});

test('a number field can measure a temperature, typed in either unit', async ({ browser, baseURL }) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.evaluate(() => document.querySelector<HTMLElement>('[data-action=nav][data-view=settings]')?.click());
  await tap(desk, '#set-fields [data-action=fld-add][data-target=batches]');
  await desk.locator('#set-fields [data-action=fld-label]').last().fill('Room temp');
  await desk.locator('#set-fields [data-action=fld-type]').last().selectOption('number');
  await desk.locator('#set-fields [data-action=fld-measure]').last().selectOption('temperature');
  await expect(desk.locator('#set-fields [data-action=fld-unit]')).toHaveCount(0);
  await tap(desk, '#set-fields [data-action=setting-save]');
  await expect
    .poll(() => records(host, 'lab_lists').find((l) => l.id === 'custom_fields')?.fields?.[0]?.measure)
    .toBe('temperature');
  const fid = records(host, 'lab_lists').find((l) => l.id === 'custom_fields').fields[0].id;
  // The device is set to °F; type 75.2 °F, switch to °C (it converts to 24) and save.
  await desk.evaluate(() => (window as any).WunderLabDebug.openBatchDetailModal('bat_5'));
  const unit = desk.locator(`#modal-root .unit-pick[data-for=cf-${fid}]`);
  await expect(unit).toHaveValue('°F');
  await desk.locator(`#cf-${fid}`).fill('75.2');
  await unit.selectOption('°C');
  await expect(desk.locator(`#cf-${fid}`)).toHaveValue('24');
  await tap(desk, '#modal-root form[data-form=batch-edit] button[type=submit]');
  await expect.poll(() => rec(host, 'batches', 'bat_5').custom?.[fid]).toBe(24);
});

test('a new device starts in the units of its region, without asking', async ({ browser, baseURL }) => {
  const uk = await new FakeHost().open(browser, baseURL!, { id: 'u_owner' }, { locale: 'en-GB' });
  await expect(uk.getByText('Set up your private lab')).toBeVisible();
  await expect(uk.locator('#app-view')).not.toContainText('Units');
  await expect(uk.locator('#app-view')).toContainText('metric units (g · kg, °C)');
  const us = await new FakeHost().open(browser, baseURL!, { id: 'u_owner' }, { locale: 'en-US' });
  await expect(us.locator('#app-view')).toContainText('imperial units (oz · lb, °F)');
  await expect(us.locator('#app-view')).toContainText('1. First strain');
});

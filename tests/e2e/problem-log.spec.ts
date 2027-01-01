// What a person sees when something goes wrong, and the report they can share.
import { test, expect, type Page } from '@playwright/test';
import { FakeHost, tap } from './fake-host';
import { legacy, records } from './lab';

const breakIt = (page: Page, message: string) =>
  page.evaluate(
    (m) =>
      void setTimeout(() => {
        throw new Error(m);
      }, 0),
    message,
  );
const report = (page: Page) => page.locator('#rp-text').textContent();

test('an unexpected error offers a report, which holds no lab text, and can be cleared', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  const names = await desk.evaluate(() => {
    const s = (window as any).WunderLabDebug.state;
    return [s.batches[0].batch_code, s.strains[0].species] as string[];
  });
  await tap(desk, '[data-action=nav][data-view=inventory]');
  // A form half filled in when it happens.
  await tap(desk, '[data-action=open-inv-modal]');
  const field = desk.locator('#modal-root input[type=text], #modal-root input:not([type])').first();
  await field.fill('Half typed');
  await breakIt(desk, `could not use ${names[0]} of ${names[1]}`);
  const message = desk.locator('.toast.error');
  await expect(message).toContainText('Something went wrong');
  await message.getByRole('button', { name: 'Report a problem' }).click();
  await expect(desk.locator('#modal-root .modal-title')).toHaveText('Report a problem');
  const text = (await report(desk))!;
  expect(text).toContain('could not use [lab text] of [lab text]');
  expect(text).toContain('Screen: inventory');
  expect(text).toContain('nav inventory, open-inv-modal');
  for (const n of names) expect(text).not.toContain(n);
  expect(text).not.toContain('u_owner');
  expect(text).not.toContain('Half typed');
  // What is typed is added to the report as it will be shared.
  await desk.locator('#rp-note').fill('Adding a jar');
  expect(await report(desk)).toContain('What I was doing:\nAdding a jar');
  // Closing it gives the half-filled form back.
  await desk.keyboard.press('Escape');
  await expect(field).toHaveValue('Half typed');
  await desk.keyboard.press('Escape');

  // Still there after a reload, and gone once cleared.
  await desk.reload();
  await expect(desk.locator('#load-veil')).toHaveCount(0);
  await desk.locator('.sidebar [data-action=report-problem]').click();
  expect(await report(desk)).toContain('could not use');
  await desk.locator('[data-action=report-clear]').click();
  await expect(desk.locator('#rp-count')).toContainText('Nothing has gone wrong');
  expect(await report(desk)).toContain('None noted.');
  await expect(desk.locator('[data-action=report-clear]')).toHaveCount(0);
});

test('many errors at once give one message; the report can be copied and saved on a phone', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const phone = await host.open(browser, baseURL!, { id: 'u_owner' }, { mobile: true, touch: true });
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  for (let i = 0; i < 5; i++) await breakIt(phone, 'fault number ' + 'abcde'[i]);
  await expect(phone.locator('.toast')).toHaveCount(1);
  await phone.locator('.toast-close').click();
  await breakIt(phone, 'ResizeObserver loop completed with undelivered notifications.');
  await phone.waitForTimeout(200);
  await expect(phone.locator('.toast')).toHaveCount(0);
  await tap(phone, '[data-action=open-more-sheet]');
  await phone.locator('#modal-root [data-action=report-problem]').click();
  await expect(phone.locator('#rp-count')).toContainText('5 problems noted');
  // No sideways scrolling, and every button in view.
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await phone.locator('[data-action=report-copy]').click();
  await expect(phone.locator('.toast')).toContainText('Report copied');
});

test('About gives the version, license and source; a report opens filled in on GitHub', async ({
  browser,
  baseURL,
}) => {
  const host = new FakeHost();
  host.load(legacy);
  const desk = await host.open(browser, baseURL!, { id: 'u_owner' });
  await desk.context().route('https://github.com/**', (r) => r.fulfill({ body: 'GitHub' }));
  await expect.poll(() => records(host, 'batches').length).toBe(10);
  await desk.locator('.sidebar [data-action=open-about]').click();
  await expect(desk.locator('#modal-root')).toContainText(/Version \d+\.\d+\.\d+/);
  await expect(desk.locator('#modal-root')).toContainText('GNU Affero General Public License');
  const opened = async (name: string) => {
    const [page] = await Promise.all([desk.context().waitForEvent('page'), desk.getByText(name).click()]);
    await page.waitForLoadState();
    return new URL(page.url());
  };
  expect((await opened('Get the source code')).href).toBe('https://github.com/trapperflamingo/wunderlab');
  await desk.getByText('Read the licenses').click();
  const licenses = await desk.locator('#modal-root textarea').inputValue();
  for (const text of ['GNU AFFERO GENERAL PUBLIC LICENSE', 'Cole Bemis', 'Lucide Icons', 'fflate'])
    expect(licenses).toContain(text);
  await desk.keyboard.press('Escape');
  await desk.locator('.sidebar [data-action=report-problem]').click();
  await desk.locator('#rp-note').fill('Adding a jar & lid');
  const issue = await opened('Open a report on GitHub');
  expect(issue.pathname).toBe('/trapperflamingo/wunderlab/issues/new');
  expect(issue.searchParams.get('body')).toContain('Adding a jar & lid');
});

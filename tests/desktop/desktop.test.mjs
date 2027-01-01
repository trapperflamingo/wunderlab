// End-to-end check of the real desktop app on Linux (WebKitGTK), driven
// through tauri-driver. Needs a built app (npx tauri build) and, on a machine
// without a screen, a virtual display:
// dbus-run-session -- xvfb-run node tests/desktop/desktop.test.mjs
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { Builder, By, Capabilities } from 'selenium-webdriver';

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
const application = process.env.WUNDERLAB_BIN || path.join(root, 'src-tauri/target/release/wunderlab');
const dataHome = mkdtempSync(path.join(os.tmpdir(), 'wl-desktop-')); // keeps your real lab untouched
const shots = process.env.SHOTS_DIR || dataHome;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const driverProc = spawn(path.join(os.homedir(), '.cargo/bin/tauri-driver'), [], {
  // Test machines without a graphics card (a virtual display) crash WebKit's GPU drawing path.
  env: { ...process.env, XDG_DATA_HOME: dataHome, WEBKIT_DISABLE_DMABUF_RENDERER: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
await sleep(1500);

async function session() {
  const caps = new Capabilities();
  caps.set('tauri:options', { application });
  caps.setBrowserName('wry');
  const d = await new Builder().withCapabilities(caps).usingServer('http://127.0.0.1:4444/').build();
  await d.wait(
    async () =>
      (await d.executeScript(
        'return !document.getElementById("load-veil") && !!document.querySelector(".brand-sub")?.textContent && !!document.querySelector("#app-view")?.children.length',
      )) === true,
    15000,
  );
  await sleep(1000);
  return d;
}
const js = (d, code, ...args) => d.executeScript(code, ...args);
const click = (d, sel) => js(d, `document.querySelector(arguments[0]).click()`, sel).then(() => sleep(500));
const text = (d, sel) => js(d, `return (document.querySelector(arguments[0])||{}).textContent||''`, sel);
async function shot(d, name) {
  writeFileSync(path.join(shots, name + '.png'), await d.takeScreenshot(), 'base64');
}

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push('ok   ' + name);
  } catch (e) {
    results.push('FAIL ' + name + ': ' + (e && e.message));
  }
}

let d = await session();
let switchedTo = ''; // the unit a box is switched to before the restart
try {
  await check('starts empty, saving on this computer', async () => {
    assert.match(await text(d, '.brand-sub'), /My lab/);
    assert.match(await text(d, '#storage-mode-indicator'), /Saved on this computer/);
    assert.match(await text(d, '#app-view'), /Set up/);
    await shot(d, '1-empty');
  });
  await check('an empty lab is not asked about new versions', async () => {
    await sleep(3000);
    assert.equal(await text(d, '#modal-root'), '');
  });
  await check('demo data loads and photos display', async () => {
    await click(d, '[data-action=load-demo]');
    await click(d, '[data-action=confirm-ok]');
    await sleep(4000);
    assert.equal(await text(d, '#nav-active-batches'), '7');
    await click(d, '#sidebar-nav [data-view=gallery]');
    await sleep(1500);
    const imgs = await js(
      d,
      `return [...document.querySelectorAll('#app-view img')].map(i => [i.src.slice(0, 30), i.naturalWidth])`,
    );
    assert.ok(imgs.length >= 4, 'photos listed');
    assert.ok(
      imgs.every(([, w]) => w > 0),
      'photos load: ' + JSON.stringify(imgs),
    );
    await shot(d, '2-gallery');
    await click(d, '#sidebar-nav [data-view=dashboard]');
    await sleep(800);
    await shot(d, '3-dashboard');
  });
  await check('a lab list can be changed in Settings', async () => {
    await click(d, '#sidebar-nav [data-view=settings]');
    const input = await d.findElement(By.css('[data-action=list-label][data-list=stock_categories][data-idx="1"]'));
    await input.clear();
    await input.sendKeys('Spawn grain');
    await click(d, '[data-action=list-save][data-list=stock_categories]');
    await sleep(800);
    assert.match(await text(d, '#set-stock_categories'), /Changed/);
    await shot(d, '3b-settings');
  });
  await check('this device can choose where the app opens', async () => {
    await js(
      d,
      `const s = document.querySelector('[data-action=pref-start]'); s.value = 'inventory'; s.dispatchEvent(new Event('change', { bubbles: true }));`,
    );
    await sleep(500);
  });
  await check('a box switched to another unit converts its amount', async () => {
    await js(d, 'window.WunderLabDebug.openBatchDetailModal(window.WunderLabDebug.state.batches[0].id)');
    await sleep(600);
    const before = await js(d, "return document.getElementById('eb-dry').dataset.unit");
    const other = before === 'kg' ? 'lb' : 'kg';
    switchedTo = other;
    await js(
      d,
      `const s = document.querySelector('.unit-pick[data-for=eb-dry]'); s.value = arguments[0]; s.dispatchEvent(new Event('change', { bubbles: true }));`,
      other,
    );
    await sleep(300);
    assert.equal(await js(d, "return document.getElementById('eb-dry').dataset.unit"), other);
    await js(d, "document.querySelector('#modal-root [data-action=close-modal]').click()");
    await sleep(300);
  });
} finally {
  await d.quit();
}

// Before restarting: an old photo file nothing uses (a leftover from a deleted
// photo). Housekeeping after start-up removes it and keeps the four in use.
const photoDir = path.join(dataHome, 'app.wunderlab.desktop', 'photos');
const stray = path.join(photoDir, 'pstrayfile.jpg');
writeFileSync(stray, 'x');
const twoDaysAgo = Date.now() / 1000 - 2 * 86400;
utimesSync(stray, twoDaysAgo, twoDaysAgo);
for (const f of readdirSync(photoDir)) utimesSync(path.join(photoDir, f), twoDaysAgo, twoDaysAgo);

// A fresh start of the app must find everything again.
d = await session();
try {
  await check('data is still there after restarting', async () => {
    assert.equal(await text(d, '#nav-active-batches'), '7');
    assert.equal(await text(d, '#nav-photos-count'), '4');
  });
  await check('asks once whether it may check for new versions, and closing that means no', async () => {
    await d.wait(async () => /Check for new versions/.test(await text(d, '#modal-root .modal-title')), 6000);
    await shot(d, '3c-update-question');
    await click(d, '#modal-root [data-action=close-modal]');
    const before = await text(d, '#app-view .page-title');
    await click(d, '#sidebar-nav [data-view=settings]');
    assert.equal(await text(d, '#set-updates [aria-pressed=true]').then((s) => s.trim()), 'Off');
    // Really asks GitHub. A machine without internet gets a plain message instead.
    await click(d, '[data-action=updates-check]');
    await d.wait(async () => /newest version|is out|Could not ask GitHub/.test(await text(d, '#toast-root')), 25000);
    await js(d, "document.getElementById('set-updates').scrollIntoView({ block: 'center' })");
    await shot(d, '3d-update-setting');
    assert.match(before, /Inventory/);
    await click(d, '#sidebar-nav [data-view=inventory]');
  });
  await check('the app opens on the chosen screen after restarting', async () => {
    assert.match(await text(d, '#app-view .page-title'), /Inventory/);
  });
  await check('the box keeps its unit after restarting', async () => {
    await js(d, 'window.WunderLabDebug.openBatchDetailModal(window.WunderLabDebug.state.batches[0].id)');
    await sleep(600);
    assert.equal(await js(d, "return document.getElementById('eb-dry').dataset.unit"), switchedTo);
    await js(d, "document.querySelector('#modal-root [data-action=close-modal]').click()");
    await sleep(300);
  });
  await check('the changed list is still there after restarting', async () => {
    await click(d, '#sidebar-nav [data-view=inventory]');
    assert.match(await text(d, '#app-view'), /Spawn grain/);
  });
  await check('unused photo files are cleaned up, used ones kept', async () => {
    // Housekeeping runs once a day; the first session already used today's run.
    const res = await d.executeAsyncScript(
      'const done = arguments[arguments.length - 1]; window.WunderLabDebug.runHousekeeping().then(done, (e) => done(String(e)));',
    );
    assert.equal(res.photoFilesRemoved, 1, JSON.stringify(res));
    assert.equal(existsSync(stray), false);
    assert.equal(readdirSync(photoDir).length, 4);
    assert.equal(await text(d, '#nav-photos-count'), '4');
  });
  await check('a backup keeps full-size photos, and a restore brings a lost one back', async () => {
    const dir = path.join(dataHome, 'app.wunderlab.desktop', 'backups');
    await click(d, '.sidebar-footer [data-action=open-backups]');
    await click(d, '[data-action=backup-now]');
    await sleep(1500);
    const names = readdirSync(photoDir);
    assert.deepEqual(readdirSync(path.join(dir, 'wunderlab-photos')).sort(), names.sort());
    const lost = path.join(photoDir, names[0]);
    const was = readFileSync(lost);
    unlinkSync(lost);
    await click(d, '[data-action=backup-restore]');
    await click(d, '[data-action=confirm-ok]');
    await sleep(3000);
    assert.ok(readFileSync(lost).equals(was), 'the photo is back');
    assert.equal(await text(d, '#nav-photos-count'), '4');
    assert.ok(!/preview/.test(await text(d, '#toast-root')), await text(d, '#toast-root'));
  });
  await check('starting the app again does not open a second copy', async () => {
    assert.ok(process.env.DBUS_SESSION_BUS_ADDRESS, 'run this test inside dbus-run-session');
    const second = spawn(application, [], {
      env: { ...process.env, XDG_DATA_HOME: dataHome, WEBKIT_DISABLE_DMABUF_RENDERER: '1' },
      stdio: 'ignore',
    });
    const code = await Promise.race([new Promise((r) => second.on('exit', r)), sleep(10000).then(() => 'still open')]);
    if (code === 'still open') second.kill();
    assert.equal(code, 0);
    assert.equal(await text(d, '#nav-photos-count'), '4', 'the first window carries on');
  });
  await check('nor when the two cannot hear of each other', async () => {
    const env = { ...process.env, XDG_DATA_HOME: dataHome, WEBKIT_DISABLE_DMABUF_RENDERER: '1' };
    env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=/nowhere';
    const second = spawn(application, [], { env, stdio: 'ignore' });
    const code = await Promise.race([new Promise((r) => second.on('exit', r)), sleep(15000).then(() => 'still open')]);
    if (code === 'still open') second.kill();
    assert.equal(code, 0);
  });
  await check('a link to the source code leaves the app where it is', async () => {
    await click(d, '#sidebar-nav [data-action=open-about], .sidebar [data-action=open-about]');
    assert.match(await text(d, '#modal-root'), /Version \d/);
    const before = await d.getCurrentUrl();
    await click(d, '[data-action=open-project]');
    await sleep(1500);
    assert.equal(await d.getCurrentUrl(), before);
    assert.match(await text(d, '#modal-root'), /Get the source code/);
    assert.ok(!/not the project/.test(await text(d, '#toast-root')));
    await click(d, '[data-action=open-licenses]');
    await d.wait(async () => /^Licenses$/.test(await text(d, '#modal-root .modal-title')), 8000);
    const licenses = await js(d, "return document.querySelector('#modal-root textarea').value");
    for (const name of ['GNU AFFERO GENERAL PUBLIC LICENSE', 'Lucide', 'tauri ', 'rusqlite ', 'qrcodegen '])
      assert.ok(licenses.includes(name), name);
    await shot(d, '6b-licenses');
    await click(d, '#modal-root [data-action=close-modal]');
  });
  await check('batch log works', async () => {
    await click(d, '#sidebar-nav [data-action=log-open]');
    await click(d, '.log-row');
    await click(d, '[data-action=log-col][data-val="50"]');
    assert.match(await text(d, '.log-screen'), /50%/);
    await shot(d, '4-batch-log');
  });
  await check('the spreadsheet export window opens and its save command is there', async () => {
    // By the button people see on a computer, not the phone's menu.
    await click(d, '#sidebar-nav [data-action=open-export]');
    assert.match(await text(d, '#modal-root'), /Excel workbook/);
    await shot(d, '5-export');
    await js(d, "document.querySelector('#modal-root [data-action=close-modal]')?.click()");
    // An unknown kind is refused before any dialog opens.
    const res = await d.executeAsyncScript(
      "const done = arguments[arguments.length - 1]; window.__TAURI_INTERNALS__.invoke('save_sheet', { suggestedName: 'x.pdf', dataB64: 'AA==', kind: 'pdf' }).then(() => done('saved'), (e) => done(String(e)));",
    );
    assert.match(res, /unknown file type/);
  });
  await check(
    'a phone can pair and send a change over encrypted Wi-Fi, while another device tries to block it',
    async () => {
      await click(d, '#sidebar-nav [data-action=open-phone-sync]');
      await click(d, '[data-action=sync-start]');
      await sleep(800);
      const panel = await text(d, '#sync-panel');
      const code = (panel.match(/Pairing code\s*(\d{6})/) || [])[1];
      const port = (panel.match(/:(\d{4,5})/) || [])[1] || '47820';
      await shot(d, '5-phone-sync');
      assert.ok(code, 'pairing code shown: ' + panel.slice(0, 300));
      const key = await text(d, '#sync-key');
      assert.match(key, /^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
      assert.ok(await js(d, "return !!document.querySelector('#sync-panel svg.qr path')"), 'QR code shown');
      // As the phone app must: check the certificate against the key on the screen before sending anything.
      const typed = (raw) => {
        const bits = [...createHash('sha256').update(raw).digest()].map((b) => b.toString(2).padStart(8, '0')).join('');
        const c = [...Array(20)].map(
          (_, i) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[parseInt(bits.slice(i * 5, i * 5 + 5), 2)],
        );
        return c.join('').match(/.{4}/g).join('-');
      };
      const ask = (method, url, body, headers = {}) =>
        new Promise((ok, no) => {
          const socket = tls.connect({ host: '127.0.0.1', port: Number(port), rejectUnauthorized: false }, () => {
            if (typed(socket.getPeerCertificate().raw) !== key) return no(new Error('not this computer'));
            assert.equal(socket.getProtocol(), 'TLSv1.3');
            const req = https.request({ method, path: url, headers, createConnection: () => socket }, (res) => {
              let all = '';
              res.on('data', (c) => (all += c));
              res.on('end', () => (socket.end(), ok(JSON.parse(all))));
            });
            req.on('error', no);
            req.end(body && JSON.stringify(body));
          });
          socket.setTimeout(8000, () => no(new Error('no answer')));
          socket.on('error', no);
        });
      // Another device holding connections open must not stop this one.
      const held = [...Array(30)].map(() =>
        net.connect({ host: '127.0.0.1', port: Number(port), localAddress: '127.0.0.2' }),
      );
      held.forEach((s) => s.on('error', () => {}));
      await sleep(500);
      await assert.rejects(fetch(`http://127.0.0.1:${port}/v1/hello`), 'nothing without encryption');
      const pair = await ask('POST', '/v1/pair', { code, device_name: 'Test phone' });
      held.forEach((s) => s.destroy());
      assert.ok(pair.token, 'paired');
      const auth = { Authorization: 'Bearer ' + pair.token };
      const changes = await ask('GET', '/v1/changes?since=0', null, auth);
      assert.ok(
        changes.changes.some((c) => c.store === 'batches'),
        'phone receives batches',
      );
      const now = new Date().toISOString();
      const note = {
        id: 'not_phone1',
        title: 'From the phone',
        content: 'Logged in the lab',
        tags: [],
        created_at: now,
        updated_at: now,
      };
      const changed = { store: 'notes', id: note.id, record: note, updated_at: now };
      const push = await ask('POST', '/v1/push', { changes: [changed] }, auth);
      assert.equal(push.applied, 1);
      await sleep(1500);
      assert.equal(await text(d, '#nav-notes-count'), '3', 'desktop shows the phone note');
      // Edits made here while the phone keeps sending: none may slip back on the screen.
      await click(d, '#modal-root [data-action=close-modal]');
      await click(d, '#sidebar-nav [data-view=inventory]');
      const stock = () => text(d, '#app-view tbody tr .stock-amount').then(parseFloat);
      const start = await stock();
      await js(
        d,
        `window.presses = 0;
        const t = setInterval(() => {
          document.querySelector('#app-view tbody tr [data-delta="5"]').click();
          if (++window.presses === 60) clearInterval(t);
        }, 45);`,
      );
      for (let i = 0; (await js(d, 'return window.presses')) < 60; i++) {
        const at = new Date().toISOString();
        const record = { ...note, id: 'not_many' + i, updated_at: at };
        await ask('POST', '/v1/push', { changes: [{ store: 'notes', id: record.id, record, updated_at: at }] }, auth);
      }
      await sleep(2500);
      assert.equal((await stock()) - start, 300, 'every press counted');
      await click(d, '#sidebar-nav [data-action=open-phone-sync]');
      await click(d, '[data-action=sync-stop]');
    },
  );
} finally {
  await d.quit();
}

// The problem log, with the app started by itself so it can be stopped in ways a test driver can't.
const logDir = path.join(dataHome, 'app.wunderlab.desktop');
const problems = () => {
  const f = path.join(logDir, 'errors.jsonl');
  return existsSync(f)
    ? readFileSync(f, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : [];
};
const marker = path.join(logDir, 'running.json');
async function startAlone() {
  const p = spawn(application, [], {
    env: { ...process.env, XDG_DATA_HOME: dataHome, WEBKIT_DISABLE_DMABUF_RENDERER: '1' },
    stdio: 'ignore',
  });
  p.ended = new Promise((r) => p.on('exit', r));
  for (let i = 0; i < 50 && !existsSync(marker); i++) await sleep(200);
  await sleep(4000);
  return p;
}
/** The programs WebKit runs for this app: the page itself is one of them. */
const pagesOf = (pid) =>
  readdirSync('/proc')
    .filter((d) => /^\d+$/.test(d))
    .filter((d) => {
      try {
        const [, name, parent] = readFileSync(`/proc/${d}/stat`, 'utf8').match(/\((.*)\) \S (\d+)/);
        return name.startsWith('WebKitWebProces') && Number(parent) === pid;
      } catch {
        return false;
      }
    })
    .map(Number);

await check('being asked to stop, as at logout, is a normal close', async () => {
  rmSync(marker, { force: true });
  const before = problems().length;
  const a = await startAlone();
  assert.ok(existsSync(marker), 'running');
  a.kill('SIGTERM');
  await a.ended;
  assert.ok(!existsSync(marker), 'closed properly');
  const b = await startAlone();
  assert.equal(problems().length, before);
  b.kill('SIGKILL');
  await b.ended;
});
await check('a page that crashes is noted and loaded again', async () => {
  rmSync(marker, { force: true });
  const a = await startAlone();
  const before = problems().length;
  const [page] = pagesOf(a.pid);
  assert.ok(page, 'page program found');
  process.kill(page, 'SIGKILL');
  await sleep(4000);
  assert.equal(problems().length, before + 1);
  assert.equal(problems().at(-1).what, 'The app window stopped working');
  const [again] = pagesOf(a.pid);
  assert.ok(again && again !== page, 'a new page is running');
  a.kill('SIGKILL');
  await a.ended;
});
await check('after a crash the app says so, and the report shows it', async () => {
  d = await session();
  try {
    assert.match(await text(d, '.toast'), /closed unexpectedly/);
    await shot(d, '8-crash-notice');
    await click(d, '.toast [data-action=report-problem]');
    await sleep(500);
    const report = await text(d, '#rp-text');
    assert.match(report, /App: Desktop app/);
    assert.match(report, /The app closed unexpectedly/);
    await shot(d, '9-report');
    // An error in the page: its place in the code survives the clean-up.
    await js(d, "window.dispatchEvent(new ErrorEvent('error', { error: new Error('from the test'), message: 'x' }))");
    await sleep(500);
    assert.ok(problems().some((p) => p.message === 'Error: from the test' && p.steps.includes('report-problem')));
    const mode = statSync(logDir).mode & 0o777;
    assert.equal(mode, 0o700, 'only this account can read it');
    await click(d, '[data-action=report-clear]');
    assert.deepEqual(problems(), []);
  } finally {
    await d.quit();
  }
});

// Restores, closing and damage. Counts come from the file itself, not the screen.
const count = (store) =>
  Number(
    execFileSync('python3', [
      '-c',
      'import sqlite3,sys;print(sqlite3.connect(sys.argv[1]).execute("select count(*) from records where store=?",[sys.argv[2]]).fetchone()[0])',
      path.join(logDir, 'wunderlab.db'),
      store,
    ]),
  );
const appRuns = () => spawnSync('pgrep', ['-x', 'wunderlab']).status === 0;
async function untilClosed(seconds) {
  for (let i = 0; i < seconds * 5 && appRuns(); i++) await sleep(200);
  return !appRuns();
}
/** Opens Restore with a made-up backup of 40 batches and some photos, and presses Replace all. */
const replaceWith = (d, photos) =>
  d.executeAsyncScript(
    `const [n, done] = arguments;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      document.querySelector('[data-action=open-restore]').click();
      await wait(300);
      const updated_at = '2026-12-01T10:00:00.000Z';
      const pic = (i) => 'data:image/jpeg;base64,' + btoa(String(i).padEnd(300000, 'x'));
      const file = { app: 'WunderLab', stores: {
        batches: Array.from({ length: 40 }, (_, i) => ({ id: 'nb' + i, batch_code: 'N' + i, strain_id: '', stage: 'grain', status: 'active', generation: 1, created_at: '2026-12-01', updated_at })),
        photos: Array.from({ length: n }, (_, i) => ({ id: 'np' + n + '_' + i, data_url: pic(i), thumbnail_url: '', caption: 'c' + i, updated_at })),
      } };
      const give = new DataTransfer();
      give.items.add(new File([JSON.stringify(file)], 'b.json'));
      const input = document.querySelector('#restore-file-input');
      input.files = give.files;
      input.dispatchEvent(new Event('change'));
      while (document.querySelector('#btn-restore-replace').disabled) await wait(100);
      document.querySelector('#btn-restore-replace').click();
      done();
    })();`,
    photos,
  );

await check('a restore stopped part way leaves the lab as it was', async () => {
  d = await session();
  await d.manage().setTimeouts({ script: 60000 });
  const before = [count('batches'), count('photos'), count('strains')];
  assert.ok(before[0] > 0 && before[0] !== 40 && before[1] > 0);
  const had = readdirSync(photoDir).length;
  await replaceWith(d, 300);
  while (readdirSync(photoDir).length < had + 5) await sleep(20); // the first photos are in
  spawnSync('pkill', ['-KILL', '-x', 'wunderlab']);
  assert.ok(await untilClosed(5));
  assert.ok(readdirSync(photoDir).length < had + 300, 'cut short');
  assert.deepEqual([count('batches'), count('photos'), count('strains')], before);
  await d.quit().catch(() => {});
});
await check('closing the window waits for what is still being saved', async () => {
  d = await session();
  await d.manage().setTimeouts({ script: 60000 });
  const had = readdirSync(photoDir).length;
  await replaceWith(d, 200);
  while (readdirSync(photoDir).length < had + 5) await sleep(20); // the first photos are in
  assert.notEqual(count('photos'), 200, 'still under way');
  execFileSync('python3', [path.join(root, 'tests/desktop/close-window.py'), 'WunderLab']);
  await sleep(300);
  assert.ok(appRuns(), 'stays open to finish');
  assert.ok(await untilClosed(60), 'then closes by itself');
  assert.deepEqual([count('batches'), count('photos')], [40, 200]);
  assert.ok(!existsSync(marker), 'a normal close');
  await d.quit().catch(() => {});
});
await check('deleting the lab makes a backup first, which brings it back', async () => {
  d = await session();
  const had = count('batches');
  await click(d, '[data-action=clear-all]');
  await js(d, "document.querySelector('#del-word').value = 'DELETE'");
  await click(d, '[data-action=delete-all-confirm]');
  await sleep(2500);
  assert.equal(count('batches'), 0);
  assert.match(await text(d, '#toast-root'), /under Backups/);
  assert.ok(readdirSync(path.join(logDir, 'backups')).some((f) => f.includes('-before-clear')));
  await click(d, '.sidebar-footer [data-action=open-backups]');
  await click(d, '[data-action=backup-restore]');
  await click(d, '[data-action=confirm-ok]');
  await sleep(3000);
  assert.equal(count('batches'), had);
  await d.quit();
  await untilClosed(10);
});
await check('when no safety backup can be made, replacing asks first', async () => {
  d = await session();
  await d.manage().setTimeouts({ script: 60000 });
  const folder = path.join(logDir, 'backups');
  renameSync(folder, folder + '-away');
  writeFileSync(folder, 'in the way');
  await replaceWith(d, 1);
  await sleep(2000);
  assert.match(await text(d, '#confirm-root'), /No safety backup was made/);
  assert.equal(count('photos'), 200);
  await click(d, '[data-action=confirm-cancel]');
  assert.equal(count('photos'), 200);
  unlinkSync(folder);
  renameSync(folder + '-away', folder);
  await d.quit();
  await untilClosed(10);
});
await check('a damaged lab file is put aside, and a backup brings the lab back', async () => {
  for (const ext of ['', '-wal', '-shm']) rmSync(path.join(logDir, 'wunderlab.db' + ext), { force: true });
  writeFileSync(path.join(logDir, 'wunderlab.db'), 'not a lab '.repeat(2000));
  const photos = readdirSync(photoDir).length;
  const backups = readdirSync(path.join(logDir, 'backups')).length;
  d = await session();
  assert.match(await text(d, '#modal-root .modal-title'), /Your lab file was damaged/);
  await shot(d, '10-damaged');
  assert.ok(
    readdirSync(logDir).some((f) => /^wunderlab-damaged-\d+\.db$/.test(f)),
    'kept',
  );
  await sleep(5000);
  assert.equal(readdirSync(photoDir).length, photos, 'no photo cleaned away');
  await click(d, '#modal-root [data-action=open-backups]');
  await sleep(500);
  await click(d, '[data-action=backup-restore]');
  await click(d, '[data-action=confirm-ok]');
  await sleep(4000);
  assert.ok(count('batches') > 0, 'batches are back');
  assert.ok(readdirSync(path.join(logDir, 'backups')).length >= backups);
  await d.quit();
  await untilClosed(10);
  d = await session();
  assert.doesNotMatch(await text(d, '#modal-root'), /damaged/);
  await d.quit();
});
driverProc.kill();
console.log(results.join('\n'));
console.log('screenshots in', shots);
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);

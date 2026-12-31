// Desktop app: pair phones and sync over the local Wi-Fi network.
import { modalHead } from '../components/form-parts';
import { noteProblem } from '../../core/problems';
import { Persist } from '../../data/persist-bridge';
import type { SyncStatus } from '../../data/storage-port';
import { formatDate, errorText } from '../../core/format';
import { html, joinHtml, setHtml, type SafeHtml } from '../html';
import { openModal, showProblem, showToast } from '../feedback';

let poll: ReturnType<typeof setInterval> | null = null;

function syncAvailable(): boolean {
  return !!(Persist && Persist.sync);
}

/** A device that sent or asked for something in the last few seconds is in the middle of a sync. */
const syncingNow = (d: SyncStatus['devices'][number]) =>
  !!d.last_seen && Math.abs(Date.now() - Date.parse(d.last_seen)) < 6000;

/** A QR code, dark on white with the empty border cameras need. */
function qrHtml(rows: string[]): SafeHtml {
  const size = rows.length + 8;
  const path = rows
    .flatMap((row, y) => [...row].map((c, x) => (c === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : '')))
    .join('');
  return html`<svg
    class="qr"
    role="img"
    aria-label="QR code for pairing. Without a camera, use the address, code and key below."
    viewBox="0 0 ${size} ${size}"
    shape-rendering="crispEdges"
  >
    <rect width="${size}" height="${size}" fill="#fff" />
    <path d="${path}" fill="#000" />
  </svg>`;
}

function bodyHtml(st: SyncStatus): SafeHtml {
  const left = Math.max(0, Math.round((st.code_expires_ms - Date.now()) / 60000));
  const devices = st.devices.length
    ? st.devices.map(
        (d) =>
          html`<div class="row-between sync-device">
            <div>
              <strong>${d.name}</strong>
              <div class="u-label u-muted">
                Paired
                ${formatDate(d.paired_at)}${d.last_seen ? !syncingNow(d) && ' · last synced ' + formatDate(d.last_seen) : ' · not synced yet'}
              </div>
              ${syncingNow(d) && html`<div class="sync-now" role="status"><span class="spinner" aria-hidden="true"></span> Syncing now</div>`}
            </div>
            <button class="btn btn-secondary btn-xs" data-action="sync-remove" data-id="${d.id}">Remove</button>
          </div>`,
      )
    : html`<div class="u-muted u-label">No devices paired yet.</div>`;
  const code = st.code
    ? html`<div class="mono pair-code">${st.code}</div>
        <div class="u-label u-muted">Works once, for ${left} more minute${left === 1 ? '' : 's'}.</div>`
    : st.code_cancelled
      ? html`<div class="u-label u-amber-deep">
          Code cancelled after too many wrong tries. Make a new one when you are ready to pair.
        </div>`
      : html`<div class="u-label">No active code.</div>`;
  const pair = html`<div class="card card-pad">
    <strong>Pair a phone</strong>
    <p class="u-label u-my-6">
      ${st.qr.length ? 'In the phone app, scan this QR code. Without a camera, type the address, code and key.' : "In the phone app, enter this computer's address, the code and the key."}
    </p>
    ${st.qr.length > 0 && qrHtml(st.qr)}
    <div class="u-label u-muted">Address</div>
    <div class="mono u-heading">
      ${
        st.addresses.length
          ? joinHtml(
              st.addresses.map((a) => html`${a}`),
              html`<br />`,
            )
          : 'Not connected to a network'
      }
    </div>
    <div class="u-label u-muted u-mt-8">Pairing code</div>
    ${code}
    <div class="u-label u-muted u-mt-8">This computer's key</div>
    <div class="mono u-heading u-break" id="sync-key">${st.key}</div>
    <div class="u-label u-muted">Proves to the phone that it reached this computer and not another one.</div>
    <button class="btn btn-secondary btn-xs u-mt-8" data-action="sync-new-code">New code</button>
  </div>`;
  return html`<div class="card card-pad">
      <div class="row-between">
        <div>
          <strong>Wi-Fi sync is ${st.running ? 'on' : 'off'}</strong>
          <div class="u-label u-muted">
            ${st.running ? 'Paired devices on this network can sync while this app is open.' : 'Turn on when you want to sync.'}
          </div>
        </div>
        <button
          class="btn ${st.running ? 'btn-secondary' : 'btn-primary'} btn-sm"
          data-action="${st.running ? 'sync-stop' : 'sync-start'}"
        >
          ${st.running ? 'Turn off' : 'Turn on'}
        </button>
      </div>
    </div>
    ${st.running && pair}
    <div class="card card-pad"><strong>Paired devices</strong>${devices}</div>
    <div class="card card-pad u-label">
      <strong>Good to know</strong>
      <p class="u-lead-6">The phone app is not available yet; this is the computer's side, ready for it.</p>
      <p class="u-lead-6">
        Everything sent between a phone and this computer is encrypted. Still, turn sync off when done, and don't let
        others photograph the QR code while its code is active.
      </p>
      <p class="u-lead-6">Without Wi-Fi: Export JSON on one device, then Restore → Merge (keep newest) on the other.</p>
    </div>`;
}

async function draw(st?: SyncStatus) {
  const box = document.getElementById('sync-panel');
  if (!box || !Persist?.sync) return stopPolling();
  try {
    setHtml(box, bodyHtml(st || (await Persist.sync.status())));
  } catch (e) {
    noteProblem('sync', 'Reading the sync status failed', e);
    box.textContent = 'Could not read sync status: ' + errorText(e);
  }
}

function stopPolling() {
  if (poll) clearInterval(poll);
  poll = null;
}

export async function openPhoneSyncModal() {
  if (!syncAvailable()) return;
  openModal(
    html`${modalHead('Phone sync')}
      <div class="modal-body" id="sync-panel">
        <span class="sync-now"><span class="spinner" aria-hidden="true"></span> Loading</span>
      </div>`,
  );
  await draw();
  stopPolling();
  poll = setInterval(draw, 3000);
}

export async function handleSyncAction(action: string, el: HTMLElement): Promise<boolean> {
  const sync = Persist?.sync;
  if (!sync || action.indexOf('sync-') !== 0) return false;
  try {
    if (action === 'sync-start') await draw(await sync.start());
    else if (action === 'sync-stop') await draw(await sync.stop());
    else if (action === 'sync-new-code') await draw(await sync.newCode());
    else if (action === 'sync-remove') {
      await draw(await sync.removeDevice(el.getAttribute('data-id') || ''));
      showToast('Device removed. It must pair again to sync.', 'info');
    } else return false;
  } catch (e) {
    showProblem('sync', 'Phone sync failed', e, 'Sync: ' + errorText(e));
  }
  return true;
}

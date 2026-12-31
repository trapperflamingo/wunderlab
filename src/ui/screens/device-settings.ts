// Settings → This device: preferences that apply only here and take effect
// at once (start screen, text size, units, Today buttons, Analytics cards).
import {
  MAX_TODAY_BUTTONS,
  START_VIEWS,
  TEXT_SIZES,
  TODAY_BUTTONS,
  boxUnitCount,
  prefs,
  type StartView,
  type TextSize,
  type DevicePrefs,
} from '../../data/prefs';
import { Persist } from '../../data/persist-bridge';
import { CARD_LABELS } from '../dashboard-cards';
import { projectLink } from '../components/project-link';
import { versionWaiting } from '../updates';
import { flag, html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { TODAY_BUTTON_INFO } from '../today-buttons';

const START_LABELS: Record<StartView, string> = {
  auto: 'Automatic',
  today: 'Today',
  dashboard: 'Analytics',
  log: 'Batch log',
  tasks: 'Tasks & reminders',
  genealogy: 'Genealogy & batches',
  cultures: 'Culture library',
  inventory: 'Stock',
  gallery: 'Photo gallery',
  notes: 'Lab notebook',
};

const TEXT_LABELS: Record<TextSize, string> = {
  100: 'Standard',
  125: 'Large (125%)',
  150: 'Larger (150%)',
  200: 'Largest (200%)',
};

const iconBtn = (action: string, id: string, icon: string, label: string, disabled = false) =>
  html`<button
    type="button"
    class="icon-btn"
    data-action="${action}"
    data-id="${id}"
    aria-label="${label}"
    title="${label}"
    ${flag(disabled, 'disabled')}
  >
    ${svg(icon, 'sm')}
  </button>`;

function segment(kind: string, value: string, options: [string, string][]): SafeHtml {
  return html`<div class="seg" role="group">
    ${options.map(
      ([v, label]) =>
        html`<button
          type="button"
          class="seg-btn${v === value ? ' on' : ''}"
          data-action="pref-unit"
          data-kind="${kind}"
          data-val="${v}"
          aria-pressed="${v === value ? 'true' : 'false'}"
        >
          ${label}
        </button>`,
    )}
  </div>`;
}

const settingRow = (text: string, actions: SafeHtml, hidden = false) =>
  html`<li class="set-item${hidden ? ' is-hidden' : ''}">
    <span class="set-label-text">${text}</span><span class="set-actions">${actions}</span>
  </li>`;

const startBlock = (p: DevicePrefs): SafeHtml =>
  html`<div class="set-block">
    <label class="field-label" for="pref-start">Open on</label>
    <select id="pref-start" class="select select-sm" data-action="pref-start">
      ${START_VIEWS.map(
        (v) => html`<option value="${v}" ${flag(p.startView === v, 'selected')}>${START_LABELS[v]}</option>`,
      )}
    </select>
    ${p.startView === 'auto' && html`<p class="set-explain">Today on a phone, Analytics on a larger screen.</p>`}
  </div>`;
const textSizeBlock = (p: DevicePrefs): SafeHtml =>
  html`<div class="set-block">
    <label class="field-label" for="pref-text">Text size</label>
    <select id="pref-text" class="select select-sm" data-action="pref-text">
      ${TEXT_SIZES.map((v) => html`<option value="${v}" ${flag(p.textSize === v, 'selected')}>${TEXT_LABELS[v]}</option>`)}
    </select>
  </div>`;
const unitsBlock = (p: DevicePrefs): SafeHtml =>
  html`<div class="set-block">
    <div class="field-label">Units</div>
    <div class="set-units">
      <span>Weight</span>${segment('weight', p.units.weight, [
        ['metric', 'g · kg'],
        ['imperial', 'oz · lb'],
      ])} <span>Volume</span>${segment('volume', p.units.volume, [
        ['metric', 'mL · L'],
        ['imperial', 'fl oz · gal'],
      ])} <span>Temperature</span>${segment('temperature', p.units.temperature, [
        ['C', '°C'],
        ['F', '°F'],
      ])}
    </div>
    <p class="set-explain">
      Stored amounts never change; only how they are shown and entered. Any box can also be switched to another unit
      with the button at its end; it remembers that until you change the units here.
    </p>
    ${
      boxUnitCount() > 0 &&
      html`<button type="button" class="btn btn-ghost btn-sm" data-action="pref-box-units-reset">
        Put ${boxUnitCount()} switched ${boxUnitCount() === 1 ? 'box' : 'boxes'} back to these units
      </button>`
    }
  </div>`;
function todayButtonsBlock(p: DevicePrefs): SafeHtml {
  const chosen = p.todayButtons;
  const spare = TODAY_BUTTONS.filter((b) => !chosen.includes(b));
  return html`<div class="set-block">
    <div class="field-label">Today buttons</div>
    <ul class="set-list">
      ${chosen.map((b, i) =>
        settingRow(
          TODAY_BUTTON_INFO[b].label,
          html`${iconBtn('pref-btn-up', b, 'arrow-up', 'Move up', i === 0)}
          ${iconBtn('pref-btn-down', b, 'arrow-down', 'Move down', i === chosen.length - 1)}
          ${iconBtn('pref-btn-remove', b, 'x', 'Remove', chosen.length <= 1)}`,
        ),
      )}
    </ul>
    ${
      spare.length > 0 &&
      chosen.length < MAX_TODAY_BUTTONS &&
      html`<select class="select select-sm set-add-select" data-action="pref-btn-add" aria-label="Add a button">
        <option value="">Add a button</option>
        ${spare.map((b) => html`<option value="${b}">${TODAY_BUTTON_INFO[b].label}</option>`)}
      </select>`
    }
    ${
      chosen.length >= MAX_TODAY_BUTTONS &&
      html`<p class="set-explain">Up to ${MAX_TODAY_BUTTONS} buttons. Remove one to add another.</p>`
    }
  </div>`;
}
const cardsBlock = (p: DevicePrefs): SafeHtml =>
  html`<div class="set-block">
    <div class="field-label">Analytics cards</div>
    <ul class="set-list">
      ${p.cards.map((c, i) =>
        settingRow(
          CARD_LABELS[c.id],
          html`${iconBtn('pref-card-up', c.id, 'arrow-up', 'Move up', i === 0)}
          ${iconBtn('pref-card-down', c.id, 'arrow-down', 'Move down', i === p.cards.length - 1)}
          ${iconBtn(
            'pref-card-toggle',
            c.id,
            c.hidden ? 'eye-off' : 'eye',
            c.hidden ? 'Show this card' : 'Hide this card',
            !c.hidden && p.cards.filter((x) => !x.hidden).length <= 1,
          )}`,
          !!c.hidden,
        ),
      )}
    </ul>
  </div>`;

function updatesBlock(p: DevicePrefs): SafeHtml | null {
  if (!Persist?.newestVersion) return null;
  const on = p.updates === 'on';
  const newer = versionWaiting();
  const choice = (val: string, label: string, chosen: boolean) =>
    html`<button
      type="button"
      class="seg-btn${chosen ? ' on' : ''}"
      data-action="updates-set"
      data-val="${val}"
      aria-pressed="${chosen ? 'true' : 'false'}"
    >
      ${label}
    </button>`;
  return html`<div class="set-block" id="set-updates">
    <div class="field-label">Check for new versions</div>
    <div class="row u-gap-8 u-wrap">
      <div class="seg" role="group" aria-label="Check for new versions">
        ${choice('on', 'Once a day', on)} ${choice('off', 'Off', !on)}
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="updates-check">Check now</button>
    </div>
    <p class="set-explain">
      ${newer ? 'Version ' + newer + ' is out. You have ' + __APP_VERSION__ + '.' : 'You have version ' + __APP_VERSION__ + '.'}
      ${newer && projectLink('/releases/latest', "See what's new", 'btn-secondary')}
    </p>
    <p class="set-explain">
      The app asks GitHub for the newest version number and sends nothing from your lab. GitHub sees this computer's
      internet address.
    </p>
  </div>`;
}

export function deviceSettingsHtml(): SafeHtml {
  const p = prefs();
  return html`<section class="card card-pad set-card" id="set-device">
    <div class="row-between">
      <div>
        <h3 class="card-title">This device</h3>
        <p class="set-explain">Only for this phone or computer. Changes apply straight away and don't sync.</p>
      </div>
    </div>

    ${startBlock(p)} ${textSizeBlock(p)} ${unitsBlock(p)} ${todayButtonsBlock(p)} ${cardsBlock(p)} ${updatesBlock(p)}

    <div class="set-foot">
      <button type="button" class="btn btn-ghost btn-sm" data-action="pref-reset">Reset this device</button>
    </div>
  </section>`;
}

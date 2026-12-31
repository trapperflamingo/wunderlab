import { isImperial, tempUnit, unitSummary } from '../../lab/units';
import { WORK_STORES } from '../../core/types';
import { html, type SafeHtml } from '../html';
import { currentLab } from '../../data/lab-access';
import { LAB_NAMES } from '../labs';
import { state } from '../../data/state';

/* ---------- A new, empty lab ---------- */
export function welcomeHtml(): SafeHtml {
  const empty = WORK_STORES.every((s) => !state[s]?.length);
  const step = (done: number | boolean, title: string, text: string, button: SafeHtml) =>
    html`<div class="card card-pad">
      <div class="row-between u-nowrap u-gap-10">
        <div class="u-min-0">
          <strong>${done ? '✓ ' : ''}${title}</strong>
          <div class="u-label u-muted">${text}</div>
        </div>
        ${button}
      </div>
    </div>`;
  const lab = currentLab();
  return html`<div class="log-screen">
    <div>
      <h2 class="page-title">Set up ${lab ? LAB_NAMES[lab].replace('My ', 'your ') : 'your lab'}</h2>
      <p class="page-sub">No batches yet.</p>
      <p class="set-explain">
        Amounts are in ${unitSummary().toLowerCase()} units (${isImperial() ? 'oz · lb' : 'g · kg'}, °${tempUnit()}) for
        this device. Change that in Settings → This device, or switch any box with the button at its end.
      </p>
    </div>
    ${step(state.strains.length, '1. First strain', 'What you are growing.', html`<button class="btn ${state.strains.length ? 'btn-secondary' : 'btn-primary'} btn-sm" data-action="open-strain-modal">Add</button>`)}
    ${step(state.recipes.length, '2. First recipe (optional)', 'A grain, substrate or agar mix.', html`<button class="btn btn-secondary btn-sm" data-action="open-recipe-modal">Add</button>`)}
    ${step(false, '3. First batch', state.strains.length ? 'Start logging.' : 'Add a strain first.', html`<button class="btn ${state.strains.length ? 'btn-primary' : 'btn-secondary'} btn-sm" data-action="open-batch-create">Add</button>`)}
    ${empty && html`<button class="btn btn-secondary" data-action="load-demo">Or explore with demo data</button>`}
    <button class="btn btn-secondary" data-action="open-restore">Restore a backup</button>
  </div>`;
}

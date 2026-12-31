// Settings cards for the lab's reminder rules and batch code patterns.
import { badField, rowError } from '../form-help';
import { isFruiting, shownStageKeys, stageLabel } from '../../lab/stages';
import { view } from '../view';

import type { ReminderRule } from '../../core/types';
import { checkPattern, exampleCode, isCodesCustomized, MAX_PATTERN } from '../../lab/code-format';
import { MAX_DAYS, MAX_TITLE, isRemindersCustomized, ruleText } from '../../lab/reminder-rules';
import {
  isSettingDirty,
  savedValue,
  settingChangedElsewhere,
  settingDrafts,
  settingProblems,
  type SettingId,
  type SettingValues,
} from '../../lab/setting-drafts';
import { flag, html, type SafeHtml } from '../html';
import { svg } from '../icons';

const on = (b: boolean) => flag(b, 'checked');
const sel = (b: boolean) => flag(b, 'selected');
const dis = (b: boolean) => flag(b, 'disabled');

/** A setting as being edited, or as saved when there is no draft. */
export function value<K extends SettingId>(id: K): SettingValues[K] {
  const d = settingDrafts()[id];
  return (d ? d.value : savedValue(id)) as SettingValues[K];
}

export function badges(id: SettingId, custom: boolean, words: [string, string] = ['Changed', 'Built-in']): SafeHtml {
  return html`<span class="set-badges">
    ${isSettingDirty(id) && html`<span class="pill pill-amber">Unsaved</span>`}
    <span class="pill ${custom ? 'pill-teal' : 'pill-slate'}">${custom ? words[0] : words[1]}</span>
  </span>`;
}

export function footer(id: SettingId, custom: boolean, canReset = true): SafeHtml {
  const dirty = isSettingDirty(id);
  const problems = settingProblems(id);
  return html`${
      settingChangedElsewhere(id) &&
      html`<div class="set-conflict" role="status">
        This was changed on another device after you started editing. Saving replaces that change with yours; Discard
        shows theirs.
      </div>`
    }
    ${
      problems.length > 0 &&
      id !== 'batch_codes' && // shown under the two boxes, right above
      html`<ul class="set-problems">
        ${problems.map((p) => html`<li>${p}</li>`)}
      </ul>`
    }
    <div class="set-foot">
      ${
        canReset
          ? html`<button
              type="button"
              class="btn btn-ghost btn-sm"
              data-action="setting-reset"
              data-setting="${id}"
              ${dis(!custom && !dirty)}
            >
              Reset to built-in
            </button>`
          : html`<span></span>`
      }
      <span class="set-foot-right">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-action="setting-discard"
          data-setting="${id}"
          ${dis(!dirty)}
        >
          Discard
        </button>
        <button
          type="button"
          class="btn btn-emerald-soft btn-sm"
          data-action="setting-save"
          data-setting="${id}"
          ${dis(!dirty || problems.length > 0)}
        >
          Save
        </button>
      </span>
    </div>`;
}

/** Reminders whose timing fields are showing, by rule id (screen state only). */
export function openRules(): Record<string, boolean> {
  return view.remOpen;
}

type WhenKind = 'days' | 'colonize' | 'fruit';
const whenKind = (r: ReminderRule): WhenKind => ('days' in r.at ? 'days' : r.at.of);

const ruleAttrs = (idx: number) => ({
  a: (action: string) => html`data-action="${action}" data-idx="${idx}"`,
  key: (part: string) => 'rem:' + part + ':' + idx,
});

/** When a reminder is due and how often it repeats. */
function ruleWhen(r: ReminderRule, idx: number): SafeHtml {
  const { a, key } = ruleAttrs(idx);
  const kind = whenKind(r);
  const amount = 'days' in r.at ? r.at.days : r.at.share;
  return html`<div class="rem-when">
    <select class="select select-sm" ${a('rem-when')} data-key="${key('when')}" aria-label="When">
      <option value="days" ${sel(kind === 'days')}>Day after start</option>
      <option value="colonize" ${sel(kind === 'colonize')}>% of colonization estimate</option>
      <option value="fruit" ${sel(kind === 'fruit')}>% of fruiting estimate</option>
    </select>
    <input
      type="number"
      inputmode="numeric"
      min="0"
      max="${kind === 'days' ? MAX_DAYS : 300}"
      class="input input-sm rem-num"
      ${a('rem-at')}
      data-key="${key('at')}"
      value="${amount}"
      aria-label="${kind === 'days' ? 'Day' : 'Percent'}"
    />
    ${
      kind !== 'days' &&
      html`<span class="rem-small">not before day</span>
        <input
          type="number"
          inputmode="numeric"
          min="0"
          max="${MAX_DAYS}"
          class="input input-sm rem-num"
          ${a('rem-min')}
          data-key="${key('min')}"
          value="${'share' in r.at ? r.at.min || 0 : 0}"
          aria-label="Not before day"
        />`
    }
    <span class="rem-small">repeat every</span>
    <input
      type="number"
      inputmode="numeric"
      min="0"
      max="${MAX_DAYS}"
      class="input input-sm rem-num"
      ${a('rem-every')}
      data-key="${key('every')}"
      value="${r.every || 0}"
      aria-label="Repeat every (days, 0 for once)"
    />
    <span class="rem-small">days</span>
    ${
      !!r.every &&
      !isFruiting(r.stage) &&
      html`<label class="rem-small rem-until"
        ><input type="checkbox" ${a('rem-until')} data-key="${key('until')}" ${on(!!r.until)} /> stop at the
        colonization estimate</label
      >`
    }
  </div>`;
}

function ruleRow(r: ReminderRule, idx: number, edit: boolean): SafeHtml {
  const { a, key } = ruleAttrs(idx);
  if (!edit)
    return html`<li data-key="${r.id}" class="rem-rule${r.off ? ' is-hidden' : ''}">
      <span class="set-label-text">${r.title.split('{code}').join('…')}</span>
      <span class="set-used">${ruleText(r)}</span>
    </li>`;
  const open = !!openRules()[r.id];
  return html`<li data-key="${r.id}" class="rem-rule${r.off ? ' is-hidden' : ''}">
    <div class="rem-top">
      <label class="rem-on" title="${r.off ? 'Off' : 'On'}">
        <input
          type="checkbox"
          ${a('rem-toggle')}
          data-key="${key('on')}"
          ${on(!r.off)}
          aria-label="Make this reminder"
        />
      </label>
      <input
        class="input input-sm rem-title"
        ${a('rem-title')}
        data-key="${key('title')}"
        value="${r.title}"
        maxlength="${MAX_TITLE}"
        aria-label="Reminder title"
        ${badField('rem-err-' + idx, r.title.trim() ? '' : 'x')}
      />
      <button
        type="button"
        class="icon-btn${open ? ' on' : ''}"
        ${a('rem-open')}
        aria-expanded="${open ? 'true' : 'false'}"
        aria-label="Change when"
        title="Change when"
      >
        ${svg('clock', 'sm')}
      </button>
      ${
        r.kind === 'custom'
          ? html`<button type="button" class="icon-btn" ${a('rem-remove')} aria-label="Remove" title="Remove">
              ${svg('trash', 'sm')}
            </button>`
          : ''
      }
    </div>
    ${open && ruleWhen(r, idx)} ${rowError('rem-err-' + idx, r.title.trim() ? '' : 'Enter a title.')}
    <div class="rem-explain">${ruleText(r)}</div>
  </li>`;
}

export function remindersCardHtml(edit: boolean): SafeHtml {
  const v = value('reminders');
  const custom = isRemindersCustomized();
  return html`<section class="card card-pad set-card" id="set-reminders">
    <div class="row-between">
      <div>
        <h3 class="card-title">Reminders</h3>
        <p class="set-explain">
          What each stage reminds you to do when a batch enters it. {code} is the batch code. Changes apply to batches
          that enter a stage after you save; reminders already made stay as they are.
        </p>
      </div>
      ${badges('reminders', custom)}
    </div>
    ${shownStageKeys().map((st) => {
      const rows = v.rules.map((r, i) => ({ r, i })).filter((x) => x.r.stage === st);
      return html`<div class="rem-stage">
        <div class="field-label">${stageLabel(st)}</div>
        <ul class="set-list">
          ${rows.length ? rows.map((x) => ruleRow(x.r, x.i, edit)) : html`<li class="set-used">No reminders.</li>`}
        </ul>
        ${
          edit &&
          html`<button type="button" class="btn btn-ghost btn-sm rem-add" data-action="rem-add" data-stage="${st}">
            ${svg('plus', 'sm')} Add a reminder
          </button>`
        }
      </div>`;
    })}
    <div class="rem-stage">
      <div class="field-label">After milestones</div>
      <div class="rem-follow">
        <span>Check for harvest</span>
        ${
          edit
            ? html`<input
                type="number"
                inputmode="numeric"
                min="0"
                max="${MAX_DAYS}"
                class="input input-sm rem-num"
                data-action="rem-harvest-days"
                data-key="rem:harvest"
                value="${v.harvest_check_days}"
                aria-label="Days after pinning"
              />`
            : html`<strong>${v.harvest_check_days}</strong>`
        }
        <span>days after pinning</span>
        <span>Look for the next flush</span>
        ${
          edit
            ? html`<input
                type="number"
                inputmode="numeric"
                min="0"
                max="${MAX_DAYS}"
                class="input input-sm rem-num"
                data-action="rem-flush-days"
                data-key="rem:flush"
                value="${v.next_flush_days}"
                aria-label="Days after a harvest"
              />`
            : html`<strong>${v.next_flush_days}</strong>`
        }
        <span>days after a harvest</span>
      </div>
      <p class="set-explain">
        Disposing of a contaminated batch, and the next step after colonization, are always reminded.
      </p>
    </div>
    ${edit && footer('reminders', custom)}
  </section>`;
}

export function codesCardHtml(edit: boolean): SafeHtml {
  const v = value('batch_codes');
  const custom = isCodesCustomized();
  const field = (which: 'root' | 'child', label: string) => {
    const p = v[which];
    const problem = edit ? checkPattern(p, which === 'child').join(' ') : '';
    let example = '';
    try {
      example = exampleCode(p, which === 'child');
    } catch {
      example = '';
    }
    return html`<div class="set-block">
      <label class="field-label" for="${'code-' + which}">${label}</label>
      ${
        edit
          ? html`<input
              id="${'code-' + which}"
              class="input input-sm mono"
              data-action="code-pattern"
              data-which="${which}"
              data-key="${'code:' + which}"
              value="${p}"
              maxlength="${MAX_PATTERN}"
              autocapitalize="off"
              spellcheck="false"
              ${badField('code-err-' + which, problem)}
            />`
          : html`<div class="mono">${p}</div>`
      }
      ${
        problem
          ? rowError('code-err-' + which, problem)
          : html`<div class="code-example">Example: <span class="mono">${example}</span></div>`
      }
    </div>`;
  };
  return html`<section class="card card-pad set-card" id="set-codes">
    <div class="row-between">
      <div>
        <h3 class="card-title">Batch codes</h3>
        <p class="set-explain">How new batches are named. Existing batches keep their codes.</p>
      </div>
      ${badges('batch_codes', custom)}
    </div>
    ${field('root', 'Starting batches')} ${field('child', 'Batches made from a parent')}
    <p class="set-explain code-parts">
      Parts: <span class="mono">{strain}</span> strain code · <span class="mono">{parent}</span> parent's code ·
      <span class="mono">{stage}</span> stage (AG, LC, GR, SB, FR) · <span class="mono">{gen}</span> generation ·
      <span class="mono">{yy} {mm} {dd}</span> start date · <span class="mono">{n} {nn} {nnn}</span> running number (1,
      01, 001). Use one running number; outside the braces, letters, numbers, - _ and . only.
    </p>
    ${edit && footer('batch_codes', custom)}
  </section>`;
}

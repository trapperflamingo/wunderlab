import { badField, rowError } from '../form-help';
import { fieldsCardHtml } from './field-settings';
import { stagesCardHtml } from './stage-settings';
import { unsavedSettingTitles } from '../../lab/setting-drafts';
import { codesCardHtml, remindersCardHtml } from './rule-settings';
import { deviceSettingsHtml } from './device-settings';
// Settings: the lab's own lists. Each list is edited as a draft and saved as
// a whole, so a half-finished edit never reaches other devices.
import type { ListItem, ListName } from '../../core/types';
import { canEditSettings, currentLab } from '../../data/lab-access';
import {
  LIST_INFO,
  LIST_NAMES,
  MAX_ITEMS,
  MAX_LABEL,
  PILL_COLORS,
  PILL_COLOR_NAMES,
  allItems,
  checkList,
  nameProblem,
  isCustomized,
  usageCounts,
} from '../../lab/lists';
import { changedElsewhere, drafts, isDirty } from '../../lab/list-drafts';
import { flag, html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { svg } from '../icons';

function itemRow(
  name: ListName,
  item: ListItem,
  idx: number,
  count: number,
  used: number,
  edit: boolean,
  problem: string,
): SafeHtml {
  const attrs = (action: string) => html`data-action="${action}" data-list="${name}" data-idx="${idx}"`;
  const iconBtn = (action: string, icon: string, label: string, disabled = false) =>
    html`<button
      type="button"
      class="icon-btn"
      ${attrs(action)}
      aria-label="${label}"
      title="${label}"
      ${flag(disabled, 'disabled')}
    >
      ${svg(icon, 'sm')}
    </button>`;
  const errId = 'list-err-' + name + '-' + idx;
  return html`<li
    data-key="${item.key}"
    class="set-item${item.hidden ? ' is-hidden' : ''}${name === 'photo_categories' ? ' has-color' : ''}"
  >
    ${
      edit
        ? html`<input
            class="input input-sm set-label"
            ${attrs('list-label')}
            data-key="${name + ':' + idx}"
            value="${item.label}"
            maxlength="${MAX_LABEL}"
            aria-label="Name"
            ${badField(errId, problem)}
          />`
        : html`<span class="set-label-text">${item.label}</span>`
    }
    ${
      name === 'photo_categories' &&
      (edit
        ? html`<select class="select select-sm set-color" ${attrs('list-color')} aria-label="Colour">
            ${PILL_COLORS.map(
              (c) =>
                html`<option value="${c}" ${flag((item.color || 'slate') === c, 'selected')}>
                  ${PILL_COLOR_NAMES[c]}
                </option>`,
            )}
          </select>`
        : html`<span class="pill pill-${item.color || 'slate'}"
            >${PILL_COLOR_NAMES[(item.color || 'slate') as keyof typeof PILL_COLOR_NAMES] || item.color}</span
          >`)
    }
    <span
      class="set-used"
      title="${(used ? 'Used by ' + used + ' record' + (used === 1 ? '' : 's') : 'Not used yet') + (item.hidden ? ', hidden from pickers' : '')}"
      >${used ? used + (used === 1 ? ' use' : ' uses') : 'unused'}</span
    >
    ${
      edit &&
      html`<span class="set-actions">
        ${iconBtn('list-move-up', 'arrow-up', 'Move up', idx === 0)}
        ${iconBtn('list-move-down', 'arrow-down', 'Move down', idx === count - 1)}
        ${iconBtn('list-hide', item.hidden ? 'eye-off' : 'eye', item.hidden ? 'Show in pickers' : 'Hide from pickers')}
        ${
          used
            ? iconBtn('list-remove', 'trash', 'In use: hide it instead', true)
            : iconBtn('list-remove', 'trash', 'Remove')
        }
      </span>`
    }
    ${rowError(errId, problem)}
  </li>`;
}

function listCard(name: ListName, edit: boolean): SafeHtml {
  const info = LIST_INFO[name];
  const d = drafts()[name];
  const items = d ? d.items : allItems(name);
  const used = usageCounts(name);
  const dirty = isDirty(name);
  const problems = d ? checkList(d.items) : [];
  const custom = isCustomized(name);
  return html`<section class="card card-pad set-card" id="${'set-' + name}">
    <div class="row-between">
      <div>
        <h3 class="card-title">${info.title}</h3>
        <p class="set-explain">${info.explain}</p>
      </div>
      <span class="set-badges">
        ${dirty && html`<span class="pill pill-amber">Unsaved</span>`}
        <span class="pill ${custom ? 'pill-teal' : 'pill-slate'}">${custom ? 'Changed' : 'Built-in'}</span>
      </span>
    </div>
    <ul class="set-list">
      ${items.map((it, i) => itemRow(name, it, i, items.length, used.get(it.key) || 0, edit, d ? nameProblem(items, i) : ''))}
    </ul>
    ${
      edit &&
      html`<form class="set-add" data-form="list-add" data-list="${name}">
          <input
            class="input input-sm"
            name="label"
            placeholder="${'Add a ' + info.noun}"
            maxlength="${MAX_LABEL}"
            aria-label="${'New ' + info.noun}"
            ${flag(items.length >= MAX_ITEMS, 'disabled')}
          />
          <button type="submit" class="btn btn-secondary btn-sm" ${flag(items.length >= MAX_ITEMS, 'disabled')}>
            ${svg('plus', 'sm')} Add
          </button>
        </form>
        ${
          changedElsewhere(name) &&
          html`<div class="set-conflict" role="status">
            This list was changed on another device after you started editing. Saving replaces that change with yours;
            Discard shows theirs.
          </div>`
        }
        ${
          problems.length > 0 &&
          html`<ul class="set-problems">
            ${problems.map((p) => html`<li>${p}</li>`)}
          </ul>`
        }
        <div class="set-foot">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-action="list-reset"
            data-list="${name}"
            ${flag(!(custom || dirty), 'disabled')}
          >
            Reset to built-in
          </button>
          <span class="set-foot-right">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-action="list-discard"
              data-list="${name}"
              ${flag(!dirty, 'disabled')}
            >
              Discard
            </button>
            <button
              type="button"
              class="btn btn-emerald-soft btn-sm"
              data-action="list-save"
              data-list="${name}"
              ${flag(!(dirty && !problems.length), 'disabled')}
            >
              Save
            </button>
          </span>
        </div>`
    }
  </section>`;
}

function unsavedBar(): SafeHtml | false {
  const names = unsavedSettingTitles();
  if (!names.length) return false;
  return html`<div class="set-unsaved" role="status">
    <span
      ><strong>Unsaved changes</strong> in ${names.map((n) => n.toLowerCase()).join(', ')}. They are kept on this device
      until you save or discard them.</span
    >
    <span class="set-unsaved-actions">
      <button type="button" class="btn btn-secondary btn-sm" data-action="list-discard-all">Discard all</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="list-save-all">Save all</button>
    </span>
  </div>`;
}

function settingsHtml(): SafeHtml {
  const edit = canEditSettings();
  const shared = currentLab() === 'shared';
  return html`<div class="stack settings-screen">
    <div class="page-head">
      <div>
        <h2 class="page-title">Settings</h2>
        <p class="page-sub">How this device shows things, and the lists your lab uses.</p>
      </div>
    </div>
    ${deviceSettingsHtml()}
    <div class="set-section-head">
      <h3 class="set-section-title">Lab lists</h3>
      <p class="set-explain">
        ${shared ? 'They apply to everyone in this lab.' : 'They sync with your other devices.'} Renaming an item
        changes how it is shown everywhere; records keep it. An item that is in use can be hidden but not removed.
      </p>
    </div>
    ${
      !edit &&
      html`<div class="card card-pad set-note">
        Only the owner of this shared lab can change its lists. You can see them here.
      </div>`
    }
    ${edit && unsavedBar()} ${LIST_NAMES.map((n) => listCard(n, edit))}
    <div class="set-section-head">
      <h3 class="set-section-title">Stages, reminders, batch codes and your own fields</h3>
      <p class="set-explain">
        Also lab settings: they sync with the lab and only its owner changes them in a shared lab.
      </p>
    </div>
    ${stagesCardHtml(edit)} ${remindersCardHtml(edit)} ${codesCardHtml(edit)} ${fieldsCardHtml(edit)}
  </div>`;
}

export function renderSettings(el: HTMLElement): void {
  drawScreen(el, settingsHtml());
}

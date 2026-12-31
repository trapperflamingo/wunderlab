// Settings card: the lab's stages — names, short forms, order, hidden ones
// and stages the lab adds.
import { badField, rowError } from '../form-help';
import { nameProblem } from '../../lab/lists';
import type { StageDef } from '../../core/types';
import {
  KIND_LABELS,
  MAX_ABBR,
  MAX_STAGES,
  MAX_STAGE_LABEL,
  STAGE_KINDS,
  allStages,
  isStagesCustomized,
  stageUsage,
} from '../../lab/stages';
import { flag, html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { badges, footer, value } from './rule-settings';

const dis = (b: boolean) => flag(b, 'disabled');
const builtIn = (d: StageDef) => (STAGE_KINDS as string[]).includes(d.key);
const usedText = (n: number) => (n ? n + (n === 1 ? ' batch' : ' batches') : 'unused');

function stageRow(d: StageDef, idx: number, count: number, used: number, saved: boolean, edit: boolean): SafeHtml {
  const a = (action: string) => html`data-action="${action}" data-idx="${idx}"`;
  const key = (part: string) => 'stg:' + part + ':' + d.key;
  const iconBtn = (action: string, icon: string, label: string, disabled = false) =>
    html`<button type="button" class="icon-btn" ${a(action)} aria-label="${label}" title="${label}" ${dis(disabled)}>
      ${svg(icon, 'sm')}
    </button>`;
  const likeText = builtIn(d) ? 'Built-in' : 'Works like ' + KIND_LABELS[d.kind].toLowerCase();
  if (!edit)
    return html`<li data-key="${d.key}" class="set-item${d.hidden ? ' is-hidden' : ''}">
      <span class="pill pill-slate mono">${d.abbr}</span>
      <span class="set-label-text">${d.label}</span>
      <span class="set-used">${likeText} · ${usedText(used)}</span>
    </li>`;
  // An added stage's kind can change until it is saved and in use.
  const kindFixed = builtIn(d) || (saved && used > 0);
  const all = value('stages').stages;
  const errId = 'stg-err-' + d.key;
  const problem = nameProblem(all, idx);
  const abbrErrId = 'stg-abbr-err-' + d.key;
  const abbrProblem = !d.abbr
    ? 'Enter a short form: 1 to 4 letters or digits.'
    : all.some((o) => o.key !== d.key && o.abbr === d.abbr)
      ? 'Short form already used. Enter a different one.'
      : '';
  return html`<li data-key="${d.key}" class="rem-rule stg-row${d.hidden ? ' is-hidden' : ''}">
    <div class="rem-top">
      <input
        class="input input-sm rem-title"
        ${a('stg-label')}
        data-key="${key('label')}"
        value="${d.label}"
        maxlength="${MAX_STAGE_LABEL}"
        placeholder="Stage name"
        aria-label="Stage name"
        ${badField(errId, problem)}
      />
      <input
        class="input input-sm mono stg-abbr"
        ${a('stg-abbr')}
        data-key="${key('abbr')}"
        value="${d.abbr}"
        maxlength="${MAX_ABBR}"
        placeholder="AB"
        aria-label="Short form for batch codes"
        title="Short form for batch codes"
        ${badField(abbrErrId, abbrProblem)}
      />
    </div>
    ${rowError(errId, problem)}${rowError(abbrErrId, abbrProblem)}
    <div class="rem-when">
      ${
        kindFixed
          ? html`<span class="rem-small"
              >${builtIn(d) ? 'Built-in: works as ' + KIND_LABELS[d.kind].toLowerCase() : likeText}</span
            >`
          : html`<span class="rem-small">works like</span>
              <select
                class="select select-sm stg-kind"
                ${a('stg-kind')}
                data-key="${key('kind')}"
                aria-label="Works like"
              >
                ${STAGE_KINDS.map(
                  (k) => html`<option value="${k}" ${flag(k === d.kind, 'selected')}>${KIND_LABELS[k]}</option>`,
                )}
              </select>`
      }
      <span class="set-used fld-used">${usedText(used)}</span>
      <span class="set-actions">
        ${iconBtn('stg-up', 'arrow-up', 'Move up', idx === 0)}
        ${iconBtn('stg-down', 'arrow-down', 'Move down', idx === count - 1)}
        ${iconBtn('stg-hide', d.hidden ? 'eye-off' : 'eye', d.hidden ? 'Show in forms' : 'Hide from forms')}
        ${
          builtIn(d)
            ? ''
            : used
              ? iconBtn('stg-remove', 'trash', 'In use: hide it instead', true)
              : iconBtn('stg-remove', 'trash', 'Remove')
        }
      </span>
    </div>
  </li>`;
}

export function stagesCardHtml(edit: boolean): SafeHtml {
  const list = value('stages').stages;
  const savedKeys = new Set(allStages().map((d) => d.key));
  const used = stageUsage();
  const added = list.filter((d) => !builtIn(d)).length;
  return html`<section class="card card-pad set-card" id="set-stages">
    <div class="row-between">
      <div>
        <h3 class="card-title">Stages</h3>
        <p class="set-explain">
          Rename stages ("Spawn" for grain spawn, say), change their order and short forms, hide ones you don't use, or
          add your own such as "Casing". An added stage works like one of the built-in kinds, which decides how it
          behaves: fruiting stages get flushes and harvests, for example. The short form is what {stage} puts in batch
          codes. Batches keep their stage when it is renamed.
        </p>
      </div>
      ${badges('stages', isStagesCustomized())}
    </div>
    <ul class="set-list">
      ${list.map((d, i) => stageRow(d, i, list.length, used.get(d.key) || 0, savedKeys.has(d.key), edit))}
    </ul>
    ${
      edit &&
      html`<button type="button" class="btn btn-ghost btn-sm rem-add" data-action="stg-add" ${dis(added >= MAX_STAGES)}>
        ${svg('plus', 'sm')} Add a stage
      </button>`
    }
    ${edit && footer('stages', isStagesCustomized())}
  </section>`;
}

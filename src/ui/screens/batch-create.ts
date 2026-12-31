import { modalFoot, modalHead } from '../components/form-parts';
import { readUnitBox, unitBoxHtml } from '../unit-box';
import { firstStageOfKind, isBulk, isFruiting, nextStage, stageKeys, stageLabel } from '../../lab/stages';
import { customInputsHtml } from '../custom-fields-ui';
import { codeAt, codePatterns, nextCode } from '../../lab/code-format';
import { byId } from '../dom';
import { getCulture } from '../../lab/cultures-recipes';
import { todayISO } from '../../core/format';
import { flag, html, type SafeHtml } from '../html';
import type { Batch, Culture } from '../../core/types';
import { formatWeight } from '../../lab/units';
import { getBatch, getStrain } from '../../data/lookups';
import { openModal, showToast } from '../feedback';
import { batchSourceBlockHtml, wireBatchSourceBlock } from './batch-source';
import { openStrainModal } from './strain-modal';
import { state } from '../../data/state';

type Seq = ReturnType<typeof nextCode>;
/** The next code for a stage and strain, with the generation and date in the form. */
type NextSeq = (stage: string, strainId: string | null | undefined) => Seq;

/** For a transfer: how many batches, and the codes they get. */
function transferBoxHtml(seq: Seq): SafeHtml {
  return html`<div class="card card-pad u-inset">
    <div class="row-between u-mb-8">
      <span class="field-label u-m-0">Transfer quantity (1–50)</span>
      <div class="row">
        ${[1, 4, 6, 10, 12].map((q) => html`<button type="button" class="btn btn-secondary btn-xs" data-action="set-bulk-qty" data-qty="${q}">${q}</button>`)}
      </div>
    </div>
    <div class="grid-3">
      <div>
        <label class="field-label" for="bat-qty">Quantity</label
        ><input
          id="bat-qty"
          type="number"
          inputmode="decimal"
          min="1"
          max="50"
          value="1"
          required
          class="input input-sm mono"
        />
      </div>
      <div>
        <label class="field-label" for="bat-prefix">Code prefix</label
        ><input id="bat-prefix" type="text" value="${seq.prefix}" required class="input input-sm mono" /><input
          type="hidden"
          id="bat-suffix"
          value="${seq.suffix}"
        /><input type="hidden" id="bat-width" value="${seq.width}" />
      </div>
      <div>
        <label class="field-label" for="bat-start">Start number</label
        ><input
          id="bat-start"
          data-missing="Enter the first number to use."
          type="number"
          inputmode="decimal"
          min="1"
          value="${seq.startNum}"
          required
          class="input input-sm mono"
        />
      </div>
    </div>
    <div id="bat-preview" class="mono code-preview"></div>
    <div id="bat-collision" class="hidden note-warn"></div>
  </div>`;
}

/** How many batches the form makes: 1 to 50 for a transfer. */
const quantity = (parent: Batch | null) =>
  parent ? Math.min(50, Math.max(1, parseInt(byId('bat-qty').value, 10) || 1)) : 1;

/** The codes a transfer will get, and a warning when some are taken. */
function showTransferCodes(qty: number): void {
  const existingCodes = new Set(state.batches.map((b) => b.batch_code));
  const pref = byId('bat-prefix').value.trim();
  const start = Math.max(1, parseInt(byId('bat-start').value, 10) || 1);
  const codes = [];
  const suffix = byId('bat-suffix').value;
  const width = Number(byId('bat-width').value) || 2;
  for (let i = 0; i < qty; i++) codes.push(codeAt(pref, suffix, width, start + i));
  const prevEl = byId('bat-preview');
  prevEl.textContent =
    codes.length <= 6
      ? 'Preview: ' + codes.join(', ')
      : 'Preview (' + codes.length + '): ' + codes.slice(0, 3).join(', ') + ' … ' + codes[codes.length - 1];
  const dups = codes.filter((c) => existingCodes.has(c));
  const colEl = byId('bat-collision');
  if (dups.length) {
    colEl.classList.remove('hidden');
    colEl.textContent = dups.slice(0, 3).join(', ') + ' already exist. The next free numbers will be used.';
  } else {
    colEl.classList.add('hidden');
  }
  byId('bat-submit-btn').textContent = qty > 1 ? 'Create ' + qty + ' batches' : 'Create batch';
}

/** Keeps the codes and totals in step with what is chosen. */
function wireBatchForm(parent: Batch | null, computeSeq: NextSeq): void {
  const refreshPreview = () => {
    const qty = quantity(parent);
    const dryG = readUnitBox('bat-dry') ?? 0;
    const costIn = Number(byId('bat-cost').value) || 0;

    if (parent) showTransferCodes(qty);
    byId('bat-dry-total').textContent =
      dryG > 0 && qty > 1 ? 'Total: ' + formatWeight(dryG * qty, { preferLb: true }) : '';
    byId('bat-cost-total').textContent = costIn > 0 && qty > 1 ? 'Total cost: $' + (costIn * qty).toFixed(2) : '';
  };

  if (parent) {
    const reSeq = () => {
      const seq = computeSeq(byId('bat-stage').value, byId('bat-strain').value);
      byId('bat-prefix').value = seq.prefix;
      byId('bat-suffix').value = seq.suffix;
      byId('bat-width').value = String(seq.width);
      byId('bat-start').value = String(seq.startNum);
      refreshPreview();
    };
    // Patterns can use the generation and date as well as the stage.
    byId('bat-stage').addEventListener('change', reSeq);
    byId('bat-gen').addEventListener('input', reSeq);
    byId('bat-date').addEventListener('change', reSeq);
    ['bat-qty', 'bat-prefix', 'bat-start'].forEach((id) => byId(id).addEventListener('input', refreshPreview));
  }
  byId('bat-dry').addEventListener('input', refreshPreview);
  byId('bat-cost').addEventListener('input', refreshPreview);
  refreshPreview();
  wireBatchSourceBlock(parent, () => quantity(parent));
  if (!parent) {
    const stSel = byId('bat-stage');
    const codeEl = byId('bat-code');
    let codeTouched = false;
    codeEl.addEventListener('input', () => {
      codeTouched = true;
    });
    const reCode = () => {
      if (!codeTouched) {
        codeEl.value = computeSeq(stSel.value, byId('bat-strain').value).code;
      }
    };
    stSel.addEventListener('change', reCode);
    byId('bat-strain').addEventListener('change', reCode);
    byId('bat-gen').addEventListener('input', reCode);
    byId('bat-date').addEventListener('change', reCode);
  }
}

/** What the form starts with: from the batch repeated, the parent, the culture, or the lab's first strain. */
function startingValues(parent: Batch | null, repeat: Batch | null, presetCulture: Culture | null) {
  const strainId = repeat
    ? repeat.strain_id
    : parent
      ? parent.strain_id
      : presetCulture
        ? presetCulture.strain_id
        : state.strains[0]
          ? state.strains[0].id
          : '';
  const nextGen = repeat ? Number(repeat.generation) || 1 : parent ? Number(parent.generation) + 1 : 1;
  const stage =
    repeat && stageKeys().includes(repeat.stage)
      ? repeat.stage
      : presetCulture
        ? firstStageOfKind(presetCulture.type === 'spore_print' ? 'agar' : 'grain')
        : parent
          ? nextStage(parent.stage)
          : stageKeys()[0] || 'agar';
  return { strainId, nextGen, stage };
}

/** Finds the next code from the lab's pattern, for the stage, strain, generation and date chosen. */
const codeFinder =
  (parent: Batch | null, nextGen: number): NextSeq =>
  (stVal, strId) => {
    const stObj = getStrain(strId);
    const genEl = document.getElementById('bat-gen') as HTMLInputElement | null;
    const dateEl = document.getElementById('bat-date') as HTMLInputElement | null;
    const patterns = codePatterns();
    return nextCode(parent ? patterns.child : patterns.root, {
      strain: stObj ? stObj.strain_code : null,
      parent: parent ? parent.batch_code : null,
      stage: stVal,
      gen: Number(genEl?.value) || nextGen,
      date: dateEl?.value || todayISO(),
    });
  };

const batchBasicsHtml = ({ strainId, stage, nextGen }: ReturnType<typeof startingValues>): SafeHtml =>
  html`<div class="grid-2">
      <div>
        <label class="field-label" for="bat-strain">Strain</label
        ><select id="bat-strain" class="select" required>
          ${state.strains.map((s) => html`<option value="${s.id}" ${flag(s.id === strainId, 'selected')}>${s.strain_code} — ${s.species}</option>`)}
        </select>
      </div>
      <div>
        <label class="field-label" for="bat-stage">Stage</label
        ><select id="bat-stage" class="select">
          ${stageKeys().map((st) => html`<option value="${st}" ${flag(st === stage, 'selected')}>${stageLabel(st)}</option>`)}
        </select>
      </div>
    </div>
    <div class="grid-2">
      <div>
        <label class="field-label" for="bat-gen">Generation (G#)</label
        ><input id="bat-gen" type="number" inputmode="decimal" min="1" value="${nextGen}" required class="input mono" />
      </div>
      <div>
        <label class="field-label" for="bat-date">Created date</label
        ><input id="bat-date" type="date" value="${todayISO()}" required class="input mono" />
      </div>
    </div>`;

function batchAmountsHtml(parent: Batch | null, repeat: Batch | null, stage: string): SafeHtml {
  const defDryG = repeat ? Number(repeat.dry_weight_g) || 0 : isBulk(stage) || isFruiting(stage) ? 2000 : 0;
  return html`<div class="grid-2">
    <div>
      <label class="field-label" for="bat-dry">Dry weight${parent && ' per batch'}</label>${unitBoxHtml({
        id: 'bat-dry',
        box: 'batch.dry',
        kind: 'weight',
        metric: 'g',
        imperial: 'lb',
        base: defDryG,
        typed: repeat?.typed?.dry_weight_g,
        exampleBase: 2000,
        label: 'Dry weight',
      })}
      <div id="bat-dry-total" class="field-hint"></div>
    </div>
    <div>
      <label class="field-label" for="bat-cost">Material cost ${parent && 'per batch '}($)</label
      ><input
        id="bat-cost"
        type="number"
        inputmode="decimal"
        min="0"
        step="any"
        value="${repeat ? Number(repeat.material_cost) || 0 : 0}"
        class="input"
      />
      <div id="bat-cost-total" class="field-hint"></div>
    </div>
  </div>`;
}

export function openBatchCreateModal(
  parentId: string | null | undefined,
  opts?: {
    cultureId?: string | null;
    /** A batch to start again: same strain, stage, generation, source, recipe, amounts and own fields. */
    repeatOf?: string | null;
  },
) {
  opts = opts || {};
  const repeat = opts.repeatOf ? getBatch(opts.repeatOf) : null;
  const presetCulture = !parentId && !repeat && opts.cultureId ? getCulture(opts.cultureId) : null;
  if (!state.strains.length) {
    showToast('Add a strain first before creating a batch.', 'error');
    openStrainModal();
    return;
  }
  const parent = parentId ? getBatch(parentId) : null;
  const start = startingValues(parent, repeat, presetCulture);
  const { strainId, nextGen, stage } = start;

  const computeSeq = codeFinder(parent, nextGen);
  const initSeq = computeSeq(stage, strainId);

  openModal(
    html`${modalHead(
        repeat ? 'Repeat ' + repeat.batch_code : parent ? 'Transfer child batch(es)' : 'New root batch',
        parent &&
          html`<div class="u-label u-muted">
            Parent: <strong class="mono">${parent.batch_code}</strong> (G${parent.generation}
            ${stageLabel(parent.stage)})
          </div>`,
      )}
      <form class="modal-body" data-form="batch-create" data-parent="${parent ? parent.id : ''}">
        ${
          parent
            ? transferBoxHtml(initSeq)
            : html`<div>
                <label class="field-label" for="bat-code">Batch code</label
                ><input id="bat-code" class="input mono" required value="${initSeq.code}" />
              </div>`
        }
        ${batchBasicsHtml(start)} ${batchAmountsHtml(parent, repeat, stage)}
        ${batchSourceBlockHtml(
          parent,
          stage,
          strainId,
          repeat ? repeat.culture_id || '' : presetCulture ? presetCulture.id : '',
          repeat ? repeat.recipe_id || '' : undefined,
        )}
        ${customInputsHtml('batches', repeat)}
        <label class="row u-label u-text u-gap-8 u-click"
          ><input class="tick-small" id="bat-auto-tasks" type="checkbox" checked /> Add reminders for this stage
          (contamination checks, colonization check, misting)</label
        >
        ${modalFoot(html`<button type="submit" id="bat-submit-btn" class="btn btn-primary btn-sm">Create batch</button>`)}
      </form>`,
  );

  wireBatchForm(parent, computeSeq);
}

import { byId } from '../dom';
import {
  cultureType,
  RECIPE_KINDS,
  fmtQty,
  getCulture,
  getRecipe,
  recipeNeeds,
  type RecipeNeed,
  recipeUnitCost,
  stageToRecipeKind,
} from '../../lab/cultures-recipes';
import { flag, html, joinHtml, setHtml, type SafeHtml } from '../html';
import { getInventory } from '../../data/lookups';
import { state } from '../../data/state';
import type { Batch } from '../../core/types';
import type { BatchSource } from '../../lab/new-batches';

/* ---------- Batch create: recipe + culture block ---------- */
const cultureOption = (c: (typeof state.cultures)[number], selected: boolean) =>
  html`<option value="${c.id}" ${flag(selected, 'selected')}>
    ${c.code} · ${cultureType(c.type).label} · P${Number(c.transfer_count) || 0}
  </option>`;

export function batchSourceBlockHtml(
  parent: Batch | null,
  stage: string,
  strainId: string,
  presetCultureId: string,
  /** A recipe to pre-select ('' for none); by default the first that fits the stage. */
  presetRecipeId?: string,
): SafeHtml {
  const kind = stageToRecipeKind(stage);
  const recs = state.recipes
    .slice()
    .sort((a, c) => (a.kind === kind ? 0 : 1) - (c.kind === kind ? 0 : 1) || a.name.localeCompare(c.name));
  const firstOfKind = recs.find((x) => x.kind === kind);
  const cultures = state.cultures.filter((c) => c.status === 'active' && c.strain_id === strainId);
  return html`<div class="card card-pad u-inset">
    <div class="grid-2">
      <div>
        <label class="field-label" for="bat-recipe">Recipe</label
        ><select id="bat-recipe" class="select select-sm">
          <option value="" ${flag(presetRecipeId === '', 'selected')}>No recipe</option>
          ${recs.map(
            (r) =>
              html`<option
                value="${r.id}"
                ${flag(presetRecipeId !== undefined ? r.id === presetRecipeId : r === firstOfKind, 'selected')}
              >
                ${r.name} · ${RECIPE_KINDS[r.kind] || r.kind}
              </option>`,
          )}
        </select>
      </div>
      ${
        parent
          ? html`<div>
              <label class="field-label">Source</label>
              <div class="u-label u-muted u-pt-8">
                From parent batch <strong class="mono">${parent.batch_code}</strong>
              </div>
            </div>`
          : html`<div>
              <label class="field-label" for="bat-culture">Source culture</label
              ><select id="bat-culture" class="select select-sm">
                <option value="">None</option>
                ${cultures.map((c) => cultureOption(c, c.id === presetCultureId))}
              </select>
            </div>`
      }
    </div>
    <label class="row u-label u-text u-gap-8 u-click u-mt-10"
      ><input class="tick-small" id="bat-use-stock" type="checkbox" checked /> Use materials from inventory and set the
      cost from the recipe</label
    >
    <div id="bat-recipe-use" class="field-hint u-mt-6"></div>
  </div>`;
}
export function wireBatchSourceBlock(parent: Batch | null, getQty: () => number) {
  const recSel = byId('bat-recipe');
  if (!recSel) return;
  const stageSel = byId('bat-stage');
  const strainSel = byId('bat-strain');
  const useBox = byId('bat-use-stock');
  const costIn = byId('bat-cost');
  const info = byId('bat-recipe-use');
  const update = () => {
    const r = getRecipe(recSel.value);
    useBox.closest('label')!.style.display = r ? '' : 'none';
    if (!r) {
      info.textContent = '';
      return;
    }
    const qty = getQty();
    if (useBox.checked) {
      costIn.value = recipeUnitCost(r).toFixed(2);
      costIn.dispatchEvent(new Event('input'));
    }
    const needs = recipeNeeds(r, qty);
    if (!useBox.checked) {
      info.textContent = 'Materials will not be taken from inventory.';
      return;
    }
    if (!needs.length) {
      info.textContent = 'This recipe has no inventory items to use.';
      return;
    }
    setHtml(
      info,
      html`Uses for ${qty} batch${qty === 1 ? '' : 'es'}:
      ${joinHtml(
        needs.map((n: RecipeNeed) =>
          n.missing
            ? html`<span class="u-red"
                >${n.item ? n.item.name + ' not taken: the recipe uses ' + fmtQty(n.qty, n.unit) + ', stock is counted in ' + n.item.unit : 'missing item'}</span
              >`
            : html`<span style="color:${n.short > 0 ? 'var(--amber-hi)' : 'var(--text)'}"
                >${n.item.name}
                ${fmtQty(n.qty, n.unit)}${n.short > 0 ? ' (only ' + fmtQty(Number(n.item.stock_qty) || 0, n.unit) + ' in stock)' : ''}</span
              >`,
        ),
        ', ',
      )}`,
    );
  };
  const refillRecipes = () => {
    const kind = stageToRecipeKind(stageSel.value);
    const cur = getRecipe(recSel.value);
    if (!cur || cur.kind !== kind) {
      const first = state.recipes.find((r) => r.kind === kind);
      recSel.value = first ? first.id : '';
    }
    update();
  };
  recSel.addEventListener('change', update);
  useBox.addEventListener('change', update);
  stageSel.addEventListener('change', refillRecipes);
  const qtyEl = byId('bat-qty');
  if (qtyEl) qtyEl.addEventListener('input', update);
  const culSel = byId('bat-culture');
  if (culSel && strainSel)
    strainSel.addEventListener('change', () => {
      const keep = culSel.value;
      const list = state.cultures.filter((c) => c.status === 'active' && c.strain_id === strainSel.value);
      setHtml(
        culSel,
        html`<option value="">None</option>
          ${list.map((c) => cultureOption(c, c.id === keep))}`,
      );
    });
  update();
}
/** What the form says a batch is made from. */
export function readBatchSource(): BatchSource {
  const recipeId = byId('bat-recipe')?.value || null;
  return {
    recipeId,
    cultureId: byId('bat-culture')?.value || null,
    useStock: !!recipeId && !!byId('bat-use-stock')?.checked,
  };
}
export function batchSourceInfoHtml(b: Batch): SafeHtml {
  const r = b.recipe_id ? getRecipe(b.recipe_id) : null;
  const c = b.culture_id ? getCulture(b.culture_id) : null;
  if (!r && !c && !(b.materials_used && b.materials_used.length)) return html``;
  return html`<div class="card card-pad u-inset">
    <div class="row u-gap-18 u-label">
      ${c && html`<div><span class="u-muted">Culture </span><button class="btn-ghost btn-xs mono u-cyan u-bold u-pad-0-2" data-action="open-culture-detail" data-id="${c.id}">${c.code}</button> <span class="u-dim">P${Number(c.transfer_count) || 0}</span></div>`}${
        r
          ? html`<div>
              <span class="u-muted">Recipe </span
              ><button
                class="btn-ghost btn-xs u-strong u-bold u-pad-0-2"
                data-action="open-recipe-modal"
                data-id="${r.id}"
              >
                ${r.name}
              </button>
            </div>`
          : b.recipe_id && html`<div class="u-dim">Recipe deleted</div>`
      }${
        b.materials_used?.length
          ? html`<div>
              <span class="u-muted">Used </span>${b.materials_used
                .map((m) => {
                  const it = getInventory(m.item_id);
                  return (it ? it.name : 'item') + ' ' + fmtQty(m.qty, m.unit || '');
                })
                .join(', ')}
            </div>`
          : null
      }
    </div>
  </div>`;
}

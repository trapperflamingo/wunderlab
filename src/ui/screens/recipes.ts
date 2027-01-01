import { modalFoot, modalHead, saveButton } from '../components/form-parts';
import { filterChip } from '../components/filter-chip';
import { amountText } from '../../lab/units';
import { tempUnit } from '../../lab/units';
import { unitBoxHtml } from '../unit-box';
import type { Ingredient, Recipe } from '../../core/types';
import { byId, query } from '../dom';
import {
  RECIPE_KINDS,
  STERILIZE,
  fmtQty,
  getRecipe,
  inStockUnit,
  recipeNeeds,
  recipeRunCost,
  recipeStats,
  recipeUnitCost,
  recipeUnits,
  unitWord,
} from '../../lab/cultures-recipes';
import { flag, html, setHtml, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { formatWeight } from '../../lab/units';
import { getInventory } from '../../data/lookups';
import { stockRound } from '../../data/stock';
import { openModal } from '../feedback';
import { svg } from '../icons';
import { state } from '../../data/state';
import { view } from '../view';

/* ---------- Recipes view ---------- */
export function renderRecipes(el: HTMLInputElement) {
  const kf = view.recipeFilter;
  const list = state.recipes
    .filter((r) => kf === 'all' || r.kind === kf)
    .sort((a, c) => (a.kind + a.name).localeCompare(c.kind + c.name));
  const rows = list.map((r) => ({ r: r, st: recipeStats(r) }));
  const dash = html`<span class="u-dim">—</span>`;
  const tableRows = rows.map((x) => {
    const hot = x.st.pct > 15;
    return html`<tr data-key="${x.r.id}">
      <td>
        <button class="btn-ghost u-bold u-strong u-pad-0 u-left" data-action="open-recipe-modal" data-id="${x.r.id}">
          ${x.r.name}
        </button>
      </td>
      <td><span class="pill pill-slate">${RECIPE_KINDS[x.r.kind] || x.r.kind}</span></td>
      <td>${x.st.total}</td>
      <td>
        ${x.st.total ? html`<span class="mono" style="color:${hot ? 'var(--red-hi)' : x.st.contam ? 'var(--amber-hi)' : 'var(--muted)'};font-weight:${x.st.contam ? 700 : 400}">${x.st.pct.toFixed(0)}%</span> <span class="u-label u-dim">${x.st.contam}/${x.st.total}</span>` : dash}
      </td>
      <td class="mono">${x.st.medianCol !== null ? x.st.medianCol + ' d' : dash}</td>
      <td>
        ${x.st.avgYield !== null ? html`<strong>${formatWeight(x.st.avgYield)}</strong> <span class="u-label u-dim">${x.st.withHarvest} harvested</span>` : dash}
      </td>
      <td class="mono">$${recipeUnitCost(x.r).toFixed(2)}</td>
    </tr>`;
  });
  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Recipes</h2>
          <p class="page-sub">
            Saved agar, LC, grain and substrate recipes. Batches made from a recipe use its materials from inventory and
            get its cost.
          </p>
        </div>
        <button class="btn btn-primary btn-sm" data-action="open-recipe-modal">${svg('plus', 'sm')} New recipe</button>
      </div>
      <div class="chip-row" role="group" aria-label="Kind">
        ${['all', ...Object.keys(RECIPE_KINDS)].map((k) =>
          filterChip(
            k === 'all' ? 'All' : RECIPE_KINDS[k],
            kf === k,
            html`data-action="filter-recipe-kind" data-kind="${k}"`,
          ),
        )}
      </div>
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">Recipe comparison</h3>
            <p class="u-lead-2 u-label u-muted">Results from batches made with each recipe.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="rec-table stack">
            <thead>
              <tr>
                <th>Recipe</th>
                <th>Type</th>
                <th>Batches</th>
                <th>Contamination</th>
                <th>Median days to colonize</th>
                <th>Avg yield / batch</th>
                <th>Cost / unit</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length === 0
                  ? html`<tr>
                      <td colspan="7" class="empty-state">No recipes yet.</td>
                    </tr>`
                  : tableRows
              }
            </tbody>
          </table>
        </div>
      </div>
      ${list.length > 0 && html`<div class="cul-grid">${list.map(recipeCardHtml)}</div>`}
    </div>`,
  );
}
function recipeCardHtml(r: Recipe): SafeHtml {
  const needs = r.ingredients || [];
  const short = recipeNeeds(r, recipeUnits(r)).filter((n) => n.short > 0 && !n.missing);
  const clash = recipeNeeds(r, recipeUnits(r)).filter((n) => n.missing && n.item);
  const ster: Partial<Recipe['sterilization']> = r.sterilization || {};
  return html`<div class="card card-pad cul-card" data-key="${r.id}">
    <div class="row-between u-top">
      <div>
        <div class="u-bold u-strong u-body">${r.name}</div>
        <div class="u-label u-muted u-mt-3">
          ${RECIPE_KINDS[r.kind] || r.kind} · makes ${recipeUnits(r)} ${unitWord(r, recipeUnits(r))}
        </div>
      </div>
      <span class="pill pill-emerald mono">$${recipeUnitCost(r).toFixed(2)} / ${unitWord(r, 1)}</span>
    </div>
    <ul class="rec-ing">
      ${needs.map((ing) => {
        const item = ing.item_id ? getInventory(ing.item_id) : null;
        return html`<li>
          <span
            >${item ? item.name : ing.name || 'Ingredient'}${ing.item_id && !item && html` <em class="u-red u-upright">(removed from inventory)</em>`}</span
          ><strong class="mono">${fmtQty(Number(ing.qty) || 0, ing.unit || item?.unit || '')}</strong>
        </li>`;
      })}${Number(r.water_ml) > 0 && html`<li><span>Water</span><strong class="mono">${amountText(Number(r.water_ml), 'volume', r.typed?.water_ml)}</strong></li>`}
    </ul>
    <div class="u-label u-muted">
      ${svg('clock', 'sm')}
      ${STERILIZE[ster.method || ''] || 'No sterilization'}${Number(ster.minutes) ? ', ' + ster.minutes + ' min' : ''}${ster.detail ? ' at ' + ster.detail : ''}
    </div>
    ${short.length > 0 && html`<div class="u-label u-amber u-mt-8">Not enough stock for a full run: ${short.map((n) => (n.item ? n.item.name : 'missing item')).join(', ')}</div>`}
    ${
      clash.length > 0 &&
      html`<div class="u-label u-amber u-mt-8">
        Not taken from stock until you edit the amount:
        ${clash.map((n) => n.item!.name + ' is now counted in ' + n.item!.unit).join(', ')}
      </div>`
    }
    ${r.notes && html`<p class="u-lead-8 u-label u-muted u-keep-lines">${r.notes}</p>`}
    <div class="row cul-actions">
      <button class="btn btn-secondary btn-xs" data-action="open-recipe-modal" data-id="${r.id}">
        ${svg('edit', 'sm')} Edit</button
      ><button class="btn btn-secondary btn-xs" data-action="duplicate-recipe" data-id="${r.id}">Duplicate</button
      ><button class="icon-btn danger" data-action="delete-recipe" data-id="${r.id}" title="Delete">
        ${svg('trash', 'sm')}
      </button>
    </div>
  </div>`;
}
export function ingredientRowHtml(ing: Partial<Ingredient>): SafeHtml {
  ing = ing || {};
  const item = ing.item_id ? getInventory(ing.item_id) : null;
  // Shown in the unit the item is counted in now. One that doesn't convert has to be typed again.
  const now = item && ing.qty !== undefined ? inStockUnit(ing as Ingredient, item) : Number(ing.qty);
  return html`<div class="rec-row${item ? ' is-inv' : ''}">
    <select class="select select-sm rec-item" aria-label="Ingredient">
      <option value="">Other (not in inventory)</option>
      ${state.inventory_items.map((i) => html`<option value="${i.id}" data-unit="${i.unit}" ${flag(i.id === ing.item_id, 'selected')}>${i.name}</option>`)}</select
    ><input
      class="input input-sm rec-name"
      aria-label="Ingredient name"
      placeholder="Ingredient name"
      value="${item ? '' : ing.name || ''}"
    /><input
      class="input input-sm mono rec-qty"
      type="number"
      inputmode="decimal"
      min="0"
      step="any"
      placeholder="${item && Number.isNaN(now) && ing.qty !== undefined ? 'was ' + ing.qty + ' ' + ing.unit : 'Qty'}"
      aria-label="Quantity"
      value="${ing.qty !== undefined && !Number.isNaN(now) ? String(stockRound(now)) : ''}"
    /><span class="rec-unit mono">${item ? item.unit : ''}</span
    ><input
      class="input input-sm rec-unit-in"
      aria-label="Unit"
      placeholder="Unit"
      value="${item ? '' : ing.unit || ''}"
    /><input
      class="input input-sm mono rec-cost-in"
      type="number"
      inputmode="decimal"
      min="0"
      step="0.01"
      placeholder="$ / unit"
      aria-label="Cost per unit"
      value="${!item && ing.cost_per_unit ? String(ing.cost_per_unit) : ''}"
    /><button type="button" class="icon-btn danger rec-del" data-action="recipe-remove-row" title="Remove">
      ${svg('x', 'sm')}
    </button>
  </div>`;
}
const emptyRecipe = <Recipe>{
  kind: 'grain',
  ingredients: [{}],
  units_per_run: 1,
  unit_label: 'jars',
  sterilization: { method: 'pressure', minutes: 90, detail: '15 psi' },
};

const recipeNameHtml = (r: Recipe, name: string): SafeHtml =>
  html`<div class="grid-2">
    <div>
      <label class="field-label" for="rec-name">Recipe name</label
      ><input id="rec-name" class="input" required placeholder="e.g. Rye grain, 90 min" value="${name}" />
    </div>
    <div>
      <label class="field-label" for="rec-kind">Used for</label
      ><select id="rec-kind" class="select">
        ${Object.keys(RECIPE_KINDS).map((k) => html`<option value="${k}" ${flag(r.kind === k, 'selected')}>${RECIPE_KINDS[k]}</option>`)}
      </select>
    </div>
  </div>`;

const recipeIngredientsHtml = (r: Recipe): SafeHtml =>
  html`<div>
    <div class="row-between u-mb-6">
      <label class="field-label u-m-0">Ingredients for one run</label
      ><button type="button" class="btn btn-secondary btn-xs" data-action="recipe-add-row">
        ${svg('plus', 'sm')} Add ingredient
      </button>
    </div>
    <div id="rec-rows">${(r.ingredients && r.ingredients.length ? r.ingredients : [{}]).map(ingredientRowHtml)}</div>
    <div class="field-hint">
      Pick an inventory item so batches use it from stock (quantity is in that item's inventory unit). For anything
      else, choose Other and enter a unit and price.
    </div>
  </div>`;

const recipeYieldHtml = (r: Recipe): SafeHtml =>
  html`<div class="grid-3">
    <div>
      <label class="field-label" for="rec-water">Water</label>${unitBoxHtml({
        id: 'rec-water',
        box: 'recipe.water',
        kind: 'volume',
        metric: 'mL',
        imperial: 'fl oz',
        base: Number(r.water_ml) || null,
        typed: r.typed?.water_ml,
        exampleBase: 1000,
        label: 'Water',
      })}
    </div>
    <div>
      <label class="field-label" for="rec-units">One run makes</label
      ><input
        id="rec-units"
        data-missing="Enter how many one run makes."
        type="number"
        inputmode="decimal"
        min="1"
        step="1"
        class="input mono"
        required
        value="${recipeUnits(r)}"
      />
    </div>
    <div>
      <label class="field-label" for="rec-unit-label">Unit name</label
      ><input id="rec-unit-label" class="input" placeholder="jars, bags, plates" value="${r.unit_label || ''}" />
    </div>
  </div>`;

function recipeStepsHtml(r: Recipe): SafeHtml {
  const ster: Partial<Recipe['sterilization']> = r.sterilization || {};
  return html`<div class="grid-3">
      <div>
        <label class="field-label" for="rec-ster">Sterilization</label
        ><select id="rec-ster" class="select">
          ${Object.keys(STERILIZE).map((k) => html`<option value="${k}" ${flag((ster.method || 'pressure') === k, 'selected')}>${STERILIZE[k]}</option>`)}
        </select>
      </div>
      <div>
        <label class="field-label" for="rec-min">Time (minutes)</label
        ><input
          id="rec-min"
          type="number"
          inputmode="decimal"
          min="0"
          class="input mono"
          value="${ster.minutes || ''}"
        />
      </div>
      <div>
        <label class="field-label" for="rec-ster-detail">Pressure / temperature</label
        ><input
          id="rec-ster-detail"
          class="input"
          placeholder="${tempUnit() === 'F' ? '15 psi or 176 °F' : '15 psi or 80 °C'}"
          value="${ster.detail || ''}"
        />
      </div>
    </div>
    <div>
      <label class="field-label" for="rec-notes">Steps and notes</label
      ><textarea id="rec-notes" class="textarea" rows="3" placeholder="Soak 12 h, simmer 15 min, dry surface">
${r.notes || ''}</textarea>
    </div>`;
}

/** Shows each ingredient's unit and the running cost while the recipe is edited. */
function wireRecipeForm(): void {
  const form = query('#modal-root form[data-form="recipe"]');
  if (!form) return;
  form.addEventListener('input', refreshRecipeCost);
  form.addEventListener('change', (ev) => {
    if ((ev.target as HTMLInputElement).classList.contains('rec-item')) {
      const row = (ev.target as Element).closest<HTMLElement>('.rec-row');
      if (!row) return;
      const opt = (ev.target as HTMLSelectElement).selectedOptions[0];
      const unit = row.querySelector('.rec-unit');
      if (unit) unit.textContent = opt && opt.value ? opt.getAttribute('data-unit') : '';
      row.classList.toggle('is-inv', !!(ev.target as HTMLInputElement).value);
    }
    refreshRecipeCost();
  });
  refreshRecipeCost();
}

export function openRecipeModal(id: string | null | undefined, copy?: boolean | undefined) {
  const ex = id ? getRecipe(id) : null;
  const r = ex || emptyRecipe;
  openModal(
    html`${modalHead(ex && !copy ? 'Edit recipe' : copy ? 'Duplicate recipe' : 'New recipe')}
      <form class="modal-body" data-form="recipe" data-id="${ex && !copy ? ex.id : ''}">
        ${recipeNameHtml(r, ex ? (copy ? ex.name + ' (copy)' : ex.name) : '')} ${recipeIngredientsHtml(r)}
        ${recipeYieldHtml(r)} ${recipeStepsHtml(r)}
        <div id="rec-cost" class="rec-cost"></div>
        ${modalFoot(saveButton('Save recipe'))}
      </form>`,
    'lg',
  );
  wireRecipeForm();
}
export function readRecipeRows() {
  return Array.from(document.querySelectorAll<HTMLElement>('#rec-rows .rec-row'))
    .map((row) => {
      const val = (sel: string) => row.querySelector<HTMLInputElement>(sel)?.value ?? '';
      const itemId = val('.rec-item') || null;
      const item = itemId ? getInventory(itemId) : null;
      const out: Ingredient = {
        item_id: itemId,
        name: item ? item.name : val('.rec-name').trim(),
        qty: Math.max(0, Number(val('.rec-qty')) || 0),
        unit: item ? item.unit : val('.rec-unit-in').trim(),
      };
      if (!item) out.cost_per_unit = Math.max(0, Number(val('.rec-cost-in')) || 0);
      return out;
    })
    .filter((ing) => ing.item_id || ing.name);
}
export function refreshRecipeCost() {
  const el = byId('rec-cost');
  if (!el) return;
  const ings = readRecipeRows();
  const units = Math.max(1, parseInt(byId('rec-units').value, 10) || 1);
  const label = byId('rec-unit-label').value.trim() || 'units';
  const cost = recipeRunCost({ ingredients: ings });
  setHtml(
    el,
    html`Cost per run <strong class="mono">$${cost.toFixed(2)}</strong> · per ${label.replace(/s$/, '')}
      <strong class="mono">$${(cost / units).toFixed(2)}</strong
      ><span class="u-dim"> (inventory prices plus any prices entered above)</span>`,
  );
}

import { modalHead } from '../components/form-parts';
import { filterChip } from '../components/filter-chip';
import { unitSummary } from '../../lab/units';
import { listOptionsHtml, listPill } from '../list-options';
import { visibleItems } from '../../lab/lists';
import { DISCRETE_UNITS } from '../../core/constants';
import type { InventoryItem } from '../../core/types';
import { flag, html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { fmtNum, isImperial, stockAmounts } from '../../lab/units';
import { getInventory } from '../../data/lookups';
import { stockRound } from '../../data/stock';
import { openModal } from '../feedback';
import { svg } from '../icons';
import { state } from '../../data/state';
import { view } from '../view';

const adj = (id: string, delta: string, cls: string) =>
  html`<button class="btn ${cls} btn-xs" data-action="adj-stock" data-id="${id}" data-delta="${delta}">
    ${delta === '1' || delta === '5' ? '+' + delta : delta}
  </button>`;

function stockRow(item: InventoryItem): SafeHtml {
  const d = stockAmounts(item);
  const isLow = Number(item.stock_qty) <= Number(item.reorder_threshold);
  const totalVal = (Number(item.stock_qty) * Number(item.cost_per_unit || 0)).toFixed(2);
  return html`<tr data-key="${item.id}">
    <td>
      <strong>${item.name}</strong
      >${isLow && html` <span class="pill pill-amber u-ml-6">${svg('alert', 'sm')} Low</span>`}
    </td>
    <td>${listPill('stock_categories', item.category)}</td>
    <td class="stock-cell">
      <div class="row stock-adj">
        ${adj(item.id, '-5', 'btn-secondary')}${adj(item.id, '-1', 'btn-secondary')}<span
          class="mono stock-amount"
          style="color:${isLow ? 'var(--amber-hi)' : 'var(--text-strong)'}"
          >${fmtNum(d.stock_qty, 1)} ${d.unit}</span
        >${adj(item.id, '1', 'btn-emerald-soft')}${adj(item.id, '5', 'btn-emerald-soft')}
      </div>
    </td>
    <td class="u-muted">$${unitPrice(d.cost_per_unit)} / ${d.unit}</td>
    <td><strong>$${totalVal}</strong></td>
    <td class="u-muted">${fmtNum(d.reorder_threshold, 1)} ${d.unit}</td>
    <td class="text-right">
      <div class="row u-end">
        <button class="icon-btn" data-action="open-inv-modal" data-id="${item.id}">${svg('edit', 'sm')}</button
        ><button class="icon-btn danger" data-action="delete-inv" data-id="${item.id}">${svg('trash', 'sm')}</button>
      </div>
    </td>
  </tr>`;
}

/* =======================================================================
10. VIEW 3: INVENTORY (UNIT-AWARE STOCKROOM LEDGER)
======================================================================= */
export function renderInventory(el: HTMLInputElement) {
  const totalValuation = state.inventory_items.reduce(
    (sum, i) => sum + Number(i.stock_qty) * Number(i.cost_per_unit || 0),
    0,
  );
  const filtered = state.inventory_items.filter((i) => {
    const catOk = view.inventoryFilter.category === 'all' || i.category === view.inventoryFilter.category;
    const qOk =
      !view.inventoryFilter.search || i.name.toLowerCase().indexOf(view.inventoryFilter.search.toLowerCase()) >= 0;
    return catOk && qOk;
  });

  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Inventory</h2>
          <p class="page-sub">
            Unit-aware stockroom ledger with reorder alerts and valuation tracking (${unitSummary()}).
          </p>
        </div>
        <div class="row">
          <span class="pill pill-emerald pill-roomy">Total value: $${totalValuation.toFixed(2)}</span
          ><button class="btn btn-primary btn-sm" data-action="open-inv-modal">${svg('plus', 'sm')} Add item</button>
        </div>
      </div>
      <div class="row-between">
        <div class="chip-row" role="group" aria-label="Category">
          ${[{ key: 'all', label: 'All' }, ...visibleItems('stock_categories')].map((c) =>
            filterChip(
              c.label,
              view.inventoryFilter.category === c.key,
              html`data-action="filter-inv-cat" data-cat="${c.key}"`,
            ),
          )}
        </div>
        <input
          class="input input-sm u-max-240"
          placeholder="Search stockroom"
          value="${view.inventoryFilter.search}"
          data-action="filter-inv-search"
          aria-label="Search stockroom"
        />
      </div>
      <div class="card">
        <div class="table-wrap">
          <table class="stack">
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Stock &amp; quick adjust</th>
                <th>Cost / unit</th>
                <th>Total value</th>
                <th>Reorder at</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length === 0
                  ? html`<tr>
                      <td colspan="7" class="empty-state">No inventory items match your filter.</td>
                    </tr>`
                  : filtered.map(stockRow)
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>`,
  );
}
/** A price per gram can be a fraction of a cent: $0.004, not $0.00. */
const unitPrice = (n: number): string => (n > 0 && n < 0.1 ? String(Number(n.toPrecision(3))) : n.toFixed(2));
export function openInventoryModal(itemId: string | null | undefined) {
  const imp = isImperial();
  const ex = itemId ? getInventory(itemId) : null;
  const d = ex ? stockAmounts(ex) : null;
  // Each item keeps the unit it is bought and counted in, whatever this device's units are.
  const units = ['kg', 'g', 'lb', 'oz', 'L', 'mL', 'gal', 'fl oz'].concat(DISCRETE_UNITS);
  const curUnit = d ? d.unit : imp ? 'lb' : 'kg';
  if (units.indexOf(curUnit) < 0) units.unshift(curUnit);

  openModal(
    html`${modalHead(ex ? 'Edit stock item' : 'Add stock item')}
      <form class="modal-body" data-form="inventory" data-id="${ex ? ex.id : ''}">
        <div class="grid-2">
          <div>
            <label class="field-label" for="inv-name">Item name</label
            ><input id="inv-name" class="input" required value="${ex ? ex.name : ''}" />
          </div>
          <div>
            <label class="field-label" for="inv-cat">Category</label
            ><select id="inv-cat" class="select">
              ${listOptionsHtml('stock_categories', ex ? ex.category : visibleItems('stock_categories')[0]?.key)}
            </select>
          </div>
        </div>
        <div class="grid-4">
          <div>
            <label class="field-label" for="inv-qty">Stock quantity</label
            ><input
              id="inv-qty"
              type="number"
              inputmode="decimal"
              step="any"
              min="0"
              required
              class="input"
              value="${d ? Number(d.stock_qty.toFixed(4)) : 0}"
            />
          </div>
          <div>
            <label class="field-label" for="inv-unit">Unit</label
            ><select id="inv-unit" class="select" data-action="inv-unit" data-was="${curUnit}">
              ${units.map((u) => html`<option value="${u}" ${flag(u === curUnit, 'selected')}>${u}</option>`)}
            </select>
          </div>
          <div>
            <label class="field-label" for="inv-cost">Cost / unit ($)</label
            ><input
              id="inv-cost"
              type="number"
              inputmode="decimal"
              step="any"
              min="0"
              class="input"
              value="${d ? stockRound(d.cost_per_unit) : 0}"
            />
          </div>
          <div>
            <label class="field-label" for="inv-reorder">Reorder at</label
            ><input
              id="inv-reorder"
              type="number"
              inputmode="decimal"
              step="any"
              min="0"
              class="input"
              value="${d ? Number(d.reorder_threshold.toFixed(4)) : 10}"
            />
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save item</button>
        </div>
      </form>`,
  );
}

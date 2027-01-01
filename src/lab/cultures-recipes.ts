import type { Culture, Ingredient, InventoryItem, Recipe } from '../core/types';
import { convertAmount, unitWord as unitOf } from '../core/cell-values';
import { stockRound } from '../data/stock';
import { stageKind } from './stages';
import { todayISO } from '../core/format';
import { batchStart, dayDiff } from './timeline';
import { fmtNum } from './units';
import { getInventory } from '../data/lookups';
import { state } from '../data/state';

/** What is known about a kind of culture; one this version doesn't know counts as agar. */
export const cultureType = (key: string) => CULTURE_TYPES[key] || CULTURE_TYPES.agar;

/* =======================================================================
13c. LAB LIBRARY: CULTURE LIBRARY, RECIPE BUILDER, INVENTORY USE
======================================================================= */
export const CULTURE_TYPES: Record<string, { label: string; shelf: number; abbr: string }> = {
  spore_syringe: { label: 'Spore syringe', shelf: 180, abbr: 'SS' },
  spore_print: { label: 'Spore print', shelf: 730, abbr: 'SP' },
  lc: { label: 'Liquid culture', shelf: 120, abbr: 'LC' },
  agar: { label: 'Agar plate', shelf: 60, abbr: 'AG' },
  slant: { label: 'Agar slant', shelf: 365, abbr: 'SL' },
};
export const CULTURE_SOURCES: Record<string, string> = {
  vendor: 'Vendor',
  clone: 'Tissue clone',
  spores: 'Spore germination',
  transfer: 'Transfer',
  wild: 'Wild isolate',
  other: 'Other',
};
export const CULTURE_STATUS: Record<string, string> = {
  active: 'pill-emerald',
  used: 'pill-slate',
  contaminated: 'pill-rose',
  retired: 'pill-slate',
};
export const RECIPE_KINDS: Record<string, string> = {
  agar: 'Agar',
  lc: 'Liquid culture',
  grain: 'Grain spawn',
  substrate: 'Bulk substrate',
};
export const STERILIZE: Record<string, string> = {
  pressure: 'Pressure cooker',
  pasteurize: 'Pasteurize',
  none: 'No sterilization',
  other: 'Other',
};
export const SENESCENCE_AT = 5;
export function getCulture(id: string | null | undefined) {
  return state.cultures.find((c) => c.id === id) || null;
}
export function getRecipe(id: string | null | undefined) {
  return state.recipes.find((r) => r.id === id) || null;
}
export function stageToRecipeKind(stage: string): string {
  const kind = stageKind(stage);
  return kind === 'fruiting' ? 'substrate' : kind;
}
export function cultureShelf(c: Culture) {
  return Number(c.shelf_days) || cultureType(c.type).shelf;
}
function cultureAge(c: Culture) {
  return Math.max(0, dayDiff(String(c.created_at || todayISO()).slice(0, 10), todayISO()));
}
export function cultureHealth(c: Culture) {
  const age = cultureAge(c);
  const shelf = cultureShelf(c);
  const flags = [];
  let level = 'ok';
  if (c.status === 'active') {
    if (age > shelf) {
      flags.push({ cls: 'pill-rose', text: 'Past shelf life' });
      level = 'bad';
    } else if (age >= shelf * 0.75) {
      flags.push({ cls: 'pill-amber', text: 'Use soon' });
      if (level === 'ok') level = 'warn';
    }
    if (Number(c.transfer_count) >= SENESCENCE_AT) {
      flags.push({ cls: 'pill-amber', text: 'Many transfers' });
      if (level === 'ok') level = 'warn';
    }
  }
  return {
    age: age,
    shelf: shelf,
    pct: Math.min(100, (age / shelf) * 100),
    flags: flags,
    level: level,
  };
}
export function cultureTrail(c: Culture): Culture[] {
  const out: Culture[] = [];
  const seen = new Set<string>();
  let cur: Culture | null = c;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.parent_culture_id ? getCulture(cur.parent_culture_id) : null;
  }
  return out;
}
function batchDescendantIds(rootId: string) {
  const out = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    state.batches.forEach((b) => {
      if (b.parent_batch_id && out.has(b.parent_batch_id) && !out.has(b.id)) {
        out.add(b.id);
        grew = true;
      }
    });
  }
  return out;
}
export function cultureBatchStats(c: Culture) {
  const direct = state.batches.filter((b) => b.culture_id === c.id);
  const all = new Set();
  direct.forEach((b) => batchDescendantIds(b.id).forEach((id) => all.add(id)));
  const list = state.batches.filter((b) => all.has(b.id));
  const con = list.filter((b) => b.status === 'contaminated').length;
  const wet = state.harvests.filter((h) => all.has(h.batch_id)).reduce((s, h) => s + (Number(h.wet_weight_g) || 0), 0);
  return {
    direct: direct,
    total: list.length,
    contam: con,
    pct: list.length ? (con / list.length) * 100 : 0,
    wet: wet,
  };
}
/* ---------- Recipe math ---------- */
export function unitWord(r: Recipe, n: number): string {
  const l = r.unit_label || 'units';
  return n === 1 ? l.replace(/s$/, '') : l;
}
export function recipeUnits(r: Recipe): number {
  return Math.max(1, Number(r.units_per_run) || 1);
}
/** An ingredient's amount in the unit its stock item is counted in; NaN when the two don't convert. */
export function inStockUnit(ing: Ingredient, item: InventoryItem): number {
  const from = ing.unit ? unitOf(ing.unit) || ing.unit : item.unit;
  return convertAmount(Number(ing.qty) || 0, from, item.unit);
}
export function recipeRunCost(r: Pick<Recipe, 'ingredients'>): number {
  return (r.ingredients || []).reduce((sum: number, ing: Ingredient) => {
    const item = ing.item_id ? getInventory(ing.item_id) : null;
    const unitCost = item ? Number(item.cost_per_unit) || 0 : Number(ing.cost_per_unit) || 0;
    // Counted in something that can't be converted: no price can be worked out.
    return sum + unitCost * (item ? inStockUnit(ing, item) || 0 : Number(ing.qty) || 0);
  }, 0);
}
export function recipeUnitCost(r: Recipe): number {
  return recipeRunCost(r) / recipeUnits(r);
}
/**
 * One ingredient's need for a run, in its stock item's unit. Missing: the item was
 * deleted, or (with `item`) is counted in something the recipe's unit doesn't convert to.
 */
export type RecipeNeed =
  | { missing: false; item: InventoryItem; item_id: string; qty: number; unit: string; short: number }
  | { missing: true; item: InventoryItem | null; item_id: string; qty: number; unit: string; short: number };
export function recipeNeeds(r: Recipe, batchCount: number): RecipeNeed[] {
  const runs = batchCount / recipeUnits(r);
  // What earlier lines of the same item leave.
  const left = new Map<string, number>();
  return (r.ingredients || [])
    .filter((ing: Ingredient) => ing.item_id && Number(ing.qty) > 0)
    .map((ing: Ingredient): RecipeNeed => {
      const item = getInventory(ing.item_id);
      const id = String(ing.item_id);
      const perRun = item ? inStockUnit(ing, item) : NaN;
      const qty = stockRound((Number.isNaN(perRun) ? Number(ing.qty) || 0 : perRun) * runs);
      if (!item || Number.isNaN(perRun))
        return { missing: true, item: item || null, item_id: id, qty, unit: ing.unit || '', short: qty };
      const has = left.get(id) ?? (Number(item.stock_qty) || 0);
      left.set(id, Math.max(0, has - qty));
      return {
        missing: false,
        item,
        item_id: id,
        qty,
        unit: item.unit || ing.unit || '',
        short: Math.max(0, stockRound(qty - has)),
      };
    });
}
export function fmtQty(q: number, unit: string): string {
  // Small amounts keep enough places to show: 0.0004 kg, not 0 kg.
  const places = q > 0 && q < 0.1 ? Math.min(6, 1 - Math.floor(Math.log10(q))) : q < 10 && q % 1 ? 2 : 1;
  return fmtNum(q, places) + ' ' + (unit || '');
}
export function recipeStats(r: Recipe) {
  const list = state.batches.filter((b) => b.recipe_id === r.id);
  const con = list.filter((b) => b.status === 'contaminated').length;
  const ids = new Set(list.map((b) => b.id));
  const hv = state.harvests.filter((h) => ids.has(h.batch_id));
  const withHarvest = new Set(hv.map((h) => h.batch_id)).size;
  const wet = hv.reduce((s, h) => s + (Number(h.wet_weight_g) || 0), 0);
  const colDays: number[] = [];
  list.forEach((b) => {
    const ev = (b.timeline || []).find((e) => e.type === 'colonized' && !e.approx);
    if (ev) colDays.push(dayDiff(batchStart(b), ev.at));
  });
  colDays.sort((a, c) => a - c);
  return {
    total: list.length,
    contam: con,
    pct: list.length ? (con / list.length) * 100 : 0,
    wet: wet,
    avgYield: withHarvest ? wet / withHarvest : null,
    withHarvest: withHarvest,
    medianCol: colDays.length ? colDays[Math.floor(colDays.length / 2)] : null,
  };
}

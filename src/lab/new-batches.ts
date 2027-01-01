// Starting batches: their codes, timeline, materials and reminders. The forms
// only read what was typed and say what happened.
import { todayISO } from '../core/format';
import { uid } from '../core/ids';
import type { Batch, InventoryItem, Task } from '../core/types';
import { byMe } from '../data/lab-access';
import { ownCopy } from '../data/memory';
import { stockRound } from '../data/stock';
import { StoreDB } from '../data/store';
import { takenCodes, uniqueCode } from './batch-codes';
import { codeAt } from './code-format';
import { getRecipe, recipeNeeds, type RecipeNeed } from './cultures-recipes';
import { buildStageTasks } from './tasks';

/** What a batch is made from. */
export interface BatchSource {
  recipeId: string | null;
  cultureId: string | null;
  /** Take the recipe's materials from inventory. */
  useStock: boolean;
}

/** A run of codes, as a transfer gives them. */
interface CodeRun {
  prefix: string;
  suffix: string;
  /** Digits in the running number. */
  width: number;
  start: number;
  count: number;
}

export interface NewBatches {
  /** One code for a single batch, or a run of them. */
  codes: string | CodeRun;
  /** What every one of them starts with. */
  batch: Pick<
    Batch,
    'parent_batch_id' | 'strain_id' | 'stage' | 'generation' | 'dry_weight_g' | 'material_cost' | 'custom' | 'typed'
  >;
  /** Start date, YYYY-MM-DD; today if left out. */
  created?: string;
  /** Make the stage's reminders, now and at later stages. */
  reminders: boolean;
  source: BatchSource;
}

/** The codes to use, and how many had to move on because one was taken. */
function freeCodes(codes: string | CodeRun): { list: string[]; moved: number } {
  const taken = takenCodes();
  if (typeof codes === 'string') {
    const code = uniqueCode(codes, taken);
    return { list: [code], moved: code === codes ? 0 : 1 };
  }
  const { prefix, suffix, width, start, count } = codes;
  const list: string[] = [];
  let moved = 0;
  // A code already in use moves on to the next free running number.
  let n = start;
  for (let i = 0; i < count; i++) {
    n = Math.max(n, start + i);
    while (taken.has(codeAt(prefix, suffix, width, n)) && n < start + 10000) n++;
    const code = codeAt(prefix, suffix, width, n++);
    if (code !== codeAt(prefix, suffix, width, start + i)) moved++;
    taken.add(code);
    list.push(code);
  }
  return { list, moved };
}

type StockNeed = Extract<RecipeNeed, { missing: false }>;
const inStock = (needs: RecipeNeed[]) => needs.filter((n): n is StockNeed => !n.missing);

/** Notes what the batches are made from, and takes it from inventory. Says whether anything was taken. */
async function takeMaterials(batches: Batch[], source: BatchSource): Promise<boolean> {
  if (source.cultureId) for (const b of batches) b.culture_id = source.cultureId;
  const recipe = source.recipeId ? getRecipe(source.recipeId) : null;
  if (!recipe) return false;
  for (const b of batches) {
    b.recipe_id = recipe.id;
    if (source.useStock)
      b.materials_used = inStock(recipeNeeds(recipe, 1)).map((n) => ({ item_id: n.item_id, qty: n.qty, unit: n.unit }));
  }
  if (!source.useStock) return false;
  const used = inStock(recipeNeeds(recipe, batches.length));
  // One item can be on several lines of a recipe.
  const left = new Map<string, InventoryItem>();
  for (const n of used) {
    const item = left.get(n.item_id) || n.item;
    left.set(n.item_id, { ...item, stock_qty: Math.max(0, stockRound((Number(item.stock_qty) || 0) - n.qty)) });
  }
  await StoreDB.bulkPut('inventory_items', [...left.values()]);
  return used.length > 0;
}

/** Starts batches and saves them, with their materials and reminders. */
export async function createBatches(
  n: NewBatches,
): Promise<{ batches: Batch[]; renamed: number; materialsTaken: boolean }> {
  const created = n.created || todayISO();
  const { list, moved } = freeCodes(n.codes);
  const batches = list.map((code): Batch => ({
    ...ownCopy(n.batch),
    id: uid('bat'),
    batch_code: code,
    status: 'active',
    contamination_type: null,
    created_at: created,
    timeline: [{ id: uid('ev'), type: 'inoculated', at: created, ...byMe() }],
    auto_tasks: n.reminders,
  }));
  const materialsTaken = await takeMaterials(batches, n.source);
  await StoreDB.bulkPut('batches', batches);
  const tasks: Task[] = n.reminders ? batches.flatMap(buildStageTasks) : [];
  await StoreDB.bulkPut('tasks', tasks);
  return { batches, renamed: moved, materialsTaken };
}

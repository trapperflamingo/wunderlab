// Undoes the last action recorded in undo.ts, by saving the old versions again.
import type { BaseRecord, StoreName } from '../core/types';
import { dataEvents } from './events';
import { loadState } from './load';
import { StoreDB } from './store';
import { Undo, type UndoOp } from './undo';

type UndoResult = { done: true; label: string } | { done: false; changedElsewhere: number } | null;

/**
 * Undoes the last action. If some of its records were changed since on
 * another device, nothing is undone unless `force` is set; the result says
 * how many, so the screen can ask.
 */
export async function undoLast(force = false): Promise<UndoResult> {
  if (Undo.hasOpen()) Undo.close();
  const g = Undo.stack[Undo.stack.length - 1];
  if (!g) {
    dataEvents.undone(null);
    return null;
  }
  const changed = Undo.changedSince(g);
  if (changed && !force) return { done: false, changedElsewhere: changed };
  Undo.stack.pop();
  dataEvents.undoChanged();
  Undo.applying = true;
  try {
    const puts = new Map<StoreName, BaseRecord[]>();
    const dels: UndoOp[] = [];
    g.ops.forEach((op) => {
      if (op.prior) puts.set(op.store, [...(puts.get(op.store) || []), op.prior]);
      else dels.push(op);
    });
    for (const d of dels) await StoreDB.delete(d.store, d.id);
    for (const [store, list] of puts) await StoreDB.bulkPut(store, list);
  } finally {
    Undo.applying = false;
  }
  await loadState();
  dataEvents.undone(g.label);
  return { done: true, label: g.label };
}

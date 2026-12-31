// Undo. Every write goes through StoreDB, so each action is recorded as a
// group of "what these records looked like before". Undo puts the old
// versions back, or removes records that were new. A group closes when the
// action shows its message, or after a short pause.
//
// Undo is itself a new edit: restored records get a fresh edit time, so the
// undo wins when devices next sync. Before undoing, it checks whether any of
// the records were changed since (by another device, through sync); if so it
// reports them instead of overwriting, and the screen asks first. This file
// keeps the record; undo-last.ts applies it.
import type { BaseRecord, StoreName } from '../core/types';
import { dataEvents } from './events';
import { Memory } from './memory';

export interface UndoOp {
  store: StoreName;
  id: string;
  /** The record before the change; null if the change created it. */
  prior: BaseRecord | null;
  /** Its edit time right after the change ('' if the change deleted it). */
  after?: string;
}

const stampOf = (store: StoreName, id: string): string => {
  const rec = Memory.list(store).find((x) => x.id === id);
  return rec ? String(rec.updated_at || 'present') : '';
};

interface UndoGroup {
  ops: Map<string, UndoOp>;
  label: string;
}

export const Undo = {
  stack: [] as UndoGroup[],
  cur: null as UndoGroup | null,
  timer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** Above zero while changes should not be undoable (first load, demo data). */
  paused: 0,
  /** Above zero while one long change is being saved: its group stays open until it is closed. */
  held: 0,
  /** True while an undo is being applied. */
  applying: false,
  MAX: 30,

  note(store: StoreName, id: string | null | undefined): void {
    if (this.paused || this.applying || id === undefined || id === null) return;
    const group = (this.cur ??= { ops: new Map(), label: '' });
    const key = store + '\u0000' + id;
    if (!group.ops.has(key)) {
      const ex = Memory.list(store).find((x) => x.id === id);
      group.ops.set(key, { store, id, prior: ex ? JSON.parse(JSON.stringify(ex)) : null });
    }
    clearTimeout(this.timer);
    if (!this.held) this.timer = setTimeout(() => this.close(), 2000);
  },

  noteAll(store: StoreName): void {
    Memory.list(store).forEach((x) => this.note(store, x.id));
  },

  hasOpen(): boolean {
    return !!(this.cur && this.cur.ops.size);
  },

  close(label?: string): UndoGroup | null {
    clearTimeout(this.timer);
    this.timer = undefined;
    const g = this.cur;
    this.cur = null;
    if (!g || !g.ops.size) return null;
    g.ops.forEach((op) => {
      op.after = stampOf(op.store, op.id);
    });
    g.label = String(label || g.label || 'Last change').replace(/[.\s]+$/, '');
    this.stack.push(g);
    if (this.stack.length > this.MAX) this.stack.shift();
    dataEvents.undoChanged();
    return g;
  },

  peekLabel(): string {
    const g = this.stack[this.stack.length - 1];
    return g ? g.label : '';
  },

  /** How many records in the last action were changed since, somewhere else. */
  changedSince(g: UndoGroup): number {
    let n = 0;
    g.ops.forEach((op) => {
      if (op.store === 'trash' || op.store === 'stock_log') return;
      if (op.after !== undefined && stampOf(op.store, op.id) !== op.after) n++;
    });
    return n;
  },
};

// The shape of an import plan: what each row of the file would do.
import type { BaseRecord, ListName } from '../core/types';
import type { ImportTarget } from './import-columns';

export type ImportMode = 'skip' | 'update';
/**
 * new: added. change: updates a record. same: already exactly like this.
 * skip: in the lab and left alone. problem: can't be used.
 */
export type RowResult = 'new' | 'change' | 'same' | 'skip' | 'problem';

export interface PlanRow {
  /** Row number as the spreadsheet shows it. */
  row: number;
  result: RowResult;
  /** What the row is about: its code or name. */
  title: string;
  /** Why it can't be used, or what would change. */
  text: string;
  /** Things to know: values left out, links not found. */
  notes: string[];
}
export interface PlanSheet {
  name: string;
  target: ImportTarget;
  rows: PlanRow[];
}
export type ImportStore = 'strains' | 'cultures' | 'batches' | 'harvests' | 'inventory_items';
export interface ImportPlan {
  sheets: PlanSheet[];
  puts: Record<ImportStore, BaseRecord[]>;
  /** Strains made because a row named one the lab doesn't have. */
  strainsAdded: string[];
  /** New words for the lab's lists. */
  listAdds: { list: ListName; key: string; label: string }[];
  /** Open batches that count as harvested because a harvest is added to them. */
  harvestedBatches: string[];
  /** Updated batches whose status changes, with the status before. */
  statusChanges: { id: string; from: string }[];
  /** Words nobody has explained yet: "sheet:field" → the words as written. */
  unknown: { sheet: number; field: string; label: string; words: string[] }[];
}

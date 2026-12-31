import type { LabData } from '../core/types';

// The loaded lab records. Screen settings (filters, current screen) live in
// ui/view.ts, apart from these.
export type AppState = LabData;

export const state: AppState = {
  strains: [],
  inventory_items: [],
  batches: [],
  harvests: [],
  notes: [],
  photos: [],
  tasks: [],
  cultures: [],
  recipes: [],
  lab_lists: [],
  stock_log: [],
  trash: [],
};

import type { BaseRecord, StoreName } from '../core/types';
// What the screens are showing: the current screen, filters, selections and
// things waiting to be saved. Kept apart from the lab's records (data/state.ts)
// so record code never depends on screen settings. Never stored or synced.

export interface ViewState {
  currentView: string;
  cultureFilter: { strainId: string; type: string; status: string };
  recipeFilter: string;
  taskFilter: { strainId: string };
  showDoneTasks: boolean;
  harvestStrainFilter: string;
  contamStrainFilter: string;
  genealogySubTab: string;
  genealogyFilter: { strainId: string; stage: string; status: string; readyOnly: boolean };
  inventoryFilter: { category: string; search: string };
  notesFilter: { search: string; tag: string };
  galleryFilter: { strainId: string; stage: string; category: string };
  compareMode: boolean;
  compareIds: string[];
  selectedBatchId: string | null;
  /** Batches ticked in the batch table, for acting on several at once. */
  selectedBatchIds: string[];
  /** The batch open in the batch log, and its search box. */
  logBatchId: string | null;
  logSearch: string;
  /** The batch the lineage is centred on (phones). */
  lineageFocus: string | null;
  /** The field Analytics groups results by. */
  groupFieldId: string | null;
  /** Open reminder rows on Settings, by stage. */
  remOpen: Record<string, boolean>;
  /** How many rows each long list shows. */
  listLimits: Record<string, number>;
  pendingUploadFiles: File[];
  pendingRestoreBackup: Record<StoreName, BaseRecord[]> | null;
}

export const view: ViewState = {
  currentView: 'dashboard',
  cultureFilter: { strainId: 'all', type: 'all', status: 'all' },
  recipeFilter: 'all',
  taskFilter: { strainId: 'all' },
  showDoneTasks: false,
  harvestStrainFilter: 'all',
  contamStrainFilter: 'all',
  genealogySubTab: 'tree',
  genealogyFilter: { strainId: 'all', stage: 'all', status: 'all', readyOnly: false },
  inventoryFilter: { category: 'all', search: '' },
  notesFilter: { search: '', tag: 'all' },
  galleryFilter: { strainId: 'all', stage: 'all', category: 'all' },
  compareMode: false,
  compareIds: [],
  selectedBatchId: null,
  selectedBatchIds: [],
  logBatchId: null,
  logSearch: '',
  lineageFocus: null,
  groupFieldId: null,
  remOpen: {},
  listLimits: {},
  pendingUploadFiles: [],
  pendingRestoreBackup: null,
};

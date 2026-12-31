import { maybeAutoBackup, runAutoBackup } from './backup-run';
import { setHtml, type SafeHtml } from './html';
import { runHousekeeping } from '../data/housekeeping';
import { byId, query } from './dom';
import { STORES } from '../data/store';
import { Undo } from '../data/undo';
import { svg } from './icons';
import { renderView } from './render';
import { openBatchCreateModal } from './screens/batch-create';
import { openBatchDetailModal } from './screens/batch-detail';
import { openRecipeModal } from './screens/recipes';
import { state } from '../data/state';

/* =======================================================================
15. BOOTSTRAP
======================================================================= */
function runSelfDiagnostics() {
  const checks = {
    appViewMounted: !!byId('app-view'),
    mobileDockMounted: !!query('.mobile-dock'),
    mobileUnitPillClean:
      ['IMPERIAL', 'METRIC'].indexOf(((byId('mobile-unit-pill') || {}).textContent || '').trim()) >= 0,
    storesLoaded: STORES.every((s) => Array.isArray(state[s])),
    batchCount: state.batches.length,
    photoCount: state.photos.length,
    strainCount: state.strains.length,
  };
  return {
    ok: checks.appViewMounted && checks.mobileDockMounted && checks.mobileUnitPillClean && checks.storesLoaded,
    checks: checks,
  };
}
window.WunderLabDebug = {
  get state() {
    return state;
  },
  get undo() {
    return Undo;
  },
  runSelfDiagnostics: runSelfDiagnostics,
  runAutoBackup: (r: string) => runAutoBackup(r),
  maybeAutoBackup: () => maybeAutoBackup(),
  openBatchCreateModal: openBatchCreateModal,
  openBatchDetailModal: openBatchDetailModal,
  openRecipeModal: openRecipeModal,
  renderView: renderView,
  runHousekeeping: () => runHousekeeping(new Date(), true),
};
export function hydrateStaticIcons() {
  const map: Record<string, SafeHtml> = {
    'mobile-brand-icon': svg('sprout', 'lg'),
    'sidebar-brand-icon': svg('sprout', 'lg'),
    'rail-toggle': svg('menu'),
  };
  Object.keys(map).forEach((id) => {
    const node = byId(id);
    if (node) setHtml(node, map[id]);
  });
  document.querySelectorAll('[data-icon]').forEach((span) => {
    setHtml(span, svg(span.getAttribute('data-icon') || ''));
  });
}

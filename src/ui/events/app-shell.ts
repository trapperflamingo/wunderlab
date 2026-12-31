// Clicks for the app around the screens: windows, confirmations, the side rail,
// the phone's sheets, units and number steppers.
import { setAllUnits } from '../../data/prefs';
import { showMore } from '../pager';
import { onActions } from '../actions';
import { byId } from '../dom';
import { isImperial } from '../../lab/units';
import { activeConfirmCb, closeConfirm, closeModal, showToast } from '../feedback';
import { closeRailOverlay, toggleRail } from '../rail';
import { renderView } from '../render';
import { stepUnitBox, switchUnit } from '../unit-box';
import { view } from '../view';
import { openMoreSheet, openQuickCaptureSheet } from '../screens/sheets';

onActions('click', {
  'modal-backdrop': async (el, ev, action) => {
    if (ev.target === el) closeModal();
  },
  'list-more': async (el) => {
    showMore(el.getAttribute('data-list') || '', Number(el.getAttribute('data-step')) || undefined);
    renderView();
  },
  'close-modal': async (el, ev, action) => {
    closeModal();
  },
  'confirm-cancel': async (el, ev, action) => {
    if (el.classList.contains('modal-overlay') && ev.target !== el) return;
    closeConfirm();
  },
  'confirm-ok': async (el, ev, action) => {
    const cb = activeConfirmCb;
    closeConfirm();
    if (cb) await cb();
  },
  'toggle-rail': async () => {
    toggleRail();
  },
  'close-rail': async () => {
    closeRailOverlay();
  },
  // The rail's Metric/Imperial switch.
  'set-unit': async (el, ev, action) => {
    setAllUnits(el.getAttribute('data-unit') === 'imperial' ? 'imperial' : 'metric');
    renderView();
    showToast('Switched to ' + (isImperial() ? 'Imperial (oz · lb · fl oz)' : 'Metric (g · kg · mL)'), 'info');
  },
  nav: async (el, ev, action) => {
    view.currentView = el.getAttribute('data-view') || 'dashboard';
    renderView();
  },
  'toggle-unit-quick': async (el, ev, action) => {
    setAllUnits(isImperial() ? 'metric' : 'imperial');
    renderView();
    showToast('Switched to ' + (isImperial() ? 'Imperial (oz · lb · fl oz)' : 'Metric (g · kg · mL)'), 'info');
  },
  'open-quick-capture': async () => {
    openQuickCaptureSheet();
  },
  'open-more-sheet': async () => {
    openMoreSheet();
  },
  'nav-close': async (el, ev, action) => {
    view.currentView = el.getAttribute('data-view') || 'dashboard';
    closeModal();
    renderView();
  },
  'step-input': async (el, ev, action) => {
    const target = byId(el.getAttribute('data-target') || '');
    const delta = Number(el.getAttribute('data-delta')) || 0;
    if (target && stepUnitBox(target as HTMLInputElement, delta)) return;
    if (target) {
      const next = Math.max(0, Number(((Number(target.value) || 0) + delta).toFixed(1)));
      target.value = String(next);
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
  },
});
onActions('change', {
  'unit-pick': async (el) => {
    const target = byId(el.getAttribute('data-for') || '') as HTMLInputElement | null;
    if (target) switchUnit(target, el.value);
  },
});

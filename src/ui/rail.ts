// The side rail: the one navigation used from 600px wide (phones have the
// bottom bar instead, never both). It is in one of three states, kept in
// data-rail on <body>, which is all the styles look at:
// - collapsed: a slim strip of icons with short labels
// - expanded:  full width beside the page (from 1024px, more with large text)
// - overlay:   full width over the page, for a moment (600 to 1023px)
// On a wide screen the choice is remembered on the device.
import { prefs, setPrefs } from '../data/prefs';
import { isDialogOpen } from './dialog-focus';
import { byId } from './dom';
import { textScale } from './text-size';

type RailState = 'collapsed' | 'expanded' | 'overlay';

/** Larger text needs a wider screen before the full rail fits beside the page. */
const isWide = () => window.innerWidth >= 1024 * textScale();

/** Controls in the open rail that leave it open. */
const KEEP_OPEN = ['toggle-rail', 'set-unit'];

let overlayOpen = false;

function railState(): RailState {
  if (isWide()) return prefs().railCollapsed ? 'collapsed' : 'expanded';
  return overlayOpen ? 'overlay' : 'collapsed';
}

/** Puts the current state on the page. */
export function drawRail(): void {
  const state = railState();
  document.body.dataset.rail = state;
  const toggle = byId('rail-toggle');
  const open = state !== 'collapsed';
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Collapse menu' : 'Expand menu');
  toggle.title = open ? 'Collapse menu' : 'Expand menu';
  // While the rail lies over the page, the page can't be reached.
  document.querySelector('.main-content')?.toggleAttribute('inert', state === 'overlay');
}

export function toggleRail(): void {
  if (isWide())
    setPrefs((p) => {
      p.railCollapsed = !p.railCollapsed;
    });
  else overlayOpen = !overlayOpen;
  drawRail();
}

export function closeRailOverlay(): void {
  if (!overlayOpen) return;
  overlayOpen = false;
  drawRail();
  // The control just used may be hidden now; keep focus somewhere visible.
  if (byId('sidebar').contains(document.activeElement)) byId('rail-toggle').focus({ preventScroll: true });
}

export function startRail(): void {
  drawRail();
  let wide = isWide();
  window.addEventListener('resize', () => {
    if (isWide() === wide) return;
    wide = !wide;
    overlayOpen = false;
    drawRail();
  });
  // Choosing something closes the overlay first, so a window it opens gives
  // focus back to the menu button, not to a control that is now hidden.
  byId('sidebar').addEventListener(
    'click',
    (ev) => {
      const el = (ev.target as Element).closest('[data-action]');
      if (el && !KEEP_OPEN.includes(el.getAttribute('data-action') || '')) closeRailOverlay();
    },
    true,
  );
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !isDialogOpen('modal-root') && !isDialogOpen('confirm-root')) closeRailOverlay();
  });
}

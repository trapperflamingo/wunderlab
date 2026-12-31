import { currentLab } from '../data/lab-access';
import { setText } from './dom';
import { html, type SafeHtml } from './html';
import { Persist } from '../data/persist-bridge';
import { StoreDB } from '../data/store';

/* ---------- Private and shared labs ---------- */
export const LAB_NAMES: Record<string, string> = { private: 'My private lab', shared: 'Shared lab' };
export function sharedLabsOn() {
  return !!(Persist && Persist.sharedLabs);
}
export function updateLabLabels() {
  const lab = currentLab();
  document.body.classList.toggle('shared-labs', sharedLabsOn());
  document.body.classList.toggle('has-sync', !!(Persist && Persist.sync));
  document.querySelectorAll('.brand-sub').forEach((el) => {
    setText(
      el,
      lab
        ? LAB_NAMES[lab] + (Persist?.canWrite ? '' : ' · view only')
        : StoreDB.mode === 'device'
          ? 'My lab'
          : 'Not saving',
    );
  });
}
// Names are looked up when shown; records only ever hold an id.
export function who(id: unknown): SafeHtml {
  return id && currentLab() === 'shared' ? html` · <span data-who="${String(id)}"></span>` : html``;
}
export async function fillNames() {
  if (!Persist || !Persist.names) return;
  const els = Array.from(document.querySelectorAll('[data-who]'));
  if (!els.length) return;
  const userId = Persist.userId;
  const ids = els.map((e) => e.getAttribute('data-who') || '').filter(Boolean);
  const people = await Persist.names(Array.from(new Set(ids)));
  els.forEach((e) => {
    const id = e.getAttribute('data-who') || '';
    setText(e, id === userId ? 'you' : people[id]?.name || 'Someone');
  });
}

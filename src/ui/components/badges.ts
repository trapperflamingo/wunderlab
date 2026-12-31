import { listPill } from '../list-options';
import { localDateISO } from '../../core/format';
import { html, type SafeHtml } from '../html';
import { getStrain } from '../../data/lookups';
import { svg } from '../icons';
import { state } from '../../data/state';
import { Batch } from '../../core/types';

export function getColonizationInfo(batch: Batch) {
  if (!batch || batch.status !== 'active' || !batch.created_at) return null;
  const strain = getStrain(batch.strain_id);
  const est = Number(strain && strain.colonization_days_est) || 14;
  const createdMs = new Date(
    batch.created_at.length === 10 ? batch.created_at + 'T00:00:00' : batch.created_at,
  ).getTime();
  if (isNaN(createdMs)) return null;
  const daysElapsed = Math.max(0, Math.floor((Date.now() - createdMs) / 86400000));
  const pct = Math.min(100, Math.round((daysElapsed / est) * 100));
  let stateType = 'progress';
  if (daysElapsed > est + 1) stateType = 'overdue';
  else if (daysElapsed >= est - 1) stateType = 'check';
  return {
    daysElapsed: daysElapsed,
    est: est,
    pct: pct,
    overdueBy: Math.max(0, daysElapsed - est),
    stateType: stateType,
    estReadyDate: addLocalDays(createdMs, est),
  };
}
/** Calendar days on from a moment, where the person is (safe across clock changes). */
function addLocalDays(ms: number, days: number): string {
  const d = new Date(ms);
  d.setDate(d.getDate() + days);
  return localDateISO(d);
}
export function renderColonizationBadge(batch: Batch): SafeHtml {
  const info = getColonizationInfo(batch);
  if (!info) return html``;
  if (info.stateType === 'overdue')
    return html`<span class="pill pill-rose mono">${svg('clock', 'sm')} Overdue (+${info.overdueBy}d)</span>`;
  if (info.stateType === 'check')
    return html`<span class="pill pill-amber mono"
      >${svg('clock', 'sm')} Check now (Day ${info.daysElapsed}/${info.est})</span
    >`;
  return html`<span class="pill pill-teal mono">Day ${info.daysElapsed} / ${info.est}</span>`;
}
export function getReadyToCheckCount() {
  return state.batches.filter((b) => {
    const info = getColonizationInfo(b);
    return info && (info.stateType === 'check' || info.stateType === 'overdue');
  }).length;
}
export function statusPill(status: string): SafeHtml {
  const map: Record<string, string> = {
    active: 'pill-emerald',
    colonized: 'pill-sky',
    harvested: 'pill-purple',
    contaminated: 'pill-rose',
  };
  return html`<span class="pill ${map[status] || 'pill-slate'} u-capital">${status}</span>`;
}
export function catPill(cat: string) {
  return listPill('photo_categories', cat);
}

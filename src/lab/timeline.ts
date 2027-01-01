import { contamKey, itemLabel } from './lists';
import { isFruiting } from './stages';
import type { Batch } from '../core/types';
import type { TimelineEvent } from '../core/types';
import { todayISO } from '../core/format';
import { getBatchHarvests, getStrain } from '../data/lookups';
import { state } from '../data/state';

/* =======================================================================
13b. STAGE TIMELINES & TASK REMINDERS
======================================================================= */
export const ALERTS_KEY = 'wunderlab_task_alerts';
export const LAST_ALERT_KEY = 'wunderlab_last_task_alert';
export const MILESTONES: Record<string, { label: string; color: string; pill: string; order: number }> = {
  inoculated: {
    label: 'Inoculated',
    color: '#2dd4bf',
    pill: 'pill-teal',
    order: 0,
  },
  task: { label: 'Task done', color: '#64748b', pill: 'pill-slate', order: 1 },
  custom: { label: 'Note', color: '#94a3b8', pill: 'pill-slate', order: 1 },
  colonized: {
    label: 'Colonized',
    color: '#38bdf8',
    pill: 'pill-sky',
    order: 2,
  },
  pinning: {
    label: 'Pins showing',
    color: '#c084fc',
    pill: 'pill-purple',
    order: 3,
  },
  harvested: {
    label: 'Harvested',
    color: '#fbbf24',
    pill: 'pill-amber',
    order: 4,
  },
  contaminated: {
    label: 'Contaminated',
    color: '#fb7185',
    pill: 'pill-rose',
    order: 5,
  },
};
export const NEXT_STEP: Record<string, string> = {
  agar: 'Transfer {c} to liquid culture or grain',
  lc: 'Inoculate grain from {c}',
  grain: 'Spawn {c} to bulk substrate',
  substrate: 'Move {c} to fruiting conditions',
};
export const REPEAT_OPTIONS = [
  [0, 'Does not repeat'],
  [1, 'Every day'],
  [2, 'Every 2 days'],
  [3, 'Every 3 days'],
  [7, 'Every week'],
  [14, 'Every 2 weeks'],
];
function isoToUTC(iso: string): number {
  const p = String(iso || '')
    .slice(0, 10)
    .split('-');
  return Date.UTC(+p[0] || 1970, (+p[1] || 1) - 1, +p[2] || 1);
}
export function addDaysISO(iso: string, n: number): string {
  // A hundred years either way: a damaged number must not stop a screen.
  const days = Math.max(-36500, Math.min(36500, Number(n) || 0));
  return new Date(isoToUTC(iso) + days * 86400000).toISOString().slice(0, 10);
}
export function dayDiff(a: string, b: string): number {
  return Math.round((isoToUTC(b) - isoToUTC(a)) / 86400000);
}
export function maxISO(a: string, b: string): string {
  return a > b ? a : b;
}
export function minISO(a: string, b: string): string {
  return a < b ? a : b;
}
export function strainEstDays(b: Batch): number {
  const s = getStrain(b.strain_id);
  return Number(s && s.colonization_days_est) || 14;
}
export function strainFruitDays(b: Batch): number {
  const s = getStrain(b.strain_id);
  return Number(s && s.fruiting_days_est) || 10;
}
export function batchStart(b: Batch): string {
  return String(b.created_at || todayISO()).slice(0, 10);
}
export function isBatchOpen(b: Batch): boolean {
  return b && (b.status === 'active' || b.status === 'colonized' || (b.status === 'harvested' && isFruiting(b.stage)));
}
export function repeatLabel(n: number): string {
  const o = REPEAT_OPTIONS.find((r) => r[0] === Number(n));
  return o ? String(o[1]) : 'Every ' + n + ' days';
}
/* ---------- Timeline ---------- */
function derivedTimeline(b: Batch): TimelineEvent[] {
  const start = batchStart(b);
  const evs: TimelineEvent[] = [{ id: 'ev_start', type: 'inoculated', at: start }];
  const est = strainEstDays(b);
  if (b.status === 'colonized' || (b.status === 'harvested' && !isFruiting(b.stage))) {
    evs.push({
      id: 'ev_col',
      type: 'colonized',
      at: minISO(addDaysISO(start, est), todayISO()),
      approx: true,
    });
  }
  if (b.status === 'contaminated') {
    evs.push({
      id: 'ev_con',
      type: 'contaminated',
      at: minISO(addDaysISO(start, 5), todayISO()),
      approx: true,
      label: b.contamination_type ? itemLabel('contamination_types', contamKey(b.contamination_type)) : null,
    });
  }
  return evs;
}
export function ensureTimeline(b: Batch): TimelineEvent[] {
  if (!Array.isArray(b.timeline) || !b.timeline.length)
    b.timeline = derivedTimeline(b).map((e) => Object.assign({}, e));
  return b.timeline;
}
export function getTimeline(b: Batch): TimelineEvent[] {
  if (!b) return [];
  const base = Array.isArray(b.timeline) && b.timeline.length ? b.timeline.slice() : derivedTimeline(b);
  getBatchHarvests(b.id).forEach((h) =>
    base.push({
      id: 'h_' + h.id,
      type: 'harvested',
      at: String(h.harvested_at || '').slice(0, 10),
      flush: h.flush_number,
      harvest: true,
    }),
  );
  return base.sort(
    (x: TimelineEvent, y: TimelineEvent) =>
      (x.at || '').localeCompare(y.at || '') ||
      (MILESTONES[x.type] || MILESTONES.custom).order - (MILESTONES[y.type] || MILESTONES.custom).order,
  );
}
export function milestoneLabel(ev: Pick<TimelineEvent, 'type' | 'label' | 'flush'>, b: Batch): string {
  if (ev.type === 'inoculated') return isFruiting(b.stage) ? 'Started fruiting' : 'Inoculated';
  if (ev.type === 'harvested' && ev.flush) return 'Flush #' + ev.flush + ' harvested';
  if (ev.type === 'contaminated') return 'Contaminated' + (ev.label ? ' (' + ev.label + ')' : '');
  if (ev.type === 'custom' || ev.type === 'task') return ev.label || (MILESTONES[ev.type] || MILESTONES.custom).label;
  return (MILESTONES[ev.type] || MILESTONES.custom).label;
}
function firstEvent(b: Batch, type: string): TimelineEvent | null {
  return getTimeline(b).find((e) => e.type === type) || null;
}
export function colonizationDays(b: Batch): number | null {
  const c = firstEvent(b, 'colonized');
  if (!c || c.approx) return null;
  return Math.max(0, dayDiff(batchStart(b), c.at));
}
export function strainAvgColonization(strainId: string, stage: string) {
  const vals = state.batches
    .filter((x) => x.strain_id === strainId && x.stage === stage)
    .map(colonizationDays)
    .filter((v) => v !== null);
  if (!vals.length) return null;
  return {
    avg: Math.round(vals.reduce((s, v) => s + v, 0) / vals.length),
    n: vals.length,
  };
}
export function expectedNext(b: Batch) {
  if (b.status === 'contaminated') return null;
  const start = batchStart(b);
  if (isFruiting(b.stage)) {
    if (getBatchHarvests(b.id).length) return null;
    return {
      label: 'Est. first harvest',
      at: addDaysISO(start, strainFruitDays(b)),
    };
  }
  if (b.status === 'active') return { label: 'Est. colonized', at: addDaysISO(start, strainEstDays(b)) };
  return null;
}

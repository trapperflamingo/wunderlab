import { isFruiting, stageAbbr, stageLabel } from '../../lab/stages';

import { formatDate, todayISO } from '../../core/format';
import { html, joinHtml, type SafeHtml } from '../html';
import {
  MILESTONES,
  batchStart,
  colonizationDays,
  dayDiff,
  expectedNext,
  getTimeline,
  milestoneLabel,
  strainAvgColonization,
  strainEstDays,
} from '../../lab/timeline';
import { getAncestorTrail, getStrain } from '../../data/lookups';
import { svg } from '../icons';
import { Batch } from '../../core/types';

export function timelineCardHtml(b: Batch): SafeHtml {
  const evs = getTimeline(b);
  const start = batchStart(b);
  const exp = expectedNext(b);
  const avg = !isFruiting(b.stage) ? strainAvgColonization(b.strain_id, b.stage) : null;
  const s = getStrain(b.strain_id);
  const colDays = colonizationDays(b);
  const today = todayISO();
  const steps = evs.map((e, i) => {
    const m = MILESTONES[e.type] || MILESTONES.custom;
    const gap = i > 0 ? dayDiff(evs[i - 1].at, e.at) : null;
    const canDelete = !e.harvest && e.type !== 'inoculated';
    return html`${gap !== null && html`<div class="tl-gap mono">+${gap}d</div>`}
      <div class="tl-step${e.type === 'task' || e.type === 'custom' ? ' minor' : ''}">
        <span class="tl-dot" style="background:${m.color}"></span>
        <div class="tl-text">
          <div class="tl-label">${milestoneLabel(e, b)}</div>
          <div class="tl-date mono">
            ${formatDate(e.at)} · Day ${Math.max(0, dayDiff(start, e.at))}${e.approx ? ' · approx.' : ''}
          </div>
        </div>
        ${canDelete && html`<button class="icon-btn tl-del" title="Remove event" data-action="delete-timeline-event" data-batch="${b.id}" data-id="${e.id}">${svg('x', 'sm')}</button>`}
      </div>`;
  });
  const expected =
    exp &&
    html`<div class="tl-gap mono">
        ${dayDiff(today, exp.at) >= 0 ? 'in ' + dayDiff(today, exp.at) + 'd' : Math.abs(dayDiff(today, exp.at)) + 'd late'}
      </div>
      <div class="tl-step expected">
        <span class="tl-dot"></span>
        <div class="tl-text">
          <div class="tl-label">${exp.label}</div>
          <div class="tl-date mono">${formatDate(exp.at)} · Day ${dayDiff(start, exp.at)}</div>
        </div>
      </div>`;

  const trail = getAncestorTrail(b.id);
  const lineage =
    trail.length > 1 &&
    html`<div class="lineage-tl">
      <div class="field-label u-mb-6">Lineage timeline</div>
      <div class="row u-gap-6">
        ${trail.map((t, idx) => {
          const cd = colonizationDays(t);
          return html`<button
              class="lin-chip${t.id === b.id ? ' current' : ''}"
              data-action="open-batch-detail"
              data-id="${t.id}"
            >
              <span class="mono">${stageAbbr(t.stage)}</span>
              ${formatDate(batchStart(t))}${cd !== null ? ' · ' + cd + 'd' : ''}</button
            >${idx < trail.length - 1 && html`<span class="u-dim">→</span>`}`;
        })}
      </div>
      <div class="u-label u-muted u-mt-6">
        ${dayDiff(batchStart(trail[0]), today)} days since the first culture (${trail[0].batch_code}).
      </div>
    </div>`;

  const stats: SafeHtml[] = [];
  if (colDays !== null) stats.push(html`Colonized in <strong>${colDays} days</strong> (estimate ${strainEstDays(b)})`);
  if (avg && s)
    stats.push(
      html`Your ${s.strain_code} ${stageLabel(b.stage)} average: <strong>${avg.avg} days</strong> over ${avg.n}
        batch${avg.n === 1 ? '' : 'es'}`,
    );

  return html`<div class="card card-pad u-inset">
    <div class="row-between u-mb-10">
      <strong class="u-body">Stage timeline</strong
      ><span class="u-label u-muted">${stageLabel(b.stage)} · Day ${Math.max(0, dayDiff(start, today))}</span>
    </div>
    <div class="tl-track">${steps}${expected}</div>
    ${stats.length > 0 && html`<div class="u-label u-muted u-mt-10">${joinHtml(stats, ' · ')}</div>`}
    <form class="tl-form" data-form="timeline-event" data-id="${b.id}">
      <select id="tle-type" aria-label="Event" class="select select-sm">
        ${isFruiting(b.stage) ? html`<option value="pinning">Pins showing</option>` : html`<option value="colonized">Fully colonized</option>`}
        <option value="contaminated">Contaminated</option>
        <option value="custom">Other note</option></select
      ><input
        id="tle-date"
        aria-label="Date"
        type="date"
        class="input input-sm mono"
        value="${today}"
        max="${today}"
      /><input
        id="tle-label"
        aria-label="Details"
        class="input input-sm"
        placeholder="Details (optional)"
        maxlength="80"
      /><button type="submit" class="btn btn-emerald-soft btn-xs">${svg('plus', 'sm')} Log event</button>
    </form>
    ${lineage}
  </div>`;
}

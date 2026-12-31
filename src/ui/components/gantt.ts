import { isFruiting, stageAbbr } from '../../lab/stages';
import { firstPage, moreButton } from '../pager';

import { formatDate, todayISO } from '../../core/format';
import { html, type SafeHtml } from '../html';
import {
  MILESTONES,
  addDaysISO,
  batchStart,
  dayDiff,
  expectedNext,
  getTimeline,
  isBatchOpen,
  milestoneLabel,
} from '../../lab/timeline';
import { state } from '../../data/state';
import { view } from '../view';

/* ---------- Gantt-style timeline for the Genealogy view ---------- */
export function buildTimelineGanttHtml(): SafeHtml {
  const gf = view.genealogyFilter;
  const today = todayISO();
  const winStart = addDaysISO(today, -42),
    winEnd = addDaysISO(today, 21);
  const span = dayDiff(winStart, winEnd);
  const pct = (iso: string) => Math.max(0, Math.min(100, (dayDiff(winStart, iso) / span) * 100));
  const rows = state.batches
    .filter((b) => {
      if (gf.strainId !== 'all' && b.strain_id !== gf.strainId) return false;
      const evs = getTimeline(b);
      const last = evs.length ? evs[evs.length - 1].at : batchStart(b);
      return isBatchOpen(b) || last >= winStart;
    })
    .sort((a, c) => batchStart(a).localeCompare(batchStart(c)));
  if (!rows.length)
    return html`<div class="card"><div class="empty-state">No batches in the last six weeks.</div></div>`;

  const ticks = [];
  for (let d = 0; d <= span; d += 7) ticks.push(addDaysISO(winStart, d));
  const head = html`<div class="gantt-row gantt-head">
    <div class="gantt-label"></div>
    <div class="gantt-lane">
      ${ticks.map(
        (t) =>
          html`<span class="gantt-tick mono" style="left:${pct(t)}%">${formatDate(t).replace(/, \d{4}$/, '')}</span>`,
      )}
    </div>
  </div>`;

  const body = firstPage('timeline', rows, 60).map((b) => {
    const start = batchStart(b);
    const evs = getTimeline(b);
    const col = evs.find((e) => e.type === 'colonized');
    const con = evs.find((e) => e.type === 'contaminated');
    const lastH = evs.filter((e) => e.type === 'harvested').pop();
    const open = isBatchOpen(b);
    const end = con ? con.at : open ? today : lastH ? lastH.at : col ? col.at : evs[evs.length - 1].at;
    const segs: SafeHtml[] = [];
    const seg = (a: string, z: string, cls: string) => {
      if (z < winStart || a > winEnd) return;
      const L = pct(a),
        R = pct(z);
      segs.push(html`<span class="gantt-seg ${cls}" style="left:${L}%;width:${Math.max(0.8, R - L)}%"></span>`);
    };
    const colEnd = col ? col.at : end;
    seg(start, colEnd, isFruiting(b.stage) ? 'fruit' : 'colonizing');
    if (col && end > col.at) seg(col.at, end, isFruiting(b.stage) ? 'fruit' : 'colonized');
    const exp = open ? expectedNext(b) : null;
    if (exp && exp.at > today) seg(today, exp.at, 'expected');
    const marks = evs
      .filter((e) => e.type !== 'inoculated' && e.type !== 'task' && e.at >= winStart && e.at <= winEnd)
      .map(
        (e) =>
          html`<span
            class="gantt-mark"
            title="${milestoneLabel(e, b) + ' · ' + formatDate(e.at)}"
            style="left:${pct(e.at)}%;background:${(MILESTONES[e.type] || MILESTONES.custom).color}"
          ></span>`,
      );
    return html`<div class="gantt-row" data-key="${b.id}">
      <div class="gantt-label">
        <button class="btn-ghost btn-xs mono u-cyan u-bold u-pad-2-4" data-action="open-batch-detail" data-id="${b.id}">
          ${b.batch_code}</button
        ><span class="pill pill-slate u-label">${stageAbbr(b.stage)}</span>
      </div>
      <div class="gantt-lane">${segs}${marks}</div>
    </div>`;
  });

  return html`<div class="card">
    <div class="card-head">
      <h3 class="card-title">Stage timeline</h3>
      <div class="row gantt-legend">
        <span><i class="lgd colonizing"></i>Colonizing</span><span><i class="lgd colonized"></i>Colonized</span
        ><span><i class="lgd fruit"></i>Fruiting</span><span><i class="lgd expected"></i>Expected</span
        ><span><i class="lgd dot dot-amber"></i>Harvest</span><span><i class="lgd dot dot-red"></i>Contam</span>
      </div>
    </div>
    <div class="gantt-scroll">
      <div class="gantt">
        ${head}${body}<span
          class="gantt-today"
          style="left:calc(132px + (100% - 150px) * ${(pct(today) / 100).toFixed(4)})"
          ><span>Today</span></span
        >
      </div>
    </div>
    ${moreButton('timeline', rows.length, 60)}
  </div>`;
}

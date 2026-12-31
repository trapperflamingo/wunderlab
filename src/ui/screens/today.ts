// The phone's home screen: what needs doing in the lab today.
import type { TodayButton } from '../../data/prefs';
import { TODAY_BUTTON_INFO, todayButtons } from '../today-buttons';
import { formatDate, todayISO } from '../../core/format';
import { html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { getStrain } from '../../data/lookups';
import { state } from '../../data/state';
import { recentBatches } from '../../lab/recent';
import { isBatchOpen } from '../../lab/timeline';
import type { Batch } from '../../core/types';
import { getColonizationInfo } from '../components/badges';
import { svg } from '../icons';
import { todayTasksCardHtml } from './tasks';
import { openRisks, reasonText, type RiskLink } from '../../lab/contam-risk';
import { stageLabel } from '../../lab/stages';

function batchRow(b: Batch, note: string): SafeHtml {
  const s = getStrain(b.strain_id);
  return html`<button class="log-row" data-key="${b.id}" data-action="log-open" data-id="${b.id}">
    <strong class="mono">${b.batch_code}</strong><span>${(s ? s.strain_code + ' · ' : '') + note}</span>
  </button>`;
}

/** A batch that may share a relative's contamination: opens the batch, where it can be cleared. */
function riskRow(b: Batch, links: RiskLink[]): SafeHtml {
  const first = links[0];
  const more = links.length > 1 ? ' and ' + (links.length - 1) + ' more' : '';
  return html`<button class="log-row risk-row" data-key="${b.id}" data-action="open-batch-detail" data-id="${b.id}">
    <strong class="mono">${b.batch_code}</strong><span>${reasonText(first) + more}</span>
  </button>`;
}

const plural = (n: number, word: string, many = word + 's') => n + ' ' + (n === 1 ? word : many);

function todayHtml(): SafeHtml {
  const ready = state.batches
    .map((b) => ({ b, info: getColonizationInfo(b) }))
    .filter((x) => x.info && (x.info.stateType === 'check' || x.info.stateType === 'overdue'))
    .slice(0, 6);
  const recent = recentBatches().filter(isBatchOpen).slice(0, 4);
  const risks = [...openRisks()].slice(0, 6);
  const low = state.inventory_items.filter((i) => Number(i.stock_qty) <= Number(i.reorder_threshold));
  const open = state.batches.filter((b) => b.status === 'active' || b.status === 'colonized').length;
  const quick = (id: TodayButton) => {
    const b = TODAY_BUTTON_INFO[id];
    return html`<button class="log-btn quick-btn" ${b.attrs} data-quick="${id}">
      ${svg(b.icon)}<span>${b.label}</span>
    </button>`;
  };
  const list = (title: string, rows: SafeHtml[]) =>
    rows.length > 0 &&
    html`<div class="card card-pad">
      <div class="field-label">${title}</div>
      <div class="log-list">${rows}</div>
    </div>`;
  return html`<div class="today-screen">
    <div>
      <h2 class="page-title">Today</h2>
      <p class="page-sub">${formatDate(todayISO())} · ${plural(open, 'open batch', 'open batches')}</p>
    </div>
    <div class="quick-grid">${todayButtons().map(quick)}</div>
    ${list(
      'May be at risk of contamination',
      risks.map(([, links]) => riskRow(links[0].batch, links)),
    )}
    ${todayTasksCardHtml()}
    ${list(
      'Ready to check',
      ready.map((x) =>
        batchRow(
          x.b,
          x.info!.stateType === 'overdue'
            ? x.info!.overdueBy + ' days past estimate'
            : 'Day ' + x.info!.daysElapsed + ' of ' + x.info!.est,
        ),
      ),
    )}
    ${list(
      'Recently logged',
      recent.map((b) => batchRow(b, stageLabel(b.stage) + ' · ' + b.status)),
    )}
    ${
      low.length > 0 &&
      html`<button class="card card-pad today-low" data-action="nav" data-view="inventory">
        <strong>${plural(low.length, 'item')} low on stock</strong><span>${low.map((i) => i.name).join(', ')}</span>
      </button>`
    }
  </div>`;
}

export function renderToday(el: HTMLElement): void {
  drawScreen(el, todayHtml());
}

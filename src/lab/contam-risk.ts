// Contamination warnings along a batch's lineage. When a batch is marked
// contaminated, the batches most likely to share the problem are its
// relatives that are still going: those from the same parent batch or the
// same culture, batches made from it, and its own parent. Each can be checked
// and marked clean, which clears the warning on that batch.
import type { Batch } from '../core/types';
import { daysAgoISO } from '../core/format';
import { memo } from '../data/memo';
import { state } from '../data/state';
import { getCulture } from './cultures-recipes';

/** Contaminations marked within this many days raise warnings. */
export const RISK_DAYS = 30;

type RiskReason = 'sibling' | 'culture' | 'descendant' | 'parent';

export interface RiskLink {
  /** The batch that may be at risk. */
  batch: Batch;
  /** The contaminated batch it is related to. */
  source: Batch;
  reason: RiskReason;
  /** When the source was marked contaminated (YYYY-MM-DD…). */
  since: string;
}

/** When a batch was marked contaminated: its timeline's last such event, else its last edit. */
export function contaminatedAt(b: Batch): string | null {
  if (b.status !== 'contaminated') return null;
  const ev = (b.timeline || []).filter((e) => e.type === 'contaminated').pop();
  return String((ev && ev.at) || b.updated_at || b.created_at || '') || null;
}

/** Still going: neither contaminated nor deleted. */
const going = (b: Batch) => b.status !== 'contaminated';

function children(): Map<string, Batch[]> {
  return memo('riskChildren', [state.batches], () => {
    const m = new Map<string, Batch[]>();
    for (const b of state.batches)
      if (b.parent_batch_id) {
        const list = m.get(b.parent_batch_id) || [];
        list.push(b);
        m.set(b.parent_batch_id, list);
      }
    return m;
  });
}

/** Batches still going that may share a contaminated batch's problem, each with why. */
export function relativesAtRisk(source: Batch): RiskLink[] {
  const since = contaminatedAt(source);
  if (!since) return [];
  const out = new Map<string, RiskLink>();
  const add = (batch: Batch | undefined, reason: RiskReason) => {
    if (!batch || batch.id === source.id || !going(batch) || out.has(batch.id)) return;
    out.set(batch.id, { batch, source, reason, since });
  };
  const kids = children();
  // Made from it, at any depth.
  const queue = [...(kids.get(source.id) || [])];
  const seen = new Set<string>([source.id]);
  while (queue.length) {
    const b = queue.shift() as Batch;
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    add(b, 'descendant');
    queue.push(...(kids.get(b.id) || []));
  }
  if (source.parent_batch_id) {
    add(
      state.batches.find((b) => b.id === source.parent_batch_id),
      'parent',
    );
    for (const b of kids.get(source.parent_batch_id) || []) add(b, 'sibling');
  }
  if (source.culture_id) for (const b of state.batches) if (b.culture_id === source.culture_id) add(b, 'culture');
  return [...out.values()];
}

/** Contaminated batches recent enough to raise warnings. */
function recentContaminations(): Batch[] {
  const from = daysAgoISO(RISK_DAYS);
  return state.batches.filter((b) => {
    const at = contaminatedAt(b);
    return !!at && at.slice(0, 10) >= from;
  });
}

/**
 * Whether a batch was checked after its relative was marked contaminated.
 * Contamination dates are days; on the same day, the check must come after
 * the contaminated batch was last saved.
 */
function checkedSince(checked: string | null | undefined, link: RiskLink): boolean {
  if (!checked) return false;
  const day = checked.slice(0, 10);
  const since = link.since.slice(0, 10);
  if (day !== since) return day > since;
  return checked >= String(link.source.updated_at || '');
}

/** Every warning still open, by batch: links from recent contaminations the batch hasn't been checked since. */
export function openRisks(): Map<string, RiskLink[]> {
  return memo('openRisks', [state.batches], () => {
    const m = new Map<string, RiskLink[]>();
    for (const source of recentContaminations())
      for (const link of relativesAtRisk(source)) {
        if (checkedSince(link.batch.risk_checked_at, link)) continue;
        const list = m.get(link.batch.id) || [];
        list.push(link);
        m.set(link.batch.id, list);
      }
    return m;
  });
}

/** Open warnings for one batch. */
export function risksFor(batchId: string): RiskLink[] {
  return openRisks().get(batchId) || [];
}

/** Plain words for why a batch is at risk, naming the shared parent or culture where there is one. */
export function reasonText(link: RiskLink): string {
  switch (link.reason) {
    case 'descendant':
      return 'made from ' + link.source.batch_code;
    case 'parent':
      return 'the source of ' + link.source.batch_code;
    case 'sibling': {
      const p = state.batches.find((b) => b.id === link.source.parent_batch_id);
      return 'same parent' + (p ? ' (' + p.batch_code + ')' : '') + ' as ' + link.source.batch_code;
    }
    case 'culture': {
      const c = getCulture(link.source.culture_id);
      return 'same culture' + (c ? ' (' + c.code + ')' : '') + ' as ' + link.source.batch_code;
    }
  }
}

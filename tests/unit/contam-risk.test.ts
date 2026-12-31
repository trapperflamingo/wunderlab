import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import { daysAgoISO, todayISO } from '../../src/core/format';
import { openRisks, reasonText, relativesAtRisk, risksFor } from '../../src/lab/contam-risk';
import type { Batch } from '../../src/core/types';

const batch = (id: string, extra: Partial<Batch> = {}): Batch =>
  ({
    id,
    batch_code: id.toUpperCase(),
    parent_batch_id: null,
    strain_id: 's1',
    stage: 'grain',
    generation: 1,
    status: 'active',
    created_at: daysAgoISO(20),
    updated_at: daysAgoISO(5) + 'T10:00:00.000Z',
    ...extra,
  }) as Batch;
const contaminated = (id: string, daysAgo: number, extra: Partial<Batch> = {}) =>
  batch(id, {
    status: 'contaminated',
    timeline: [{ id: 'e' + id, type: 'contaminated', at: daysAgoISO(daysAgo) }],
    updated_at: daysAgoISO(daysAgo) + 'T10:00:00.000Z',
    ...extra,
  });

beforeEach(() => {
  state.batches = [
    batch('p'), // a grain jar still going: the source of a, b and c
    contaminated('a', 2, { parent_batch_id: 'p', culture_id: 'lc1' }),
    batch('b', { parent_batch_id: 'p' }),
    batch('c', { parent_batch_id: 'p', status: 'contaminated' }), // already contaminated: no warning
    batch('d', { culture_id: 'lc1' }),
    batch('e', { parent_batch_id: 'a' }),
    batch('f', { parent_batch_id: 'e', status: 'harvested' }),
    contaminated('old', 60), // too long ago to warn
    batch('g', { parent_batch_id: 'old' }),
    batch('h'), // unrelated
  ];
});

describe('contamination warnings', () => {
  it('find the relatives still going, with why', () => {
    const links = relativesAtRisk(state.batches[1]);
    expect(Object.fromEntries(links.map((l) => [l.batch.id, l.reason]))).toEqual({
      e: 'descendant',
      f: 'descendant',
      p: 'parent',
      b: 'sibling',
      d: 'culture',
    });
  });
  it('only recent contaminations warn, and unrelated batches never do', () => {
    expect([...openRisks().keys()].sort()).toEqual(['b', 'd', 'e', 'f', 'p']);
    expect(risksFor('g')).toEqual([]);
    expect(risksFor('h')).toEqual([]);
  });
  it('say why in plain words', () => {
    const [b] = risksFor('b');
    expect(reasonText(b)).toBe('same parent (P) as A');
    state.cultures = [{ id: 'lc1', code: 'LC-07' } as never];
    expect(reasonText(risksFor('d')[0])).toBe('same culture (LC-07) as A');
    expect(reasonText(risksFor('e')[0])).toBe('made from A');
    expect(reasonText(risksFor('p')[0])).toBe('the source of A');
  });
  it('a batch checked clean after the contamination stops warning', () => {
    state.batches = state.batches.map((x) =>
      x.id === 'b' ? { ...x, risk_checked_at: todayISO() + 'T23:59:59.000Z' } : x,
    );
    expect(risksFor('b')).toEqual([]);
    // Checked before it: still warns.
    state.batches = state.batches.map((x) =>
      x.id === 'd' ? { ...x, risk_checked_at: daysAgoISO(4) + 'T09:00:00.000Z' } : x,
    );
    expect(risksFor('d')).toHaveLength(1);
  });
  it('on the same day, a check counts only if it came after the contamination was saved', () => {
    state.batches = state.batches.map((x) =>
      x.id === 'b' ? { ...x, risk_checked_at: daysAgoISO(2) + 'T09:00:00.000Z' } : x,
    );
    expect(risksFor('b')).toHaveLength(1);
    state.batches = state.batches.map((x) =>
      x.id === 'b' ? { ...x, risk_checked_at: daysAgoISO(2) + 'T11:00:00.000Z' } : x,
    );
    expect(risksFor('b')).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { planMerge } from '../../src/core/merge';

const s = (id: string, updated_at?: string, name = id) => ({ id, updated_at, species: name, strain_code: name });

describe('merging another device’s records', () => {
  it('adds records that are new here', () => {
    const plan = planMerge({ strains: [] }, { strains: [s('a', '2026-01-01T00:00:00Z')] } as any, ['strains']);
    expect(plan.puts.map((p) => p.record.id)).toEqual(['a']);
  });
  it('takes the incoming copy only when it was edited later', () => {
    const local = { strains: [s('a', '2026-01-02T00:00:00Z', 'mine'), s('b', '2026-01-01T00:00:00Z', 'mine')] } as any;
    const incoming = {
      strains: [s('a', '2026-01-01T00:00:00Z', 'theirs'), s('b', '2026-01-03T00:00:00Z', 'theirs')],
    } as any;
    const plan = planMerge(local, incoming, ['strains']);
    expect(plan.puts.map((p) => p.record.id)).toEqual(['b']);
    expect(plan.kept).toBe(1);
  });
  it('keeps the copy here when neither has an edit time', () => {
    const plan = planMerge({ strains: [s('a')] } as any, { strains: [s('a', undefined, 'theirs')] } as any, [
      'strains',
    ]);
    expect(plan.puts).toEqual([]);
  });
  it('applies a deletion made after the last edit here', () => {
    const local = { strains: [s('a', '2026-01-01T00:00:00Z')] } as any;
    const incoming = {
      trash: [{ id: 'strains.a', store: 'strains', record: s('a'), deleted_at: '2026-01-05T00:00:00Z' }],
    } as any;
    expect(planMerge(local, incoming, ['strains']).deletes).toEqual([{ store: 'strains', id: 'a' }]);
  });
  it('ignores a deletion older than the edit here', () => {
    const local = { strains: [s('a', '2026-01-09T00:00:00Z')] } as any;
    const incoming = {
      trash: [{ id: 'strains.a', store: 'strains', record: s('a'), deleted_at: '2026-01-05T00:00:00Z' }],
    } as any;
    expect(planMerge(local, incoming, ['strains']).deletes).toEqual([]);
  });
});

describe('deletions made here', () => {
  it('are not undone by an older copy from a transfer file', () => {
    const local = {
      strains: [],
      trash: [{ id: 'strains.a', store: 'strains', record: s('a'), deleted_at: '2026-01-05T00:00:00.000Z' }],
    } as any;
    const incoming = { strains: [s('a', '2026-01-02T00:00:00.000Z')] } as any;
    const plan = planMerge(local, incoming, ['strains']);
    expect(plan.puts).toEqual([]);
    expect(plan.kept).toBe(1);
  });
  it('give way to a copy edited after the deletion', () => {
    const local = {
      strains: [],
      trash: [{ id: 'strains.a', store: 'strains', record: s('a'), deleted_at: '2026-01-05T00:00:00.000Z' }],
    } as any;
    const incoming = { strains: [s('a', '2026-01-06T00:00:00.000Z')] } as any;
    expect(planMerge(local, incoming, ['strains']).puts.length).toBe(1);
  });
});

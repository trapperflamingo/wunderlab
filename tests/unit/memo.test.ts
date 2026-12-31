import { describe, expect, it } from 'vitest';
import { findById, groupBy, memo } from '../../src/data/memo';

describe('caches that follow the data', () => {
  it('finds by id, and sees records added or edited in place', () => {
    const list = [
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ];
    expect(findById(list, 'b')?.n).toBe(2);
    list.push({ id: 'c', n: 3 });
    expect(findById(list, 'c')?.n).toBe(3);
    list[0] = { id: 'z', n: 9 };
    expect(findById(list, 'a')).toBeNull();
    expect(findById(list, 'z')?.n).toBe(9);
    expect(findById(list, null)).toBeNull();
  });
  it('groups by a field and rebuilds for a new list', () => {
    const one = [
      { id: '1', batch_id: 'x' },
      { id: '2', batch_id: 'y' },
      { id: '3', batch_id: 'x' },
    ];
    expect(
      groupBy(one, 'batch_id')
        .get('x')
        ?.map((r) => r.id),
    ).toEqual(['1', '3']);
    const two = [...one, { id: '4', batch_id: 'x' }];
    expect(groupBy(two, 'batch_id').get('x')).toHaveLength(3);
  });
  it('reuses a result until one of its lists is replaced', () => {
    let runs = 0;
    const a = [1, 2];
    const f = () => memo('t', [a], () => ++runs);
    f();
    f();
    expect(runs).toBe(1);
    a.push(3);
    f();
    expect(runs).toBe(2);
    memo('t', [[1]], () => ++runs);
    expect(runs).toBe(3);
  });
});

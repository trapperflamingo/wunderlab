import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import {
  allItems,
  checkList,
  contamKey,
  itemColor,
  itemLabel,
  newKey,
  usageCounts,
  visibleItems,
} from '../../src/lab/lists';
import type { LabList } from '../../src/core/types';

beforeEach(() => {
  state.lab_lists = [];
  state.batches = [];
  state.photos = [];
  state.inventory_items = [];
});

describe('lab lists', () => {
  it('use the built-in list until the lab has its own', () => {
    expect(visibleItems('stock_categories').map((i) => i.key)).toEqual(['substrate', 'grain', 'agar', 'consumable']);
    expect(itemLabel('photo_categories', 'lab')).toBe('Lab');
  });

  it('show renamed labels for keys records already store, and keep hidden items readable', () => {
    state.lab_lists = [
      {
        id: 'contamination_types',
        items: [
          { key: 'Trichoderma', label: 'Green mould' },
          { key: 'Cobweb', label: 'Cobweb', hidden: true },
          { key: 'Lipstick', label: 'Lipstick mould' },
        ],
      } as LabList,
    ];
    expect(itemLabel('contamination_types', 'Trichoderma')).toBe('Green mould');
    expect(visibleItems('contamination_types').map((i) => i.key)).toEqual(['Trichoderma', 'Lipstick']);
    expect(itemLabel('contamination_types', 'Cobweb')).toBe('Cobweb');
    // Removed from the lab's list but in old records: the built-in label still shows.
    expect(itemLabel('contamination_types', 'Bacterial')).toBe('Bacterial');
    // Unknown values show as written.
    expect(itemLabel('stock_categories', 'spores')).toBe('Spores');
  });

  it("count a batch under the lab's own type, or fold common spellings", () => {
    state.lab_lists = [{ id: 'contamination_types', items: [{ key: 'lipstick', label: 'Lipstick' }] } as LabList];
    expect(contamKey('lipstick')).toBe('lipstick');
    expect(contamKey('green mold')).toBe('Trichoderma');
    expect(contamKey('')).toBe('');
  });

  it('count how many records use each item', () => {
    state.photos = [{ category: 'harvest' }, { category: 'harvest' }, { category: 'lab' }] as never;
    expect(usageCounts('photo_categories').get('harvest')).toBe(2);
  });

  it('give new items unique keys and refuse bad lists', () => {
    expect(newKey('  Spawn  bags <b> ', ['spawn bags b'])).toBe('Spawn bags b 2');
    expect(newKey('Rye', ['Oats'])).toBe('Rye');
    expect(checkList([{ key: 'a', label: 'A', hidden: true }])).toContain('Keep at least one item visible.');
    expect(
      checkList([
        { key: 'a', label: 'A' },
        { key: 'b', label: 'a' },
      ]),
    ).toContain('"a" is in the list twice.');
    expect(checkList([{ key: 'a', label: ' ' }])).toContain('Every item needs a name.');
    expect(checkList([{ key: 'a', label: 'A' }])).toEqual([]);
  });

  it('only allow the theme colours', () => {
    state.lab_lists = [{ id: 'photo_categories', items: [{ key: 'x', label: 'X', color: 'red;}' }] } as LabList];
    expect(itemColor('photo_categories', 'x')).toBe('slate');
    expect(allItems('photo_categories')).toHaveLength(1);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import { memStorage, safeStorage } from '../../src/data/persist-bridge';
import {
  forgetListDrafts,
  DRAFTS_KEY,
  changedElsewhere,
  discardDraft,
  draftOf,
  drafts,
  isDirty,
  keepDrafts,
  unsavedLists,
} from '../../src/lab/list-drafts';
import type { LabList } from '../../src/core/types';

/** As after a reload: nothing in memory, only what the device kept. */
const reload = () => {
  forgetListDrafts();
};

beforeEach(() => {
  for (const k of Object.keys(memStorage)) delete memStorage[k];
  state.lab_lists = [];
  reload();
});

describe('settings drafts', () => {
  it('are kept on the device and come back after a reload', () => {
    draftOf('stock_categories').items[1].label = 'Spawn grain';
    keepDrafts();
    reload();
    expect(drafts().stock_categories?.items[1].label).toBe('Spawn grain');
    expect(unsavedLists()).toEqual(['stock_categories']);
  });

  it('are forgotten once they match the saved list again', () => {
    const d = draftOf('stock_categories');
    d.items[1].label = 'Spawn grain';
    keepDrafts();
    d.items[1].label = 'Grain';
    keepDrafts();
    expect(memStorage[DRAFTS_KEY]).toBeUndefined();
    expect(isDirty('stock_categories')).toBe(false);
  });

  it('notice when the list changed on another device after editing started', () => {
    draftOf('stock_categories').items[0].label = 'Bulk';
    keepDrafts();
    expect(changedElsewhere('stock_categories')).toBe(false);
    // Another device saves its own change, which arrives by sync.
    state.lab_lists = [{ id: 'stock_categories', items: [{ key: 'grain', label: 'Grains' }] } as LabList];
    expect(changedElsewhere('stock_categories')).toBe(true);
    discardDraft('stock_categories');
    expect(unsavedLists()).toEqual([]);
  });

  it('drop damaged drafts without touching saved lists', () => {
    safeStorage.set(DRAFTS_KEY, '{"stock_categories":{"items":"nope","base":"[]"},"photo_categories":');
    expect(drafts()).toEqual({});
    reload();
    safeStorage.set(DRAFTS_KEY, JSON.stringify({ stock_categories: { items: [{ key: 1, label: 'x' }], base: '[]' } }));
    expect(drafts()).toEqual({});
  });
});

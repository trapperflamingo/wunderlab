// Cleaning damaged records, clocks that are wrong, and replacing the whole lab.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { planMerge } from '../../src/core/merge';
import type { BaseRecord, LabData, StoreName } from '../../src/core/types';
import { scrubList } from '../../src/data/sanitize';
import { editTime } from '../../src/core/edit-time';
import { StoreDB } from '../../src/data/store';
import * as demo from '../../src/lab/demo-data';

const DAY = 24 * 3600 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

describe('cleaning records', () => {
  it('leaves sound ones exactly as they are', () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
    const sound: Partial<Record<StoreName, unknown[]>> = {
      strains: demo.demoStrains(),
      inventory_items: demo.demoStock(),
      batches: demo.demoBatches(),
      harvests: demo.demoHarvests(),
      notes: demo.demoNotes(),
      tasks: demo.demoTasks(),
      cultures: demo.demoCultures(),
      recipes: demo.demoRecipes(),
    };
    const { docs } = JSON.parse(readFileSync('tests/fixtures/legacy-shared-lab.json', 'utf8'));
    for (const [k, v] of Object.entries(docs)) {
      const store = k.split('/')[0] as StoreName;
      if (store !== ('meta' as string)) (sound[store] ??= []).push(v);
    }
    for (const [store, list] of Object.entries(sound)) {
      expect(scrubList(list, store as StoreName), store).toEqual(list);
      const deleted = list.map((r) => ({
        id: store + '.' + (r as BaseRecord).id,
        store,
        record: r,
        deleted_at: '2026-12-01T00:00:00.000Z',
      }));
      if (!['trash', 'stock_log', 'lab_lists'].includes(store)) expect(scrubList(deleted, 'trash')).toEqual(deleted);
    }
  });
  it('mends what is wrong and keeps the rest', () => {
    const [b] = scrubList(
      [
        {
          id: 'b',
          batch_code: 7,
          stage: null,
          status: 'active',
          created_at: 'soon',
          timeline: [null, { type: 'x' }, { type: 'pinning', at: '2026-01-02' }],
          custom: { a: 1, b: {} },
        },
      ],
      'batches',
    ) as unknown as Record<string, unknown>[];
    expect(b).toEqual({
      id: 'b',
      batch_code: '7',
      stage: '',
      status: 'active',
      timeline: [{ type: 'pinning', at: '2026-01-02' }],
      custom: { a: 1 },
    });
    expect(scrubList([{ id: 't', store: 'nope', record: { id: 'x' } }, { id: 5 }, []], 'trash')).toEqual([]);
  });
});

describe('a clock that is wrong', () => {
  const lab = (updated_at: string, species: string) =>
    ({
      strains: scrubList([{ id: 'a', strain_code: 'A', species, updated_at }], 'strains'),
    }) as unknown as Partial<LabData>;
  it('does not let a record dated ahead win over a newer edit', () => {
    expect(planMerge(lab(inDays(0), 'mine'), lab('2099-01-01T00:00:00.000Z', 'theirs'), ['strains']).puts).toEqual([]);
    expect(planMerge(lab('2099-01-01T00:00:00.000Z', 'mine'), lab(inDays(0), 'theirs'), ['strains']).puts).toHaveLength(
      1,
    );
    // A few hours out is ordinary and still counts.
    expect(planMerge(lab(inDays(0), 'mine'), lab(inDays(0.2), 'theirs'), ['strains']).puts).toHaveLength(1);
  });
  it('gives every edit a later time than the one before', () => {
    const ahead = inDays(0.1);
    expect(editTime(ahead) > ahead).toBe(true);
    expect(Math.abs(Date.parse(editTime('2099-01-01T00:00:00.000Z')) - Date.now())).toBeLessThan(5000);
    expect(Math.abs(Date.parse(editTime()) - Date.now())).toBeLessThan(5000);
  });
});

describe('replacing the lab', () => {
  beforeEach(async () => StoreDB.clearAll());
  it('swaps every record, taking the last of two with the same id', async () => {
    await StoreDB.put('notes', { id: 'old', title: 'Old' } as BaseRecord);
    await StoreDB.replaceAll({
      strains: [
        { id: 's', v: 1 },
        { id: 's', v: 2 },
      ] as unknown as BaseRecord[],
    });
    expect(StoreDB.list('notes')).toEqual([]);
    expect(StoreDB.list('strains')).toEqual([{ id: 's', v: 2 }]);
  });
});

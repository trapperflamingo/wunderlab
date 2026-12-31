import { beforeEach, describe, expect, it } from 'vitest';
import { UNIT_KEY } from '../../src/core/constants';
import { memStorage, safeStorage } from '../../src/data/persist-bridge';
import { PREFS_KEY, cleanPrefs, prefs, reloadPrefs, resetPrefs, setAllUnits, setPrefs } from '../../src/data/prefs';
import { formatVolume, formatWeight, stockAmounts, unitSummary } from '../../src/lab/units';
import type { InventoryItem } from '../../src/core/types';

beforeEach(() => {
  for (const k of Object.keys(memStorage)) delete memStorage[k];
  reloadPrefs();
});

describe('device preferences', () => {
  it("start from the old single unit choice and today's layout", () => {
    safeStorage.set(UNIT_KEY, 'metric');
    reloadPrefs();
    expect(prefs()).toMatchObject({
      startView: 'auto',
      todayButtons: ['log', 'harvest', 'photo', 'note'],
      units: { weight: 'metric', volume: 'metric', temperature: 'C' },
    });
    expect(prefs().cards.map((c) => c.id)).toEqual([
      'photos',
      'tasks',
      'totals',
      'contamination',
      'strains',
      'fields',
      'harvests',
    ]);
  });

  it('are kept on the device and read back after a reload', () => {
    setPrefs((p) => {
      p.startView = 'log';
      p.todayButtons = ['harvest', 'stock'];
      p.cards = [{ id: 'harvests' }, { id: 'totals', hidden: true }];
    });
    reloadPrefs();
    expect(prefs().startView).toBe('log');
    expect(prefs().todayButtons).toEqual(['harvest', 'stock']);
    // Order kept; cards not listed are added at the end, shown.
    expect(prefs().cards.slice(0, 3)).toEqual([{ id: 'harvests' }, { id: 'totals', hidden: true }, { id: 'photos' }]);
    expect(JSON.parse(memStorage[PREFS_KEY]).startView).toBe('log');
  });

  it('ignore anything unknown or damaged', () => {
    const p = cleanPrefs({
      startView: 'nowhere',
      todayButtons: ['log', 'log', 'rocket', 'note', 'photo', 'harvest', 'task', 'culture', 'stock'],
      cards: [{ id: 'x' }, 'junk', { id: 'strains', hidden: 1 }],
      units: { weight: 'stone', volume: 'imperial', temperature: 'K' },
    });
    expect(p.startView).toBe('auto');
    expect(p.todayButtons).toEqual(['log', 'note', 'photo', 'harvest', 'task', 'culture']);
    expect(p.cards[0]).toEqual({ id: 'strains', hidden: true });
    expect(p.units.volume).toBe('imperial');
    safeStorage.set(PREFS_KEY, '{oops');
    reloadPrefs();
    expect(prefs().startView).toBe('auto');
  });

  it('let weight and volume use different systems', () => {
    setPrefs((p) => {
      p.units = { weight: 'metric', volume: 'imperial', temperature: 'C' };
    });
    expect(unitSummary()).toBe('Mixed');
    expect(formatWeight(1500)).toBe('1.5 kg');
    expect(formatVolume(1000)).toBe('33.8 fl oz');
    const water = { unit: 'L', stock_qty: 10, reorder_threshold: 2, cost_per_unit: 1 } as InventoryItem;
    // Stock items stay in their own unit whatever the device's units are.
    expect(stockAmounts(water).unit).toBe('L');
    const grain = { unit: 'lb', stock_qty: 10, reorder_threshold: 2, cost_per_unit: 1 } as InventoryItem;
    expect(stockAmounts(grain)).toMatchObject({ unit: 'lb', stock_qty: 10 });
    setAllUnits('imperial');
    expect(prefs().units).toEqual({ weight: 'imperial', volume: 'imperial', temperature: 'F' });
    expect(safeStorage.get(UNIT_KEY, '')).toBe('imperial');
    resetPrefs();
    expect(prefs().startView).toBe('auto');
  });
});

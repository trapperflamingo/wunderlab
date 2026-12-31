import { beforeEach, describe, expect, it } from 'vitest';
import { cleanTyped, convertUnit, fromBase, storeRound, toBase, typedMatches } from '../../src/core/measure';
import { amountText } from '../../src/lab/units';
import { memStorage, safeStorage } from '../../src/data/persist-bridge';
import { UNIT_KEY } from '../../src/core/constants';
import {
  boxUnit,
  boxUnitCount,
  cleanPrefs,
  deviceRegion,
  forgetBoxUnits,
  prefs,
  regionUnits,
  rememberBoxUnit,
  reloadPrefs,
  setAllUnits,
} from '../../src/data/prefs';
import { cleanFields, valueText } from '../../src/lab/custom-fields';
import type { CustomField } from '../../src/core/types';

beforeEach(() => {
  for (const k of Object.keys(memStorage)) delete memStorage[k];
  reloadPrefs();
});

describe('converting units', () => {
  it('weights, volumes and temperatures go to g, mL and °C and back', () => {
    expect(toBase(1, 'lb')).toBeCloseTo(453.59237);
    expect(toBase(16, 'oz')).toBeCloseTo(453.59237);
    expect(toBase(1.5, 'kg')).toBe(1500);
    expect(toBase(1, 'cup')).toBeCloseTo(236.588);
    expect(toBase(212, '°F')).toBeCloseTo(100);
    expect(fromBase(100, '°F')).toBe(212);
    expect(fromBase(1000, 'fl oz')).toBe(33.8);
    expect(fromBase(1234.5678, 'kg')).toBe(1.235);
  });
  it('switching a box converts the amount', () => {
    expect(convertUnit(16, 'oz', 'lb')).toBe(1);
    expect(convertUnit(1, 'lb', 'g')).toBe(453.6);
    expect(convertUnit(500, 'mL', 'L')).toBe(0.5);
    expect(convertUnit(20, '°C', '°F')).toBe(68);
    expect(convertUnit(5, 'g', 'mL')).toBeNaN();
    expect(toBase(5, 'stone')).toBeNaN();
  });
  it('stores two decimals', () => {
    expect(storeRound(453.59237, 'weight')).toBe(453.59);
    expect(storeRound(37.777, 'temperature')).toBe(37.8);
  });
});

describe('remembered box units', () => {
  it('a box keeps the unit it was switched to', () => {
    expect(boxUnit('harvest.wet')).toBeNull();
    rememberBoxUnit('harvest.wet', 'lb');
    rememberBoxUnit('recipe.water', 'L');
    reloadPrefs();
    expect(boxUnit('harvest.wet')).toBe('lb');
    expect(boxUnitCount()).toBe(2);
  });
  it('changing the device units forgets them, by kind or all', () => {
    rememberBoxUnit('harvest.wet', 'lb');
    rememberBoxUnit('recipe.water', 'L');
    forgetBoxUnits('weight');
    expect(boxUnit('harvest.wet')).toBeNull();
    expect(boxUnit('recipe.water')).toBe('L');
    setAllUnits('metric');
    expect(boxUnitCount()).toBe(0);
  });
  it('unknown units and odd names are dropped', () => {
    rememberBoxUnit('harvest.wet', 'stone');
    rememberBoxUnit('<b>', 'g');
    expect(boxUnitCount()).toBe(0);
    expect(cleanPrefs({ boxUnits: { 'a.b': 'kg', 'c.d': 'parsec', 'e f': 'g' } }).boxUnits).toEqual({ 'a.b': 'kg' });
  });
});

describe('number fields that measure something', () => {
  const field = (extra: Record<string, unknown>) =>
    cleanFields([{ id: 'cftemp1', target: 'batches', type: 'number', label: 'Room', ...extra }])[0] as CustomField;
  it('keep the measure and drop a free-text unit', () => {
    expect(field({ measure: 'temperature', unit: 'C' })).toMatchObject({ measure: 'temperature' });
    expect(field({ measure: 'temperature', unit: 'C' }).unit).toBeUndefined();
    expect(field({ measure: 'nope', unit: '%' })).toMatchObject({ unit: '%' });
    expect(field({ measure: 'nope', unit: '%' }).measure).toBeUndefined();
  });
  it('show stored values in the device units', () => {
    setAllUnits('imperial');
    expect(valueText(field({ measure: 'temperature' }), 24)).toBe('75.2 °F');
    expect(valueText(field({ measure: 'weight' }), 907.18)).toBe('2 lb');
    setAllUnits('metric');
    expect(valueText(field({ measure: 'temperature' }), 24)).toBe('24 °C');
    expect(valueText(field({ measure: 'volume' }), 1500)).toBe('1.5 L');
  });
});

describe('starting units on a new device', () => {
  it('come from the region in the language setting', () => {
    expect(deviceRegion(['en-US'])).toBe('US');
    expect(deviceRegion(['en', 'fr-CA'])).toBe('CA');
    expect(deviceRegion(['nonsense!!', 'de-DE'])).toBe('DE');
    expect(deviceRegion(['en'])).toBeNull();
    expect(regionUnits('US')).toEqual({ weight: 'imperial', temperature: 'F' });
    expect(regionUnits('GB')).toEqual({ weight: 'metric', temperature: 'C' });
    expect(regionUnits('BS')).toEqual({ weight: 'metric', temperature: 'F' });
    expect(regionUnits(null)).toEqual({ weight: 'metric', temperature: 'C' });
  });
  it('a choice made before keeps winning over the region', () => {
    safeStorage.set(UNIT_KEY, 'metric');
    reloadPrefs();
    expect(prefs().units).toEqual({ weight: 'metric', volume: 'metric', temperature: 'C' });
  });
});

describe('amounts kept as typed', () => {
  it('show as typed, with the device units after them when they differ', () => {
    setAllUnits('metric');
    expect(amountText(907.18, 'weight', { v: 2, u: 'lb' })).toBe('2 lb (907 g)');
    expect(amountText(1500, 'weight', { v: 1.5, u: 'kg' })).toBe('1.5 kg');
    expect(amountText(2000, 'volume', { v: 2, u: 'L' })).toBe('2 L');
    expect(amountText(24, 'temperature', { v: 75.2, u: '°F' })).toBe('75.2 °F (24 °C)');
    setAllUnits('imperial');
    expect(amountText(907.18, 'weight', { v: 2, u: 'lb' })).toBe('2 lb');
    expect(amountText(500, 'weight', { v: 500, u: 'g' })).toBe('500 g (1.1 lb)');
  });
  it('fall back to the device units when the note no longer fits the stored amount', () => {
    setAllUnits('metric');
    expect(amountText(1200, 'weight', { v: 2, u: 'lb' })).toBe('1.2 kg');
    expect(amountText(907.18, 'volume', { v: 2, u: 'lb' })).toBe('907 mL');
    expect(amountText(500, 'weight', null)).toBe('500 g');
    expect(typedMatches({ v: 2, u: 'stone' }, 12700)).toBe(false);
  });
  it('are cleaned when read', () => {
    expect(
      cleanTyped({ wet_weight_g: { v: '2', u: 'lb' }, bad: { v: 1, u: 'parsec' }, 'no good': { v: 1, u: 'g' } }),
    ).toEqual({
      wet_weight_g: { v: 2, u: 'lb' },
    });
    expect(cleanTyped({})).toBeUndefined();
    expect(cleanTyped('x')).toBeUndefined();
  });
});

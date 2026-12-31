// Units a box can be typed in, and converting between them. Records always
// hold grams, millilitres and degrees Celsius; these turn a typed amount into
// that and back.
import { CONV } from './constants';

export type MeasureKind = 'weight' | 'volume' | 'temperature';

interface UnitDef {
  kind: MeasureKind;
  /** Base units (g, mL) per one of this unit. Temperatures convert by formula. */
  factor: number;
  /** Decimal places kept when an amount is converted into this unit. */
  places: number;
  /** How far the − and + buttons move. */
  step: number;
  system: 'metric' | 'imperial';
}

export const UNITS: Record<string, UnitDef> = {
  g: { kind: 'weight', factor: 1, places: 1, step: 10, system: 'metric' },
  kg: { kind: 'weight', factor: 1000, places: 3, step: 0.1, system: 'metric' },
  oz: { kind: 'weight', factor: CONV.G_PER_OZ, places: 2, step: 0.5, system: 'imperial' },
  lb: { kind: 'weight', factor: CONV.G_PER_LB, places: 2, step: 0.1, system: 'imperial' },
  mL: { kind: 'volume', factor: 1, places: 0, step: 10, system: 'metric' },
  L: { kind: 'volume', factor: 1000, places: 3, step: 0.1, system: 'metric' },
  'fl oz': { kind: 'volume', factor: CONV.ML_PER_FLOZ, places: 1, step: 1, system: 'imperial' },
  cup: { kind: 'volume', factor: 236.5882365, places: 2, step: 0.25, system: 'imperial' },
  '°C': { kind: 'temperature', factor: 1, places: 1, step: 1, system: 'metric' },
  '°F': { kind: 'temperature', factor: 1, places: 1, step: 1, system: 'imperial' },
};

export const UNITS_OF: Record<MeasureKind, string[]> = {
  weight: ['g', 'kg', 'oz', 'lb'],
  volume: ['mL', 'L', 'fl oz', 'cup'],
  temperature: ['°C', '°F'],
};

/** Units as the base value is stored: grams, millilitres, °C. */
export const BASE_UNIT: Record<MeasureKind, string> = { weight: 'g', volume: 'mL', temperature: '°C' };

export const isUnit = (u: unknown): u is string => typeof u === 'string' && Object.hasOwn(UNITS, u);
export const unitKind = (u: string): MeasureKind | null => (isUnit(u) ? UNITS[u].kind : null);

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

/** A typed amount in grams, millilitres or °C. */
export function toBase(value: number, unit: string): number {
  if (!isUnit(unit) || !Number.isFinite(value)) return NaN;
  if (unit === '°F') return ((value - 32) * 5) / 9;
  return value * UNITS[unit].factor;
}

/** A stored amount in a unit, rounded to that unit's usual places. */
export function fromBase(base: number, unit: string): number {
  if (!isUnit(unit) || !Number.isFinite(base)) return NaN;
  const v = unit === '°F' ? (base * 9) / 5 + 32 : base / UNITS[unit].factor;
  return round(v, UNITS[unit].places);
}

/** Converts a typed amount from one unit to another of the same kind. */
export function convertUnit(value: number, from: string, to: string): number {
  if (from === to) return value;
  if (unitKind(from) !== unitKind(to)) return NaN;
  return fromBase(toBase(value, from), to);
}

/** Stored values keep two decimals at most; temperatures one. */
export function storeRound(base: number, kind: MeasureKind): number {
  return round(base, kind === 'temperature' ? 1 : 2);
}

/** An amount as it was typed: the number and the unit it was typed in. */
export interface TypedAmount {
  v: number;
  u: string;
}

/**
 * Whether a typed amount still describes the stored one. A record changed
 * another way (an older app, a merge) keeps its stored value and the typed
 * note is then ignored rather than shown wrongly.
 */
export function typedMatches(t: TypedAmount | null | undefined, base: unknown, kind?: MeasureKind): t is TypedAmount {
  if (!t || typeof t !== 'object' || !isUnit(t.u) || !Number.isFinite(t.v)) return false;
  if (kind && UNITS[t.u].kind !== kind) return false;
  const b = Number(base);
  if (!Number.isFinite(b)) return false;
  return Math.abs(toBase(t.v, t.u) - b) <= Math.max(0.01, Math.abs(b) * 0.001);
}

/** Keeps only well-formed typed amounts (number and a known unit) under sensible names. */
export function cleanTyped(raw: unknown): Record<string, TypedAmount> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, TypedAmount> = {};
  for (const [k, t] of Object.entries(raw as Record<string, any>).slice(0, 50))
    if (/^[a-z][a-z0-9_:]{0,60}$/i.test(k) && t && isUnit(t.u) && Number.isFinite(Number(t.v)))
      out[k] = { v: Number(t.v), u: t.u };
  return Object.keys(out).length ? out : undefined;
}

import type { InventoryItem } from '../core/types';
import { CONV } from '../core/constants';
import { typedMatches, type MeasureKind, type TypedAmount } from '../core/measure';
import { prefs } from '../data/prefs';

/** Weights in oz and lb (otherwise g and kg). */
export function isImperial() {
  return prefs().units.weight === 'imperial';
}
/** Volumes in fl oz and gal (otherwise mL and L). */
export function isImperialVolume() {
  return prefs().units.volume === 'imperial';
}
export function tempUnit(): 'C' | 'F' {
  return prefs().units.temperature;
}
/** 'Metric', 'Imperial', or 'Mixed' when weight and volume differ. */
export function unitSummary(): string {
  const u = prefs().units;
  if (u.weight !== u.volume) return 'Mixed';
  return u.weight === 'imperial' ? 'Imperial' : 'Metric';
}
export function formatVolume(ml: number): string {
  if (isImperialVolume()) {
    const floz = ml / CONV.ML_PER_FLOZ;
    return floz >= 128 ? fmtNum(floz / 128, 2) + ' gal' : fmtNum(floz, 1) + ' fl oz';
  }
  return ml >= 1000 ? fmtNum(ml / 1000, 2) + ' L' : fmtNum(ml, 0) + ' mL';
}
/** Making one of these is slow; using it again isn't. */
const numberFormats = new Map<number, Intl.NumberFormat>();
export function fmtNum(n: number, dec: number): string {
  const d = dec === undefined ? 1 : dec;
  const v = Number(n);
  if (!isFinite(v)) return '0';
  let f = numberFormats.get(d);
  if (!f) numberFormats.set(d, (f = new Intl.NumberFormat('en-US', { maximumFractionDigits: d })));
  return f.format(Number(v.toFixed(d)));
}
export interface WeightOptions {
  dashIfZero?: boolean;
  forceSmall?: boolean;
  preferLb?: boolean;
  decimals?: number;
}
export function formatWeight(grams: number | null | undefined, opts?: WeightOptions): string {
  const o: WeightOptions = opts || {};
  const g = Number(grams) || 0;
  if (g === 0 && o.dashIfZero) return '—';
  if (!isImperial()) {
    if (Math.abs(g) >= 1000 && !o.forceSmall) return fmtNum(g / 1000, 2) + ' kg';
    return fmtNum(g, o.decimals !== undefined ? o.decimals : 0) + ' g';
  }
  const oz = g / CONV.G_PER_OZ;
  if ((Math.abs(oz) >= 16 && !o.forceSmall) || o.preferLb) return fmtNum(g / CONV.G_PER_LB, 2) + ' lb';
  return fmtNum(oz, 1) + ' oz';
}
/**
 * An amount for screens. Kept as typed, it shows as typed, with this
 * device's units after it when they differ: "2 lb (907 g)". Otherwise it is
 * shown in this device's units.
 */
export function amountText(
  base: number | null | undefined,
  kind: MeasureKind,
  typed?: TypedAmount | null,
  opts?: WeightOptions,
): string {
  const n = Number(base) || 0;
  const shown =
    kind === 'weight' ? formatWeight(n, opts) : kind === 'volume' ? formatVolume(n) : measureText(n, 'temperature');
  if (base === null || base === undefined || !typedMatches(typed, n, kind)) return shown;
  const asTyped = fmtNum(typed.v, 3) + ' ' + typed.u;
  return shown.endsWith(' ' + typed.u) ? asTyped : asTyped + ' (' + shown + ')';
}

/** A stored weight (g), volume (mL) or temperature (°C) in this device's units. */
function measureText(base: number, kind: 'weight' | 'volume' | 'temperature'): string {
  if (kind === 'weight') return formatWeight(base, { decimals: 1 });
  if (kind === 'volume') return formatVolume(base);
  return tempUnit() === 'F' ? fmtNum((base * 9) / 5 + 32, 1) + ' °F' : fmtNum(base, 1) + ' °C';
}

/** A stock item's amounts, always in the item's own unit. */
export function stockAmounts(item: InventoryItem) {
  return {
    unit: item.unit,
    stock_qty: Number(item.stock_qty) || 0,
    reorder_threshold: Number(item.reorder_threshold) || 0,
    cost_per_unit: Number(item.cost_per_unit) || 0,
  };
}

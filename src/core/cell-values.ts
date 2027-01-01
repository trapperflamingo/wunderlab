// Making sense of spreadsheet cells: numbers with units, currency signs or a
// decimal comma, and dates written in different ways.
import { CONV } from './constants';
import { isDateCell, serialToISO, type RawCell } from './sheet-read';

export type DateOrder = 'mdy' | 'dmy';

/** A cell as one line of text. */
export function cellText(c: RawCell | undefined): string {
  if (c === null || c === undefined) return '';
  if (isDateCell(c)) return c.d;
  if (typeof c === 'boolean') return c ? 'Yes' : 'No';
  return String(c).trim();
}

const UNIT_WORDS: Record<string, string> = {
  g: 'g',
  gr: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  gramme: 'g',
  grammes: 'g',
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  oz: 'oz',
  ozs: 'oz',
  ounce: 'oz',
  ounces: 'oz',
  lb: 'lb',
  lbs: 'lb',
  pound: 'lb',
  pounds: 'lb',
  ml: 'mL',
  mls: 'mL',
  milliliter: 'mL',
  milliliters: 'mL',
  millilitre: 'mL',
  millilitres: 'mL',
  cc: 'mL',
  l: 'L',
  lt: 'L',
  ltr: 'L',
  liter: 'L',
  liters: 'L',
  litre: 'L',
  litres: 'L',
  floz: 'fl oz',
  'fl oz': 'fl oz',
  'fluid ounce': 'fl oz',
  'fluid ounces': 'fl oz',
  cup: 'cup',
  cups: 'cup',
  gal: 'gal',
  gallon: 'gal',
  gallons: 'gal',
  '°c': '°C',
  c: '°C',
  celsius: '°C',
  'deg c': '°C',
  '°f': '°F',
  f: '°F',
  fahrenheit: '°F',
  'deg f': '°F',
};

/** A unit as someone might write it ("lbs", "Grams", "fl. oz") → the app's name for it. */
export function unitWord(raw: string): string | null {
  const k = raw
    .toLowerCase()
    .replace(/[.()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Object.hasOwn(UNIT_WORDS, k) ? UNIT_WORDS[k] : null;
}

/** Converts an amount between units of one kind, gallons included; NaN when they don't match. */
export function convertAmount(v: number, from: string, to: string): number {
  if (from === to) return v;
  const base: Record<string, [string, number]> = {
    g: ['w', 1],
    kg: ['w', 1000],
    oz: ['w', CONV.G_PER_OZ],
    lb: ['w', CONV.G_PER_LB],
    mL: ['v', 1],
    L: ['v', 1000],
    'fl oz': ['v', CONV.ML_PER_FLOZ],
    cup: ['v', 236.5882365],
    gal: ['v', CONV.L_PER_GAL * 1000],
  };
  const a = base[from];
  const b = base[to];
  return a && b && a[0] === b[0] ? (v * a[1]) / b[1] : NaN;
}

/** Whether a column writes decimals with a comma (12,5). */
export function usesDecimalComma(cells: RawCell[]): boolean {
  let comma = 0;
  let point = 0;
  for (const c of cells) {
    if (typeof c !== 'string' || c.length > 100) continue;
    if (/\d,(\d{1,2}|\d{4,})(?!\d)/.test(c) || /\d\.\d{3},\d/.test(c)) comma++;
    if (/\d\.(\d{1,2}|\d{4,})(?!\d)/.test(c) || /\d,\d{3}\.\d/.test(c)) point++;
  }
  return comma > point;
}

export interface Amount {
  v: number;
  /** A unit written beside the number, as the app names it. */
  u?: string;
}

/** A number, with a unit if one is written with it. null: empty. undefined: not a number. */
export function parseAmount(c: RawCell | undefined, decimalComma = false): Amount | null | undefined {
  if (typeof c === 'number') return { v: c };
  if (c === null || c === undefined) return null;
  if (typeof c !== 'string') return undefined;
  // No amount is this long, and trying to read one would take very long.
  if (c.length > 2000) return undefined;
  const t = c.replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  if (t.length > 100) return undefined;
  if (!t || /^(-|–|—|n\/?a|none|\?)$/i.test(t)) return null;
  const m = /^[~≈]?\s*([$€£¥]?)\s*([-+]?[\d][\d.,' ]*|[-+]?[.,]\d+)\s*([^\d]*)$/.exec(t);
  if (!m) return undefined;
  let n = m[2].replace(/[' ]/g, '');
  if (decimalComma) n = n.replace(/\./g, '').replace(',', '.');
  else n = n.replace(/,/g, '');
  const v = Number(n);
  if (!Number.isFinite(v)) return undefined;
  const rest = m[3].trim().replace(/\.$/, '');
  if (!rest || /^([$€£¥%]|usd|eur|gbp)$/i.test(rest)) return { v };
  const u = unitWord(rest);
  return u ? { v, u } : { v, u: rest };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SLASHED = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})(?:[ ,T].*)?$/;

function iso(y: number, m: number, d: number): string | undefined {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2200 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return undefined;
  return t.toISOString().slice(0, 10);
}

/** A date as YYYY-MM-DD. null: empty. undefined: not a date. */
export function parseDate(c: RawCell | undefined, order: DateOrder): string | null | undefined {
  if (c === null || c === undefined) return null;
  if (isDateCell(c)) return c.d;
  // A day number in a cell that isn't formatted as a date (1955 to 2118).
  if (typeof c === 'number') return c > 20090 && c < 80000 ? serialToISO(c) || undefined : undefined;
  if (typeof c !== 'string') return undefined;
  const t = c.replace(/[\u00a0\u202f]/g, ' ').trim();
  if (!t || /^(-|–|—|n\/?a|none|\?)$/i.test(t)) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(t);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = SLASHED.exec(t);
  if (m) return order === 'mdy' ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  const words = t.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[, ]+/i, '');
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]+([a-z]{3,9})\.?,?[\s\-/.]+(\d{4}|\d{2})$/i.exec(words);
  if (m) return iso(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
  m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}|\d{2})$/i.exec(words);
  if (m) return iso(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
  return undefined;
}

/** Which way round 3/4/2026 is in a column: known from days over 12, or 'either'; null with no such dates. */
export function dateOrderOf(cells: RawCell[]): DateOrder | 'either' | null {
  let any = false;
  let first = false;
  let second = false;
  for (const c of cells) {
    const m = typeof c === 'string' ? SLASHED.exec(c.trim()) : null;
    if (!m) continue;
    any = true;
    if (+m[1] > 12) first = true;
    if (+m[2] > 12) second = true;
  }
  if (!any) return null;
  if (first !== second) return first ? 'dmy' : 'mdy';
  return 'either';
}

/** Yes or no in the usual ways of writing it; undefined when it is neither. */
export function parseYesNo(c: RawCell | undefined): boolean | null | undefined {
  if (typeof c === 'boolean') return c;
  const t = cellText(c).toLowerCase();
  if (!t) return null;
  if (/^(yes|y|true|1|x|✓|✔)$/.test(t)) return true;
  if (/^(no|n|false|0)$/.test(t)) return false;
  return undefined;
}

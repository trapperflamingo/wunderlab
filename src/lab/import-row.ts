// Reads one spreadsheet row cell by cell: text, numbers, amounts, dates and
// choices. A value that can't be read is noted on the row and left out.
import { cellText, parseAmount, parseDate, unitWord, usesDecimalComma } from '../core/cell-values';
import { contamName } from '../core/constants';
import { storeRound, toBase, UNITS, type TypedAmount } from '../core/measure';
import type { RawCell } from '../core/sheet-read';
import type { ListName } from '../core/types';
import { canEditSettings } from '../data/lab-access';
import { fieldsOf, type ImportField, type ImportTarget } from './import-columns';
import { type SheetSetup } from './import-fields';
import type { ImportPlan } from './import-types';
import { allItems, MAX_ITEMS, newKey } from './lists';

export const low = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const cut = (s: string, n: number) => s.slice(0, n);

/** Common words for a value's choice: its key, label or a known other word. */
export function findChoice(f: ImportField, text: string): string | undefined {
  const t = low(text);
  const c = (f.choices || []).find((x) => low(x.label) === t || low(x.key) === t);
  if (c) return c.key;
  if (f.words && Object.hasOwn(f.words, t)) return f.words[t];
  if (f.key === 'unit') {
    const u = unitWord(text);
    return f.choices?.find((x) => x.key === u)?.key;
  }
  if (f.list === 'contamination_types') {
    const known = low(contamName(text));
    return f.choices?.find((x) => low(x.key) === known)?.key;
  }
  return undefined;
}

/** One sheet's columns, ready to read cell by cell. */
export interface Reader {
  s: SheetSetup;
  fields: Map<string, ImportField>;
  comma: Set<string>;
  /** Percentages kept as fractions (0.5 for 50%). */
  fractions: boolean;
}

export function readerFor(s: SheetSetup): Reader {
  const fields = new Map(fieldsOf(s.target as ImportTarget).map((f) => [f.key, f]));
  const column = (key: string) => {
    const c = s.cols[key];
    return c >= 0 ? s.sheet.rows.slice(s.head + 1).map((r) => r[c] ?? null) : [];
  };
  const comma = new Set<string>();
  fields.forEach((f) => {
    if ((f.kind === 'number' || f.kind === 'measure') && usesDecimalComma(column(f.key))) comma.add(f.key);
  });
  const pct = column('colonized').filter((c): c is number => typeof c === 'number' && c !== 0);
  return { s, fields, comma, fractions: pct.length > 0 && pct.every((n) => n > 0 && n <= 1) };
}

/** One row being read. Values that can't be read are noted and left out. */
export class Row {
  notes: string[] = [];
  strainProblem = 'The strain is missing.';
  constructor(
    readonly r: Reader,
    readonly cells: RawCell[],
    readonly plan: ImportPlan,
    readonly sheetNo: number,
  ) {}

  cell(key: string): RawCell {
    const c = this.r.s.cols[key];
    return c >= 0 ? (this.cells[c] ?? null) : null;
  }
  field(key: string): ImportField {
    return this.r.fields.get(key)!;
  }
  text(key: string, max = 200): string {
    return cut(cellText(this.cell(key)), max);
  }
  private unreadable(f: ImportField, why: string): undefined {
    this.notes.push(f.label + ': "' + cut(cellText(this.cell(f.key)), 30) + '" ' + why + ', so it is left out.');
    return undefined;
  }
  number(key: string): number | undefined {
    const f = this.field(key);
    const a = parseAmount(this.cell(key), this.r.comma.has(key));
    if (a === null) return undefined;
    if (a === undefined) return this.unreadable(f, 'is not a number');
    if (a.v < 0 && !f.custom) return this.unreadable(f, 'is below zero');
    if (f.max && a.v > f.max) return this.unreadable(f, 'is more than ' + f.max);
    return f.whole ? Math.round(a.v) : a.v;
  }
  /** A measured amount: as stored, as typed, and how much rounding to allow for. */
  measure(key: string): { base: number; typed: TypedAmount; slack: number } | undefined {
    const f = this.field(key);
    const a = parseAmount(this.cell(key), this.r.comma.has(key));
    if (a === null) return undefined;
    if (a === undefined) return this.unreadable(f, 'is not a number');
    if (a.v < 0 && f.measure !== 'temperature') return this.unreadable(f, 'is below zero');
    const u = a.u || this.r.s.units[key];
    if (UNITS[u]?.kind !== f.measure) return this.unreadable(f, 'is not a ' + f.measure);
    return {
      base: storeRound(toBase(a.v, u), f.measure!),
      typed: { v: a.v, u },
      slack: (UNITS[u].factor * 10 ** -UNITS[u].places) / 2 + 0.006,
    };
  }
  date(key: string): string | undefined {
    const d = parseDate(this.cell(key), this.r.s.order);
    if (d === null) return undefined;
    if (d === undefined) return this.unreadable(this.field(key), 'is not a date');
    return d;
  }
  /**
   * The key of a choice. `usual` gives the value set for empty cells.
   * An unexplained word is reported and comes back as null.
   */
  choice(key: string, usual = true): string | null | undefined {
    const f = this.field(key);
    const t = this.text(key, 60);
    if (!t) return usual ? this.r.s.fallback[key] || undefined : undefined;
    const known = findChoice(f, t);
    if (known !== undefined) return known;
    const said = this.r.s.words[key]?.[low(t)];
    if (said !== undefined && said !== '+') return said || undefined;
    this.report(f, t);
    if (!f.list) return null;
    return this.listWord(f.list, t);
  }
  private report(f: ImportField, word: string): void {
    let u = this.plan.unknown.find((x) => x.sheet === this.sheetNo && x.field === f.key);
    if (!u) this.plan.unknown.push((u = { sheet: this.sheetNo, field: f.key, label: f.label, words: [] }));
    if (!u.words.some((w) => low(w) === low(word))) u.words.push(word);
  }
  /** A word for one of the lab's lists, added to the list when this person may change it. */
  private listWord(list: ListName, word: string): string {
    const had = this.plan.listAdds.find((a) => a.list === list && low(a.label) === low(word));
    if (had) return had.key;
    const adding = this.plan.listAdds.filter((a) => a.list === list);
    const items = allItems(list);
    const key = newKey(
      word,
      [...items, ...adding].map((i) => i.key),
    );
    if (canEditSettings() && items.length + adding.length < MAX_ITEMS)
      this.plan.listAdds.push({ list, key, label: cut(word, 40) });
    return key;
  }
}

// How a spreadsheet's columns are matched to what can be imported
// (import-columns.ts). The plan of what an import will do is in import-plan.ts.
import { cellText, dateOrderOf, unitWord, type DateOrder } from '../core/cell-values';
import { UNITS_OF, type MeasureKind } from '../core/measure';
import type { SheetData } from '../core/sheet-read';
import { deviceRegion } from '../data/prefs';
import { fieldsOf, IMPORT_TARGETS, type ImportField, type ImportTarget } from './import-columns';
import { isImperial, isImperialVolume, tempUnit } from './units';

/** Columns our own export adds that hold totals or repeats, not something to import. */
const COMPUTED: Partial<Record<ImportTarget, string[]>> = {
  batches: ['harvests', 'total wet harvest', 'total dry harvest'],
  harvests: ['strain'],
};
/** Our own sheets with no import. */
const NOT_IMPORTED = /^(reminders|recipes|notes|summary)$/i;
export const ID_HEADER = 'WunderLab ID';

/** Headings longer than this are text, and slow to match. */
const HEADING = 120;
const norm = (s: string) =>
  s
    .slice(0, HEADING)
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/%/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The unit a heading gives: "Wet weight (oz)", "Dry wt [grams]", "weight g". */
export function headerUnit(header: string): string | null {
  header = header.slice(0, HEADING);
  const inside = /[([]([^)\]]+)[)\]]/.exec(header);
  if (inside) return unitWord(inside[1]);
  const words = header.trim().split(/[\s_]+/);
  return words.length > 1 ? unitWord(words.slice(-2).join(' ')) || unitWord(words[words.length - 1]) : null;
}

/** How well a heading fits a field, 0 to 10. */
function fit(header: string, f: ImportField): number {
  const h = norm(header);
  if (!h) return 0;
  const label = norm(f.label);
  if (h === label) return 10;
  const at = f.names.indexOf(h);
  if (at >= 0) return 9 - Math.min(at, 10) * 0.2;
  // "Weight g" and "Date of harvest": a known name inside a longer heading.
  const bare = h.split(' ');
  if (f.kind === 'measure' && bare.length > 1 && unitWord(bare[bare.length - 1])) {
    const cut = bare.slice(0, -1).join(' ');
    if (cut === label) return 8.5;
    if (f.names.includes(cut)) return 8;
  }
  const inside = [label, ...f.names].filter((n) => n.length >= 4 && (' ' + h + ' ').includes(' ' + n + ' '));
  return inside.length ? 3 + Math.min(3, (Math.max(...inside.map((n) => n.length)) / h.length) * 3) : 0;
}

export interface ColumnMatch {
  /** Column for each field; -1 for none. */
  cols: Record<string, number>;
  /** Column holding our own record ids, or -1. */
  id: number;
  score: number;
}

/** Matches headings to fields, best fits first, each column used once. */
export function matchColumns(headers: string[], t: ImportTarget): ColumnMatch {
  const fields = fieldsOf(t);
  const id = headers.findIndex((h) => norm(h) === norm(ID_HEADER));
  const skip = new Set(COMPUTED[t] || []);
  const pairs: { f: ImportField; c: number; s: number }[] = [];
  headers.forEach((h, c) => {
    if (c === id || skip.has(norm(h))) return;
    for (const f of fields) {
      const s = fit(h, f);
      if (s > 0) pairs.push({ f, c, s });
    }
  });
  // On a tie the earlier column wins, then the earlier field.
  pairs.sort((a, b) => b.s - a.s || a.c - b.c);
  const cols: Record<string, number> = Object.fromEntries(fields.map((f) => [f.key, -1]));
  const used = new Set<number>();
  let score = 0;
  for (const p of pairs) {
    if (cols[p.f.key] >= 0 || used.has(p.c)) continue;
    cols[p.f.key] = p.c;
    used.add(p.c);
    score += p.s;
  }
  return { cols, id, score };
}

/** One sheet of the file and how it is to be read; the person can change all of it. */
export interface SheetSetup {
  sheet: SheetData;
  target: ImportTarget | '';
  /** Index of the row with the headings. */
  head: number;
  cols: Record<string, number>;
  id: number;
  /** Unit of each measured column. */
  units: Record<string, string>;
  /** Which way round dates such as 3/4/2026 are. */
  order: DateOrder;
  /** True when the file doesn't settle it, so the person should check. */
  orderUnsure: boolean;
  /** Value for rows with nothing in a field. */
  fallback: Record<string, string>;
  /** What unknown words stand for: field → word in small letters → choice key ('' leaves it out). */
  words: Record<string, Record<string, string>>;
}

export const headersOf = (s: Pick<SheetSetup, 'sheet' | 'head'>): string[] =>
  (s.sheet.rows[s.head] || []).map(cellText);

export function deviceUnit(kind: MeasureKind): string {
  if (kind === 'weight') return isImperial() ? 'oz' : 'g';
  if (kind === 'volume') return isImperialVolume() ? 'fl oz' : 'mL';
  return tempUnit() === 'F' ? '°F' : '°C';
}

/** The row that looks most like headings: titles and blank lines above a table are common. */
function guessHead(sheet: SheetData): number {
  let best = 0;
  let most = 0;
  sheet.rows.slice(0, 15).forEach((r, i) => {
    const words = r.map(cellText).filter((t) => t && !/^[-\d.,/ ]+$/.test(t));
    const score = Math.max(...IMPORT_TARGETS.map((t) => matchColumns(words, t).score));
    if (words.length >= 2 && score > most) [best, most] = [i, score];
  });
  if (most) return best;
  return Math.max(
    0,
    sheet.rows.findIndex((r) => r.filter((c) => cellText(c)).length >= 2),
  );
}

/** Kind of record named in a sheet or file name. */
function namedTarget(name: string): ImportTarget | '' {
  const n = ' ' + norm(name) + ' ';
  const has = (...w: string[]) => w.some((x) => n.includes(x));
  if (has('harvest', 'yield', 'flush')) return 'harvests';
  if (has('batch', 'blocks', 'lineage')) return 'batches';
  if (has('culture', 'agar', 'plates')) return 'cultures';
  if (has('strain', 'species', 'genetics')) return 'strains';
  if (has('stock', 'inventory', 'supplies', 'materials')) return 'stock';
  return '';
}

function guessTarget(sheet: SheetData, head: number): ImportTarget | '' {
  if (NOT_IMPORTED.test(sheet.name.trim())) return '';
  const headers = headersOf({ sheet, head });
  const named = namedTarget(sheet.name);
  let best: ImportTarget | '' = '';
  let top = 0;
  for (const t of IMPORT_TARGETS) {
    const m = matchColumns(headers, t);
    const need = fieldsOf(t).filter((f) => f.required);
    const got = need.filter((f) => m.cols[f.key] >= 0).length;
    // Every needed column counts for more than several that are nice to have.
    let s = m.score + (need.length ? (got / need.length) * 20 : m.cols.code >= 0 || m.cols.species >= 0 ? 12 : 0);
    if (t === named) s += 25;
    if (!m.score) s = 0;
    if (s > top) [best, top] = [t, s];
  }
  return top >= 25 ? best : '';
}

/** Sets up a sheet to be read as one kind of record. */
export function setUpSheet(sheet: SheetData, target: ImportTarget | '', head: number): SheetSetup {
  const s: SheetSetup = {
    sheet,
    target,
    head,
    cols: {},
    id: -1,
    units: {},
    order: 'mdy',
    orderUnsure: false,
    fallback: {},
    words: {},
  };
  if (!target) return s;
  const headers = headersOf(s);
  const m = matchColumns(headers, target);
  s.cols = m.cols;
  s.id = m.id;
  const body = sheet.rows.slice(head + 1);
  for (const f of fieldsOf(target)) {
    if (f.fallback !== undefined) s.fallback[f.key] = f.fallback;
    if (f.kind === 'measure' && f.measure) setUnit(s, f, headers);
  }
  const dates = fieldsOf(target).filter((f) => f.kind === 'date' && s.cols[f.key] >= 0);
  const order = dateOrderOf(dates.flatMap((f) => body.map((r) => r[s.cols[f.key]] ?? null)));
  const local: DateOrder = ['US', 'PH', 'FM', 'PW', 'MH'].includes(deviceRegion() || '') ? 'mdy' : 'dmy';
  s.order = order === 'mdy' || order === 'dmy' ? order : local;
  s.orderUnsure = order === 'either';
  return s;
}

/** The unit for a measured column: from its heading if it says, else this device's. */
export function setUnit(s: SheetSetup, f: ImportField, headers = headersOf(s)): void {
  const said = s.cols[f.key] >= 0 ? headerUnit(headers[s.cols[f.key]] || '') : null;
  s.units[f.key] = said && UNITS_OF[f.measure!].includes(said) ? said : deviceUnit(f.measure!);
}

export function setUpFile(sheets: SheetData[]): SheetSetup[] {
  return sheets.map((sheet) => {
    const head = guessHead(sheet);
    return setUpSheet(sheet, guessTarget(sheet, head), head);
  });
}

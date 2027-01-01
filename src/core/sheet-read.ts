// Reading spreadsheet files: Excel workbooks (.xlsx) and CSV. Gives each
// sheet as rows of plain cells; what the columns mean is worked out in
// lab/import-*.ts. Nothing in a file is ever run: formulas are read as the
// result Excel saved with them.
import { strFromU8, unzipSync } from 'fflate';

/** A date is kept apart from text and numbers, as YYYY-MM-DD. */
export interface DateCell {
  d: string;
}
export type RawCell = string | number | boolean | null | DateCell;
export interface SheetData {
  name: string;
  rows: RawCell[][];
}

const MAX_ROWS = 20000;
const MAX_COLS = 200;
/** A workbook that unpacks to more than this isn't a lab's records. */
const MAX_UNPACKED = 60 * 1024 * 1024;
const MAX_SHEETS = 50;

/** A problem to show as it is. */
class SheetError extends Error {}

export const isDateCell = (c: RawCell | undefined): c is DateCell => !!c && typeof c === 'object';

/** An Excel day number as YYYY-MM-DD. */
export function serialToISO(serial: number, from1904 = false): string | null {
  const days = Math.floor(serial) + (from1904 ? 1462 : 0);
  if (!Number.isFinite(days) || days < 1 || days > 2958465) return null;
  return new Date(Date.UTC(1899, 11, 30) + days * 86400000).toISOString().slice(0, 10);
}

/** Rows without empty ends, and without empty rows after the last filled one. */
function tidy(rows: RawCell[][]): RawCell[][] {
  const blank = (c: RawCell | undefined) => c === null || c === undefined || c === '';
  const out = Array.from(rows, (r) => {
    const row = Array.from(r || [], (c) => (c === undefined ? null : c));
    while (row.length && blank(row[row.length - 1])) row.pop();
    return row;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

// ---- Excel

const tags = (el: Document | Element, name: string): Element[] => Array.from(el.getElementsByTagNameNS('*', name));

function parseXml(files: Record<string, Uint8Array>, path: string): Document | null {
  const bytes = files[path];
  if (!bytes) return null;
  const text = strFromU8(bytes);
  if (/<!DOCTYPE/i.test(text)) throw new SheetError('This workbook could not be read.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new SheetError('This workbook is damaged.');
  return doc;
}

/** The text of a shared or inline string, without the reading aids some Asian text carries. */
const richText = (el: Element): string =>
  tags(el, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent || '')
    .join('')
    .replace(/_x([0-9A-F]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

const BUILT_IN_DATES = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]);

/** Whether a number format shows a date (not only a time of day). */
export function isDateFormat(code: string): boolean {
  const bare = code
    .slice(0, 200)
    .replace(/"[^"]*"|\\.|_.|\*./g, '')
    .replace(/\[(?!h|m|s)[^\]]*\]/gi, '')
    .split(';')[0];
  return /[dy]/i.test(bare) && !/general/i.test(bare);
}

/** For each cell style, whether it is a date. */
function dateStyles(doc: Document | null): boolean[] {
  if (!doc) return [];
  const own = new Map(
    tags(doc, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || '']),
  );
  const xfs = tags(doc, 'cellXfs')[0];
  return (xfs ? tags(xfs, 'xf') : []).map((x) => {
    const id = Number(x.getAttribute('numFmtId')) || 0;
    const code = own.get(id);
    return code !== undefined ? isDateFormat(code) : BUILT_IN_DATES.has(id);
  });
}

/** "AB12" → 27. */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + c - 64;
  }
  return n - 1;
}

function readSheetXml(doc: Document, strings: string[], dates: boolean[], from1904: boolean): RawCell[][] {
  const rows: RawCell[][] = [];
  let next = 0;
  for (const r of tags(doc, 'row')) {
    const at = Number(r.getAttribute('r')) - 1;
    const rowAt = Number.isInteger(at) && at >= 0 ? at : next;
    next = rowAt + 1;
    if (rowAt >= MAX_ROWS + 50) break;
    const row: RawCell[] = [];
    let nextCol = 0;
    for (const c of Array.from(r.children)) {
      if (c.localName !== 'c') continue;
      const ref = c.getAttribute('r');
      const col = ref ? colIndex(ref.toUpperCase()) : nextCol;
      nextCol = col + 1;
      if (col < 0 || col >= MAX_COLS) continue;
      const type = c.getAttribute('t') || 'n';
      if (type === 'inlineStr') {
        row[col] = richText(c);
        continue;
      }
      const v = Array.from(c.children).find((x) => x.localName === 'v')?.textContent;
      if (v === undefined || v === null || v === '') continue;
      if (type === 's') row[col] = strings[Number(v)] ?? '';
      else if (type === 'str') row[col] = v;
      else if (type === 'b') row[col] = v === '1';
      else if (type === 'e') row[col] = null;
      else if (type === 'd') row[col] = { d: v.slice(0, 10) };
      else {
        const n = Number(v);
        if (!Number.isFinite(n)) continue;
        const iso = dates[Number(c.getAttribute('s')) || 0] ? serialToISO(n, from1904) : null;
        row[col] = iso ? { d: iso } : n;
      }
    }
    rows[rowAt] = row;
  }
  return tidy(rows);
}

function readXlsx(bytes: Uint8Array): SheetData[] {
  let size = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!/\.(xml|rels)$/i.test(f.name) && f.name !== 'mimetype') return false;
        size += f.originalSize;
        if (size > MAX_UNPACKED) throw new SheetError('This workbook is too large to import.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof SheetError) throw e;
    throw new SheetError('This file is damaged, or is not an Excel workbook.');
  }
  if (!files['xl/workbook.xml']) {
    if (files['content.xml'])
      throw new SheetError('This is a LibreOffice sheet (.ods). Save it as Excel (.xlsx) or CSV and try again.');
    throw new SheetError('This file is not an Excel workbook.');
  }
  const wb = parseXml(files, 'xl/workbook.xml')!;
  const rels = new Map(
    tags(parseXml(files, 'xl/_rels/workbook.xml.rels') || wb, 'Relationship').map((r) => {
      const t = r.getAttribute('Target') || '';
      return [r.getAttribute('Id') || '', t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '')];
    }),
  );
  const shared = parseXml(files, 'xl/sharedStrings.xml');
  const strings = shared ? tags(shared, 'si').map(richText) : [];
  const dates = dateStyles(parseXml(files, 'xl/styles.xml'));
  const from1904 = /^(1|true)$/.test(tags(wb, 'workbookPr')[0]?.getAttribute('date1904') || '');
  const out: SheetData[] = [];
  const sheets = tags(wb, 'sheet');
  if (sheets.length > MAX_SHEETS) throw new SheetError('This workbook has more than ' + MAX_SHEETS + ' sheets.');
  const read = new Set<string>();
  for (const s of sheets) {
    if (/hidden/i.test(s.getAttribute('state') || '')) continue;
    const id = Array.from(s.attributes).find((a) => a.localName === 'id' && a.name !== 'id')?.value || '';
    const part = rels.get(id) || '';
    if (read.has(part)) continue; // each has its own; the same one again is no real workbook
    read.add(part);
    const doc = parseXml(files, part);
    if (doc && tags(doc, 'sheetData').length)
      out.push({ name: s.getAttribute('name') || 'Sheet', rows: readSheetXml(doc, strings, dates, from1904) });
  }
  return out;
}

// ---- CSV

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows saves plain "CSV" in the older Western encoding.
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The separator that splits the first lines most, and most evenly. */
function separator(text: string): string {
  const counts = new Map<string, number[]>([',', ';', '\t', '|'].map((s) => [s, [0]]));
  let quoted = false;
  let line = 0;
  for (const ch of text.slice(0, 20000)) {
    if (ch === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (ch === '\n') {
      if (++line >= 10) break;
      counts.forEach((c) => c.push(0));
    } else if (counts.has(ch)) counts.get(ch)![line]++;
  }
  let best = ',';
  let score = 0;
  counts.forEach((c, sep) => {
    const full = c.filter((n) => n > 0);
    // Lines that agree with the first one count most.
    const s = full.length * 2 + c.filter((n) => n && n === c[0]).length * 3 + Math.min(c[0], 20) / 100;
    if (c[0] && s > score) [best, score] = [sep, s];
  });
  return best;
}

export function parseCsv(input: string): RawCell[][] {
  let text = input.replace(/^\ufeff/, '');
  let sep = '';
  const named = /^sep=(.)\r?\n/i.exec(text);
  if (named) {
    sep = named[1];
    text = text.slice(named[0].length);
  }
  sep ||= separator(text);
  const rows: RawCell[][] = [];
  let row: RawCell[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  const endCell = () => {
    // The mark our own export puts before text that looks like a formula.
    const t = /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell;
    if (row.length < MAX_COLS) row.push(wasQuoted ? t : t.trim());
    cell = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length && rows.length < MAX_ROWS + 50; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      wasQuoted = true;
      cell = '';
    } else if (ch === sep) endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else cell += ch;
  }
  if (cell || row.length) endRow();
  return tidy(rows);
}

/** Reads a file into its sheets. Throws a SheetError with a reason to show. */
export function readSheets(bytes: Uint8Array, fileName: string): SheetData[] {
  if (!bytes.length) throw new SheetError('This file is empty.');
  let sheets: SheetData[];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) sheets = readXlsx(bytes);
  else if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
    throw new SheetError(
      'This is an older Excel file (.xls), or one with a password. Save it as .xlsx without a password and try again.',
    );
  else {
    const text = decode(bytes);
    if (text.slice(0, 2000).includes('\0'))
      throw new SheetError('This is not a spreadsheet. Choose an .xlsx or .csv file.');
    sheets = [{ name: fileName.replace(/\.[^.]*$/, ''), rows: parseCsv(text) }];
  }
  sheets = sheets.filter((s) => s.rows.some((r) => r.length));
  if (!sheets.length) throw new SheetError('There is nothing in this file to import.');
  const long = sheets.find((s) => s.rows.length > MAX_ROWS);
  if (long)
    throw new SheetError(
      '"' + long.name + '" has more than ' + MAX_ROWS.toLocaleString() + ' rows. Split it into smaller files.',
    );
  return sheets;
}

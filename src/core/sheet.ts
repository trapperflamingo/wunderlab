// Writing tables as spreadsheet files: an Excel workbook (.xlsx) with one sheet
// per table, or one table as CSV. Pure formatting; the tables come from
// lab/export-tables.ts.
import { strToU8, zipSync } from 'fflate';

type CellType = 'text' | 'number' | 'date';
export type Cell = string | number | null | undefined;

export interface Column {
  header: string;
  type: CellType;
  /** Rough width in characters. */
  width?: number;
}

export interface Table {
  /** Sheet name and CSV file name part. */
  name: string;
  columns: Column[];
  rows: Cell[][];
}

// ---- CSV

/**
 * A cell spreadsheet programs would run as a formula (=, +, -, @, tab or
 * return at the start) gets a leading apostrophe, so a value typed into the
 * lab can never act as a formula when the file is opened. Numbers are left
 * as numbers.
 */
function csvCell(v: Cell, type: CellType): string {
  if (v === null || v === undefined || v === '') return '';
  let s = String(v);
  // A restored backup can hold any text in a field that should be a number or a date.
  const plain = typeof v === 'number' || (type === 'number' && /^[-+]?\d+(\.\d+)?$/.test(s));
  if (!plain && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  // Some countries' programs split on semicolons, which could leave a formula at a cell's start.
  return /[",;\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV with a byte-order mark and CRLF line ends, as Excel expects. */
export function toCsv(t: Table): string {
  const lines = [t.columns.map((c) => csvCell(c.header, 'text')).join(',')];
  for (const row of t.rows) lines.push(t.columns.map((c, i) => csvCell(row[i], c.type)).join(','));
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

// ---- Excel

/** Excel refuses a file with a longer cell. */
const MAX_CELL = 32767;

/** Characters XML can't hold are dropped; the rest escaped. */
function xml(s: string): string {
  return s
    .replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Days since 1899-12-30, as Excel stores dates; null for anything not YYYY-MM-DD. */
export function excelDate(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return null;
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000);
}

/** Sheet names: at most 31 characters, none of : \ / ? * [ ], unique. */
function sheetNames(tables: Table[]): string[] {
  const used = new Set<string>();
  return tables.map((t) => {
    const base = (t.name.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Sheet').slice(0, 31);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = base.slice(0, 28) + ' ' + n;
    used.add(name.toLowerCase());
    return name;
  });
}

// Styles: 0 normal (numbers in General format), 1 bold header, 2 date (d mmm yyyy).
const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="d mmm yyyy"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

function sheetXml(t: Table): string {
  const last = colName(Math.max(0, t.columns.length - 1));
  const cols = t.columns
    .map((c, i) => {
      const w = Math.min(60, Math.max(8, c.width || c.header.length + 2));
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
    })
    .join('');
  const cell = (ref: string, v: Cell, type: CellType, header = false): string => {
    if (v === null || v === undefined || v === '') return '';
    if (!header && type === 'number' && typeof v === 'number' && Number.isFinite(v))
      return '<c r="' + ref + '"><v>' + v + '</v></c>';
    if (!header && type === 'date') {
      const d = typeof v === 'number' ? v : excelDate(String(v));
      if (d !== null) return '<c r="' + ref + '" s="2"><v>' + d + '</v></c>';
    }
    // Text is written as text, never as a formula.
    return (
      '<c r="' +
      ref +
      '" t="inlineStr"' +
      (header ? ' s="1"' : '') +
      '><is><t xml:space="preserve">' +
      xml(String(v).slice(0, MAX_CELL)) +
      '</t></is></c>'
    );
  };
  const rows = [t.columns.map((c) => c.header), ...t.rows]
    .map(
      (row, r) =>
        '<row r="' +
        (r + 1) +
        '">' +
        t.columns.map((c, i) => cell(colName(i) + (r + 1), row[i], c.type, r === 0)).join('') +
        '</row>',
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    (cols ? '<cols>' + cols + '</cols>' : '') +
    '<sheetData>' +
    rows +
    '</sheetData>' +
    (t.columns.length ? '<autoFilter ref="A1:' + last + (t.rows.length + 1) + '"/>' : '') +
    '</worksheet>'
  );
}

const wrapNames = (inner: string) => (inner ? '<definedNames>' + inner + '</definedNames>' : '');

/** An Excel workbook with one sheet per table. */
export function toXlsx(tables: Table[], when = new Date()): Uint8Array {
  const names = sheetNames(tables);
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, text: string) => (files[path] = strToU8(text));
  put(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      names
        .map(
          (_, i) =>
            '<Override PartName="/xl/worksheets/sheet' +
            (i + 1) +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
        )
        .join('') +
      '</Types>',
  );
  put(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '</Relationships>',
  );
  put(
    'docProps/core.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>WunderLab export</dc:title><dc:creator>WunderLab</dc:creator>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' +
      when.toISOString().replace(/\.\d+Z$/, 'Z') +
      '</dcterms:created></cp:coreProperties>',
  );
  put(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' +
      names
        .map((n, i) => '<sheet name="' + xml(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>')
        .join('') +
      '</sheets>' +
      wrapNames(
        tables
          .map((t, i) =>
            t.columns.length
              ? '<definedName name="_xlnm._FilterDatabase" localSheetId="' +
                i +
                '" hidden="1">\'' +
                xml(names[i].replace(/'/g, "''")) +
                "'!$A$1:$" +
                colName(t.columns.length - 1) +
                '$' +
                (t.rows.length + 1) +
                '</definedName>'
              : '',
          )
          .join(''),
      ) +
      '</workbook>',
  );
  put(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      names
        .map(
          (_, i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' +
            (i + 1) +
            '.xml"/>',
        )
        .join('') +
      '<Relationship Id="rId' +
      (names.length + 1) +
      '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>',
  );
  put('xl/styles.xml', STYLES);
  tables.forEach((t, i) => put('xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(t)));
  return zipSync(files, { level: 6, mtime: when });
}

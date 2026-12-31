import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  dateOrderOf,
  parseAmount,
  parseDate,
  parseYesNo,
  unitWord,
  usesDecimalComma,
} from '../../src/core/cell-values';
import { toCsv, toXlsx, type Table } from '../../src/core/sheet';
import { isDateFormat, parseCsv, readSheets, serialToISO } from '../../src/core/sheet-read';

const file = (name: string) => new Uint8Array(readFileSync('tests/fixtures/' + name));
const table: Table = {
  name: 'Batches',
  columns: [
    { header: 'Code', type: 'text' },
    { header: 'Wet (g)', type: 'number' },
    { header: 'Started', type: 'date' },
  ],
  rows: [
    ['=SUM(1)', 12.5, '2026-03-01'],
    ['A, "quoted"\nline <&>', null, null],
  ],
};

describe('reading workbooks', () => {
  it('reads back what the export writes', () => {
    const [s] = readSheets(toXlsx([table]), 'x.xlsx');
    expect(s).toEqual({
      name: 'Batches',
      rows: [['Code', 'Wet (g)', 'Started'], ['=SUM(1)', 12.5, { d: '2026-03-01' }], ['A, "quoted"\nline <&>']],
    });
    const [c] = readSheets(strToU8(toCsv(table)), 'WunderLab batches.csv');
    expect(c.name).toBe('WunderLab batches');
    expect(c.rows[1]).toEqual(['=SUM(1)', '12.5', '2026-03-01']);
    expect(c.rows[2][0]).toBe('A, "quoted"\nline <&>');
  });

  it.each(['grow-log-openpyxl.xlsx', 'grow-log-libreoffice.xlsx'])('reads %s, made by another program', (name) => {
    const sheets = readSheets(file(name), name);
    // The hidden sheet stays out.
    expect(sheets.map((s) => s.name)).toEqual(['Grow log 2025', 'Yields', 'Supplies']);
    const [log, yields] = sheets;
    expect(log.rows[0]).toEqual(['My mushroom grow log']);
    expect(log.rows[1]).toEqual([]);
    expect(log.rows[3].slice(0, 6)).toEqual(['B-101', 'Pleurotus ostreatus', 'Bulk', { d: '2025-03-04' }, 5, 'done']);
    // A date with a time is still that day.
    expect(log.rows[4][3]).toEqual({ d: '2025-03-05' });
    expect(yields.rows[1]).toEqual(['B-101', 1, { d: '2025-03-30' }, 32.5, '90 g']);
    // LibreOffice saved the result of the formula; openpyxl saves none.
    if (name.includes('libre')) expect(yields.rows[2][3]).toBe(15.5);
  });

  it('gives a plain reason for files it cannot read', () => {
    const read = (b: Uint8Array) => () => readSheets(b, 'f.xlsx');
    expect(read(new Uint8Array())).toThrow('empty');
    expect(read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/older Excel file/);
    expect(read(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).toThrow(/damaged/);
    expect(read(zipSync({ 'content.xml': strToU8('<a/>') }))).toThrow(/\.ods/);
    expect(read(zipSync({ 'word/document.xml': strToU8('<a/>') }))).toThrow(/not an Excel/);
    expect(read(strToU8('\0\0PNG'))).toThrow(/not a spreadsheet/);
    expect(read(strToU8(',,\n,,\n'))).toThrow(/nothing in this file/);
    const bad = { 'xl/workbook.xml': strToU8('<!DOCTYPE a [<!ENTITY b "c">]><workbook>&b;</workbook>') };
    expect(read(zipSync(bad))).toThrow(/could not be read/);
  });

  it('knows date formats from other number formats', () => {
    for (const f of ['d mmm yyyy', 'm/d/yy h:mm', '[$-409]mmmm d, yyyy;@', 'yyyy\\-mm\\-dd'])
      expect(isDateFormat(f), f).toBe(true);
    for (const f of ['General', '0.00', 'h:mm', '[Red]0.0', '0.0" days"', '#,##0 "kg dry"', '[h]:mm:ss'])
      expect(isDateFormat(f), f).toBe(false);
    expect(serialToISO(46023)).toBe('2026-01-01');
    expect(serialToISO(46023.75)).toBe('2026-01-01');
    expect(serialToISO(44561, true)).toBe('2026-01-01');
  });

  it('reads CSV from Excel in other countries', () => {
    expect(parseCsv('Code;Wet\r\nA;12,5\r\n')).toEqual([
      ['Code', 'Wet'],
      ['A', '12,5'],
    ]);
    expect(parseCsv('sep=|\na|b,c')).toEqual([['a', 'b,c']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    const old = new Uint8Array([...'Code,Note\nA,Caf'].map((c) => c.charCodeAt(0)).concat(0xe9));
    expect(readSheets(old, 'x.csv')[0].rows[1][1]).toBe('Café');
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...'a,b\n1,2'].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(readSheets(utf16, 'x.csv')[0].rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('reading cells', () => {
  it('numbers with units, currency and separators', () => {
    expect(parseAmount('1,234.5')).toEqual({ v: 1234.5 });
    expect(parseAmount('$ 3.50')).toEqual({ v: 3.5 });
    expect(parseAmount('2.5 kg')).toEqual({ v: 2.5, u: 'kg' });
    expect(parseAmount('12 fl. oz')).toEqual({ v: 12, u: 'fl oz' });
    expect(parseAmount('75%')).toEqual({ v: 75 });
    expect(parseAmount('1.234,5', true)).toEqual({ v: 1234.5 });
    expect(parseAmount(' n/a ')).toBeNull();
    expect(parseAmount('about ten')).toBeUndefined();
    expect(parseAmount('3 boxes')).toEqual({ v: 3, u: 'boxes' });
    expect(usesDecimalComma(['12,5', '3', '1.000,25'])).toBe(true);
    expect(usesDecimalComma(['1,234', '12.5'])).toBe(false);
    expect(unitWord('LBS.')).toBe('lb');
    expect(unitWord('constructor')).toBeNull();
  });

  it('dates in the usual ways of writing them', () => {
    for (const t of [
      '2026-03-04',
      '2026/3/4',
      '4 Mar 2026',
      '4-Mar-26',
      'March 4, 2026',
      'Wed, 4 March 2026',
      '2026-03-04T10:00:00Z',
      '03/04/2026',
    ])
      expect(parseDate(t, 'mdy'), t).toBe('2026-03-04');
    expect(parseDate('3/4/2026', 'dmy')).toBe('2026-04-03');
    expect(parseDate('4.3.26', 'dmy')).toBe('2026-03-04');
    expect(parseDate(46085, 'mdy')).toBe('2026-03-04');
    expect(parseDate('31/2/2026', 'dmy')).toBeUndefined();
    expect(parseDate('soon', 'mdy')).toBeUndefined();
    expect(parseDate(12, 'mdy')).toBeUndefined();
    expect(parseDate('', 'mdy')).toBeNull();
    expect(dateOrderOf(['3/4/2026', '13/4/2026'])).toBe('dmy');
    expect(dateOrderOf(['3/4/2026', '3/14/2026'])).toBe('mdy');
    expect(dateOrderOf(['3/4/2026'])).toBe('either');
    expect(dateOrderOf(['2026-03-04', null])).toBeNull();
    expect(parseYesNo('Y')).toBe(true);
    expect(parseYesNo('maybe')).toBeUndefined();
  });
});

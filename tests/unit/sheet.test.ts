import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { excelDate, toCsv, toXlsx, type Table } from '../../src/core/sheet';

const table: Table = {
  name: 'Batches: test/1',
  columns: [
    { header: 'Code', type: 'text' },
    { header: 'Wet (g)', type: 'number' },
    { header: 'Started', type: 'date' },
  ],
  rows: [
    ['=HYPERLINK("x")', 12.5, '2026-03-01'],
    ['A, "quoted"\nline', null, ''],
    ['bad\u0001char <&>', 0, 'not a date'],
  ],
};

describe('csv', () => {
  it('quotes, guards formulas and starts with a BOM', () => {
    const csv = toCsv(table);
    expect(csv.startsWith('\ufeffCode,Wet (g),Started\r\n')).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""x"")",12.5,2026-03-01');
    expect(csv).toContain('"A, ""quoted""\nline",,');
  });
  it('leaves negative numbers alone', () => {
    expect(toCsv({ name: 'x', columns: [{ header: 'n', type: 'number' }], rows: [[-3]] })).toContain('\r\n-3\r\n');
  });
});

describe('xlsx', () => {
  it('dates as Excel serials', () => {
    expect(excelDate('1900-03-01')).toBe(61);
    expect(excelDate('2026-01-01')).toBe(46023);
    expect(excelDate('nope')).toBeNull();
  });
  it('builds a workbook with safe sheet names, text cells and frozen header', () => {
    const files = unzipSync(toXlsx([table, { ...table, name: 'Batches: test/1' }]));
    const wb = strFromU8(files['xl/workbook.xml']);
    expect(wb).toContain('name="Batches  test 1"');
    expect(wb).toContain('name="Batches  test 1 2"');
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:C4"/>');
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('=HYPERLINK(&quot;x&quot;)');
    expect(sheet).toContain('<c r="B2"><v>12.5</v></c>');
    expect(sheet).toContain('<c r="C2" s="2"><v>' + excelDate('2026-03-01') + '</v></c>');
    expect(sheet).toContain('badchar &lt;&amp;&gt;');
    expect(sheet).toContain('not a date');
  });
});

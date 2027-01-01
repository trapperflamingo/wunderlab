// Files made to do harm, and damaged ones (audit of 31 Dec 2026).
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseAmount } from '../../src/core/cell-values';
import { planMerge } from '../../src/core/merge';
import { toCsv } from '../../src/core/sheet';
import { isDateFormat, parseCsv, readSheets } from '../../src/core/sheet-read';
import { scrubList } from '../../src/data/sanitize';
import { headerUnit, matchColumns } from '../../src/lab/import-fields';
import { makeStrainCode } from '../../src/lab/import-run';
import { addDaysISO } from '../../src/lab/timeline';
import { renderMarkdown } from '../../src/ui/markdown';

const quick = (work: () => unknown, ms = 300) => {
  const from = performance.now();
  work();
  expect(performance.now() - from).toBeLessThan(ms);
};

describe('a CSV never holds a formula', () => {
  it('in any kind of column, or after a semicolon', () => {
    const csv = toCsv({
      name: 'x',
      columns: [
        { header: 'n', type: 'number' },
        { header: 'd', type: 'date' },
        { header: 't', type: 'text' },
      ],
      rows: [
        ['=HYPERLINK("http://x")', "=cmd|'/c calc'!A1", 'x;=1+1;'],
        [-5, '2026-01-01', 'fine'],
        ['-5.5', '@x', '+1'],
      ],
    });
    const rows = csv.slice(1).split('\r\n');
    expect(rows[1]).toBe(`"'=HYPERLINK(""http://x"")",'=cmd|'/c calc'!A1,"x;=1+1;"`);
    expect(rows[2]).toBe('-5,2026-01-01,fine');
    expect(rows[3]).toBe("-5.5,'@x,'+1");
    // Our own import reads them back as they were.
    expect(parseCsv(csv)[1][0]).toBe('=HYPERLINK("http://x")');
  });
});

describe('small files that took forever', () => {
  it('amounts, headings and number formats', () => {
    quick(() => expect(parseAmount('1' + ' '.repeat(4000) + 'x1')).toBeUndefined());
    quick(() => expect(parseAmount('1' + ' '.repeat(1500) + 'kg')).toEqual({ v: 1, u: 'kg' }));
    quick(() => parseAmount('1,'.repeat(40) + 'x1'));
    quick(() => matchColumns(['('.repeat(200000), 'Qty'], 'stock'), 1500);
    quick(() => headerUnit('['.repeat(200000)));
    quick(() => isDateFormat('['.repeat(200000)));
    quick(() => renderMarkdown('a' + ' '.repeat(100000) + 'b', 'n'));
  });
  it('a workbook that lists one sheet thousands of times', () => {
    const book = (n: number) =>
      zipSync({
        'xl/workbook.xml': strToU8(
          `<workbook xmlns:r="r"><sheets>${'<sheet name="a" r:id="r1"/>'.repeat(n)}</sheets></workbook>`,
        ),
        'xl/_rels/workbook.xml.rels': strToU8(
          '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
        ),
        'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row><c><v>1</v></c></row></sheetData></worksheet>'),
      });
    expect(readSheets(book(20), 'x.xlsx')).toHaveLength(1);
    expect(() => readSheets(book(5000), 'x.xlsx')).toThrow('more than 50 sheets');
  });
  it('thousands of strains with the same initials', () => {
    const last = new Map<string, number>();
    const taken = new Set<string>();
    quick(() => {
      for (let i = 0; i < 8000; i++) taken.add(makeStrainCode('Pleurotus ostreatus', (c) => taken.has(c), last));
    }, 1000);
    expect(taken.size).toBe(8000);
    expect(taken.has('PO-8000')).toBe(true);
  });
  it('refuses a document type wherever it stands', () => {
    const xml = '<!--' + 'x'.repeat(5000) + '--><!DOCTYPE a><workbook/>';
    expect(() => readSheets(zipSync({ 'xl/workbook.xml': strToU8(xml) }), 'x.xlsx')).toThrow('could not be read');
  });
});

describe('damaged and misleading records', () => {
  it('an absurd number of days gives a date', () => {
    for (const n of [1e12, -1e300, Infinity, NaN]) expect(addDaysISO('2026-01-01', n)).toMatch(/^[+-]?\d+-/);
    expect(addDaysISO('2026-01-01', 31)).toBe('2026-02-01');
  });
  it('an edit time in another form is read as the time it is, and does not win every merge', () => {
    const [note] = scrubList([{ id: 'n', title: 'Old', updated_at: 'Jan 01 2020' }], 'notes');
    expect(note.updated_at).toMatch(/^20(19|20)-\d\d-\d\dT/);
    const here = { notes: [{ id: 'n', title: 'New', updated_at: '2026-12-31T00:00:00.000Z' }] } as never;
    expect(planMerge(here, { notes: [note] } as never, ['notes']).puts).toEqual([]);
  });
  it('quotes and brackets in free text stay', () => {
    const [s] = scrubList([{ id: 's', species: 'x', strain_code: 'x', source: 'Jar 12" from <Bob>' }], 'strains');
    const [r] = scrubList([{ id: 'r', name: 'x', kind: 'grain', unit_label: '5"x8" bags' }], 'recipes');
    expect(s).toMatchObject({ source: 'Jar 12" from <Bob>' });
    expect(r).toMatchObject({ unit_label: '5"x8" bags' });
  });
});

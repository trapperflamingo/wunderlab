import { setAllUnits } from '../../src/data/prefs';
import { describe, expect, it, beforeEach } from 'vitest';
import { uniqueCode } from '../../src/lab/batch-codes';
import { scrub, scrubList } from '../../src/data/sanitize';
import { addDaysISO, dayDiff } from '../../src/lab/timeline';
import { formatWeight } from '../../src/lab/units';
import { esc, formatDate } from '../../src/core/format';
import { state } from '../../src/data/state';

describe('batch codes', () => {
  it('keeps a free code', () => expect(uniqueCode('PO-01', new Set(['PO-02']))).toBe('PO-01'));
  it('moves to the next free number, keeping the width', () =>
    expect(uniqueCode('PO-01', new Set(['PO-01', 'PO-02']))).toBe('PO-03'));
  it('adds a number to a code that has none', () => expect(uniqueCode('PO', new Set(['PO']))).toBe('PO-2'));
});

describe('cleaning stored records', () => {
  it('drops records without a safe id', () =>
    expect(scrubList([{ id: 'ok' }, { id: '<x>' }, null, 'x'] as any, 'notes').map((r) => r.id)).toEqual(['ok']));
  it('blanks image addresses that are not images', () => {
    expect(scrub({ data_url: 'javascript:alert(1)' }, '').data_url).toBe('');
    expect(scrub({ data_url: '/_blob/abc123' }, '').data_url).toBe('/_blob/abc123');
  });
  it('turns number fields into numbers', () => expect(scrub({ flush_number: '<b>' }, '').flush_number).toBe(0));
  it('escapes text for HTML', () => expect(esc('<a href="x">\'')).toBe('&lt;a href=&quot;x&quot;&gt;&#39;'));
});

describe('dates', () => {
  it('adds days across a month end', () => expect(addDaysISO('2026-01-30', 3)).toBe('2026-02-02'));
  it('counts days between dates', () => expect(dayDiff('2026-03-01', '2026-03-08')).toBe(7));
});

describe('units', () => {
  beforeEach(() => {
    setAllUnits('metric');
  });
  it('shows grams and kilograms in metric', () => {
    expect(formatWeight(500)).toContain('g');
    expect(formatWeight(2500)).toContain('kg');
  });
  it('shows pounds in imperial', () => {
    setAllUnits('imperial');
    expect(formatWeight(2268)).toContain('lb');
  });
});

import { contamName } from '../../src/core/constants';
describe('contamination names', () => {
  it('folds common spellings into one type', () => {
    expect(contamName(' trich ')).toBe('Trichoderma');
    expect(contamName('Green Mold')).toBe('Trichoderma');
    expect(contamName('wet spot')).toBe('Bacterial');
    expect(contamName('Cobweb')).toBe('Cobweb');
  });
  it('keeps unknown words and blanks as they are', () => {
    expect(contamName('lipstick mold')).toBe('Lipstick mold');
    expect(contamName('   ')).toBe('');
    expect(contamName(null)).toBe('');
  });
});

describe('dates and numbers put together by hand', () => {
  it('read the same as the browser writes them', () => {
    for (let i = 0; i < 1500; i++) {
      const iso = new Date(Date.UTC(2020, 0, 1 + i)).toISOString();
      const long = { month: 'short', day: 'numeric', year: 'numeric' } as const;
      expect(formatDate(iso)).toBe(new Date(iso).toLocaleDateString('en-US', long));
      expect(formatDate(iso.slice(0, 10))).toBe(
        new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', long),
      );
    }
    expect(formatDate('not a date')).toBe('not a date');
  });
});

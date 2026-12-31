import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import { checkPattern, codeAt, codePatterns, exampleCode, nextCode } from '../../src/lab/code-format';
import type { CodeSettings } from '../../src/core/types';

beforeEach(() => {
  state.lab_lists = [];
});

const used = ['PO-BLU-GR01', 'PO-BLU-GR03', 'PO-BLU-GR03-A', 'PO-BLU-AG01-GR07', 'OTHER-GR09'];

describe('batch code patterns', () => {
  it('give the same codes as before by default', () => {
    const p = codePatterns();
    expect(nextCode(p.root, { strain: 'PO-BLU', stage: 'grain', gen: 1, date: '2026-12-24' }, used)).toMatchObject({
      prefix: 'PO-BLU-GR',
      suffix: '',
      width: 2,
      startNum: 4,
      code: 'PO-BLU-GR04',
    });
    expect(
      nextCode(p.child, { strain: 'PO-BLU', parent: 'PO-BLU-AG01', stage: 'grain', gen: 2, date: '2026-12-24' }, used)
        .code,
    ).toBe('PO-BLU-AG01-GR08');
    expect(nextCode(p.root, { strain: null, stage: 'agar', gen: 1, date: '2026-12-24' }, []).code).toBe('LAB-AG01');
  });

  it('follow the lab\u2019s own pattern, with dates, generation and a number in the middle', () => {
    state.lab_lists = [
      { id: 'batch_codes', root: '{yy}{mm}-{strain}-{nnn}-G{gen}', child: '{parent}.{n}' } as CodeSettings,
    ];
    const ctx = { strain: 'HE', stage: 'grain', gen: 2, date: '2026-12-24' };
    const r = nextCode(codePatterns().root, ctx, ['2612-HE-007-G2', '2612-HE-012-G1']);
    expect(r.code).toBe('2612-HE-008-G2');
    expect(codeAt(r.prefix, r.suffix, r.width, 41)).toBe('2612-HE-041-G2');
    expect(exampleCode('{parent}.{n}', true)).toBe('PO-BLU-AG01.1');
  });

  it('refuse patterns that could not number their codes', () => {
    expect(checkPattern('{strain}-{stage}', false)).toContain('Use exactly one running number: {n}, {nn} or {nnn}.');
    expect(checkPattern('{n}-{nn}', false)).toContain('Use exactly one running number: {n}, {nn} or {nnn}.');
    expect(checkPattern('{parent}-{nn}', false)).toContain('{parent} only works for batches made from a parent.');
    expect(checkPattern('{strian}-{nn}', false)).toContain('Unknown part in braces. Use the parts listed below.');
    expect(checkPattern('A B-{nn}', false)).toContain('Use letters, numbers, - _ and . outside the braces.');
    expect(checkPattern('{strain}-{stage}{nn}', false)).toEqual([]);
  });

  it('fall back to the built-in pattern if a stored one is broken', () => {
    state.lab_lists = [{ id: 'batch_codes', root: 'no-number', child: '{parent}-{nn}' } as CodeSettings];
    expect(codePatterns()).toEqual({ root: '{strain}-{stage}{nn}', child: '{parent}-{nn}' });
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import {
  DEFAULT_STAGES,
  checkStages,
  cleanStages,
  fruitingStageAfter,
  isFruiting,
  isStagesCustomized,
  nextStage,
  shownStageKeys,
  stageAbbr,
  stageChoices,
  stageKeys,
  stageKind,
  stageLabel,
} from '../../src/lab/stages';
import { nextCode } from '../../src/lab/code-format';
import { stageToRecipeKind } from '../../src/lab/cultures-recipes';
import type { Batch, StageDef, StageSettings } from '../../src/core/types';

const casing: StageDef = { key: 'stcasing1', label: 'Casing', abbr: 'CS', kind: 'substrate' };
const lab = (stages: StageDef[]) => {
  state.lab_lists = [{ id: 'stages', stages } as StageSettings];
};

beforeEach(() => {
  state.lab_lists = [];
  state.batches = [];
});

describe('stages', () => {
  it('are the built-in five until the lab changes them', () => {
    expect(stageKeys()).toEqual(['agar', 'lc', 'grain', 'substrate', 'fruiting']);
    expect(stageLabel('grain')).toBe('Grain spawn');
    expect(stageAbbr('substrate')).toBe('SB');
    expect(isStagesCustomized()).toBe(false);
  });

  it('rename, reorder, hide and add, keeping batches readable', () => {
    lab([
      { key: 'agar', label: 'Agar', abbr: 'AG', kind: 'agar' },
      { key: 'grain', label: 'Spawn', abbr: 'SP', kind: 'grain' },
      { key: 'substrate', label: 'Bulk', abbr: 'BK', kind: 'substrate' },
      casing,
      { key: 'fruiting', label: 'Fruiting', abbr: 'FR', kind: 'fruiting' },
    ]);
    // lc was left out: it comes back hidden.
    expect(stageKeys()).toEqual(['agar', 'grain', 'substrate', 'stcasing1', 'fruiting']);
    expect(stageLabel('lc')).toBe('Liquid culture');
    expect(shownStageKeys()).not.toContain('lc');
    state.batches = [{ id: 'b', stage: 'lc' } as Batch];
    expect(shownStageKeys()).toContain('lc');
    expect(stageChoices('lc')).toContain('lc');
    expect(stageChoices('agar')).not.toContain('lc');
    expect(stageLabel('grain')).toBe('Spawn');
    expect(nextStage('substrate')).toBe('stcasing1');
    expect(stageKind('stcasing1')).toBe('substrate');
    expect(stageToRecipeKind('stcasing1')).toBe('substrate');
    expect(fruitingStageAfter('stcasing1')).toBe('fruiting');
    expect(isFruiting('fruiting')).toBe(true);
    expect(isStagesCustomized()).toBe(true);
  });

  it('put the short form in batch codes', () => {
    lab([{ key: 'grain', label: 'Spawn', abbr: 'SP', kind: 'grain' }]);
    const c = nextCode('{strain}-{stage}{nn}', { strain: 'PO', stage: 'grain', date: '2026-12-01' } as never, []);
    expect(c.code).toBe('PO-SP01');
  });

  it('a fruiting stage the lab added is where harvested batches go', () => {
    lab([
      ...DEFAULT_STAGES.filter((d) => d.key !== 'fruiting'),
      { key: 'stfruit1', label: 'Fruit tent', abbr: 'FT', kind: 'fruiting' },
    ]);
    expect(fruitingStageAfter('substrate')).toBe('stfruit1');
    expect(isFruiting('stfruit1')).toBe(true);
  });

  it('unknown keys show as themselves and behave like spawn', () => {
    expect(stageLabel('stfrom-newer')).toBe('stfrom-newer');
    expect(stageKind('stfrom-newer')).toBe('grain');
  });

  it('cleaning drops bad entries and repairs built-in kinds', () => {
    const out = cleanStages([
      { key: 'grain', label: ' Spawn ', abbr: 'sp-1!', kind: 'fruiting' },
      { key: 'grain', label: 'Twice', abbr: 'TW', kind: 'grain' },
      { key: '<b>', label: 'Bad', abbr: 'BD', kind: 'grain' },
      { key: 'stok01', label: 'Odd kind', abbr: 'OK', kind: 'nope' },
      { key: 'stok02', label: 'Fine', abbr: 'FN', kind: 'lc', hidden: 1 },
    ]);
    expect(out[0]).toEqual({ key: 'grain', label: 'Spawn', abbr: 'SP1', kind: 'grain' });
    expect(out[1]).toEqual({ key: 'stok02', label: 'Fine', abbr: 'FN', kind: 'lc', hidden: true });
    expect(out.map((d) => d.key)).toEqual(['grain', 'stok02', 'agar', 'lc', 'substrate', 'fruiting']);
  });

  it('names lose markup characters, so they can never act as markup', () => {
    const [d] = cleanStages([
      { key: 'stxss01', label: '<img src=x onerror="alert(1)">Casing', abbr: 'CS', kind: 'substrate' },
    ]);
    expect(d.label.startsWith('img src=x onerror=alert(1)')).toBe(true);
    expect(d.label).not.toMatch(/[<>"]/);
  });

  it('check names, short forms and that one shows', () => {
    expect(checkStages(DEFAULT_STAGES)).toEqual([]);
    const p = checkStages([
      { key: 'agar', label: 'Agar', abbr: 'AG', kind: 'agar', hidden: true },
      { key: 'grain', label: 'agar', abbr: 'AG', kind: 'grain', hidden: true },
      { key: 'stx001', label: '', abbr: '', kind: 'grain', hidden: true },
    ]);
    expect(p).toContain('Every stage needs a name.');
    expect(p).toContain('Two stages are called "agar".');
    expect(p).toContain('Two stages use the short form AG.');
    expect(p).toContain('Keep at least one stage showing.');
  });
});

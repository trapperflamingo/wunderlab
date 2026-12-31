import { beforeEach, describe, expect, it } from 'vitest';
import { state } from '../../src/data/state';
import { stageTemplates } from '../../src/lab/tasks';
import { strainEstDays, strainFruitDays } from '../../src/lab/timeline';
import {
  checkRules,
  cleanRules,
  reminderSettings,
  ruleText,
  timingDays,
  timingText,
} from '../../src/lab/reminder-rules';
import type { Batch, ReminderSettings } from '../../src/core/types';

/** The reminders the app made before rules existed, written out by hand. */
function oldTemplates(b: Batch) {
  const est = strainEstDays(b),
    fr = strainFruitDays(b),
    c = b.batch_code;
  switch (b.stage) {
    case 'agar':
      return [
        { kind: 'check-contam', title: 'Check ' + c + ' plate for contamination', d: 3 },
        { kind: 'check-col', title: 'Check ' + c + ' colonization and pick a clean sector', d: est },
      ];
    case 'lc':
      return [
        { kind: 'swirl', title: 'Swirl ' + c + ' liquid culture', d: 1, every: 2, until: est },
        { kind: 'check-col', title: 'Check ' + c + ' for cloudy growth or contamination', d: est },
      ];
    case 'grain':
      return [
        { kind: 'check-contam', title: 'Check ' + c + ' grain for contamination', d: 4 },
        { kind: 'break-shake', title: 'Break and shake ' + c, d: Math.max(3, Math.round(est * 0.4)) },
        { kind: 'check-col', title: 'Check ' + c + ' colonization', d: est },
      ];
    case 'substrate':
      return [
        { kind: 'check-contam', title: 'Check ' + c + ' substrate for contamination', d: 5 },
        { kind: 'check-col', title: 'Check ' + c + ' colonization', d: est },
      ];
    case 'fruiting':
      return [
        { kind: 'mist', title: 'Mist and fan ' + c, d: 0, every: 1 },
        { kind: 'look-pins', title: 'Look for pins on ' + c, d: Math.max(3, Math.round(fr * 0.5)) },
      ];
  }
  return [];
}

beforeEach(() => {
  state.lab_lists = [];
  state.strains = [];
});

describe('reminder rules', () => {
  it('give exactly the old reminders until the lab changes them', () => {
    for (const stage of ['agar', 'lc', 'grain', 'substrate', 'fruiting'])
      for (const code of ['PO-BLU-GR03', 'X']) {
        const b = { id: 'b', batch_code: code, stage, strain_id: null, created_at: '2026-12-01' } as unknown as Batch;
        expect(stageTemplates(b)).toEqual(oldTemplates(b));
      }
    expect(reminderSettings()).toMatchObject({ harvest_check_days: 4, next_flush_days: 7 });
  });

  it('follow the lab\u2019s own rules: off, renamed, retimed and added', () => {
    state.lab_lists = [
      {
        id: 'reminders',
        harvest_check_days: 3,
        next_flush_days: 10,
        rules: [
          {
            id: 'grain.check-contam',
            stage: 'grain',
            kind: 'check-contam',
            title: 'Look over {code}',
            at: { days: 2 },
          },
          { id: 'grain.break-shake', stage: 'grain', kind: 'break-shake', title: 'Shake', at: { days: 6 }, off: true },
          { id: 'r_1', stage: 'grain', kind: 'custom', title: 'Weigh {code}', at: { days: 9 }, every: 3 },
          { id: 'r_bad', stage: 'nowhere', kind: 'custom', title: 'x', at: { days: 1 } },
        ],
      } as ReminderSettings,
    ];
    const b = { id: 'b', batch_code: 'G1', stage: 'grain', strain_id: null } as unknown as Batch;
    expect(stageTemplates(b)).toEqual([
      { kind: 'check-contam', title: 'Look over G1', d: 2 },
      { kind: 'custom', title: 'Weigh G1', d: 9, every: 3 },
    ]);
    expect(reminderSettings().next_flush_days).toBe(10);
  });

  it('work out shares of the strain estimates and describe them', () => {
    expect(timingDays({ share: 40, of: 'colonize', min: 3 }, 21, 10)).toBe(8);
    expect(timingDays({ share: 40, of: 'colonize', min: 3 }, 5, 10)).toBe(3);
    expect(timingDays({ share: 50, of: 'fruit' }, 21, 10)).toBe(5);
    expect(timingText({ share: 100, of: 'colonize' })).toBe('at the colonization estimate');
    expect(timingText({ share: 40, of: 'colonize', min: 3 })).toBe(
      '40% of the colonization estimate, not before day 3',
    );
    expect(timingText({ days: 0 })).toBe('on the first day');
    expect(ruleText({ at: { days: 1 }, every: 2, until: { share: 100, of: 'colonize' } })).toBe(
      'day 1, then every 2 days until the colonization estimate',
    );
    expect(ruleText({ at: { days: 0 }, every: 1 })).toBe('on the first day, then every day');
  });

  it('clean and check what is saved', () => {
    const c = cleanRules([{ id: 'a', stage: 'agar', title: 'T', at: { days: 9999 }, every: -2 }, null, 'junk']);
    expect(c).toEqual([{ id: 'a', stage: 'agar', kind: 'custom', title: 'T', at: { days: 365 } }]);
    expect(checkRules([{ id: 'a', stage: 'agar', kind: 'custom', title: ' ', at: { days: 1 } }], 4, 7)).toContain(
      'Every reminder needs a title.',
    );
  });
});

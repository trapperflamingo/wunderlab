// Dates shown to the person are calendar dates where they are, not in UTC.
// Node picks up a new TZ as soon as it is set, so each test sets its own.
import { afterAll, describe, expect, it } from 'vitest';
import { localDateISO } from '../../src/core/format';
import { getColonizationInfo } from '../../src/ui/components/badges';
import { state } from '../../src/data/state';
import type { Batch, Strain } from '../../src/core/types';

const before = process.env.TZ;
afterAll(() => {
  process.env.TZ = before;
});

const readyFor = (created: string) => {
  state.strains = [{ id: 's1', colonization_days_est: 14 } as Strain];
  return getColonizationInfo({ id: 'b', strain_id: 's1', status: 'active', created_at: created } as Batch)
    ?.estReadyDate;
};

describe('local dates', () => {
  for (const tz of ['Australia/Sydney', 'America/New_York', 'Asia/Tokyo', 'Pacific/Honolulu']) {
    it('est. ready is the created date plus the days, in ' + tz, () => {
      process.env.TZ = tz;
      expect(readyFor('2026-12-08')).toBe('2026-12-22');
    });
  }
  it('is not thrown off by a clock change', () => {
    process.env.TZ = 'America/New_York'; // clocks go back on 1 Nov 2026
    expect(readyFor('2026-10-25')).toBe('2026-11-08');
    process.env.TZ = 'Australia/Sydney'; // and forward on 4 Oct 2026
    expect(readyFor('2026-09-28')).toBe('2026-10-12');
  });
  it('a moment late in the evening is still that day where the person is', () => {
    process.env.TZ = 'America/New_York';
    expect(localDateISO(new Date('2026-12-27T02:00:00Z'))).toBe('2026-12-26');
  });
});

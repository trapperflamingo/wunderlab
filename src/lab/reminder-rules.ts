// Which reminders a stage creates when a batch enters it, and when. The
// built-in rules are the reminders the app has always made; a lab's own
// version is stored (as the 'reminders' lab setting) only once it is edited,
// and syncs like any record.
//
// Changing rules affects batches that enter a stage afterwards. Reminders
// already made stay as they are.
import { STAGES } from '../core/constants';
import type { ReminderRule, ReminderSettings, ReminderTiming } from '../core/types';
import { StoreDB } from '../data/store';
import { state } from '../data/state';

export const MAX_RULES_PER_STAGE = 12;
export const MAX_TITLE = 80;
export const MAX_DAYS = 365;

/** Kinds that close by themselves when the batch is marked colonized. */
export const CLOSE_ON_COLONIZED = ['check-col', 'check-contam', 'break-shake', 'swirl', 'custom'];

const DEFAULT_RULES: ReminderRule[] = [
  {
    id: 'agar.check-contam',
    stage: 'agar',
    kind: 'check-contam',
    title: 'Check {code} plate for contamination',
    at: { days: 3 },
  },
  {
    id: 'agar.check-col',
    stage: 'agar',
    kind: 'check-col',
    title: 'Check {code} colonization and pick a clean sector',
    at: { share: 100, of: 'colonize' },
  },
  {
    id: 'lc.swirl',
    stage: 'lc',
    kind: 'swirl',
    title: 'Swirl {code} liquid culture',
    at: { days: 1 },
    every: 2,
    until: { share: 100, of: 'colonize' },
  },
  {
    id: 'lc.check-col',
    stage: 'lc',
    kind: 'check-col',
    title: 'Check {code} for cloudy growth or contamination',
    at: { share: 100, of: 'colonize' },
  },
  {
    id: 'grain.check-contam',
    stage: 'grain',
    kind: 'check-contam',
    title: 'Check {code} grain for contamination',
    at: { days: 4 },
  },
  {
    id: 'grain.break-shake',
    stage: 'grain',
    kind: 'break-shake',
    title: 'Break and shake {code}',
    at: { share: 40, of: 'colonize', min: 3 },
  },
  {
    id: 'grain.check-col',
    stage: 'grain',
    kind: 'check-col',
    title: 'Check {code} colonization',
    at: { share: 100, of: 'colonize' },
  },
  {
    id: 'substrate.check-contam',
    stage: 'substrate',
    kind: 'check-contam',
    title: 'Check {code} substrate for contamination',
    at: { days: 5 },
  },
  {
    id: 'substrate.check-col',
    stage: 'substrate',
    kind: 'check-col',
    title: 'Check {code} colonization',
    at: { share: 100, of: 'colonize' },
  },
  { id: 'fruiting.mist', stage: 'fruiting', kind: 'mist', title: 'Mist and fan {code}', at: { days: 0 }, every: 1 },
  {
    id: 'fruiting.look-pins',
    stage: 'fruiting',
    kind: 'look-pins',
    title: 'Look for pins on {code}',
    at: { share: 50, of: 'fruit', min: 3 },
  },
];

export const DEFAULT_REMINDERS: Omit<ReminderSettings, 'updated_at'> = {
  id: 'reminders',
  rules: DEFAULT_RULES,
  harvest_check_days: 4,
  next_flush_days: 7,
};

function stored(): ReminderSettings | undefined {
  return (state.lab_lists || []).find((l) => l.id === 'reminders') as ReminderSettings | undefined;
}

/** True when the lab's reminders differ from the built-in ones. */
export function isRemindersCustomized(): boolean {
  if (!stored()) return false;
  const s = reminderSettings();
  return (
    JSON.stringify(s.rules) !== JSON.stringify(DEFAULT_RULES) ||
    s.harvest_check_days !== DEFAULT_REMINDERS.harvest_check_days ||
    s.next_flush_days !== DEFAULT_REMINDERS.next_flush_days
  );
}

const clampDays = (n: unknown, fallback: number) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_DAYS, Math.max(0, v)) : fallback;
};

function cleanTiming(t: unknown, fallback: ReminderTiming): ReminderTiming {
  const r = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
  if ('share' in r) {
    const of = r.of === 'fruit' ? 'fruit' : 'colonize';
    const share = Math.min(300, Math.max(0, Math.round(Number(r.share)) || 0));
    const out: ReminderTiming = { share, of };
    if (Number(r.min) > 0) out.min = clampDays(r.min, 0);
    return out;
  }
  if ('days' in r) return { days: clampDays(r.days, 0) };
  return fallback;
}

/** Makes stored rules safe to use; unknown stages and broken entries are dropped. */
export function cleanRules(list: unknown): ReminderRule[] {
  if (!Array.isArray(list)) return DEFAULT_RULES.map((r) => ({ ...r }));
  const seen = new Set<string>();
  const out: ReminderRule[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const id = String(r.id || '');
    const stage = String(r.stage || '');
    if (!id || seen.has(id) || !(STAGES.includes(stage) || /^st[a-z0-9]{3,30}$/.test(stage))) continue;
    seen.add(id);
    const rule: ReminderRule = {
      id,
      stage,
      kind: String(r.kind || 'custom').slice(0, 40),
      title: String(r.title || '').slice(0, MAX_TITLE),
      at: cleanTiming(r.at, { days: 0 }),
    };
    const every = clampDays(r.every, 0);
    if (every > 0) rule.every = every;
    if (r.until) rule.until = cleanTiming(r.until, { share: 100, of: 'colonize' });
    if (r.off) rule.off = true;
    out.push(rule);
  }
  return out;
}

/** The lab's reminder settings, or the built-in ones. */
export function reminderSettings(): Omit<ReminderSettings, 'updated_at'> {
  const s = stored();
  if (!s) return { ...DEFAULT_REMINDERS, rules: DEFAULT_RULES.map((r) => ({ ...r })) };
  return {
    id: 'reminders',
    rules: cleanRules(s.rules),
    harvest_check_days: clampDays(s.harvest_check_days, DEFAULT_REMINDERS.harvest_check_days),
    next_flush_days: clampDays(s.next_flush_days, DEFAULT_REMINDERS.next_flush_days),
  };
}

export function rulesForStage(stage: string): ReminderRule[] {
  return reminderSettings().rules.filter((r) => r.stage === stage);
}

/** Days after the stage starts, for a batch whose strain estimates are given. */
export function timingDays(t: ReminderTiming, colonizeDays: number, fruitDays: number): number {
  if ('days' in t) return t.days;
  const base = t.of === 'fruit' ? fruitDays : colonizeDays;
  return Math.max(t.min || 0, Math.round((base * t.share) / 100));
}

/** Words for a timing, for the Settings screen. */
export function timingText(t: ReminderTiming): string {
  if ('days' in t) return t.days === 0 ? 'on the first day' : 'day ' + t.days;
  const what = t.of === 'fruit' ? 'fruiting' : 'colonization';
  const share = t.share === 100 ? 'at the ' + what + ' estimate' : t.share + '% of the ' + what + ' estimate';
  return share + (t.min ? ', not before day ' + t.min : '');
}

/** A whole rule in words, e.g. "day 1, then every 2 days until the colonization estimate". */
export function ruleText(r: { at: ReminderTiming; every?: number; until?: ReminderTiming }): string {
  let out = timingText(r.at);
  if (r.every) {
    out += r.every === 1 ? ', then every day' : ', then every ' + r.every + ' days';
    if (r.until) out += ' until ' + timingText(r.until).replace(/^at /, '');
  }
  return out;
}

/** Problems with rules about to be saved; empty when they can be saved. */
export function checkRules(rules: ReminderRule[], harvestDays: number, flushDays: number): string[] {
  const out: string[] = [];
  for (const r of rules) {
    if (!r.title.trim()) out.push('Every reminder needs a title.');
    if (r.title.length > MAX_TITLE) out.push('Reminder titles can be at most ' + MAX_TITLE + ' characters.');
    if (r.every !== undefined && (r.every < 0 || r.every > MAX_DAYS))
      out.push('Repeats must be 1 to ' + MAX_DAYS + ' days.');
  }
  for (const st of new Set(rules.map((r) => r.stage)))
    if (rules.filter((r) => r.stage === st).length > MAX_RULES_PER_STAGE)
      out.push('A stage can have at most ' + MAX_RULES_PER_STAGE + ' reminders.');
  if (!(harvestDays >= 0 && harvestDays <= MAX_DAYS) || !(flushDays >= 0 && flushDays <= MAX_DAYS))
    out.push('Days must be 0 to ' + MAX_DAYS + '.');
  return [...new Set(out)];
}

export async function saveReminderSettings(v: {
  rules: ReminderRule[];
  harvest_check_days: number;
  next_flush_days: number;
}) {
  await StoreDB.put('lab_lists', {
    id: 'reminders',
    rules: cleanRules(v.rules),
    harvest_check_days: clampDays(v.harvest_check_days, DEFAULT_REMINDERS.harvest_check_days),
    next_flush_days: clampDays(v.next_flush_days, DEFAULT_REMINDERS.next_flush_days),
  } as ReminderSettings);
}

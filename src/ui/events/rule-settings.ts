import { openRules } from '../screens/rule-settings';
// Settings: editing the lab's reminder rules and batch code patterns.
import type { ReminderRule } from '../../core/types';
import { uid } from '../../core/ids';
import { canEditSettings } from '../../data/lab-access';
import { loadState } from '../../data/load';
import { DEFAULT_CODES } from '../../lab/code-format';
import { DEFAULT_STAGES, STAGE_KINDS, stageUsage } from '../../lab/stages';
import { DEFAULT_REMINDERS, MAX_DAYS, MAX_RULES_PER_STAGE } from '../../lab/reminder-rules';
import {
  SETTING_IDS,
  SETTING_TITLES,
  discardSettingDraft,
  keepSettingDrafts,
  saveSettingDraft,
  settingChangedElsewhere,
  settingDraftOf,
  type SettingId,
} from '../../lab/setting-drafts';
import { onActions } from '../actions';
import { showConfirm, showToast } from '../feedback';
import { showFirstProblem } from '../form-help';
import { renderView } from '../render';

/** After an edit: keep the draft on this device and redraw (except while a number field is empty). */
function edited(el?: HTMLInputElement): void {
  keepSettingDrafts();
  if (el && el.type === 'number' && el.value === '') return;
  renderView();
}

const days = (el: HTMLInputElement) => Math.min(MAX_DAYS, Math.max(0, Math.round(Number(el.value)) || 0));

function rule(el: Element): ReminderRule | null {
  if (!canEditSettings()) return null;
  return settingDraftOf('reminders').rules[Number(el.getAttribute('data-idx'))] || null;
}

function settingOf(el: Element): SettingId | null {
  const id = el.getAttribute('data-setting') as SettingId;
  return SETTING_IDS.includes(id) && canEditSettings() ? id : null;
}

onActions('input', {
  'rem-title': async (el) => {
    const r = rule(el);
    if (r) r.title = el.value;
    edited();
  },
  'rem-at': async (el) => {
    const r = rule(el);
    if (!r) return;
    const n = days(el);
    r.at = 'days' in r.at ? { days: n } : { ...r.at, share: Math.min(300, n) };
    edited(el);
  },
  'rem-min': async (el) => {
    const r = rule(el);
    if (!r || 'days' in r.at) return;
    const n = days(el);
    r.at = n ? { ...r.at, min: n } : { share: r.at.share, of: r.at.of };
    edited(el);
  },
  'rem-every': async (el) => {
    const r = rule(el);
    if (!r) return;
    const n = days(el);
    if (n) r.every = n;
    else {
      delete r.every;
      delete r.until;
    }
    edited(el);
  },
  'rem-harvest-days': async (el) => {
    if (!canEditSettings()) return;
    settingDraftOf('reminders').harvest_check_days = days(el);
    edited(el);
  },
  'rem-flush-days': async (el) => {
    if (!canEditSettings()) return;
    settingDraftOf('reminders').next_flush_days = days(el);
    edited(el);
  },
  'code-pattern': async (el) => {
    if (!canEditSettings()) return;
    const which = el.getAttribute('data-which') === 'child' ? 'child' : 'root';
    settingDraftOf('batch_codes')[which] = el.value;
    edited();
  },
});

onActions('change', {
  'rem-toggle': async (el) => {
    const r = rule(el);
    if (!r) return;
    if (el.checked) delete r.off;
    else r.off = true;
    edited();
  },
  'rem-when': async (el) => {
    const r = rule(el);
    if (!r) return;
    const v = el.value;
    if (v === 'days') r.at = { days: 'days' in r.at ? r.at.days : 7 };
    else if (v === 'colonize' || v === 'fruit') r.at = { share: 'share' in r.at ? r.at.share : 100, of: v };
    edited();
  },
  'rem-until': async (el) => {
    const r = rule(el);
    if (!r) return;
    if (el.checked) r.until = { share: 100, of: 'colonize' };
    else delete r.until;
    edited();
  },
});

/** Saves, asking first if another device changed the same setting meanwhile. */
async function save(ids: SettingId[]): Promise<void> {
  const run = async () => {
    const failed: string[] = [];
    for (const id of ids) {
      const problems = await saveSettingDraft(id);
      if (problems.length) failed.push(SETTING_TITLES[id] + ': ' + problems[0]);
    }
    await loadState();
    renderView();
    if (failed.length) {
      showToast(failed[0], 'error');
      showFirstProblem();
    } else showToast((ids.length === 1 ? SETTING_TITLES[ids[0]] : ids.length + ' settings') + ' saved.');
  };
  // Take in changes from other devices that waited while someone was typing.
  await loadState();
  const clash = ids.filter(settingChangedElsewhere);
  if (!clash.length) return run();
  renderView();
  showConfirm({
    title: 'Changed on another device',
    message:
      clash.map((id) => SETTING_TITLES[id]).join(' and ') +
      ' changed on another device after you started editing. Saving replaces that change with yours.',
    confirmText: 'Save mine',
    danger: true,
    onConfirm: run,
  });
}

export const saveSettings = save;

onActions('click', {
  'rem-add': async (el) => {
    if (!canEditSettings()) return;
    const stage = el.getAttribute('data-stage') || '';
    const rules = settingDraftOf('reminders').rules;
    if (rules.filter((r) => r.stage === stage).length >= MAX_RULES_PER_STAGE) {
      showToast('A stage can have at most ' + MAX_RULES_PER_STAGE + ' reminders.', 'info');
      return;
    }
    const id = uid('r');
    rules.push({ id, stage, kind: 'custom', title: 'Check {code}', at: { days: 7 } });
    openRules()[id] = true;
    edited();
  },
  'rem-open': async (el) => {
    const r = rule(el);
    if (!r) return;
    openRules()[r.id] = !openRules()[r.id];
    renderView();
  },
  'rem-remove': async (el) => {
    const r = rule(el);
    if (!r || r.kind !== 'custom') return;
    const rules = settingDraftOf('reminders').rules;
    rules.splice(rules.indexOf(r), 1);
    edited();
  },
  'setting-discard': async (el) => {
    const id = settingOf(el);
    if (!id) return;
    discardSettingDraft(id);
    renderView();
  },
  'setting-save': async (el) => {
    const id = settingOf(el);
    if (id) await save([id]);
  },
  'setting-reset': async (el) => {
    const id = settingOf(el);
    if (!id) return;
    showConfirm({
      title: 'Reset ' + SETTING_TITLES[id].toLowerCase() + '?',
      message:
        id === 'reminders'
          ? 'The built-in reminders come back, and reminders you added are removed. Reminders already made for batches stay. Press Save to keep this.'
          : id === 'stages'
            ? 'The built-in stage names, short forms and order come back. Stages you added are removed unless batches use them; those stay, after the built-in ones. Press Save to keep this.'
            : 'The built-in code patterns come back. Existing batches keep their codes. Press Save to keep this.',
      confirmText: 'Reset',
      onConfirm: () => {
        if (id === 'reminders') {
          const d = settingDraftOf('reminders');
          d.rules = JSON.parse(JSON.stringify(DEFAULT_REMINDERS.rules));
          d.harvest_check_days = DEFAULT_REMINDERS.harvest_check_days;
          d.next_flush_days = DEFAULT_REMINDERS.next_flush_days;
        } else if (id === 'stages') {
          const d = settingDraftOf('stages');
          const used = stageUsage();
          const keep = d.stages.filter((x) => !(STAGE_KINDS as string[]).includes(x.key) && used.get(x.key));
          d.stages = [...DEFAULT_STAGES.map((x) => ({ ...x })), ...keep];
        } else Object.assign(settingDraftOf('batch_codes'), DEFAULT_CODES);
        edited();
      },
    });
  },
});

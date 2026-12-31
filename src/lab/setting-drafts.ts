// Unsaved edits to the lab's stages, reminder rules, batch code patterns and own fields. Like the
// list drafts (list-drafts.ts), they stay on this device only, survive a
// reload, and remember what they started from so a change made on another
// device meanwhile is noticed before Save replaces it.
import type { CustomField, ReminderRule, StageDef } from '../core/types';
import { allStages, checkStages, cleanStages, saveStages } from './stages';
import { allFields, checkFields, cleanFields, saveFields } from './custom-fields';
import { safeStorage } from '../data/persist-bridge';
import { checkPattern, codePatterns, saveCodePatterns } from './code-format';
import { unsavedLists } from './list-drafts';
import { LIST_INFO } from './lists';
import { checkRules, cleanRules, reminderSettings, saveReminderSettings } from './reminder-rules';

const SETTING_DRAFTS_KEY = 'wunderlab_setting_drafts';

interface ReminderValue {
  rules: ReminderRule[];
  harvest_check_days: number;
  next_flush_days: number;
}
interface CodeValue {
  root: string;
  child: string;
}
interface FieldsValue {
  fields: CustomField[];
}
interface StagesValue {
  stages: StageDef[];
}
export interface SettingValues {
  stages: StagesValue;
  reminders: ReminderValue;
  batch_codes: CodeValue;
  custom_fields: FieldsValue;
}
export type SettingId = keyof SettingValues;
export const SETTING_IDS: SettingId[] = ['stages', 'reminders', 'batch_codes', 'custom_fields'];
export const SETTING_TITLES: Record<SettingId, string> = {
  stages: 'Stages',
  reminders: 'Reminders',
  batch_codes: 'Batch codes',
  custom_fields: 'Your own fields',
};

type Drafts = { [K in SettingId]?: { value: SettingValues[K]; base: string } };

export function savedValue<K extends SettingId>(id: K): SettingValues[K] {
  if (id === 'reminders') {
    const r = reminderSettings();
    return {
      rules: r.rules,
      harvest_check_days: r.harvest_check_days,
      next_flush_days: r.next_flush_days,
    } as SettingValues[K];
  }
  if (id === 'custom_fields') return { fields: allFields() } as SettingValues[K];
  if (id === 'stages') return { stages: allStages() } as SettingValues[K];
  return codePatterns() as SettingValues[K];
}

const json = (v: unknown) => JSON.stringify(v);

function cleanValue<K extends SettingId>(id: K, v: unknown): SettingValues[K] | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (id === 'reminders') {
    if (!Array.isArray(r.rules)) return null;
    return {
      rules: cleanRules(r.rules),
      harvest_check_days: Number(r.harvest_check_days) || 0,
      next_flush_days: Number(r.next_flush_days) || 0,
    } as SettingValues[K];
  }
  if (id === 'custom_fields')
    return Array.isArray(r.fields) ? ({ fields: cleanFields(r.fields) } as SettingValues[K]) : null;
  if (id === 'stages') return Array.isArray(r.stages) ? ({ stages: cleanStages(r.stages) } as SettingValues[K]) : null;
  if (typeof r.root !== 'string' || typeof r.child !== 'string') return null;
  return { root: r.root.slice(0, 200), child: r.child.slice(0, 200) } as SettingValues[K];
}

let cache: Drafts | null = null;

export function settingDrafts(): Drafts {
  if (cache) return cache;
  const out: Drafts = {};
  try {
    const raw = JSON.parse(safeStorage.get(SETTING_DRAFTS_KEY, '{}'));
    for (const id of SETTING_IDS) {
      const d = raw && raw[id];
      const value = d && typeof d.base === 'string' ? cleanValue(id, d.value) : null;
      if (value) (out as Record<string, unknown>)[id] = { value, base: d.base };
    }
  } catch {
    // A damaged draft is dropped; saved settings are untouched.
  }
  cache = out;
  return out;
}

export function isSettingDirty(id: SettingId): boolean {
  const d = settingDrafts()[id];
  return !!d && json(d.value) !== json(savedValue(id));
}

export function keepSettingDrafts(): void {
  const all = settingDrafts();
  for (const id of SETTING_IDS) if (all[id] && !isSettingDirty(id)) delete all[id];
  if (Object.keys(all).length) safeStorage.set(SETTING_DRAFTS_KEY, json(all));
  else safeStorage.remove(SETTING_DRAFTS_KEY);
}

export function settingDraftOf<K extends SettingId>(id: K): SettingValues[K] {
  const all = settingDrafts();
  if (!all[id]) {
    const saved = savedValue(id);
    (all as Record<string, unknown>)[id] = { value: JSON.parse(json(saved)), base: json(saved) };
  }
  return all[id]!.value as SettingValues[K];
}

export function settingChangedElsewhere(id: SettingId): boolean {
  const d = settingDrafts()[id];
  return !!d && isSettingDirty(id) && d.base !== json(savedValue(id));
}

export function discardSettingDraft(id: SettingId): void {
  delete settingDrafts()[id];
  keepSettingDrafts();
}

export function settingProblems(id: SettingId): string[] {
  const d = settingDrafts()[id];
  if (!d) return [];
  if (id === 'reminders') {
    const v = d.value as ReminderValue;
    return checkRules(v.rules, v.harvest_check_days, v.next_flush_days);
  }
  if (id === 'custom_fields') return checkFields((d.value as FieldsValue).fields);
  if (id === 'stages') return checkStages((d.value as StagesValue).stages);
  const v = d.value as CodeValue;
  return [
    ...checkPattern(v.root, false).map((p) => 'Starting batches: ' + p),
    ...checkPattern(v.child, true).map((p) => 'Transfers: ' + p),
  ];
}

/** Saves a draft. Returns the problems instead when it can't be saved. */
export async function saveSettingDraft(id: SettingId): Promise<string[]> {
  const d = settingDrafts()[id];
  if (!d) return [];
  const problems = settingProblems(id);
  if (problems.length) return problems;
  if (id === 'reminders') await saveReminderSettings(d.value as ReminderValue);
  else if (id === 'custom_fields') await saveFields((d.value as FieldsValue).fields);
  else if (id === 'stages') await saveStages((d.value as StagesValue).stages);
  else await saveCodePatterns(d.value as CodeValue);
  delete settingDrafts()[id];
  keepSettingDrafts();
  return [];
}

export function unsavedSettingIds(): SettingId[] {
  return SETTING_IDS.filter(isSettingDirty);
}

/** Every unsaved part of Settings, by its title. */
export function unsavedSettingTitles(): string[] {
  return [...unsavedLists().map((n) => LIST_INFO[n].title), ...unsavedSettingIds().map((id) => SETTING_TITLES[id])];
}

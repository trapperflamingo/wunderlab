// The lab's stages: what they're called, their short form for batch codes,
// their order, which are hidden, and any the lab added. Every stage works
// like one of the five built-in kinds (agar, liquid culture, grain spawn,
// bulk substrate, fruiting); the kind decides behaviour such as moving to
// fruiting on a harvest, flushes, and which recipes fit. Batches store the
// stage key, so renaming never touches records.
import { STAGES, STAGE_ABBR, STAGE_LABELS } from '../core/constants';
import type { StageDef, StageKind, StageSettings } from '../core/types';
import { memo } from '../data/memo';
import { state } from '../data/state';
import { StoreDB } from '../data/store';

export const STAGE_KINDS = STAGES as StageKind[];
export const KIND_LABELS: Record<StageKind, string> = {
  agar: 'Agar',
  lc: 'Liquid culture',
  grain: 'Grain spawn',
  substrate: 'Bulk substrate',
  fruiting: 'Fruiting',
};
export const MAX_STAGES = 15;
export const MAX_STAGE_LABEL = 30;
export const MAX_ABBR = 4;

export const DEFAULT_STAGES: StageDef[] = STAGE_KINDS.map((k) => ({
  key: k,
  label: STAGE_LABELS[k],
  abbr: STAGE_ABBR[k],
  kind: k,
}));

/** A key for a stage the lab adds. */
export function newStageKey(): string {
  return 'st' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** A name: one line, no markup characters (names come from other devices and files too). */
const str = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[<>"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** A short form: letters and digits, upper case. */
export function cleanAbbr(v: unknown): string {
  return String(v ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, MAX_ABBR);
}

/**
 * Makes a stored list safe to use. Broken entries are dropped, and a
 * built-in stage that is missing is added back hidden, so batches that use it
 * still have a name.
 */
export function cleanStages(list: unknown): StageDef[] {
  const out: StageDef[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object' || out.length >= MAX_STAGES + STAGE_KINDS.length) continue;
    const r = raw as Record<string, unknown>;
    const key = String(r.key || '');
    const builtIn = (STAGE_KINDS as string[]).includes(key);
    if (seen.has(key) || (!builtIn && !/^st[a-z0-9]{3,30}$/.test(key))) continue;
    const kind = builtIn ? (key as StageKind) : (r.kind as StageKind);
    if (!STAGE_KINDS.includes(kind)) continue;
    seen.add(key);
    const d: StageDef = { key, label: str(r.label, MAX_STAGE_LABEL), abbr: cleanAbbr(r.abbr), kind };
    if (r.hidden) d.hidden = true;
    out.push(d);
  }
  for (const d of DEFAULT_STAGES) if (!seen.has(d.key)) out.push({ ...d, hidden: true });
  return out;
}

function stored(): StageSettings | undefined {
  return (state.lab_lists || []).find((l) => l.id === 'stages') as StageSettings | undefined;
}

/** Every stage, hidden ones included, in the lab's order. */
export function allStages(): StageDef[] {
  const s = stored();
  return memo('stages', [state.lab_lists, s], () =>
    s ? cleanStages(s.stages) : DEFAULT_STAGES.map((d) => ({ ...d })),
  );
}

function stageMap(): Map<string, StageDef> {
  const all = allStages();
  return memo('stageMap', [all], () => new Map(all.map((d) => [d.key, d])));
}

/** The stage keys offered when starting or editing a batch, in order. */
export function stageKeys(): string[] {
  const all = allStages();
  return memo('stageKeys', [all], () => all.filter((d) => !d.hidden).map((d) => d.key));
}

/** Visible stages, plus hidden ones some batch still uses: for lists and charts. */
export function shownStageKeys(): string[] {
  const all = allStages();
  return memo('shownStageKeys', [all, state.batches], () => {
    const used = new Set(state.batches.map((b) => b.stage));
    return all.filter((d) => !d.hidden || used.has(d.key)).map((d) => d.key);
  });
}

function stageDef(key: string | null | undefined): StageDef | null {
  return (key && stageMap().get(key)) || null;
}

/** A stage's name; an unknown key (from a newer app, say) shows as itself. */
export function stageLabel(key: string | null | undefined): string {
  const d = stageDef(key);
  return d ? d.label || KIND_LABELS[d.kind] : String(key || '');
}

export function stageAbbr(key: string | null | undefined): string {
  const d = stageDef(key);
  if (d && d.abbr) return d.abbr;
  return cleanAbbr(d ? d.label : key).slice(0, 2) || 'ST';
}

/** What a stage behaves like. Unknown keys behave like grain spawn: colonizing, no flushes. */
export function stageKind(key: string | null | undefined): StageKind {
  return stageDef(key)?.kind || ((STAGE_KINDS as string[]).includes(String(key)) ? (key as StageKind) : 'grain');
}

export const isFruiting = (key: string | null | undefined) => stageKind(key) === 'fruiting';
export const isBulk = (key: string | null | undefined) => stageKind(key) === 'substrate';

/** The stage a transfer from this one usually goes to: the next visible stage. */
export function nextStage(key: string | null | undefined): string {
  const keys = stageKeys();
  const i = keys.indexOf(String(key));
  if (i < 0) return keys[0] || 'agar';
  return keys[Math.min(i + 1, keys.length - 1)];
}

/**
 * Where a batch goes when it starts fruiting or is harvested: the first
 * fruiting-kind stage after its own, else any fruiting stage, else 'fruiting'.
 */
export function fruitingStageAfter(key: string | null | undefined): string {
  if (isFruiting(key)) return String(key);
  const all = allStages();
  const i = all.findIndex((d) => d.key === key);
  const after = all.slice(i + 1).find((d) => d.kind === 'fruiting' && !d.hidden);
  return (after || all.find((d) => d.kind === 'fruiting' && !d.hidden) || { key: 'fruiting' }).key;
}

/** How many batches are at each stage. */
export function stageUsage(): Map<string, number> {
  return memo('stageUsage', [state.batches], () => {
    const m = new Map<string, number>();
    for (const b of state.batches) m.set(b.stage, (m.get(b.stage) || 0) + 1);
    return m;
  });
}

/** Problems that stop a stage list from being saved. */
export function checkStages(list: StageDef[]): string[] {
  const problems: string[] = [];
  const labels = new Map<string, number>();
  const abbrs = new Map<string, number>();
  if (list.filter((d) => !(STAGE_KINDS as string[]).includes(d.key)).length > MAX_STAGES)
    problems.push('At most ' + MAX_STAGES + ' added stages.');
  for (const d of list) {
    if (!d.label.trim()) problems.push('Every stage needs a name.');
    else {
      const k = d.label.trim().toLowerCase();
      labels.set(k, (labels.get(k) || 0) + 1);
    }
    if (!d.abbr) problems.push((d.label || 'A stage') + ' needs a short form (letters or digits).');
    else abbrs.set(d.abbr, (abbrs.get(d.abbr) || 0) + 1);
  }
  for (const [k, n] of labels) if (n > 1) problems.push('Two stages are called "' + k + '".');
  for (const [a, n] of abbrs) if (n > 1) problems.push('Two stages use the short form ' + a + '.');
  if (!list.some((d) => !d.hidden)) problems.push('Keep at least one stage showing.');
  return [...new Set(problems)];
}

export function isStagesCustomized(list: StageDef[] = allStages()): boolean {
  return JSON.stringify(cleanStages(list)) !== JSON.stringify(DEFAULT_STAGES);
}

export async function saveStages(list: StageDef[]): Promise<void> {
  await StoreDB.put('lab_lists', { id: 'stages', stages: cleanStages(list) } as StageSettings);
}

/** The first visible stage that works like a kind, for a starting point such as a spore print → agar. */
export function firstStageOfKind(kind: StageKind): string {
  const all = allStages();
  return (all.find((d) => d.kind === kind && !d.hidden) || all.find((d) => !d.hidden) || { key: kind }).key;
}

/** The stages to offer for a batch: the visible ones, plus its own if that is hidden. */
export function stageChoices(current?: string | null): string[] {
  const keys = stageKeys();
  return current && !keys.includes(current) && stageDef(current) ? [...keys, current] : keys;
}

// The lab's batch code patterns: one for starting batches, one for batches
// made from a parent. A pattern is plain characters plus parts in braces:
//
//   {strain}  strain code          {parent}  parent batch's code (transfers)
//   {stage}   stage abbreviation   {gen}     generation number
//   {yy} {mm} {dd}  start date     {n} {nn} {nnn}  running number (1, 01, 001)
//
// Every pattern has exactly one running number, so the next code can always
// be found; codes already taken are still skipped as before.
import { stageAbbr } from './stages';
import type { CodeSettings } from '../core/types';
import { StoreDB } from '../data/store';
import { state } from '../data/state';

export const DEFAULT_CODES = { root: '{strain}-{stage}{nn}', child: '{parent}-{stage}{nn}' };
export const MAX_PATTERN = 60;
const MAX_CODE = 60;

const PART = /\{(strain|parent|stage|gen|yy|mm|dd|n{1,3})\}/g;
const NUMBER = /\{n{1,3}\}/g;

export interface CodeContext {
  strain?: string | null;
  parent?: string | null;
  stage: string;
  gen: number;
  /** Start date, YYYY-MM-DD. */
  date: string;
}

function stored(): CodeSettings | undefined {
  return (state.lab_lists || []).find((l) => l.id === 'batch_codes') as CodeSettings | undefined;
}

/** True when the lab's patterns differ from the built-in ones. */
export function isCodesCustomized(): boolean {
  const p = codePatterns();
  return p.root !== DEFAULT_CODES.root || p.child !== DEFAULT_CODES.child;
}

/** The lab's patterns, or the built-in ones (also for any pattern that no longer checks out). */
export function codePatterns(): { root: string; child: string } {
  const s = stored();
  return {
    root: s && !checkPattern(s.root, false).length ? s.root : DEFAULT_CODES.root,
    child: s && !checkPattern(s.child, true).length ? s.child : DEFAULT_CODES.child,
  };
}

/** Problems with a pattern; empty when it can be used. */
export function checkPattern(p: string, child: boolean): string[] {
  const out: string[] = [];
  if (typeof p !== 'string' || !p.trim()) return ['Enter a pattern.'];
  if (p.length > MAX_PATTERN) out.push('A pattern can be at most ' + MAX_PATTERN + ' characters.');
  const numbers = (p.match(NUMBER) || []).length;
  if (numbers !== 1) out.push('Use exactly one running number: {n}, {nn} or {nnn}.');
  if (!child && p.includes('{parent}')) out.push('{parent} only works for batches made from a parent.');
  const rest = p.replace(PART, '');
  if (/[{}]/.test(rest)) out.push('Unknown part in braces. Use the parts listed below.');
  else if (/[^A-Za-z0-9._-]/.test(rest)) out.push('Use letters, numbers, - _ and . outside the braces.');
  return out;
}

function fill(p: string, ctx: CodeContext): string {
  const [y, m, d] = (ctx.date || '').split('-');
  const map: Record<string, string> = {
    strain: (ctx.strain || 'LAB').replace(/[^A-Za-z0-9._-]/g, ''),
    parent: (ctx.parent || '').replace(/[^A-Za-z0-9._-]/g, ''),
    stage: stageAbbr(ctx.stage),
    gen: String(Math.max(1, Math.round(ctx.gen) || 1)),
    yy: (y || '').slice(2),
    mm: m || '',
    dd: d || '',
  };
  return p.replace(PART, (whole, name: string) => (name.startsWith('n') ? whole : map[name]));
}

/**
 * The code a pattern gives, split around its running number, and the next
 * free number given the codes already used.
 */
export function nextCode(
  pattern: string,
  ctx: CodeContext,
  used: Iterable<string> = StoreDB.mem.batches.map((b) => b.batch_code),
): { prefix: string; suffix: string; width: number; startNum: number; code: string } {
  const filled = fill(pattern, ctx);
  const m = filled.match(/\{(n{1,3})\}/);
  const prefix = m ? filled.slice(0, m.index) : filled + '-';
  const suffix = m ? filled.slice((m.index || 0) + m[0].length) : '';
  const width = m ? m[1].length : 2;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^' + esc(prefix) + '(\\d+)' + esc(suffix) + '$');
  let max = 0;
  for (const c of used) {
    const hit = re.exec(c || '');
    if (hit) max = Math.max(max, parseInt(hit[1], 10));
  }
  const startNum = max + 1;
  return {
    prefix,
    suffix,
    width,
    startNum,
    code: (prefix + String(startNum).padStart(width, '0') + suffix).slice(0, MAX_CODE),
  };
}

/** The n-th code of a run, for transfers that make several batches at once. */
export function codeAt(prefix: string, suffix: string, width: number, n: number): string {
  return (prefix + String(n).padStart(width, '0') + suffix).slice(0, MAX_CODE);
}

/** An example code for the Settings screen. */
export function exampleCode(pattern: string, child: boolean): string {
  return nextCode(
    pattern,
    {
      strain: 'PO-BLU',
      parent: child ? 'PO-BLU-AG01' : null,
      stage: child ? 'grain' : 'agar',
      gen: child ? 2 : 1,
      date: '2026-12-24',
    },
    [],
  ).code;
}

export async function saveCodePatterns(v: { root: string; child: string }): Promise<void> {
  await StoreDB.put('lab_lists', { id: 'batch_codes', root: v.root.trim(), child: v.child.trim() } as CodeSettings);
}

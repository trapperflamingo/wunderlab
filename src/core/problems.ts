// Where every part of the app says that something went wrong. It only passes
// the word on: data/problem-log.ts keeps it. Problems noted before the log is
// ready wait here.

export type ProblemKind = 'error' | 'crash' | 'desktop' | 'save' | 'backup' | 'sync' | 'file';

export interface Problem {
  kind: ProblemKind;
  /** What the app was doing, in fixed words: never anything a person typed. */
  what: string;
  err: unknown;
  at: string;
}

/** A problem as the log keeps it, with anything private taken out. */
export interface LogEntry {
  at: string;
  version: string;
  kind: ProblemKind;
  what: string;
  message: string;
  stack: string[];
  screen?: string;
  steps?: string[];
  /** How often it had happened since the app was opened. */
  times?: number;
}

const early: Problem[] = [];
let keep: ((p: Problem) => void) | null = null;

export function noteProblem(kind: ProblemKind, what: string, err?: unknown): void {
  console.warn('[WunderLab] ' + what, err ?? '');
  const p = { kind, what, err, at: new Date().toISOString() };
  if (keep) keep(p);
  else if (early.length < 20) early.push(p);
}

export function onProblem(fn: (p: Problem) => void): void {
  keep = fn;
  early.splice(0).forEach(fn);
}

// The last buttons pressed, by the button's fixed name, never what it was pressed on.
const STEPS = 20;
const steps: string[] = [];
let stepNoted: ((all: string[]) => void) | null = null;

export function noteStep(name: string, screen = ''): void {
  const step = [name, screen].filter((s) => /^[a-z][a-z0-9-]*$/.test(s)).join(' ');
  if (!step) return;
  steps.push(step);
  if (steps.length > STEPS) steps.shift();
  stepNoted?.([...steps]);
}
export const recentSteps = (): string[] => [...steps];
export function onStep(fn: (all: string[]) => void): void {
  stepNoted = fn;
}

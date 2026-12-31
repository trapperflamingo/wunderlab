// Takes anything private out of an error before it is kept: records, names,
// account and folder names.
import type { LabData } from '../core/types';

const MAX_TEXT = 500;
const MAX_FRAMES = 12;

/** Fields the app fills in with its own fixed words, needed to understand an error. */
const FIXED =
  /(^|_)(id|ids|at|date|stage|status|type|category|unit|units|store|kind|priority|url|file|op|reason|repeat|measure)$/;

/** Every piece of text people typed into the lab, longest first. */
export function typedTexts(lab: LabData): string[] {
  const found = new Set<string>();
  const walk = (v: unknown, key: string): void => {
    if (typeof v === 'string') {
      if (!FIXED.test(key) && v.length < 5000)
        for (const line of [v, ...v.split('\n')]) if (line.trim().length >= 3) found.add(line.trim());
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(lab, '');
  return [...found].sort((a, b) => b.length - a.length);
}

const letter = /[\p{L}\p{N}]/u;
/** Replaces whole words only, so a strain called "Ann" leaves "Cannot" alone. */
function without(text: string, typed: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const i = text.indexOf(typed, from);
    if (i < 0) return out + text.slice(from);
    const end = i + typed.length;
    const inWord = letter.test(text[i - 1] || '') || letter.test(text[end] || '');
    out += text.slice(from, i) + (inWord ? typed : '[lab text]');
    from = end;
  }
}

export function cleanText(text: string, typed: readonly string[] = []): string {
  let t = text
    .slice(0, 4000)
    .replace(/data:[\w/+.-]+[;,][^\s"')]*/g, '[data]')
    // Before the web addresses: "save@index.js" is a place in the code.
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    // Web addresses: only the name of the script file and the place in it.
    .replace(/\b[a-z][a-z+.-]*:\/\/[^\s"')]*/gi, (u) => u.replace(/[?#][^:]*/, '').match(/([^/]*)$/)![1] || '[address]')
    .replace(/\busers\/[^/\s"')]+/gi, 'users/[id]')
    // A folder path can hold a person's name: keep the last part's ending only.
    .replace(/(?:\/(?:home|Users|root|media|mnt|run\/media)\b|~\/|[A-Z]:\\)[^"'\n:]*/g, (p) => {
      const ending = p.match(/\.[a-z0-9]{1,5}\b/i);
      return '[file' + (ending ? ' ' + ending[0] : '') + ']';
    })
    // Quoted words can come from a record or a spreadsheet; names in the code stay.
    .replace(/(^|[^\p{L}\p{N}])(["'`“‘])([^"'`“”‘’]{1,300})(["'`”’])(?![\p{L}\p{N}])/gu, (all, before, _open, inner) =>
      /^[a-z_$][A-Za-z_$]*(\.[A-Za-z_$]+)*$/.test(inner) ? all : before + '"[text]"',
    );
  for (const w of typed) if (t.includes(w)) t = without(t, w);
  return t.length > MAX_TEXT ? t.slice(0, MAX_TEXT) + ' [cut]' : t;
}

/** The kind of error, its message, and where in the code it happened. */
export function readError(err: unknown, typed: readonly string[]): { message: string; stack: string[] } {
  if (err === undefined || err === null) return { message: '', stack: [] };
  const e = err as { name?: unknown; message?: unknown; code?: unknown; stack?: unknown };
  const isObject = typeof err === 'object';
  const said = isObject && 'message' in e ? String(e.message) : isObject ? '' : String(err);
  const name = isObject && typeof e.name === 'string' ? e.name : '';
  const code = isObject && typeof e.code === 'string' ? ' (' + e.code + ')' : '';
  // The place lines only: the message can run over several lines before them.
  const stack = String((isObject && e.stack) || '')
    .replace(said, '')
    .split('\n')
    .filter((l) => /:\d+:\d+\)?\s*$/.test(l))
    .slice(0, MAX_FRAMES)
    .map((l) => cleanText(l.trim(), typed));
  return { message: cleanText((name ? name + ': ' : '') + said + code, typed), stack };
}

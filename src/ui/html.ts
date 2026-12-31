// Safe HTML building. Everything put into an html`` template is escaped,
// unless it is itself the result of html`` (or of raw(), for markup that is
// known to be safe, such as an icon). Arrays are joined; null, undefined and
// false print nothing, so `${cond && html`…`}` works.
import { esc } from '../core/format';

export class SafeHtml {
  /** The row or card this is, when its template is one element with a data-key: see ui/pieces.ts. */
  readonly keyed: { tag: string; key: string } | null;
  private text: string | null = null;
  constructor(
    readonly parts: readonly (string | SafeHtml)[],
    keyed: { tag: string; key: string } | null = null,
  ) {
    this.keyed = keyed;
  }
  /** The markup. Joined once, when first asked for. */
  get value(): string {
    return (this.text ??= this.parts.map((p) => (typeof p === 'string' ? p : p.value)).join(''));
  }
  toString(): string {
    return this.value;
  }
}

type Part = SafeHtml | string | number | null | undefined | false | readonly Part[];

function put(part: Part, out: (string | SafeHtml)[]): void {
  if (part === null || part === undefined || part === false || part === '') return;
  if (part instanceof SafeHtml) out.push(part);
  else if (Array.isArray(part)) for (const p of part) put(p, out);
  else out.push(esc(String(part)));
}

/** Which value of a template is its element's data-key, or -1 when the template isn't one keyed element. */
const keyPlaces = new WeakMap<TemplateStringsArray, { at: number; tag: string }>();
function keyPlace(strings: TemplateStringsArray): { at: number; tag: string } {
  let place = keyPlaces.get(strings);
  if (!place) {
    const tag = strings[0].match(/^<([a-z][a-z0-9]*)\s/)?.[1] || '';
    const at = strings.findIndex((s) => s.includes('>') || s.endsWith(' data-key="'));
    const whole =
      tag && at >= 0 && !strings[at].includes('>') && strings[strings.length - 1].endsWith('</' + tag + '>');
    keyPlaces.set(strings, (place = { at: whole ? at : -1, tag }));
  }
  return place;
}

export function html(strings: TemplateStringsArray, ...parts: Part[]): SafeHtml {
  const out: (string | SafeHtml)[] = [strings[0]];
  for (let i = 0; i < parts.length; i++) {
    put(parts[i], out);
    out.push(strings[i + 1]);
  }
  const { at, tag } = keyPlace(strings);
  return new SafeHtml(out, at < 0 ? null : { tag, key: esc(String(parts[at])) });
}

/** Marks a string as already-safe markup. Only for markup this app built itself. */
export function raw(markup: string | SafeHtml): SafeHtml {
  return markup instanceof SafeHtml ? markup : new SafeHtml([markup]);
}

/** Built markup as elements not yet on the page: pictures don't load and nothing runs. */
export function fragment(content: SafeHtml | string): DocumentFragment {
  const t = document.createElement('template');
  t.innerHTML = String(content);
  return t.content;
}

/** Puts built markup into an element, replacing what was there. Main screens use drawScreen() (ui/draw.ts). */
export function setHtml(el: Element, content: SafeHtml): void {
  el.innerHTML = content.value;
}

/** Adds built markup at the end of an element. */
export function appendHtml(el: Element, content: SafeHtml): void {
  el.insertAdjacentHTML('beforeend', content.value);
}

/** Joins pieces of markup with a separator (itself escaped unless it is markup). */
export function joinHtml(parts: readonly SafeHtml[], sep: SafeHtml | string = ''): SafeHtml {
  const s = html`${sep}`;
  return new SafeHtml(parts.flatMap((p, i) => (i ? [s, p] : [p])));
}

/** A bare attribute such as ` selected` or ` checked`, when `on` is true. */
export function flag(
  on: unknown,
  name: 'selected' | 'checked' | 'disabled' | 'required' | 'open' | 'hidden',
): SafeHtml {
  return new SafeHtml(on ? [' ' + name] : []);
}

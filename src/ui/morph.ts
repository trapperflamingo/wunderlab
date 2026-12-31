// Changes what is on the page to match newly built markup, touching only what
// differs. Elements that stay keep everything the markup doesn't know about:
// focus, cursor, selected text, scroll position and loaded pictures.
//
// Children are matched within their own parent only:
//  - by `data-key` (or id) where there is one: list rows carry their record's id,
//    so a row stays the same row when others are added, removed or re-sorted;
//  - otherwise to the next unused element with the same tag and first class.

/** Fields holding typed text the app hasn't read yet: a redraw must not wipe it. */
const typing = new WeakSet<EventTarget>();

/**
 * Notes which fields are being typed in. `readsAsTyped` says whether the app takes
 * in a field on every keystroke; such a field always shows what the app holds.
 * Capture phase, so it runs before the app's own handlers.
 */
export function watchTyping(doc: Document, readsAsTyped: (field: Element) => boolean): void {
  doc.addEventListener('input', (e) => e.target && !readsAsTyped(e.target as Element) && typing.add(e.target), true);
  doc.addEventListener('change', (e) => e.target && typing.delete(e.target), true);
  doc.addEventListener(
    'submit',
    (e) => Array.from((e.target as HTMLFormElement).elements).forEach((f) => typing.delete(f)),
    true,
  );
}

/** Rows and cards still to be read in, when a redraw can skip the unchanged ones (ui/pieces.ts). */
export interface Pieces {
  /** Is this a stand-in for one? */
  is(el: Element): boolean;
  /** True when what is on the page was drawn from the same markup: leave it alone. */
  same(old: Element, standIn: Element): boolean;
  /** The changed piece, read in to compare with the one on the page. */
  open(standIn: Element): Element;
  /** The piece on the page now matches. */
  drawn(old: Element, standIn: Element): void;
  /** A new element with everything inside it read in. */
  fill(el: Element): Element;
}

const isElement = (n: Node): n is Element => n.nodeType === 1;

/** What an element must share with another to become it. */
function kind(el: Element): string {
  const type = el.nodeName === 'INPUT' ? el.getAttribute('type') || '' : '';
  const key = el.getAttribute('data-key') || el.id;
  return el.nodeName + ':' + type + (key ? '#' + key : '.' + (el.classList[0] || ''));
}
const hasKey = (el: Element) => !!(el.getAttribute('data-key') || el.id);

function morphAttributes(from: Element, to: Element): void {
  for (const a of Array.from(to.attributes)) {
    if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value);
  }
  for (const a of Array.from(from.attributes)) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name);
}

/**
 * What a field shows can differ from its markup; a redraw puts it back to what the
 * app holds. Reads the wanted value now (matching the contents empties `to`) and
 * returns the step that applies it.
 */
function fieldUpdate(from: Element, to: Element): () => void {
  if (from instanceof HTMLInputElement && from.type !== 'file') {
    const { checked, value } = to as HTMLInputElement;
    return () => {
      if (from.checked !== checked) from.checked = checked;
      if (from.value !== value) from.value = value;
    };
  }
  if (from instanceof HTMLTextAreaElement) {
    const { value } = to as HTMLTextAreaElement;
    return () => {
      if (from.value !== value) from.value = value;
    };
  }
  if (from instanceof HTMLSelectElement) {
    const { selectedIndex } = to as HTMLSelectElement;
    return () => {
      if (from.selectedIndex !== selectedIndex) from.selectedIndex = selectedIndex;
    };
  }
  return () => {};
}

function morphElement(from: Element, to: Element, pieces?: Pieces): void {
  // Names of people are filled in after a redraw: leave the ones already there.
  const who = to.getAttribute('data-who');
  if (who && who === from.getAttribute('data-who')) return;
  // An unchanged row needs no closer look, unless it holds fields.
  if (hasKey(to) && from.isEqualNode(to) && !to.matches(FIELDS) && !to.querySelector(FIELDS)) return;
  const updateField = fieldUpdate(from, to);
  morphAttributes(from, to);
  morphChildren(from, to, pieces);
  if (!beingTyped(from)) updateField();
}
const beingTyped = (field: Element) => typing.has(field) && field === field.ownerDocument.activeElement;
const FIELDS = 'input,select,textarea';

/** Puts the fields of an unchanged piece back to what its markup says, as comparing it would. */
export function resetFields(root: Element): void {
  root.querySelectorAll(FIELDS).forEach((f) => {
    if (beingTyped(f)) return;
    if (f instanceof HTMLSelectElement) {
      const all = Array.from(f.options);
      let at = all.map((o) => o.defaultSelected).lastIndexOf(true);
      if (at < 0) at = all.findIndex((o) => !o.disabled);
      if (f.selectedIndex !== at) f.selectedIndex = at;
    } else if (f instanceof HTMLTextAreaElement || (f instanceof HTMLInputElement && f.type !== 'file')) {
      if (f instanceof HTMLInputElement && f.checked !== f.defaultChecked) f.checked = f.defaultChecked;
      if (f.type !== 'checkbox' && f.type !== 'radio' && f.value !== f.defaultValue) f.value = f.defaultValue;
    }
  });
}

/** Makes the children of `from` match the children of `to`. Uses up `to`. */
export function morphChildren(from: Element, to: ParentNode & Node, pieces?: Pieces): void {
  // What is on the page now, waiting to be claimed.
  const texts: Node[] = [];
  const plain: Element[] = [];
  const keyed = new Map<string, Element[]>();
  const spare = new Set<Node>();
  for (const n of Array.from(from.childNodes)) {
    spare.add(n);
    if (!isElement(n)) texts.push(n);
    else if (!hasKey(n)) plain.push(n);
    else {
      const k = kind(n);
      const same = keyed.get(k);
      if (same) same.push(n);
      else keyed.set(k, [n]);
    }
  }
  let nextText = 0;
  let nextPlain = 0;
  const claim = (n: Node): Node | undefined => {
    if (!isElement(n)) return texts[nextText++];
    const k = kind(n);
    if (hasKey(n)) return keyed.get(k)?.shift();
    const at = plain.findIndex((p, i) => i >= nextPlain && kind(p) === k);
    if (at < 0) return undefined;
    nextPlain = at + 1;
    return plain[at];
  };
  const wanted = Array.from(to.childNodes).map((next) => {
    const old = claim(next);
    if (old) spare.delete(old);
    return { next, old };
  });
  spare.forEach((n) => from.removeChild(n));

  // Put them in order, moving as few as possible: moving loses focus and scroll.
  let cur = from.firstChild;
  for (const { next, old } of wanted) {
    const node = old || (pieces && isElement(next) ? pieces.fill(next) : next);
    if (old && node === cur) cur = cur.nextSibling;
    else if (old && cur && cur.nextSibling === node) cur = node.nextSibling;
    else from.insertBefore(node, cur);
    if (!old) continue;
    if (isElement(old)) {
      const standIn = pieces?.is(next as Element) ? (next as Element) : null;
      if (!standIn) morphElement(old, next as Element, pieces);
      else if (!pieces!.same(old, standIn)) {
        morphElement(old, pieces!.open(standIn), pieces);
        pieces!.drawn(old, standIn);
      }
    } else if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
  }
}

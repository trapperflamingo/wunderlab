// Small DOM helpers with types the screens can rely on.

/** Element by id. Most look-ups are form fields, so that is the default type. */
export function byId<T extends HTMLElement = HTMLInputElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** First element matching a selector, typed as a form field by default. */
export function query<T extends Element = HTMLInputElement>(selector: string, root: ParentNode = document): T | null {
  return root.querySelector<T>(selector);
}

// Writing the same text or class again makes the browser lay the page out again
// for nothing. These write only what differs: use them for anything outside the
// screen that is updated on every redraw.
export function setText(el: Element | null, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}
export function setClass(el: Element, cls: string): void {
  if (el.className !== cls) el.className = cls;
}
export function setAttr(el: Element, name: string, value: string | null): void {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

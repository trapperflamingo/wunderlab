// A redraw changes the screen in place, so focus normally stays where it is.
// It is lost only when the focused element had to move, or was replaced: then
// this puts it back, with the cursor.

/** A selector that finds "the same" element after a redraw, or null. */
function keyOf(el: Element): string | null {
  if (el.id) return '#' + CSS.escape(el.id);
  const attrs = ['data-action', 'data-field', 'name', 'data-id', 'data-key'];
  const parts = attrs
    .filter((a) => el.hasAttribute(a))
    .map((a) => '[' + a + '="' + CSS.escape(el.getAttribute(a) || '') + '"]');
  return parts.length ? el.tagName.toLowerCase() + parts.join('') : null;
}

/** Remembers the focused element inside `root`; call the result after the redraw. */
export function keepFocus(root: HTMLElement): () => void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body || !root.contains(active)) return () => {};
  const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null;
  let start: number | null = null;
  let end: number | null = null;
  try {
    start = field ? field.selectionStart : null;
    end = field ? field.selectionEnd : null;
  } catch {
    // number and date inputs have no selection
  }
  const key = keyOf(active);
  return () => {
    if (document.activeElement === active) return;
    const el = active.isConnected ? active : key ? root.querySelector<HTMLElement>(key) : null;
    if (!el) return;
    el.focus({ preventScroll: true });
    if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && start !== null) {
      try {
        el.setSelectionRange(start, end ?? start);
      } catch {
        // not a text field
      }
    }
  };
}

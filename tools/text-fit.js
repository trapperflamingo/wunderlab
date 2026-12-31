// Finds text that doesn't fit: cut off, spilling out of its box, or off the
// screen. Run in the page; returns a list of descriptions, empty when all is
// well. Shared by the e2e test for large text and tools/. Not formatted by
// Prettier, like tools/ux-measure.js.
() => {
  const out = new Set();
  const root = document.querySelector('#modal-root:not(.hidden) .modal-box') || document.body;
  const seen = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const name = (e) => e.tagName.toLowerCase() + '.' + String(e.className).trim().split(/\s+/).slice(0, 3).join('.') + ' "' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '"';
  if (document.documentElement.scrollWidth > innerWidth + 1) out.add('page scrolls sideways');
  for (const e of root.querySelectorAll('*')) {
    if (!seen(e) || e.closest('svg, .sr-only, [aria-hidden="true"], [inert]')) continue;
    const s = getComputedStyle(e);
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const text = e.textContent.trim();
    if (!text) continue;
    if (/hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2) out.add('cut off: ' + name(e));
    if (/hidden|clip/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 3) out.add('cut off below: ' + name(e));
    if (own && s.overflowX === 'visible' && s.display !== 'inline' && e.scrollWidth > e.clientWidth + 2) out.add('spills out: ' + name(e));
    if (!own) continue;
    let p = e.parentElement;
    let scrolls = false;
    for (; p && p !== root; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) scrolls = true;
    const r = e.getBoundingClientRect();
    if (!scrolls && (r.right > innerWidth + 1 || r.left < -1)) out.add('off the screen: ' + name(e));
  }
  return [...out];
}

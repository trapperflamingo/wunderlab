// Measures what is visible now against the Material 3 review's rules: text
// under 12px, contrast under 4.5:1 (3:1 for large text), and (on a phone)
// touch targets under 48 x 48. Shared by tools/ux-audit.py and the e2e test.
// The file is one function expression, evaluated in the page with (phone).
(phone) => {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lum = (c) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const blend = (top, under) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  };
  const page = parse(
    getComputedStyle(document.documentElement)
      .getPropertyValue('--bg')
      .trim()
      .replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)},${parseInt(g, 16)},${parseInt(b, 16)})`),
  ) || [9, 6, 18, 1];
  // The colours behind an element: one, or each stop of a gradient (the worst one counts).
  const stops = (img) => (img.match(/rgba?\([^)]+\)/g) || []).map(parse);
  const behind = (el) => {
    const layers = [];
    let grad = null;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage.includes('gradient')) {
        const g = stops(cs.backgroundImage);
        if (g.length && g.every((c) => c[3] >= 0.95)) {
          grad = g;
          break;
        }
      }
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    const bases = grad ? grad.map((g) => g.slice(0, 3).concat(1)) : [page];
    return bases.map((base) => {
      let col = base;
      for (let i = layers.length - 1; i >= 0; i--) col = blend(layers[i], col);
      return col;
    });
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    if (r.right <= 0 || r.left >= innerWidth) return null;
    if (el.closest('[inert]') && !el.closest('#modal-root,#confirm-root')) return null;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || +cs.opacity === 0) return null;
    return r;
  };
  const name = (el) =>
    (
      el.tagName.toLowerCase() +
      '.' +
      (el.className.baseVal ?? el.className).toString().trim().split(/\s+/).slice(0, 2).join('.') +
      '[' +
      (el.getAttribute('data-action') || '') +
      ']'
    )
      .toString()
      .slice(0, 40) +
    ' "' +
    (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 24) +
    '"';
  const small = [],
    low = [],
    tiny = [];
  for (const el of document.querySelectorAll('body *')) {
    if (['SCRIPT', 'STYLE', 'SVG', 'PATH', 'svg', 'path', 'OPTION'].includes(el.tagName)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const ctl = el.matches('input:not([type=hidden]),select,textarea');
    if (!own && !ctl) continue;
    const r = shown(el);
    if (!r) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    if (size < 12) small.push([size, name(el)]);
    const fg = parse(cs.color);
    if (!fg || cs.backgroundClip === 'text' || cs.webkitTextFillColor === 'rgba(0, 0, 0, 0)') continue;
    const ratio = Math.min(
      ...behind(el).map((bg) => {
        const f = blend(fg, bg);
        const a = lum(f),
          b = lum(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }),
    );
    const large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5)) low.push([Math.round(ratio * 100) / 100, cs.color, name(el)]);
  }
  if (phone)
    for (const el of document.querySelectorAll(
      'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [data-action]:not(form):not(tr):not(div.modal-overlay)',
    )) {
      const r = shown(el);
      if (!r) continue;
      if (el.matches('input[type=checkbox],input[type=radio]') && el.closest('label')) {
        const l = el.closest('label').getBoundingClientRect();
        if (l.width >= 48 && l.height >= 48) continue;
      }
      // the hit area counts: an element can be enlarged by an invisible ::before or ::after
      let w = r.width,
        h = r.height;
      for (const pseudo of ['::before', '::after']) {
        const ps = getComputedStyle(el, pseudo);
        if (ps.content !== 'none' && ps.position === 'absolute') {
          w = Math.max(w, parseFloat(ps.width) || 0);
          h = Math.max(h, parseFloat(ps.height) || 0);
        }
      }
      if (w < 47.5 || h < 47.5) tiny.push([Math.round(w) + 'x' + Math.round(h), name(el)]);
    }
  return { small, low, tiny };
};

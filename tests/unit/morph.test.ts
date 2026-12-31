// @vitest-environment jsdom
// The in-place redraw must always end with exactly the page a full rebuild would give.
import { beforeEach, describe, expect, it } from 'vitest';
import { morphChildren, watchTyping } from '../../src/ui/morph';

const box = () => document.getElementById('box')!;
const to = (markup: string) => {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content;
};
const draw = (markup: string) => morphChildren(box(), to(markup));
const rows = (ids: string[]) => ids.map((id) => `<li data-key="${id}">${id}<input value="${id}"></li>`).join('');
const key = (id: string) => box().querySelector('[data-key="' + id + '"]')!;

watchTyping(document, (f) => f.hasAttribute('data-live'));
beforeEach(() => {
  document.body.innerHTML = '<div id="box"></div>';
});

describe('morphChildren', () => {
  it('gives the same page as a full rebuild, for thousands of random changes', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const make = (depth: number): string =>
      Array.from({ length: rnd(6) }, () => {
        const tag = ['div', 'span', 'button', 'ul'][rnd(4)];
        const attrs =
          (rnd(2) ? ` data-key="k${rnd(6)}"` : '') +
          (rnd(2) ? ` class="c${rnd(3)}${rnd(2) ? ' on' : ''}"` : '') +
          (rnd(3) ? '' : ` title="t${rnd(4)}"`);
        const field = [
          `<input value="${rnd(3)}">`,
          `<input type="checkbox"${rnd(2) ? ' checked' : ''}>`,
          `<select>${Array.from({ length: rnd(4) }, (_, i) => `<option${rnd(2) ? ' selected' : ''}>${i}</option>`).join('')}</select>`,
          `<textarea>${rnd(4) || ''}</textarea>`,
          `text ${rnd(5)} `,
          '',
        ][rnd(6)];
        return `<${tag}${attrs}>${field}${depth ? make(depth - 1) : ''}</${tag}>`;
      }).join(rnd(2) ? ' ' : '');
    const shown = (root: ParentNode) =>
      Array.from(root.querySelectorAll<HTMLInputElement>('input,select,textarea')).map((f) => [f.value, f.checked]);
    for (let i = 0; i < 1500; i++) {
      const markup = make(3);
      // Someone changed a field without the app taking it up: a redraw puts it back.
      box()
        .querySelectorAll<HTMLInputElement>('input,textarea')
        .forEach((f) => (f.value = 'x'));
      const fresh = document.createElement('div');
      fresh.innerHTML = markup;
      draw(markup);
      fresh.id = 'box';
      expect(box().isEqualNode(fresh)).toBe(true);
      expect(shown(box())).toEqual(shown(fresh));
    }
  }, 60_000);

  it('keeps rows the same rows when one is added, removed or moved, and moves only that one', () => {
    draw(rows(['a', 'b', 'c', 'd']));
    const before = ['a', 'b', 'c', 'd'].map(key);
    let moved: string[] = [];
    const insert = box().insertBefore.bind(box());
    box().insertBefore = ((n: Element, ref: Node | null) => {
      moved.push(n.getAttribute('data-key')!);
      return insert(n, ref);
    }) as typeof insert;
    for (const [order, move] of [
      [['new', 'a', 'b', 'c', 'd'], ['new']],
      [['a', 'b', 'c', 'd'], []],
      [['d', 'a', 'b', 'c'], ['d']],
      [['a', 'b', 'c', 'd'], ['d']],
    ]) {
      moved = [];
      draw(rows(order));
      expect(moved).toEqual(move);
      expect(['a', 'b', 'c', 'd'].map(key)).toEqual(before);
      before.forEach((el, i) => expect(key('abcd'[i])).toBe(el));
    }
  });

  it('leaves a field alone while it is typed in, and takes the app’s value once it is done', () => {
    draw('<input id="q" value="">');
    const q = document.getElementById('q') as HTMLInputElement;
    q.focus();
    q.value = 'ab';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    draw('<p>new</p><input id="q" value="a" data-idx="4">');
    expect(q.getAttribute('data-idx')).toBe('4'); // everything but the text still updates
    expect(document.activeElement).toBe(q);
    expect(q.value).toBe('ab');
    q.dispatchEvent(new Event('change', { bubbles: true }));
    draw('<input id="q" value="AB">');
    expect(q.value).toBe('AB');
  });

  it('shows the app’s tidied-up value while typing, in a field the app reads on every keystroke', () => {
    draw('<input id="s" data-live value="">');
    const s = document.getElementById('s') as HTMLInputElement;
    s.focus();
    s.value = 'sp';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    draw('<input id="s" data-live value="SP">');
    expect(s.value).toBe('SP');
  });

  it('does not reload pictures or lose names already filled in', () => {
    draw('<img src="data:,1"><span data-who="u1"></span>');
    const img = box().querySelector('img');
    box().querySelector('span')!.textContent = 'Sam';
    draw('<p>x</p><img src="data:,1"><span data-who="u1"></span>');
    expect(box().querySelector('img')).toBe(img);
    expect(box().querySelector('span')!.textContent).toBe('Sam');
  });
});

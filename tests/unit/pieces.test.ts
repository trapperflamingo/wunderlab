// @vitest-environment jsdom
// Skipping unchanged rows and cards must never show: a redraw ends with the page a full rebuild gives.
import { beforeEach, expect, it } from 'vitest';
import { drawScreen } from '../../src/ui/draw';
import { html, type SafeHtml } from '../../src/ui/html';
import { labelTables } from '../../src/ui/tables';
import { view } from '../../src/ui/view';

let screen: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  screen = document.getElementById('app')!;
});
let seed = 11;
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const field = () =>
  [
    html`<input value="${rnd(3)}" />`,
    html`<input type="checkbox" ${rnd(2) ? html`checked` : ''} />`,
    html`<select>
      <option disabled>0</option>
      <option>1</option>
      <option ${rnd(2) ? html`selected` : ''}>2</option>
    </select>`,
    html`<textarea>${rnd(3)}</textarea>`,
    html`<b class="c${rnd(2)}">${'<' + rnd(3)}</b>`,
    null,
  ][rnd(6)];
const keys = () => [0, 1, 2, 3, 4, 5].filter(() => rnd(3)).sort(() => rnd(3) - 1);
const card = (depth: number): SafeHtml =>
  html`<section class="card">
    ${field()}
    ${keys().map(
      (k) =>
        html`<div class="r${rnd(2)}" data-key="${'k' + k}">
          ${field()}${depth && rnd(2) ? card(depth - 1) : 'text ' + rnd(2)}
        </div>`,
    )}
  </section>`;
const table = () =>
  html`<table class="stack">
    <thead>
      <tr>
        <th>A${rnd(2)}</th>
        <th>B</th>
      </tr>
    </thead>
    <tbody>
      ${keys().map(
        (k) =>
          html`<tr data-key="${k}">
            <td>${rnd(2)}</td>
            <td>${field()}</td>
          </tr>`,
      )}
    </tbody>
  </table>`;
const shown = (root: ParentNode) =>
  Array.from(root.querySelectorAll<HTMLInputElement>('input,select,textarea')).map((f) => [f.value, f.checked]);

it('matches a full rebuild after thousands of random redraws and outside changes', () => {
  for (let i = 0; i < 2000; i++) {
    const content = html`<h1>${rnd(2)}</h1>
      ${card(2)}${table()}${rnd(2) ? card(1) : ''}`;
    // Fields changed by a person, and the page changed by other code.
    screen.querySelectorAll<HTMLInputElement>('input,textarea').forEach((f) => rnd(2) && (f.value = 'x'));
    screen.querySelectorAll<HTMLInputElement>('input').forEach((f) => rnd(3) || (f.checked = !f.checked));
    const any = Array.from(screen.querySelectorAll('*'));
    if (any.length && rnd(2)) {
      const el = any[rnd(any.length)];
      [() => el.setAttribute('class', 'odd'), () => (el.textContent = 'odd'), () => el.remove()][rnd(3)]();
    }
    drawScreen(screen, content);
    const fresh = document.createElement('div');
    fresh.innerHTML = content.value;
    labelTables(fresh);
    fresh.id = 'app';
    expect(screen.isEqualNode(fresh)).toBe(true);
    expect(shown(screen)).toEqual(shown(fresh));
  }
}, 60_000);

it('leaves unchanged rows alone and touches only the changed one', () => {
  const list = (names: string[]) =>
    html`<ul>
      ${names.map((n, i) => html`<li data-key="${i}"><i>${n}</i></li>`)}
    </ul>`;
  view.currentView = 'notes';
  drawScreen(screen, list(['a', 'b', 'c']));
  const before = Array.from(screen.querySelectorAll('i'));
  const seen = new MutationObserver(() => {});
  seen.observe(screen, { subtree: true, childList: true, characterData: true, attributes: true });
  drawScreen(screen, list(['a', 'B', 'c']));
  expect(seen.takeRecords().map((r) => r.target.nodeValue)).toEqual(['B']);
  expect(Array.from(screen.querySelectorAll('i'))).toEqual(before);
  drawScreen(screen, list(['a', 'B', 'c']));
  expect(seen.takeRecords()).toEqual([]);
  expect(screen.innerHTML).not.toContain('data-piece');
});

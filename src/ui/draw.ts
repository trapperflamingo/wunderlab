// Puts a screen on the page. The same screen drawn again is updated in place
// (ui/morph.ts); a different one replaces what was there.
import type { SafeHtml } from './html';
import { morphChildren } from './morph';
import { PageMemory } from './pieces';
import { view } from './view';

const drawn = new WeakMap<Element, string>();
const pages = new WeakMap<Element, PageMemory>();
const screenKey = () => view.currentView + '|' + (view.logBatchId || '') + '|' + (view.lineageFocus || '');

/** True when the screen about to be drawn is the one already showing. */
export const sameScreen = (el: Element): boolean => drawn.get(el) === screenKey();

export function drawScreen(el: Element, content: SafeHtml): void {
  let page = pages.get(el);
  if (!page) pages.set(el, (page = new PageMemory(el)));
  if (sameScreen(el)) {
    morphChildren(el, page.redraw(content), page);
  } else {
    el.replaceChildren(page.fresh(content));
    drawn.set(el, screenKey());
  }
  page.done();
}

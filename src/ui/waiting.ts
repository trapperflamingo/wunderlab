// Shows that something slow is going on: exports, backups, restores, photo
// uploads. One strip at the bottom for all of them, saying what is happening:
// - a turning ring when the length isn't known;
// - a bar with "3 of 12" when it is.
// Quick work never shows it. The button that started the work is off until it
// ends, so a second tap can't start it twice.
import { byId } from './dom';

/** Work shorter than this shows nothing. */
const QUIET_MS = 400;
/** More records than this takes long enough to say so before starting. */
const HEAVY = 3000;

export interface Wait {
  /** How far along: 3 of 12. */
  step(done: number, total: number): void;
}

const running: { label: string; done: number; total: number; visible: boolean }[] = [];

function draw(): void {
  const root = byId('wait-root');
  const now = running.filter((w) => w.visible).pop();
  if (!now) return root.replaceChildren();
  let box = root.querySelector('.wait');
  if (!box) {
    box = document.createElement('div');
    box.className = 'wait';
    const ring = document.createElement('span');
    ring.className = 'spinner';
    ring.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'wait-text';
    text.setAttribute('role', 'status');
    // Outside the status text, or a screen reader would say every step.
    const count = document.createElement('span');
    count.className = 'wait-count mono';
    box.append(ring, text, count, document.createElement('progress'));
    root.replaceChildren(box);
  }
  const text = box.querySelector('.wait-text')!;
  if (text.textContent !== now.label) text.textContent = now.label;
  const known = now.total > 1;
  box.classList.toggle('known', known);
  box.querySelector('.wait-count')!.textContent = known ? now.done + ' of ' + now.total : '';
  const bar = box.querySelector('progress')!;
  bar.hidden = !known;
  bar.max = now.total || 1;
  bar.value = now.done;
  bar.setAttribute('aria-label', now.label);
}

const TOUCHES = ['pointerdown', 'click', 'keydown', 'beforeinput', 'change', 'submit', 'drop', 'paste'];
const ignore = (ev: Event) => {
  ev.preventDefault();
  ev.stopImmediatePropagation();
};
/** Ignores every press and key until the function it returns is called. */
function lockScreen(): () => void {
  TOUCHES.forEach((t) => window.addEventListener(t, ignore, true));
  document.body.classList.add('locked');
  return () => {
    TOUCHES.forEach((t) => window.removeEventListener(t, ignore, true));
    document.body.classList.remove('locked');
  };
}

/** Lets the browser put the strip on screen before work that blocks it. */
const painted = () => new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok)));

/**
 * Runs `work` with the strip showing `label` ("Saving the workbook"). `button`
 * is off meanwhile. `size` is the number of records, for work that keeps the
 * browser too busy to draw: when large, the strip shows before it starts.
 * `lock` is for work that changes the whole lab: nothing can be edited meanwhile.
 */
export async function withWait<T>(
  label: string,
  work: (wait: Wait) => Promise<T>,
  opts: { button?: Element | null; size?: number; lock?: boolean } = {},
): Promise<T | undefined> {
  const button = opts.button as HTMLButtonElement | null | undefined;
  if (button?.getAttribute('aria-busy') === 'true') return undefined;
  const me = { label, done: 0, total: 0, visible: false };
  running.push(me);
  const wasOff = button?.disabled;
  if (button) {
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
  }
  const show = () => {
    me.visible = true;
    draw();
  };
  const timer = setTimeout(show, QUIET_MS);
  const unlock = opts.lock ? lockScreen() : () => {};
  try {
    if ((opts.size || 0) > HEAVY) {
      show();
      await painted();
    }
    return await work({
      step(done, total) {
        me.done = done;
        me.total = total;
        if (me.visible) draw();
      },
    });
  } finally {
    unlock();
    clearTimeout(timer);
    running.splice(running.indexOf(me), 1);
    draw();
    if (button) {
      button.removeAttribute('aria-busy');
      button.disabled = !!wasOff;
    }
  }
}

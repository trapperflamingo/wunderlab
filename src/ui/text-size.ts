// How large the text is on this device. Every text size, icon and the rail
// are in rem, so the root size scales them together; the browser's or
// system's own text size counts too. From 125% up, <html data-text="large">
// lets the styles give rows and grids more room.
import { prefs } from '../data/prefs';

/** 1 at the normal size, 2 when text is twice as large. */
export const textScale = (): number => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

export function applyTextSize(): void {
  const root = document.documentElement;
  const size = prefs().textSize;
  root.style.fontSize = size === 100 ? '' : size + '%';
  if (textScale() >= 1.25) root.dataset.text = 'large';
  else delete root.dataset.text;
}

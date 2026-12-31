import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMessages, clearOldMessage, showMessage, showNotice } from '../../src/ui/messages';

const text = () => [...document.querySelectorAll('.toast > span')].map((e) => e.textContent);
const press = (cls: string) => document.querySelector<HTMLElement>(cls)?.click();

describe('messages', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="toast-root" role="status"></div>';
  });
  afterEach(() => {
    vi.runAllTimers();
    clearMessages();
    vi.useRealTimers();
  });

  it('shows one at a time, and a plain one goes by itself', () => {
    showMessage({ text: 'a', kind: 'success' });
    showMessage({ text: 'b', kind: 'success' });
    expect(text()).toEqual(['b']);
    vi.advanceTimersByTime(4900);
    expect(text()).toEqual(['b']);
    vi.advanceTimersByTime(500);
    expect(text()).toEqual([]);
  });

  it('keeps one with Undo until it is used or closed', () => {
    const undo = vi.fn();
    showMessage({ text: 'a', kind: 'success', undo });
    vi.advanceTimersByTime(600000);
    expect(text()).toEqual(['a']);
    press('.toast-undo');
    expect(undo).toHaveBeenCalledOnce();
    expect(text()).toEqual([]);
  });

  it('gives an error or Undo a moment before a lesser message follows', () => {
    showMessage({ text: 'failed', kind: 'error' });
    showMessage({ text: 'info', kind: 'info' });
    expect(text()).toEqual(['failed']);
    vi.advanceTimersByTime(2500);
    expect(text()).toEqual(['info']);
  });

  it('makes a notice wait its turn, and drops it when it is old', () => {
    showMessage({ text: 'a', kind: 'info' });
    showNotice('7 tasks due');
    expect(text()).toEqual(['a']);
    vi.advanceTimersByTime(5300);
    expect(text()).toEqual(['7 tasks due']);
    showMessage({ text: 'b', kind: 'success', undo: () => {} });
    showNotice('Back online.');
    vi.advanceTimersByTime(61000);
    press('.toast-close');
    expect(text()).toEqual([]);
  });

  it('stops the clock while the pointer is on it', () => {
    showMessage({ text: 'a', kind: 'info' });
    const el = document.querySelector('.toast')!;
    el.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60000);
    expect(text()).toEqual(['a']);
    el.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(5300);
    expect(text()).toEqual([]);
  });

  it('clears an older message when a window opens, not one just shown', () => {
    showMessage({ text: 'a', kind: 'success', undo: () => {} });
    clearOldMessage();
    expect(text()).toEqual(['a']);
    vi.advanceTimersByTime(1500);
    clearOldMessage();
    expect(text()).toEqual([]);
  });
});

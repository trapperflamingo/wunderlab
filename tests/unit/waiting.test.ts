import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withWait, type Wait } from '../../src/ui/waiting';

const strip = () => document.querySelector('.wait');
const text = (sel: string) => document.querySelector(sel)?.textContent;

describe('waiting', () => {
  let done: () => void;
  let wait: Wait;
  const work = (w: Wait) => {
    wait = w;
    return new Promise<void>((ok) => (done = ok));
  };
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="wait-root"></div><button id="b">Go</button>';
  });
  afterEach(() => vi.useRealTimers());

  it('says nothing about quick work', async () => {
    const p = withWait('Saving', work);
    vi.advanceTimersByTime(300);
    expect(strip()).toBeNull();
    done();
    await p;
    vi.advanceTimersByTime(1000);
    expect(strip()).toBeNull();
  });

  it('shows a ring, then a bar once the length is known, and goes when done', async () => {
    const p = withWait('Uploading photos', work);
    vi.advanceTimersByTime(500);
    expect(text('.wait-text')).toBe('Uploading photos');
    expect(document.querySelector('progress')!.hidden).toBe(true);
    wait.step(3, 12);
    expect(text('.wait-count')).toBe('3 of 12');
    expect(document.querySelector('progress')).toMatchObject({ hidden: false, value: 3, max: 12 });
    done();
    await p;
    expect(strip()).toBeNull();
  });

  it('keeps the button off so the work cannot start twice, also after a failure', async () => {
    const button = document.querySelector<HTMLButtonElement>('#b')!;
    const p = withWait('Saving', work, { button });
    expect(button.disabled).toBe(true);
    const again = vi.fn();
    await withWait('Saving', again, { button });
    expect(again).not.toHaveBeenCalled();
    done();
    await p;
    expect(button.disabled).toBe(false);
    await expect(withWait('Saving', () => Promise.reject(new Error('disk full')), { button })).rejects.toThrow();
    expect(button.disabled).toBe(false);
    expect(strip()).toBeNull();
  });
});

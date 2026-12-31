import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNewer } from '../../src/core/version';
// @ts-expect-error a plain script, without types
import { releaseNotes } from '../../tools/release-notes.mjs';

const host = vi.hoisted(() => ({ newestVersion: vi.fn<() => Promise<string | null>>() }));
vi.mock('../../src/platform', () => ({ platformStorage: host }));
vi.mock('../../src/ui/backup-run', () => ({ hasLabData: () => lab.filled }));
const lab = { filled: true };

const DAY = 24 * 60 * 60 * 1000;
const { prefs, resetPrefs, setPrefs } = await import('../../src/data/prefs');
const { safeStorage } = await import('../../src/data/persist-bridge');
const { startUpdateClock, versionWaiting } = await import('../../src/ui/updates');
const { clearMessages } = await import('../../src/ui/messages');

const title = () => document.querySelector('#modal-root .modal-title')?.textContent;
const message = () => document.querySelector('.toast > span')?.textContent;
const allow = (updates: 'ask' | 'on' | 'off') => setPrefs((p) => (p.updates = updates));

describe('versions', () => {
  it('compares them as numbers', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.1.0', '0.1.0')).toBe(false);
    expect(isNewer('0.1.9', '0.2.0')).toBe(false);
    for (const odd of ['', 'v0.2.0', '0.2', '9.9.9-beta', '9.9.9.9']) expect(isNewer(odd, '0.1.0')).toBe(false);
  });
});

describe('checking for new versions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    host.newestVersion.mockReset().mockResolvedValue('99.0.0');
    document.body.innerHTML =
      '<div id="toast-root"></div><div id="modal-root" class="hidden"></div><div id="confirm-root" class="hidden"></div>';
    safeStorage.remove('wunderlab_update_check');
    lab.filled = true;
    allow('ask');
  });
  afterEach(() => {
    clearMessages();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('asks first, once, and closing the question means no', async () => {
    startUpdateClock();
    await vi.advanceTimersByTimeAsync(4000);
    expect(title()).toBe('Check for new versions?');
    expect(prefs().updates).toBe('off');
    document.getElementById('modal-root')!.className = 'hidden';
    document.getElementById('modal-root')!.innerHTML = '';
    await vi.advanceTimersByTimeAsync(3 * DAY);
    expect(title()).toBeUndefined();
    expect(host.newestVersion).not.toHaveBeenCalled();
  });

  it('does not ask over an empty lab, another window, or someone typing', async () => {
    lab.filled = false;
    startUpdateClock();
    await vi.advanceTimersByTimeAsync(4000);
    lab.filled = true;
    document.getElementById('confirm-root')!.className = '';
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    document.getElementById('confirm-root')!.className = 'hidden';
    document.body.insertAdjacentHTML('beforeend', '<input id="typing" />');
    document.getElementById('typing')!.focus();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(title()).toBeUndefined();
    document.getElementById('typing')!.blur();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(title()).toBe('Check for new versions?');
  });

  it('once allowed, checks once a day and offers the page', async () => {
    allow('on');
    startUpdateClock();
    await vi.advanceTimersByTimeAsync(3100);
    expect(host.newestVersion).toHaveBeenCalledTimes(1);
    expect(message()).toBe(`WunderLab 99.0.0 is out. You have ${__APP_VERSION__}.`);
    const link = document.querySelector<HTMLAnchorElement>('.toast a')!;
    expect(link.href).toBe('https://github.com/trapperflamingo/wunderlab/releases/latest');
    expect(link.dataset.action).toBe('open-project');
    expect(versionWaiting()).toBe('99.0.0');
    await vi.advanceTimersByTimeAsync(20 * 60 * 60 * 1000);
    expect(host.newestVersion).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60 * 60 * 1000);
    expect(host.newestVersion).toHaveBeenCalledTimes(2);
  });

  it('says nothing when offline or up to date, and tries again within the hour when offline', async () => {
    allow('on');
    host.newestVersion.mockRejectedValueOnce("it can't be reached").mockResolvedValue(__APP_VERSION__);
    startUpdateClock();
    await vi.advanceTimersByTimeAsync(3100);
    expect(message()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(host.newestVersion).toHaveBeenCalledTimes(2);
    expect(message()).toBeUndefined();
    expect(versionWaiting()).toBe('');
  });

  it('keeps the answer when the device is reset to the standard layout', () => {
    allow('off');
    setPrefs((p) => (p.textSize = 150));
    expect(resetPrefs()).toMatchObject({ updates: 'off', textSize: 100 });
  });
});

describe('release notes', () => {
  const log = '# What changed\n\n## 0.3.0\n\n- New.\n\n## 0.2.0\n\n- Old.\n\n## 0.1.0\n';
  it('gives the text of that version only', () => {
    expect(releaseNotes('v0.3.0', '0.3.0', log)).toMatch(/^- New\.\n\n## Which file/);
    expect(releaseNotes('v0.2.0', '0.2.0', log)).not.toContain('New');
  });
  it('refuses a wrong tag or a version nothing is written about', () => {
    expect(() => releaseNotes('v0.3.1', '0.3.0', log)).toThrow('but the app is version');
    expect(() => releaseNotes('v0.1.0', '0.1.0', log)).toThrow('nothing');
    expect(() => releaseNotes('v0.4.0', '0.4.0', log)).toThrow('nothing');
  });
  it('has something to say about the current version', () => {
    expect(releaseNotes('v' + __APP_VERSION__, __APP_VERSION__, readFileSync('CHANGELOG.md', 'utf8'))).toBeTruthy();
  });
});

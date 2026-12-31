// Desktop and browser notifications: whether they are on, and sending one.
import { ALERTS_KEY } from '../lab/timeline';
import { Persist, safeStorage } from '../data/persist-bridge';

export function alertsEnabled() {
  const v = safeStorage.get(ALERTS_KEY, '');
  if (v) return v === 'on';
  return !!(Persist && typeof Persist.notify === 'function');
}
export function systemNotify(title: string, body: string) {
  try {
    if (Persist && typeof Persist.notify === 'function') {
      Promise.resolve(Persist.notify(title, body)).catch(() => {});
      return true;
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body: body });
      return true;
    }
  } catch (e) {
    /* notifications unavailable */
  }
  return false;
}

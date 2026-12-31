// What stays in this browser: settings that belong to the device, and which
// lab was open last. Storage can be blocked; everything still works without it.
const LOCAL_PREFIX = 'wl_local:';

function tryLocal<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (e) {
    return fallback;
  }
}

export const localSettings = {
  all(): Record<string, string> {
    const out: Record<string, string> = {};
    tryLocal(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(LOCAL_PREFIX) === 0) out[k.slice(LOCAL_PREFIX.length)] = localStorage.getItem(k) || '';
      }
    }, undefined);
    return out;
  },
  set: (key: string, val: string) => tryLocal(() => localStorage.setItem(LOCAL_PREFIX + key, val), undefined),
  remove: (key: string) => tryLocal(() => localStorage.removeItem(LOCAL_PREFIX + key), undefined),
};

/** The lab a person opened last here; asked again when it can't be kept. */
const choiceKey = (person: string | null) => 'wl_lab:' + (person || 'anon');
export const rememberedLab = (person: string | null) =>
  tryLocal<string | null>(() => localStorage.getItem(choiceKey(person)), null);
export const rememberLab = (person: string | null, lab: string) =>
  tryLocal(() => localStorage.setItem(choiceKey(person), lab), undefined);

// Which lab is open and what this person may do in it.
import { dataEvents } from './events';
import { Memory } from './memory';
import { Persist } from './persist-bridge';

export function currentLab(): string | null {
  return Memory.mode === 'device' && Persist ? (Persist.lab ?? null) : null;
}

/** In a shared lab, the person who logged an entry. */
export function byMe(): { by?: string } {
  return currentLab() === 'shared' && Persist?.userId ? { by: Persist.userId } : {};
}

export function viewOnly(): boolean {
  return currentLab() === 'shared' && !Persist?.canWrite;
}

/** Lab settings (its lists) are changed by the owner only, when a lab is shared. */
export function canEditSettings(): boolean {
  if (viewOnly()) return false;
  return currentLab() !== 'shared' || !!Persist?.isOwner;
}

let refusedAt = 0;
/** True (and tells the person, at most every 3 s) when changes are not allowed. */
export function refuseWrite(): boolean {
  if (!viewOnly()) return false;
  if (Date.now() - refusedAt > 3000) {
    refusedAt = Date.now();
    dataEvents.writeRefused();
  }
  return true;
}

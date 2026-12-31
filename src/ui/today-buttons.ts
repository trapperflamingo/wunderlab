import { raw, type SafeHtml } from './html';
// The big buttons on the Today screen. Which ones show, and in what order,
// is a preference of each device.
import { prefs, type TodayButton } from '../data/prefs';

export const TODAY_BUTTON_INFO: Record<TodayButton, { label: string; icon: string; attrs: SafeHtml }> = {
  log: { label: 'Log a batch', icon: 'check', attrs: raw('data-action="log-open"') },
  harvest: { label: 'Harvest', icon: 'scale', attrs: raw('data-action="open-harvest-modal"') },
  photo: { label: 'Photo', icon: 'images', attrs: raw('data-action="open-photo-upload"') },
  note: { label: 'Note', icon: 'book', attrs: raw('data-action="open-note-modal"') },
  'new-batch': { label: 'New batch', icon: 'plus', attrs: raw('data-action="open-batch-create"') },
  task: { label: 'Reminder', icon: 'bell', attrs: raw('data-action="open-task-modal"') },
  culture: { label: 'New culture', icon: 'flask', attrs: raw('data-action="open-culture-modal"') },
  stock: { label: 'Stock', icon: 'package', attrs: raw('data-action="nav" data-view="inventory"') },
};

export function todayButtons(): TodayButton[] {
  return prefs().todayButtons;
}

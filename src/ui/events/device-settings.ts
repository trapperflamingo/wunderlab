// Settings → This device. Each change applies at once and stays on this device.
import { drawRail } from '../rail';
import { applyTextSize } from '../text-size';
import {
  DASHBOARD_CARDS,
  MAX_TODAY_BUTTONS,
  START_VIEWS,
  TODAY_BUTTONS,
  resetPrefs,
  setPrefs,
  TEXT_SIZES,
  type TextSize,
  type CardId,
  type StartView,
  type TodayButton,
  forgetBoxUnits,
} from '../../data/prefs';
import { onActions } from '../actions';
import { updateChrome } from '../chrome';
import { showConfirm, showToast } from '../feedback';
import { renderView } from '../render';

function applied(): void {
  applyTextSize();
  drawRail();
  renderView();
  updateChrome();
}

function swap<T>(list: T[], i: number, by: number): void {
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
}

const buttonOf = (el: Element) => el.getAttribute('data-id') as TodayButton;
const cardOf = (el: Element) => el.getAttribute('data-id') as CardId;

onActions('change', {
  'pref-start': async (el) => {
    const v = el.value as StartView;
    if (!START_VIEWS.includes(v)) return;
    setPrefs((p) => {
      p.startView = v;
    });
    showToast('The app will open here from now on.', 'info');
    applied();
  },
  'pref-text': async (el) => {
    const v = Number(el.value) as TextSize;
    if (!TEXT_SIZES.includes(v)) return;
    setPrefs((p) => {
      p.textSize = v;
    });
    applied();
  },
  'pref-btn-add': async (el) => {
    const b = el.value as TodayButton;
    if (!TODAY_BUTTONS.includes(b)) return;
    setPrefs((p) => {
      if (!p.todayButtons.includes(b) && p.todayButtons.length < MAX_TODAY_BUTTONS) p.todayButtons.push(b);
    });
    applied();
  },
});

onActions('click', {
  'pref-unit': async (el) => {
    const kind = el.getAttribute('data-kind');
    const val = el.getAttribute('data-val');
    // Boxes of this kind follow the new choice again.
    if (kind === 'weight' || kind === 'volume' || kind === 'temperature') forgetBoxUnits(kind);
    setPrefs((p) => {
      if (kind === 'weight' && (val === 'metric' || val === 'imperial')) p.units.weight = val;
      if (kind === 'volume' && (val === 'metric' || val === 'imperial')) p.units.volume = val;
      if (kind === 'temperature' && (val === 'C' || val === 'F')) p.units.temperature = val;
    });
    applied();
  },
  'pref-box-units-reset': async () => {
    forgetBoxUnits();
    showToast("Every box uses this device's units again.", 'info');
    applied();
  },
  'pref-btn-up': async (el) => applyButtons((list) => swap(list, list.indexOf(buttonOf(el)), -1)),
  'pref-btn-down': async (el) => applyButtons((list) => swap(list, list.indexOf(buttonOf(el)), 1)),
  'pref-btn-remove': async (el) =>
    applyButtons((list) => {
      const i = list.indexOf(buttonOf(el));
      if (i >= 0 && list.length > 1) list.splice(i, 1);
    }),
  'pref-card-up': async (el) =>
    applyCards((cards) =>
      swap(
        cards,
        cards.findIndex((c) => c.id === cardOf(el)),
        -1,
      ),
    ),
  'pref-card-down': async (el) =>
    applyCards((cards) =>
      swap(
        cards,
        cards.findIndex((c) => c.id === cardOf(el)),
        1,
      ),
    ),
  'pref-card-toggle': async (el) =>
    applyCards((cards) => {
      const c = cards.find((x) => x.id === cardOf(el));
      if (!c || !DASHBOARD_CARDS.includes(c.id)) return;
      // Keep at least one card on Analytics.
      if (!c.hidden && cards.filter((x) => !x.hidden).length <= 1) return;
      if (c.hidden) delete c.hidden;
      else c.hidden = true;
    }),
  'pref-reset': async () => {
    showConfirm({
      title: 'Reset this device?',
      message:
        'Start screen, text size, units, Today buttons and Analytics cards go back to how the app comes. Your lab data and the lab lists are not affected.',
      confirmText: 'Reset',
      onConfirm: () => {
        resetPrefs();
        applied();
        showToast('This device is back to the standard layout.');
      },
    });
  },
});

function applyButtons(change: (list: TodayButton[]) => void): void {
  setPrefs((p) => change(p.todayButtons));
  applied();
}

function applyCards(change: (cards: { id: CardId; hidden?: boolean }[]) => void): void {
  setPrefs((p) => change(p.cards));
  applied();
}

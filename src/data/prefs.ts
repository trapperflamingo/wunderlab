// Preferences for this device only: how one person likes the app to look and
// behave here. They are not lab data, so they never sync or go into backups;
// each phone and computer keeps its own.
import { UNIT_KEY } from '../core/constants';
import { isUnit, unitKind, type MeasureKind } from '../core/measure';
import { safeStorage } from './persist-bridge';

export const PREFS_KEY = 'wunderlab_device_prefs_v1';

export type UnitChoice = 'metric' | 'imperial';
export type TempChoice = 'C' | 'F';

export const START_VIEWS = [
  'auto',
  'today',
  'dashboard',
  'log',
  'tasks',
  'genealogy',
  'cultures',
  'inventory',
  'gallery',
  'notes',
] as const;
export type StartView = (typeof START_VIEWS)[number];

/** Analytics cards, in their built-in order. */
export const DASHBOARD_CARDS = ['photos', 'tasks', 'totals', 'contamination', 'strains', 'fields', 'harvests'] as const;
export type CardId = (typeof DASHBOARD_CARDS)[number];

/** Buttons the Today screen can offer, in their built-in order. */
export const TODAY_BUTTONS = ['log', 'harvest', 'photo', 'note', 'new-batch', 'task', 'culture', 'stock'] as const;
export type TodayButton = (typeof TODAY_BUTTONS)[number];
const DEFAULT_TODAY_BUTTONS: TodayButton[] = ['log', 'harvest', 'photo', 'note'];
export const MAX_TODAY_BUTTONS = 6;

export const TEXT_SIZES = [100, 125, 150, 200] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

const UPDATE_CHOICES = ['ask', 'on', 'off'] as const;
type UpdateChoice = (typeof UPDATE_CHOICES)[number];

export interface DevicePrefs {
  /** Screen the app opens on. 'auto': Today on a phone, Analytics on a computer. */
  startView: StartView;
  todayButtons: TodayButton[];
  /** Analytics cards in the order shown; hidden ones are left out. */
  cards: { id: CardId; hidden?: boolean }[];
  units: { weight: UnitChoice; volume: UnitChoice; temperature: TempChoice };
  /**
   * The unit each box was last switched to, by box name (such as
   * 'harvest.wet'). Boxes not listed follow `units`.
   */
  boxUnits: Record<string, string>;
  /** Text size in percent. */
  textSize: TextSize;
  /** The side rail is kept slim on a wide screen. */
  railCollapsed: boolean;
  /** Whether the desktop app may look for new versions; 'ask' until it has asked. */
  updates: UpdateChoice;
}

const MAX_BOX_UNITS = 200;
const BOX_NAME = /^[a-z][a-z0-9._-]{0,60}$/i;

/** Countries that weigh in pounds and ounces; and those that give temperatures in °F. */
const IMPERIAL_REGIONS = ['US', 'LR', 'MM'];
const FAHRENHEIT_REGIONS = ['US', 'LR', 'BS', 'BZ', 'KY', 'PW', 'FM', 'MH'];

/** The country part of the device's language setting ('en-US' → 'US'), if it has one. */
export function deviceRegion(tags?: readonly string[]): string | null {
  const list = tags ?? [
    ...(typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : []),
    Intl.DateTimeFormat().resolvedOptions().locale,
  ];
  for (const tag of list) {
    try {
      const region = tag ? new Intl.Locale(tag).region : undefined;
      if (region) return region.toUpperCase();
    } catch {
      // not a language tag; try the next
    }
  }
  return null;
}

/** Starting units for a device that has never chosen: from its region, metric when unknown. */
export function regionUnits(region = deviceRegion()): { weight: UnitChoice; temperature: TempChoice } {
  return {
    weight: region && IMPERIAL_REGIONS.includes(region) ? 'imperial' : 'metric',
    temperature: region && FAHRENHEIT_REGIONS.includes(region) ? 'F' : 'C',
  };
}

/** Units before device preferences existed, or from the region on a new device. */
function startingUnits(): DevicePrefs['units'] {
  const old = safeStorage.get(UNIT_KEY, '');
  if (old === 'metric' || old === 'imperial')
    return { weight: old, volume: old, temperature: old === 'imperial' ? 'F' : 'C' };
  const r = regionUnits();
  return { weight: r.weight, volume: r.weight, temperature: r.temperature };
}

function defaultPrefs(): DevicePrefs {
  return {
    startView: 'auto',
    todayButtons: [...DEFAULT_TODAY_BUTTONS],
    cards: DASHBOARD_CARDS.map((id) => ({ id })),
    units: startingUnits(),
    boxUnits: {},
    textSize: 100,
    railCollapsed: false,
    updates: 'ask',
  };
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

/** Makes stored preferences safe to use: unknown values fall back to the defaults. */
export function cleanPrefs(raw: unknown): DevicePrefs {
  const d = defaultPrefs();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const buttons = Array.isArray(r.todayButtons)
    ? [...new Set(r.todayButtons.filter((b: unknown) => TODAY_BUTTONS.includes(b as TodayButton)))].slice(
        0,
        MAX_TODAY_BUTTONS,
      )
    : d.todayButtons;
  // Cards: keep the stored order, drop unknown ones, add any new card at the end.
  const seen = new Set<CardId>();
  const cards: DevicePrefs['cards'] = [];
  if (Array.isArray(r.cards))
    for (const c of r.cards) {
      const id = c && c.id;
      if (DASHBOARD_CARDS.includes(id) && !seen.has(id)) {
        seen.add(id);
        cards.push(c.hidden ? { id, hidden: true } : { id });
      }
    }
  for (const id of DASHBOARD_CARDS) if (!seen.has(id)) cards.push({ id });
  const u = (r.units && typeof r.units === 'object' ? r.units : {}) as Record<string, unknown>;
  return {
    startView: oneOf(r.startView, START_VIEWS, d.startView),
    todayButtons: (buttons.length ? buttons : d.todayButtons) as TodayButton[],
    cards,
    units: {
      weight: oneOf(u.weight, ['metric', 'imperial'] as const, d.units.weight),
      volume: oneOf(u.volume, ['metric', 'imperial'] as const, d.units.volume),
      temperature: oneOf(u.temperature, ['C', 'F'] as const, d.units.temperature),
    },
    boxUnits: cleanBoxUnits(r.boxUnits),
    textSize: TEXT_SIZES.includes(r.textSize) ? r.textSize : 100,
    railCollapsed: r.railCollapsed === true,
    updates: oneOf(r.updates, UPDATE_CHOICES, d.updates),
  };
}

function cleanBoxUnits(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_BOX_UNITS))
    if (BOX_NAME.test(k) && isUnit(v)) out[k] = v;
  return out;
}

let current: DevicePrefs | null = null;

export function prefs(): DevicePrefs {
  if (!current) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(safeStorage.get(PREFS_KEY, 'null'));
    } catch {
      raw = null;
    }
    current = cleanPrefs(raw);
  }
  return current;
}

/**
 * All three units at once, as the Metric/Imperial shortcut does. Boxes then
 * all follow the new choice, forgetting units they were switched to.
 */
export function setAllUnits(u: UnitChoice): DevicePrefs {
  return setPrefs((p) => {
    p.units = { weight: u, volume: u, temperature: u === 'imperial' ? 'F' : 'C' };
    p.boxUnits = {};
  });
}

/** The unit a box was last switched to, if any. */
export function boxUnit(box: string): string | null {
  return prefs().boxUnits[box] || null;
}

export function rememberBoxUnit(box: string, unit: string): void {
  if (!BOX_NAME.test(box) || !isUnit(unit) || prefs().boxUnits[box] === unit) return;
  setPrefs((p) => {
    p.boxUnits[box] = unit;
  });
}

/** Forgets box units, of one kind or all; boxes then follow the device's units again. */
export function forgetBoxUnits(kind?: MeasureKind): void {
  setPrefs((p) => {
    for (const k of Object.keys(p.boxUnits)) if (!kind || unitKind(p.boxUnits[k]) === kind) delete p.boxUnits[k];
  });
}

export const boxUnitCount = () => Object.keys(prefs().boxUnits).length;

export function setPrefs(change: (p: DevicePrefs) => void): DevicePrefs {
  const next = cleanPrefs(JSON.parse(JSON.stringify(prefs())));
  change(next);
  current = cleanPrefs(next);
  safeStorage.set(PREFS_KEY, JSON.stringify(current));
  // Older code and backups still read the single Metric/Imperial choice.
  safeStorage.set(UNIT_KEY, current.units.weight);
  return current;
}

/** Back to how the app comes, except for the answer about going online: that was not about looks. */
export function resetPrefs(): DevicePrefs {
  const { updates } = prefs();
  safeStorage.remove(PREFS_KEY);
  current = null;
  return updates === 'ask' ? prefs() : setPrefs((p) => (p.updates = updates));
}

/** Read again from storage: at start-up once saved values have loaded, and in tests. */
export function reloadPrefs(): void {
  current = null;
}

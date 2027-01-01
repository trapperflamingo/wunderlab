// The shape of every record the app stores. Fields marked optional may be
// missing on records saved by older versions.

import type { TypedAmount } from './measure';

type ISODate = string; // 'YYYY-MM-DD'
type ISOTime = string; // full timestamp

type Stage = 'agar' | 'lc' | 'grain' | 'substrate' | 'fruiting' | (string & {});
type BatchStatus = 'active' | 'colonized' | 'contaminated' | 'harvested' | (string & {});

/** Fields every stored record carries. */
/** A value of a lab's own field (see lab/custom-fields.ts). */
export type CustomValue = string | number | boolean;

export interface BaseRecord {
  id: string;
  /** Values of the lab's own fields, by field id. Values of hidden or removed fields are kept. */
  custom?: Record<string, CustomValue>;
  /**
   * Amounts as they were typed, by stored field ('wet_weight_g', 'water_ml',
   * 'cf:<field id>'), e.g. { v: 2, u: 'lb' } beside wet_weight_g 907.18.
   */
  typed?: Record<string, TypedAmount>;
  created_at?: ISODate | ISOTime;
  updated_at?: ISOTime;
  /** Account that last changed it (shared labs only). */
  updated_by?: string | null;
}

export interface Strain extends BaseRecord {
  species: string;
  strain_code: string;
  source?: string;
  colonization_days_est?: number;
  fruiting_days_est?: number;
}

export interface InventoryItem extends BaseRecord {
  name: string;
  category: string;
  /** Shown amount; worked out from base_qty plus the stock log. */
  stock_qty: number;
  /** Amount when it was last counted afresh: when added, or when its unit changed. */
  base_qty?: number;
  /** When that was. Log entries up to then no longer count. */
  base_at?: ISOTime;
  unit: string;
  cost_per_unit?: number;
  reorder_threshold?: number;
}

export interface TimelineEvent {
  id: string;
  type: string;
  at: ISODate;
  label?: string | null;
  task_id?: string;
  /** Worked out from dates, not logged. */
  approx?: boolean;
  /** Harvest events: which flush. */
  flush?: number;
  harvest?: boolean;
  /** Account that logged it (shared labs only). */
  by?: string;
}

interface MaterialUse {
  item_id: string;
  name?: string;
  qty: number;
  unit?: string;
}

export interface Batch extends BaseRecord {
  batch_code: string;
  parent_batch_id: string | null;
  strain_id: string;
  stage: Stage;
  generation: number;
  status: BatchStatus;
  dry_weight_g?: number;
  material_cost?: number;
  contamination_type?: string | null;
  colonization_pct?: number;
  recipe_id?: string | null;
  culture_id?: string | null;
  materials_used?: MaterialUse[];
  auto_tasks?: boolean;
  timeline?: TimelineEvent[];
  /**
   * When someone last checked this batch and found it clean. Contamination
   * warnings from relatives marked contaminated before then no longer show.
   */
  risk_checked_at?: ISODate | null;
}

export interface Harvest extends BaseRecord {
  batch_id: string;
  flush_number: number;
  harvested_at: ISODate;
  wet_weight_g: number;
  dry_weight_g?: number | null;
}

interface Note extends BaseRecord {
  title: string;
  content: string;
  tags: string[];
  pinned?: boolean;
  strain_id?: string | null;
  batch_id?: string | null;
  harvest_id?: string | null;
  inventory_item_id?: string | null;
}

export interface Photo extends BaseRecord {
  /** Full image: a data: URL, or /_blob/<id> on hosted storage. */
  data_url: string;
  thumbnail_url: string;
  caption?: string;
  category?: string;
  strain_id?: string | null;
  batch_id?: string | null;
  harvest_id?: string | null;
  note_id?: string | null;
  taken_at?: ISODate;
  asset_id?: string;
}

export interface Task extends BaseRecord {
  title: string;
  due: ISODate;
  done_at?: ISOTime | null;
  batch_id?: string | null;
  strain_id?: string | null;
  kind?: string;
  every?: number;
  until?: ISODate | null;
  auto_closed?: boolean;
  notes?: string;
  /** 'auto' when the app made it from a batch's stage. */
  source?: string;
}

export interface Culture extends BaseRecord {
  code: string;
  strain_id: string;
  type: string;
  status: string;
  source_type?: string;
  source_detail?: string;
  parent_culture_id?: string | null;
  transfer_count?: number;
  shelf_days?: number | null;
  location?: string;
  amount?: string;
  notes?: string;
}

export interface Ingredient {
  item_id: string | null;
  name?: string;
  qty: number;
  unit?: string;
  cost?: number;
  cost_per_unit?: number;
}

export interface Recipe extends BaseRecord {
  name: string;
  kind: string;
  ingredients: Ingredient[];
  water_ml?: number;
  units_per_run?: number;
  unit_label?: string;
  sterilization?: { method: string; minutes?: number; detail?: string };
  notes?: string;
}

/** One stock change; the shown amount is base_qty plus these. */
export interface StockEntry extends BaseRecord {
  item_id: string;
  delta: number;
  /** The unit delta is in; missing on older entries, which are in the item's. */
  unit?: string;
  at: ISOTime;
  /** Set on a carried-forward entry: it replaces every earlier entry for the item before this time. */
  rolled_before?: ISOTime;
}

/** A deleted record, kept so it can be restored. */
export interface TrashEntry extends BaseRecord {
  store: RecordStore;
  record: BaseRecord;
  deleted_at: ISOTime;
  deleted_by?: string | null;
  /** Removed by undoing its creation: hidden from Recently deleted, kept so other devices learn of it. */
  undone?: boolean;
  /** Older than the keep period: the record itself is gone, only the fact of the deletion is kept. */
  pruned?: boolean;
}

/** One entry of a list the lab can change (contamination types, categories). */
export interface ListItem {
  /** What records store. Fixed once made, so renaming never touches records. */
  key: string;
  /** What people see. */
  label: string;
  /** Hidden from pickers; records that use it still show it. */
  hidden?: boolean;
  /** Pill colour: emerald, teal, amber, rose, sky, purple or slate. */
  color?: string;
}

export type ListName = 'contamination_types' | 'photo_categories' | 'stock_categories';

/** A lab's own version of one list. Only stored once someone changes it. */
export interface LabList extends BaseRecord {
  id: ListName;
  items: ListItem[];
}

/** When a reminder falls: fixed days after the stage starts, or a share of the strain's estimate. */
export type ReminderTiming = { days: number } | { share: number; of: 'colonize' | 'fruit'; min?: number };

/** One reminder a stage creates when a batch enters it. */
export interface ReminderRule {
  /** Built-in rules: '<stage>.<kind>'. Added rules: 'r_…'. */
  id: string;
  stage: string;
  /** What the reminder is for; decides when it closes by itself. Added rules are 'custom'. */
  kind: string;
  /** {code} is replaced by the batch code. */
  title: string;
  at: ReminderTiming;
  /** Repeat every this many days (0 or missing: once). */
  every?: number;
  /** Stop repeating here. */
  until?: ReminderTiming;
  off?: boolean;
}

/** The lab's reminder rules. Stored only once changed. */
export interface ReminderSettings extends BaseRecord {
  id: 'reminders';
  rules: ReminderRule[];
  /** Days after pinning to check for harvest. */
  harvest_check_days: number;
  /** Days after a harvest to look for the next flush. */
  next_flush_days: number;
}

/** The lab's batch code patterns. Stored only once changed. */
export interface CodeSettings extends BaseRecord {
  id: 'batch_codes';
  root: string;
  child: string;
}

export type FieldTarget = 'batches' | 'harvests' | 'cultures';
export type FieldType = 'number' | 'text' | 'choice' | 'date' | 'yesno';

/** A field a lab adds to its batches, harvests or cultures. */
export interface CustomField {
  /** Fixed: values are stored under it. */
  id: string;
  target: FieldTarget;
  label: string;
  type: FieldType;
  /** Choice fields: the choices offered. */
  options?: string[];
  /** Number fields: shown after the value, e.g. "%". Not used when the field measures something. */
  unit?: string;
  /**
   * Number fields: a weight, volume or temperature. Values are then stored in
   * grams, millilitres or °C and typed in a box with its own unit.
   */
  measure?: 'weight' | 'volume' | 'temperature';
  /** Batch and harvest fields: shown as a table column. */
  in_table?: boolean;
  hidden?: boolean;
}

/** The lab's own fields. Stored only once someone adds one. */
export interface CustomFieldSettings extends BaseRecord {
  id: 'custom_fields';
  fields: CustomField[];
}

/** What a stage behaves like: one of the five built-in stages. */
export type StageKind = 'agar' | 'lc' | 'grain' | 'substrate' | 'fruiting';
export interface StageDef {
  /** Stored on batches. Built-in stages keep their own key; added ones get 'st' + letters and digits. */
  key: string;
  label: string;
  /** Short form for batch codes and narrow columns. */
  abbr: string;
  kind: StageKind;
  hidden?: boolean;
}
export interface StageSettings extends BaseRecord {
  id: 'stages';
  /** In the lab's order. */
  stages: StageDef[];
}

type LabSetting = LabList | ReminderSettings | CodeSettings | CustomFieldSettings | StageSettings;

export interface LabData {
  strains: Strain[];
  inventory_items: InventoryItem[];
  batches: Batch[];
  harvests: Harvest[];
  notes: Note[];
  photos: Photo[];
  tasks: Task[];
  cultures: Culture[];
  recipes: Recipe[];
  stock_log: StockEntry[];
  trash: TrashEntry[];
  /** The lab's own settings: its lists, reminder rules and batch code format. */
  lab_lists: LabSetting[];
}

export type StoreName = keyof LabData;
/** Every store, in the order they load. The desktop's Rust code keeps the same list. */
export const ALL_STORES: StoreName[] = [
  'strains',
  'inventory_items',
  'batches',
  'harvests',
  'notes',
  'photos',
  'tasks',
  'cultures',
  'recipes',
  'stock_log',
  'trash',
  'lab_lists',
];
/** Stores holding lab work, as opposed to bookkeeping and settings. */
export const WORK_STORES: StoreName[] = ALL_STORES.filter(
  (s) => s !== 'stock_log' && s !== 'trash' && s !== 'lab_lists',
);
/** Stores whose records people see and edit directly. */
type RecordStore = Exclude<StoreName, 'stock_log' | 'trash' | 'lab_lists'>;

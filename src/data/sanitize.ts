import { ALL_STORES } from '../core/types';
import type { BaseRecord, StoreName } from '../core/types';
import { cleanTyped } from '../core/measure';
/* ---------- Untrusted records (restores and shared storage) ---------- */
const SAFE_ID = /^[\w.:@+\-]{1,120}$/;
const SAFE_IMG =
  /^(data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+\/=]+|\/_blob\/[A-Za-z0-9_\-]+|wlphoto:\/\/localhost\/[\w.-]+|http:\/\/wlphoto\.localhost\/[\w.-]+)$/;
const NUMERIC_KEYS =
  /^(generation|flush_number|colonization_days_est|fruiting_days_est|colonization_pct|stock_qty|base_qty|delta|cost_per_unit|reorder_threshold|material_cost|dry_weight_g|wet_weight_g|water_ml|units_per_run|minutes|transfer_count|every|qty|cost|flush)$/;
const ENUM_KEYS =
  /^(status|stage|category|kind|type|unit|unit_label|source|source_type|method|due|until|done_at|created_at|updated_at|taken_at|harvested_at|deleted_at|at)$/;
// Values from storage or a file are cleaned before the app uses them.
export function scrub(v: unknown, key: string): unknown {
  if (Array.isArray(v)) return v.map((x) => scrub(x, key));
  if (v && typeof v === 'object') {
    const src = v as Record<string, unknown>;
    const o: Record<string, unknown> = {};
    Object.keys(src).forEach((k) => {
      if (k !== '__proto__') o[k] = scrub(src[k], k);
    });
    return o;
  }
  if (v === null || v === undefined || v === '') return v;
  if (key === 'data_url' || key === 'thumbnail_url') return SAFE_IMG.test(String(v)) ? v : '';
  if (key === 'id' || key === 'by' || /_(id|by)$/.test(key)) return SAFE_ID.test(String(v)) ? v : null;
  if (NUMERIC_KEYS.test(key)) return Number(v) || 0;
  // "source" is free text on strains; the rest are short codes and dates.
  if (ENUM_KEYS.test(key) && typeof v === 'string') return v.replace(/[<>"]/g, '');
  return v;
}
/** A device's clock can be a little off; an edit dated further ahead than this is a mistake. */
export const CLOCK_SLACK_MS = 24 * 3600 * 1000;

type Shape = {
  /** Text every such record has: '' when it is missing or something else. */
  text?: string[];
  /** Text or dates it may have: taken out when they are something else. */
  maybe?: string[];
  days?: string[];
  /** Lists of parts, such as a timeline. */
  lists?: string[];
};
/** What the screens count on, so one damaged record can't stop a whole screen. */
const SHAPES: Partial<Record<StoreName, Shape>> = {
  strains: { text: ['species', 'strain_code'], maybe: ['source'] },
  inventory_items: { text: ['name', 'category', 'unit'] },
  batches: {
    text: ['batch_code', 'stage', 'status'],
    maybe: ['contamination_type'],
    days: ['risk_checked_at'],
    lists: ['timeline', 'materials_used'],
  },
  harvests: { text: ['batch_id'], days: ['harvested_at'] },
  notes: { text: ['title', 'content'] },
  photos: { maybe: ['data_url', 'thumbnail_url', 'caption', 'category'], days: ['taken_at'] },
  tasks: { text: ['title', 'due'], maybe: ['kind', 'notes', 'source'], days: ['due', 'until', 'done_at'] },
  cultures: {
    text: ['code', 'type', 'status'],
    maybe: ['source_type', 'source_detail', 'location', 'amount', 'notes'],
  },
  recipes: { text: ['name', 'kind'], maybe: ['unit_label', 'notes'], lists: ['ingredients'] },
  stock_log: { text: ['item_id', 'at'] },
};

const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string') return false;
  const year = new Date(v.length === 10 ? v + 'T12:00:00' : v).getFullYear();
  return year > 1900 && year < 2200;
};
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Puts right the parts of a record that are not what they should be. Sound records come out as they went in. */
function mend(r: Record<string, unknown>, store: StoreName): void {
  const shape = SHAPES[store] || {};
  const drop = (keys: string[] | undefined, ok: (v: unknown) => boolean) =>
    keys?.forEach((k) => {
      if (r[k] !== undefined && r[k] !== null && r[k] !== '' && !ok(r[k])) delete r[k];
    });
  drop(['created_at', ...(shape.days || [])], isDay);
  drop(shape.maybe, (v) => typeof v === 'string');
  shape.text?.forEach((k) => {
    if (typeof r[k] !== 'string') r[k] = typeof r[k] === 'number' ? String(r[k]) : '';
  });
  for (const k of shape.lists || []) {
    if (r[k] === undefined || r[k] === null) continue;
    r[k] = Array.isArray(r[k]) ? r[k].filter(isObject) : [];
  }
  if (Array.isArray(r.timeline))
    r.timeline = r.timeline.filter((e: Record<string, unknown>) => typeof e.type === 'string' && isDay(e.at));
  if (Array.isArray(r.ingredients))
    r.ingredients.forEach((g: Record<string, unknown>) => {
      if (g.name !== undefined && typeof g.name !== 'string') g.name = '';
    });
  if (store === 'notes' && r.tags !== undefined)
    r.tags = Array.isArray(r.tags) ? r.tags.filter((t) => typeof t === 'string') : [];
  for (const k of ['sterilization', 'custom']) if (r[k] !== undefined && r[k] !== null && !isObject(r[k])) delete r[k];
  if (isObject(r.custom))
    for (const [k, v] of Object.entries(r.custom)) if (v && typeof v === 'object') delete r.custom[k];
  // Dated ahead of any clock: it would win over every later edit. Without a date the copy here is kept.
  if (r.updated_at !== undefined && !(isDay(r.updated_at) && Date.parse(r.updated_at) < Date.now() + CLOCK_SLACK_MS))
    delete r.updated_at;
}

/** Records from storage or a file, cleaned. Entries too damaged to use are left out. */
export function scrubList(list: unknown, store: StoreName): BaseRecord[] {
  return (Array.isArray(list) ? list : []).filter(usable).flatMap((r) => {
    const out = scrub(r, '') as BaseRecord & { typed?: unknown };
    // Amounts as typed: only a number and a known unit each.
    if ('typed' in out) {
      const t = cleanTyped(out.typed);
      if (t) out.typed = t;
      else delete out.typed;
    }
    const parts = out as unknown as Record<string, unknown>;
    if (store === 'trash') {
      const [inside] = ALL_STORES.includes(parts.store as StoreName)
        ? scrubList([parts.record], parts.store as StoreName)
        : [];
      if (!inside) return [];
      // Shrunk to its id after 60 days: nothing to mend.
      if (!parts.pruned) parts.record = inside;
      if (!isDay(parts.deleted_at) || Date.parse(parts.deleted_at) > Date.now() + CLOCK_SLACK_MS) parts.deleted_at = '';
    }
    mend(parts, store);
    return [out];
  });
}
const usable = (r: unknown): boolean => isObject(r) && typeof r.id === 'string' && SAFE_ID.test(r.id);

// What every kind of row needs while an import is being worked out: the lab's
// records and the ones being added, found by id or name, and the steps that
// have to wait until every row is read.
import { uid } from '../core/ids';
import { parseYesNo } from '../core/cell-values';
import type { TypedAmount } from '../core/measure';
import type { BaseRecord, Batch, Culture, CustomValue, Harvest, InventoryItem, Strain } from '../core/types';
import { state } from '../data/state';
import { cleanValue } from './custom-fields';
import { low, type Row } from './import-row';
import type { ImportMode, ImportPlan, ImportStore, PlanRow } from './import-types';

/** A short code from a species name: "Pleurotus ostreatus" → "PO", then "PO-2". */
export function makeStrainCode(
  species: string,
  taken: (c: string) => boolean,
  last = new Map<string, number>(),
): string {
  const words = species
    .slice(0, 200)
    .replace(/\([^)]*\)/g, '')
    .match(/[\p{L}\p{N}]+/gu) || ['S'];
  const base = (
    words.length > 1
      ? words
          .slice(0, 3)
          .map((w) => w[0])
          .join('')
      : words[0].slice(0, 3)
  ).toUpperCase();
  let code = base;
  // Goes on from the last number given, or thousands of similar names take forever.
  let n = last.get(base) || 1;
  while (taken(code)) code = base + '-' + ++n;
  last.set(base, n);
  return code;
}

/** A record being filled in, noting what differs from the one in the lab. */
export class Draft<T extends BaseRecord> {
  changed: string[] = [];
  readonly rec: T;
  constructor(
    readonly was: T | null,
    fresh: T,
  ) {
    this.rec = was ? { ...was } : fresh;
  }
  set<K extends keyof T>(key: K, v: T[K] | undefined, label: string, slack = 0): void {
    if (v === undefined) return;
    const old = this.rec[key];
    const same =
      typeof v === 'number' && this.was
        ? Math.abs(v - (Number(old) || 0)) <= slack + 1e-9
        : v === old || (typeof v === 'string' && !v && !old);
    if (same) return;
    this.rec[key] = v;
    if (this.was) this.changed.push(label);
  }
  measured(key: keyof T & string, row: Row, field: string): void {
    const m = row.measure(field);
    if (!m) return;
    const before = this.rec[key];
    this.set(key, m.base as T[typeof key], row.field(field).label, m.slack);
    if (this.rec[key] !== before || !this.was) this.rec.typed = { ...(this.rec.typed || {}), [key]: m.typed };
  }
  /** The lab's own fields. */
  own(row: Row): void {
    row.r.fields.forEach((f) => {
      if (!f.custom || row.r.s.cols[f.key] < 0) return;
      const id = f.custom.id;
      const old = this.rec.custom?.[id];
      let v: CustomValue | undefined;
      let slack = 1e-9;
      let typed: TypedAmount | undefined;
      if (f.kind === 'measure') {
        const m = row.measure(f.key);
        if (m) ((v = m.base), (slack = m.slack), (typed = m.typed));
      } else if (f.kind === 'number') v = cleanValue(f.custom, row.number(f.key));
      else if (f.kind === 'date') v = row.date(f.key);
      else if (f.kind === 'yesno') {
        const y = parseYesNo(row.cell(f.key));
        if (y === undefined)
          row.notes.push(f.label + ': "' + row.text(f.key, 30) + '" is not yes or no, so it is left out.');
        else v = y ?? undefined;
      } else {
        const t = row.text(f.key);
        v = cleanValue(f.custom, f.custom.options?.find((o) => low(o) === low(t)) || t);
      }
      if (v === undefined || v === old) return;
      if (typeof v === 'number' && typeof old === 'number' && Math.abs(v - old) <= slack) return;
      this.rec.custom = { ...(this.rec.custom || {}), [id]: v };
      if (typed) this.rec.typed = { ...(this.rec.typed || {}), ['cf:' + id]: typed };
      if (this.was) this.changed.push(f.label);
    });
  }
}

/** Records findable by id and by name, the lab's and the ones being added. */
class Book<T extends BaseRecord> {
  private ids = new Map<string, T>();
  private names = new Map<string, T>();
  constructor(
    list: T[],
    private nameOf: (r: T) => string,
  ) {
    list.forEach((r) => {
      this.ids.set(r.id, r);
      const n = low(nameOf(r));
      if (n && !this.names.has(n)) this.names.set(n, r);
    });
  }
  byId = (id: string) => this.ids.get(id) || null;
  find = (name: string) => (name ? this.names.get(low(name)) || null : null);
  add(r: T): void {
    this.ids.set(r.id, r);
    this.names.set(low(this.nameOf(r)), r);
  }
}

export class ImportRun {
  /** The last number given to each strain code made from a name. */
  readonly lastCode = new Map<string, number>();
  readonly plan: ImportPlan = {
    sheets: [],
    puts: { strains: [], cultures: [], batches: [], harvests: [], inventory_items: [] },
    strainsAdded: [],
    listAdds: [],
    harvestedBatches: [],
    statusChanges: [],
    unknown: [],
  };
  readonly strains = new Book<Strain>(state.strains, (s) => s.strain_code);
  readonly cultures = new Book<Culture>(state.cultures, (c) => c.code);
  readonly batches = new Book<Batch>(state.batches, (b) => b.batch_code);
  readonly stock = new Book<InventoryItem>(state.inventory_items, (i) => i.name);
  /** Strains by species name; null when two share it. */
  readonly species = new Map<string, Strain | null>();
  readonly harvestsOf = new Map<string, Harvest[]>();
  readonly harvestIds = new Map(state.harvests.map((h) => [h.id, h]));
  /** Links to a parent wait until every row is read: it may come later in the file. */
  readonly links: (() => void)[] = [];
  /** Then what follows from the parents: a strain, and the generation. */
  readonly checks: (() => void)[] = [];
  /** Batches that count their generation from their parent. */
  readonly nextGen = new Set<string>();
  /** Whether an update changed anything is known only after the links. */
  private readonly settle: (() => void)[] = [];
  /** Records this import is adding, by id. */
  private readonly fresh = new Set<string>();

  constructor(readonly mode: ImportMode) {
    state.strains.forEach((s) => this.noteSpecies(s));
    state.harvests.forEach((h) => this.noteHarvest(h));
  }

  noteSpecies(s: Strain): void {
    const k = low(s.species || '');
    // A name two strains share can't say which one is meant.
    if (k) this.species.set(k, this.species.has(k) && this.species.get(k)?.id !== s.id ? null : s);
  }
  noteHarvest(h: Harvest): void {
    this.harvestsOf.set(h.batch_id, [...(this.harvestsOf.get(h.batch_id) || []), h]);
  }

  put(store: ImportStore, r: BaseRecord): void {
    const list = this.plan.puts[store];
    const i = list.findIndex((x) => x.id === r.id);
    if (i >= 0) list[i] = r;
    else list.push(r);
  }

  /** The strain a row names by code or species; made if the lab has none like it. */
  strainFor(row: Row): Strain | null {
    const name = row.text('strain', 60) || row.r.s.fallback.strain || '';
    const sp = row.text('species', 120);
    const known =
      this.strains.find(name) || (name && this.species.get(low(name))) || (!name && sp && this.species.get(low(sp)));
    if (known) return known;
    if (!name && !sp) return null;
    if (this.species.get(low(name || sp)) === null) {
      row.strainProblem = 'More than one strain is called "' + (name || sp) + '". Use its code instead.';
      return null;
    }
    // A name with several words is a species, not a code.
    const isCode = !!name && (!!sp || !/\s/.test(name)) && name.length <= 20;
    const taken = (c: string) => !!this.strains.find(c);
    const s: Strain = {
      id: uid('str'),
      species: sp || name,
      strain_code: isCode ? name : makeStrainCode(sp || name, taken, this.lastCode),
      source: '',
      colonization_days_est: 14,
      fruiting_days_est: 10,
    };
    this.strains.add(s);
    this.noteSpecies(s);
    this.put('strains', s);
    this.plan.strainsAdded.push(s.strain_code);
    return s;
  }
  /** Strains made because a row named them count as new when their own row comes. */
  noteAddedStrains(): void {
    this.plan.puts.strains.forEach((s) => this.fresh.add(s.id));
  }

  private parentOf(b: Batch): Batch | null {
    return b.parent_batch_id ? this.batches.byId(b.parent_batch_id) : null;
  }
  /** The nearest batch up the line that has a strain. */
  fromParents(b: Batch): Batch | null {
    let up: Batch | null = b;
    for (let n = 0; up && !up.strain_id && n < 200; n++) up = this.parentOf(up);
    return up;
  }
  genOf(b: Batch, depth = 0): number {
    const p = this.nextGen.has(b.id) && depth < 200 ? this.parentOf(b) : null;
    return p ? this.genOf(p, depth + 1) + 1 : Number(b.generation) || 1;
  }
  /** In the lab, or being added by this import. */
  hasBatch(id: string): boolean {
    return state.batches.some((x) => x.id === id) || this.plan.puts.batches.some((x) => x.id === id);
  }

  /** The same record twice in one file: the second is refused. */
  again(seen: Map<string, number>, key: string, row: number): string | null {
    const first = seen.get(key);
    if (first) return 'The same as row ' + first + '.';
    seen.set(key, row);
    return null;
  }

  /** Ends a row: its record is kept, and saved once the links are known. */
  finish<T extends BaseRecord>(
    out: PlanRow,
    d: Draft<T>,
    store: ImportStore,
    keep: () => void,
    /** A reason not to save it after all, known once every row is read. */
    check?: () => string | null,
  ): void {
    if (d.was && this.mode === 'skip' && !this.fresh.has(d.was.id)) {
      out.result = 'skip';
      return;
    }
    const isNew = !d.was || this.fresh.has(d.was.id);
    if (isNew) this.fresh.add(d.rec.id);
    out.result = 'new';
    keep();
    this.settle.push(() => {
      const why = out.result === 'problem' ? out.text : check?.();
      if (why) {
        out.result = 'problem';
        out.text = why;
        this.plan.puts[store] = this.plan.puts[store].filter((x) => x.id !== d.rec.id);
        return;
      }
      out.result = isNew ? 'new' : d.changed.length ? 'change' : 'same';
      if (out.result === 'change') out.text = [...new Set(d.changed)].join(', ');
      if (out.result === 'same') return;
      this.put(store, d.rec);
    });
  }

  /** What waited for the last row. */
  settleAll(): void {
    this.links.forEach((f) => f());
    this.checks.forEach((f) => f());
    this.settle.forEach((f) => f());
    // A parent that couldn't be saved is no parent.
    const added = this.plan.puts.batches as Batch[];
    const saved = new Set(added.map((b) => b.id));
    for (const b of added)
      if (b.parent_batch_id && !saved.has(b.parent_batch_id) && !state.batches.some((x) => x.id === b.parent_batch_id))
        b.parent_batch_id = null;
  }
}

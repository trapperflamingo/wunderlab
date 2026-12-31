// The columns an import knows for each kind of record, and the headings and
// words each is known by. Matching a file to them is in import-fields.ts.
import { DISCRETE_UNITS } from '../core/constants';
import type { MeasureKind } from '../core/measure';
import type { CustomField, FieldTarget, ListName } from '../core/types';
import { CULTURE_SOURCES, CULTURE_STATUS, CULTURE_TYPES } from './cultures-recipes';
import { fieldsFor } from './custom-fields';
import { allItems } from './lists';
import { KIND_LABELS, allStages } from './stages';
import { isImperial } from './units';

export const IMPORT_TARGETS = ['strains', 'cultures', 'batches', 'harvests', 'stock'] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];
export const TARGET_TITLES: Record<ImportTarget, string> = {
  strains: 'Strains',
  cultures: 'Cultures',
  batches: 'Batches',
  harvests: 'Harvests',
  stock: 'Stock',
};
export const TARGET_NOUNS: Record<ImportTarget, [string, string]> = {
  strains: ['strain', 'strains'],
  cultures: ['culture', 'cultures'],
  batches: ['batch', 'batches'],
  harvests: ['harvest', 'harvests'],
  stock: ['stock item', 'stock items'],
};

const STOCK_UNITS = ['kg', 'g', 'lb', 'oz', 'L', 'mL', 'gal', 'fl oz', ...DISCRETE_UNITS];

interface Choice {
  key: string;
  label: string;
}
export interface ImportField {
  key: string;
  label: string;
  /** Other headings it is known by, in small letters. */
  names: string[];
  kind: 'text' | 'number' | 'measure' | 'date' | 'choice' | 'yesno';
  required?: boolean;
  /** Whole numbers only. */
  whole?: boolean;
  /** Decimal places the export writes, so a rounded number coming back counts as unchanged. */
  places?: number;
  measure?: MeasureKind;
  max?: number;
  choices?: Choice[];
  /** Other words for a choice, in small letters → its key. */
  words?: Record<string, string>;
  /** Value for rows with nothing here; changeable before importing. */
  fallback?: string;
  /** A list new words can be added to. */
  list?: ListName;
  custom?: CustomField;
}

const choicesOf = (o: Record<string, string>): Choice[] => Object.entries(o).map(([key, label]) => ({ key, label }));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const BATCH_STATUS: Choice[] = ['active', 'colonized', 'harvested', 'contaminated'].map((k) => ({
  key: k,
  label: cap(k),
}));

const STAGE_WORDS: Record<string, string> = {
  plate: 'agar',
  'agar plate': 'agar',
  petri: 'agar',
  'liquid culture': 'lc',
  liquid: 'lc',
  spawn: 'grain',
  'grain jar': 'grain',
  'grain bag': 'grain',
  rye: 'grain',
  'grain spawn': 'grain',
  bulk: 'substrate',
  'bulk substrate': 'substrate',
  substrate: 'substrate',
  block: 'substrate',
  bag: 'substrate',
  tub: 'substrate',
  monotub: 'substrate',
  fruit: 'fruiting',
  fruiting: 'fruiting',
  'fruiting chamber': 'fruiting',
};

function stageField(): ImportField {
  const all = allStages();
  const words: Record<string, string> = {};
  // Common words lead to the first showing stage of that kind.
  for (const [w, kind] of Object.entries(STAGE_WORDS)) {
    const s = all.find((d) => d.kind === kind && !d.hidden);
    if (s) words[w] = s.key;
  }
  for (const d of all) {
    words[KIND_LABELS[d.kind].toLowerCase()] ??= d.key;
    if (d.abbr) words[d.abbr.toLowerCase()] = d.key;
    words[d.key.toLowerCase()] = d.key;
  }
  return {
    key: 'stage',
    label: 'Stage',
    names: ['phase', 'step', 'substrate type', 'batch stage'],
    kind: 'choice',
    choices: all.map((d) => ({ key: d.key, label: d.label })),
    words,
    fallback: all.find((d) => !d.hidden)?.key || 'agar',
  };
}

const listField = (key: string, label: string, names: string[], list: ListName, fallback?: string): ImportField => ({
  key,
  label,
  names,
  kind: 'choice',
  list,
  fallback,
  choices: allItems(list).map((i) => ({ key: i.key, label: i.label })),
});

const STRAIN: ImportField = {
  key: 'strain',
  label: 'Strain',
  kind: 'text',
  required: true,
  names: ['strain code', 'variety', 'cultivar', 'mushroom', 'strain name', 'strain id', 'species code'],
};
const SPECIES: ImportField = {
  key: 'species',
  label: 'Species',
  kind: 'text',
  names: ['species name', 'latin name', 'scientific name', 'common name'],
};

/** The lab's own fields for a kind of record, as columns that can be matched. */
const ownFields = (t: FieldTarget): ImportField[] =>
  fieldsFor(t, { includeHidden: true }).map((f) => ({
    key: 'cf:' + f.id,
    label: f.label,
    names: [],
    custom: f,
    kind:
      f.type === 'number'
        ? f.measure
          ? 'measure'
          : 'number'
        : f.type === 'date'
          ? 'date'
          : f.type === 'yesno'
            ? 'yesno'
            : 'text',
    measure: f.measure,
    places: 4,
  }));

const strainsColumns = (): ImportField[] => [
  {
    key: 'code',
    label: 'Code',
    kind: 'text',
    names: ['strain code', 'strain', 'strain id', 'id', 'abbreviation', 'short name'],
  },
  { ...SPECIES, names: [...SPECIES.names, 'name', 'mushroom', 'variety', 'strain name'] },
  {
    key: 'source',
    label: 'Source',
    kind: 'text',
    names: ['origin', 'vendor', 'supplier', 'from', 'source origin'],
  },
  {
    key: 'col_days',
    label: 'Days to colonize',
    kind: 'number',
    whole: true,
    max: 1000,
    names: [
      'colonization days',
      'est colonization days',
      'colonisation days',
      'colonization time',
      'days colonization',
      'colonization',
    ],
  },
  {
    key: 'fruit_days',
    label: 'Days to first harvest',
    kind: 'number',
    whole: true,
    max: 1000,
    names: [
      'fruiting days',
      'est fruiting days',
      'days to harvest',
      'est days to first harvest',
      'fruiting time',
      'fruiting',
    ],
  },
];

const CULTURE_TYPE_WORDS: Record<string, string> = {
  syringe: 'spore_syringe',
  spores: 'spore_syringe',
  print: 'spore_print',
  liquid: 'lc',
  lc: 'lc',
  agar: 'agar',
  plate: 'agar',
  petri: 'agar',
  slant: 'slant',
  ss: 'spore_syringe',
  sp: 'spore_print',
  ag: 'agar',
  sl: 'slant',
};
const CULTURE_STATUS_WORDS: Record<string, string> = {
  ok: 'active',
  good: 'active',
  healthy: 'active',
  viable: 'active',
  finished: 'used',
  done: 'used',
  empty: 'used',
  contam: 'contaminated',
  contamination: 'contaminated',
  old: 'retired',
  discarded: 'retired',
  dead: 'retired',
};
const CULTURE_SOURCE_WORDS: Record<string, string> = {
  clone: 'clone',
  tissue: 'clone',
  purchased: 'vendor',
  bought: 'vendor',
  supplier: 'vendor',
  spore: 'spores',
  germination: 'spores',
  wild: 'wild',
};
const culturesColumns = (): ImportField[] => [
  {
    key: 'code',
    label: 'Code',
    kind: 'text',
    required: true,
    names: ['culture code', 'culture', 'culture id', 'id', 'label', 'name', 'plate'],
  },
  STRAIN,
  SPECIES,
  {
    key: 'type',
    label: 'Type',
    kind: 'choice',
    names: ['culture type', 'kind', 'format', 'medium'],
    choices: Object.entries(CULTURE_TYPES).map(([key, v]) => ({ key, label: v.label })),
    fallback: 'agar',
    words: CULTURE_TYPE_WORDS,
  },
  {
    key: 'status',
    label: 'Status',
    kind: 'choice',
    names: ['state', 'condition'],
    fallback: 'active',
    choices: Object.keys(CULTURE_STATUS).map((k) => ({ key: k, label: cap(k) })),
    words: CULTURE_STATUS_WORDS,
  },
  {
    key: 'source',
    label: 'Source',
    kind: 'choice',
    names: ['origin', 'source type', 'obtained'],
    choices: choicesOf(CULTURE_SOURCES),
    words: CULTURE_SOURCE_WORDS,
  },
  {
    key: 'source_detail',
    label: 'Source detail',
    kind: 'text',
    names: ['source details', 'vendor', 'supplier', 'lot'],
  },
  {
    key: 'parent',
    label: 'Made from',
    kind: 'text',
    names: ['parent', 'parent culture', 'parent code', 'mother', 'from'],
  },
  {
    key: 'transfers',
    label: 'Transfers',
    kind: 'number',
    whole: true,
    max: 1000,
    names: ['transfer count', 'transfer', 'p', 'passage', 'passages', 'generation'],
  },
  {
    key: 'made',
    label: 'Made',
    kind: 'date',
    names: ['made received', 'created', 'date', 'date made', 'made on', 'received', 'start date', 'started'],
  },
  {
    key: 'use_by',
    label: 'Use by',
    kind: 'date',
    names: ['expires', 'expiry', 'expiry date', 'expiration', 'best before', 'best by'],
  },
  {
    key: 'location',
    label: 'Stored',
    kind: 'text',
    names: ['location', 'storage', 'storage location', 'where', 'shelf', 'fridge'],
  },
  { key: 'amount', label: 'Amount', kind: 'text', names: ['quantity', 'qty', 'volume', 'size'] },
  { key: 'notes', label: 'Notes', kind: 'text', names: ['note', 'comment', 'comments', 'remarks'] },
  ...ownFields('cultures'),
];

const BATCH_STATUS_WORDS: Record<string, string> = {
  growing: 'active',
  running: 'active',
  'in progress': 'active',
  open: 'active',
  colonizing: 'active',
  incubating: 'active',
  ok: 'active',
  ready: 'colonized',
  'fully colonized': 'colonized',
  colonised: 'colonized',
  harvest: 'harvested',
  finished: 'harvested',
  done: 'harvested',
  complete: 'harvested',
  completed: 'harvested',
  spent: 'harvested',
  contam: 'contaminated',
  contamination: 'contaminated',
  failed: 'contaminated',
  trashed: 'contaminated',
  tossed: 'contaminated',
};
const batchesColumns = (): ImportField[] => [
  {
    key: 'code',
    label: 'Code',
    kind: 'text',
    required: true,
    names: [
      'batch code',
      'batch',
      'batch id',
      'batch number',
      'batch no',
      'id',
      'lot',
      'block id',
      'bag id',
      'label',
      'name',
    ],
  },
  STRAIN,
  SPECIES,
  stageField(),
  { key: 'generation', label: 'Generation', kind: 'number', whole: true, max: 1000, names: ['gen', 'g'] },
  {
    key: 'parent',
    label: 'Parent',
    kind: 'text',
    names: ['parent batch', 'parent code', 'made from', 'from', 'source batch', 'inoculated from', 'mother'],
  },
  {
    key: 'status',
    label: 'Status',
    kind: 'choice',
    names: ['state', 'result', 'outcome', 'condition'],
    choices: BATCH_STATUS,
    fallback: 'active',
    words: BATCH_STATUS_WORDS,
  },
  {
    key: 'colonized',
    label: 'Colonized %',
    kind: 'number',
    max: 100,
    names: ['colonized', 'colonization', 'percent colonized', 'colonization percent', 'colonisation'],
  },
  listField(
    'contamination',
    'Contamination',
    ['contamination type', 'contaminant', 'contam type', 'contam'],
    'contamination_types',
  ),
  {
    key: 'started',
    label: 'Started',
    kind: 'date',
    names: [
      'start date',
      'created',
      'date',
      'created date',
      'inoculated',
      'inoculation date',
      'date inoculated',
      'date started',
      'made',
    ],
  },
  {
    key: 'dry',
    label: 'Substrate dry weight',
    kind: 'measure',
    measure: 'weight',
    names: ['dry weight', 'substrate weight', 'dry substrate', 'weight', 'substrate'],
  },
  {
    key: 'cost',
    label: 'Material cost',
    kind: 'number',
    places: 2,
    names: ['cost', 'materials cost', 'price', 'total cost'],
  },
  ...ownFields('batches'),
];

const harvestsColumns = (): ImportField[] => [
  {
    key: 'batch',
    label: 'Batch',
    kind: 'text',
    required: true,
    names: ['batch code', 'batch id', 'batch number', 'code', 'block', 'block id', 'bag', 'lot'],
  },
  {
    key: 'flush',
    label: 'Flush',
    kind: 'number',
    whole: true,
    max: 100,
    names: ['flush number', 'flush no', 'flush count', 'break'],
  },
  {
    key: 'date',
    label: 'Harvested',
    kind: 'date',
    required: true,
    names: ['harvest date', 'date', 'date harvested', 'harvested on', 'picked', 'pick date', 'harvested at'],
  },
  {
    key: 'wet',
    label: 'Wet weight',
    kind: 'measure',
    measure: 'weight',
    names: ['wet', 'fresh weight', 'fresh', 'weight', 'yield', 'wet yield', 'harvest weight', 'fresh yield'],
  },
  {
    key: 'dry',
    label: 'Dry weight',
    kind: 'measure',
    measure: 'weight',
    names: ['dry', 'dried', 'dried weight', 'dry yield'],
  },
  ...ownFields('harvests'),
];

const STOCK_UNIT_WORDS: Record<string, string> = {
  bag: 'bags',
  jar: 'jars',
  pack: 'packs',
  plate: 'plates',
  syringe: 'syringes',
  package: 'packs',
  packages: 'packs',
};
const stockColumns = (): ImportField[] => [
  {
    key: 'name',
    label: 'Item',
    kind: 'text',
    required: true,
    names: ['item name', 'name', 'product', 'material', 'supply', 'description', 'ingredient'],
  },
  listField('category', 'Category', ['type', 'group', 'kind'], 'stock_categories', 'consumable'),
  {
    key: 'qty',
    label: 'In stock',
    kind: 'number',
    places: 3,
    names: ['stock', 'quantity', 'qty', 'amount', 'on hand', 'stock quantity', 'stock qty', 'count', 'have'],
  },
  {
    key: 'unit',
    label: 'Unit',
    kind: 'choice',
    names: ['units', 'uom', 'unit of measure', 'measure'],
    fallback: isImperial() ? 'lb' : 'kg',
    choices: STOCK_UNITS.map((u) => ({ key: u, label: u })),
    words: STOCK_UNIT_WORDS,
  },
  {
    key: 'reorder',
    label: 'Reorder at',
    kind: 'number',
    places: 3,
    names: [
      'reorder',
      'reorder level',
      'reorder point',
      'minimum',
      'min',
      'low stock',
      'reorder threshold',
      'min stock',
    ],
  },
  {
    key: 'cost',
    label: 'Cost per unit',
    kind: 'number',
    places: 4,
    names: ['cost', 'unit cost', 'price', 'unit price', 'price per unit', 'cost unit'],
  },
];

const COLUMNS: Record<ImportTarget, () => ImportField[]> = {
  strains: strainsColumns,
  cultures: culturesColumns,
  batches: batchesColumns,
  harvests: harvestsColumns,
  stock: stockColumns,
};
/** The columns an import knows for one kind of record. Asked each time: names and own fields can change. */
export const fieldsOf = (t: ImportTarget): ImportField[] => COLUMNS[t]();

/* =======================================================================
4. METRIC <-> IMPERIAL UNIT CONVERSION ENGINE
======================================================================= */
export const UNIT_KEY = 'wunderlab_unit_system_v2';
// v2: Imperial is the default
export const BACKUP_KEY = 'wunderlab_last_backup';
export const CONV = {
  G_PER_OZ: 28.349523125,
  G_PER_LB: 453.59237,
  LB_PER_KG: 2.2046226218,
  ML_PER_FLOZ: 29.5735295625,
  L_PER_GAL: 3.785411784,
};
export const DISCRETE_UNITS = ['bags', 'jars', 'packs', 'plates', 'syringes'];
/* =======================================================================
5. APPLICATION STATE & HELPERS
======================================================================= */
export const STAGES = ['agar', 'lc', 'grain', 'substrate', 'fruiting'];
export const STAGE_LABELS: Record<string, string> = {
  agar: 'Agar',
  lc: 'Liquid culture',
  grain: 'Grain spawn',
  substrate: 'Bulk substrate',
  fruiting: 'Fruiting',
};
export const STAGE_ABBR: Record<string, string> = {
  agar: 'AG',
  lc: 'LC',
  grain: 'GR',
  substrate: 'SB',
  fruiting: 'FR',
};

/** Contamination types offered everywhere a batch is marked contaminated. */
export const CONTAM_TYPES = ['Trichoderma', 'Cobweb', 'Bacterial', 'Other / unsure'] as const;

const CONTAM_ALIASES: Record<string, (typeof CONTAM_TYPES)[number]> = {
  trichoderma: 'Trichoderma',
  trich: 'Trichoderma',
  tricho: 'Trichoderma',
  'green mold': 'Trichoderma',
  'green mould': 'Trichoderma',
  cobweb: 'Cobweb',
  'cobweb mold': 'Cobweb',
  'cobweb mould': 'Cobweb',
  dactylium: 'Cobweb',
  bacterial: 'Bacterial',
  bacteria: 'Bacterial',
  bacillus: 'Bacterial',
  'wet spot': 'Bacterial',
  'sour rot': 'Bacterial',
  other: 'Other / unsure',
  unsure: 'Other / unsure',
  unknown: 'Other / unsure',
  'other / unsure': 'Other / unsure',
};

/**
 * One name per contamination type, for grouping. Known spellings map to the
 * list above; anything else keeps its own words (with a capital first letter)
 * so nothing a person typed is lost. Blank gives ''.
 */
export function contamName(raw: string | null | undefined): string {
  const t = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!t) return '';
  const known = CONTAM_ALIASES[t.toLowerCase()];
  return known || t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * The project's public page, with this app's source code. If you share your own
 * version, put its address here and in src-tauri/src/problems.rs.
 */
export const PROJECT_PAGE = 'https://github.com/trapperflamingo/wunderlab';

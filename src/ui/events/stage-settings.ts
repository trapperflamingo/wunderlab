// Settings: the lab's stages.
import type { StageDef, StageKind } from '../../core/types';
import { canEditSettings } from '../../data/lab-access';
import { keepSettingDrafts, settingDraftOf } from '../../lab/setting-drafts';
import { MAX_STAGES, STAGE_KINDS, cleanAbbr, newStageKey, stageUsage } from '../../lab/stages';
import { onActions } from '../actions';
import { showToast } from '../feedback';
import { renderView } from '../render';

const builtIn = (d: StageDef) => (STAGE_KINDS as string[]).includes(d.key);

function stages(): StageDef[] {
  return settingDraftOf('stages').stages;
}

function stage(el: Element): StageDef | null {
  if (!canEditSettings()) return null;
  return stages()[Number(el.getAttribute('data-idx'))] || null;
}

function edited(): void {
  keepSettingDrafts();
  renderView();
}

function move(el: Element, dir: -1 | 1): void {
  const d = stage(el);
  if (!d) return;
  const list = stages();
  const i = list.indexOf(d);
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  edited();
}

/** A short form not used by another stage, from a name. */
function freeAbbr(name: string, list: StageDef[]): string {
  const taken = new Set(list.map((d) => d.abbr));
  const base = cleanAbbr(name).slice(0, 2) || 'ST';
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100; n++) if (!taken.has(base.slice(0, 2) + n)) return base.slice(0, 2) + n;
  return '';
}

onActions('input', {
  'stg-label': async (el) => {
    const d = stage(el);
    if (!d) return;
    // A new stage's short form follows its name until it is typed in.
    const autoAbbr =
      !builtIn(d) &&
      (!d.abbr ||
        d.abbr ===
          freeAbbr(
            d.label,
            stages().filter((x) => x !== d),
          ));
    d.label = el.value;
    if (autoAbbr)
      d.abbr = freeAbbr(
        d.label,
        stages().filter((x) => x !== d),
      );
    edited();
  },
  'stg-abbr': async (el) => {
    const d = stage(el);
    if (!d) return;
    d.abbr = cleanAbbr(el.value);
    edited();
  },
});

onActions('change', {
  'stg-kind': async (el) => {
    const d = stage(el);
    const k = el.value as StageKind;
    if (!d || builtIn(d) || !STAGE_KINDS.includes(k)) return;
    if (stageUsage().get(d.key)) return;
    d.kind = k;
    edited();
  },
});

onActions('click', {
  'stg-add': async () => {
    if (!canEditSettings()) return;
    const list = stages();
    if (list.filter((d) => !builtIn(d)).length >= MAX_STAGES) return;
    list.push({ key: newStageKey(), label: '', abbr: '', kind: 'substrate' });
    edited();
    const inputs = document.querySelectorAll<HTMLInputElement>('#set-stages [data-action="stg-label"]');
    inputs[inputs.length - 1]?.focus();
  },
  'stg-up': async (el) => move(el, -1),
  'stg-down': async (el) => move(el, 1),
  'stg-hide': async (el) => {
    const d = stage(el);
    if (!d) return;
    if (d.hidden) delete d.hidden;
    else d.hidden = true;
    edited();
  },
  'stg-remove': async (el) => {
    const d = stage(el);
    if (!d || builtIn(d)) return;
    if (stageUsage().get(d.key)) {
      showToast('Batches use this stage. Hide it instead.', 'error');
      return;
    }
    const list = stages();
    list.splice(list.indexOf(d), 1);
    edited();
  },
});

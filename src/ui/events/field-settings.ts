// Settings: defining the lab's own fields.
import { view } from '../view';
import type { CustomField, FieldTarget, FieldType } from '../../core/types';
import { canEditSettings } from '../../data/lab-access';
import {
  FIELD_TARGETS,
  FIELD_TYPES,
  MAX_FIELDS,
  MEASURES,
  allFields,
  fieldUsage,
  newFieldId,
} from '../../lab/custom-fields';
import { keepSettingDrafts, settingDraftOf } from '../../lab/setting-drafts';
import { onActions } from '../actions';
import { showToast } from '../feedback';
import { renderView } from '../render';

function fields(): CustomField[] {
  return settingDraftOf('custom_fields').fields;
}

function field(el: Element): CustomField | null {
  if (!canEditSettings()) return null;
  return fields()[Number(el.getAttribute('data-idx'))] || null;
}

function edited(): void {
  keepSettingDrafts();
  renderView();
}

/** Moves a field past the next one of the same kind of record. */
function move(el: Element, dir: -1 | 1): void {
  const f = field(el);
  if (!f) return;
  const list = fields();
  const i = list.indexOf(f);
  for (let j = i + dir; j >= 0 && j < list.length; j += dir)
    if (list[j].target === f.target) {
      [list[i], list[j]] = [list[j], list[i]];
      break;
    }
  edited();
}

onActions('input', {
  'fld-label': async (el) => {
    const f = field(el);
    if (f) f.label = el.value;
    edited();
  },
  'fld-unit': async (el) => {
    const f = field(el);
    if (!f) return;
    if (el.value.trim()) f.unit = el.value;
    else delete f.unit;
    edited();
  },
  'fld-options': async (el) => {
    const f = field(el);
    if (!f) return;
    // Kept as typed while editing (blank lines too); cleaned when saved.
    f.options = el.value.split('\n');
    edited();
  },
});

onActions('change', {
  'fld-measure': async (el) => {
    const f = field(el);
    if (!f || f.type !== 'number') return;
    // Values already saved can't be reread in another unit, so a field with values keeps its measure.
    if (allFields().some((s) => s.id === f.id) && fieldUsage().get(f.id)) return;
    const m = el.value as NonNullable<CustomField['measure']>;
    if (MEASURES.includes(m)) {
      f.measure = m;
      delete f.unit;
    } else delete f.measure;
    edited();
  },
  'pick-group-field': async (el) => {
    view.groupFieldId = el.value;
    renderView();
  },
  'fld-type': async (el) => {
    const f = field(el);
    const t = el.value as FieldType;
    if (!f || !FIELD_TYPES.includes(t)) return;
    // Only a field that has never been saved can change type.
    if (allFields().some((s) => s.id === f.id)) return;
    f.type = t;
    if (t !== 'number') {
      delete f.unit;
      delete f.measure;
    }
    if (t === 'choice') f.options = f.options && f.options.length ? f.options : [''];
    else delete f.options;
    edited();
  },
  'fld-options': async (el) => {
    const f = field(el);
    if (!f) return;
    f.options = el.value
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean);
    edited();
  },
  'fld-table': async (el) => {
    const f = field(el);
    if (!f) return;
    if (el.checked) f.in_table = true;
    else delete f.in_table;
    edited();
  },
});

onActions('click', {
  'fld-add': async (el) => {
    if (!canEditSettings()) return;
    const target = el.getAttribute('data-target') as FieldTarget;
    if (!FIELD_TARGETS.includes(target)) return;
    if (fields().filter((f) => f.target === target).length >= MAX_FIELDS) return;
    fields().push({ id: newFieldId(), target, label: '', type: 'text' });
    edited();
    // Straight into naming it.
    const inputs = document.querySelectorAll<HTMLInputElement>('#set-fields [data-action="fld-label"]');
    inputs[inputs.length - 1]?.focus();
  },
  'fld-up': async (el) => move(el, -1),
  'fld-down': async (el) => move(el, 1),
  'fld-hide': async (el) => {
    const f = field(el);
    if (!f) return;
    if (f.hidden) delete f.hidden;
    else f.hidden = true;
    edited();
  },
  'fld-remove': async (el) => {
    const f = field(el);
    if (!f) return;
    if (fieldUsage().get(f.id)) {
      showToast('"' + (f.label || 'This field') + '" has values. Hide it instead; the values are kept.', 'info');
      return;
    }
    fields().splice(fields().indexOf(f), 1);
    edited();
  },
});

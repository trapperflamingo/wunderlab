import { discardSettingDraft, unsavedSettingIds, unsavedSettingTitles } from '../../lab/setting-drafts';
import { saveSettings } from './rule-settings';
// Settings screen: editing the lab's lists.
import type { ListName } from '../../core/types';
import { canEditSettings } from '../../data/lab-access';
import { loadState } from '../../data/load';
import { changedElsewhere, discardDraft, draftOf, keepDrafts, saveDraft, unsavedLists } from '../../lab/list-drafts';
import { LIST_INFO, LIST_NAMES, MAX_ITEMS, newKey, resetList, usageCounts } from '../../lab/lists';
import { onActions, onForms } from '../actions';
import { showConfirm, showToast } from '../feedback';
import { showFirstProblem, stopAt } from '../form-help';
import { renderView } from '../render';

function target(el: Element): { name: ListName; idx: number } | null {
  const name = el.getAttribute('data-list') as ListName;
  if (!LIST_NAMES.includes(name) || !canEditSettings()) return null;
  return { name, idx: Number(el.getAttribute('data-idx')) };
}

/** After any edit: keep the draft on this device, then redraw. */
function edited(): void {
  keepDrafts();
  renderView();
}

function move(el: Element, by: number): void {
  const t = target(el);
  if (!t) return;
  const items = draftOf(t.name).items;
  const to = t.idx + by;
  if (to < 0 || to >= items.length) return;
  [items[t.idx], items[to]] = [items[to], items[t.idx]];
  edited();
}

/** Saves the given lists, asking first if any changed on another device. */
async function save(names: ListName[]): Promise<void> {
  const run = async () => {
    const failed: string[] = [];
    for (const n of names) {
      const problems = await saveDraft(n);
      if (problems.length) failed.push(LIST_INFO[n].title + ': ' + problems[0]);
    }
    await loadState();
    renderView();
    if (failed.length) {
      showToast(failed[0], 'error');
      showFirstProblem();
    } else showToast((names.length === 1 ? LIST_INFO[names[0]].title : names.length + ' lists') + ' saved.');
  };
  // Changes from other devices wait while someone is typing; take them in now
  // so the check below sees the latest saved lists.
  await loadState();
  const clash = names.filter(changedElsewhere);
  if (clash.length) renderView();
  if (!clash.length) return run();
  showConfirm({
    title: 'Changed on another device',
    message:
      (clash.length === 1 ? LIST_INFO[clash[0]].title : clash.length + ' of these lists') +
      ' changed on another device after you started editing. Saving replaces that change with yours.',
    confirmText: 'Save mine',
    danger: true,
    onConfirm: run,
  });
}

onActions('input', {
  'list-label': async (el) => {
    const t = target(el);
    if (!t) return;
    const item = draftOf(t.name).items[t.idx];
    if (item) item.label = el.value;
    edited();
  },
});

onActions('change', {
  'list-color': async (el) => {
    const t = target(el);
    if (!t) return;
    const item = draftOf(t.name).items[t.idx];
    if (item) item.color = el.value;
    edited();
  },
});

onActions('click', {
  'list-move-up': async (el) => move(el, -1),
  'list-move-down': async (el) => move(el, 1),
  'list-hide': async (el) => {
    const t = target(el);
    if (!t) return;
    const item = draftOf(t.name).items[t.idx];
    if (item) item.hidden = !item.hidden;
    edited();
  },
  'list-remove': async (el) => {
    const t = target(el);
    if (!t) return;
    const items = draftOf(t.name).items;
    const item = items[t.idx];
    if (!item) return;
    if (usageCounts(t.name).get(item.key)) {
      showToast('"' + item.label + '" is in use. Hide it instead.', 'info');
      return;
    }
    items.splice(t.idx, 1);
    edited();
  },
  'list-discard': async (el) => {
    const t = target(el);
    if (!t) return;
    discardDraft(t.name);
    renderView();
  },
  'list-save': async (el) => {
    const t = target(el);
    if (t) await save([t.name]);
  },
  'list-save-all': async () => {
    if (!canEditSettings()) return;
    if (unsavedLists().length) await save(unsavedLists());
    if (unsavedSettingIds().length) await saveSettings(unsavedSettingIds());
  },
  'list-discard-all': async () => {
    if (!canEditSettings()) return;
    const names = unsavedLists();
    const others = unsavedSettingIds();
    showConfirm({
      title: 'Discard unsaved changes?',
      message:
        'Your edits to ' +
        unsavedSettingTitles()
          .map((t) => t.toLowerCase())
          .join(', ') +
        ' are dropped. What is saved stays as it is.',
      confirmText: 'Discard',
      danger: true,
      onConfirm: () => {
        names.forEach(discardDraft);
        others.forEach(discardSettingDraft);
        renderView();
      },
    });
  },
  'list-reset': async (el) => {
    const t = target(el);
    if (!t) return;
    const info = LIST_INFO[t.name];
    showConfirm({
      title: 'Reset ' + info.title.toLowerCase() + '?',
      message:
        'The built-in list comes back with its names and order. Items you added that records still use stay, hidden. Nothing in your records changes.',
      confirmText: 'Reset',
      onConfirm: async () => {
        await resetList(t.name);
        discardDraft(t.name);
        await loadState();
        renderView();
        showToast(info.title + ' reset.');
      },
    });
  },
});

onForms({
  'list-add': async (form) => {
    const name = form.getAttribute('data-list') as ListName;
    if (!LIST_NAMES.includes(name) || !canEditSettings()) return;
    const input = form.querySelector<HTMLInputElement>('input[name=label]');
    const label = (input?.value || '').replace(/\s+/g, ' ').trim();
    if (!label) return;
    const items = draftOf(name).items;
    if (items.length >= MAX_ITEMS) return;
    if (items.some((i) => i.label.toLowerCase() === label.toLowerCase())) {
      stopAt(input!, '"' + label + '" is already in the list.');
      return;
    }
    items.push({
      key: newKey(
        label,
        items.map((i) => i.key),
      ),
      label,
      ...(name === 'photo_categories' ? { color: 'slate' } : {}),
    });
    edited();
    // Ready for the next one.
    document.querySelector<HTMLInputElement>('form[data-form="list-add"][data-list="' + name + '"] input')?.focus();
  },
});

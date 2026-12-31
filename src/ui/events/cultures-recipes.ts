// Clicks, filters and forms for cultures and recipes.
import { appendHtml } from '../html';
import { customTypedBoxes, readCustomInputs } from '../custom-fields-ui';
import { onActions, onForms } from '../actions';
import { byId } from '../dom';
import { getCulture, getRecipe } from '../../lab/cultures-recipes';
import { todayISO } from '../../core/format';
import { uid } from '../../core/ids';
import { loadState } from '../../data/load';
import { StoreDB } from '../../data/store';
import { closeModal, showConfirm, showToast } from '../feedback';
import { stopAt } from '../form-help';
import { renderView } from '../render';
import { openBatchCreateModal } from '../screens/batch-create';
import { openCultureDetailModal, openCultureModal } from '../screens/cultures';
import { readUnitBox, typedFrom } from '../unit-box';
import { ingredientRowHtml, openRecipeModal, readRecipeRows, refreshRecipeCost } from '../screens/recipes';
import { state } from '../../data/state';
import { view } from '../view';

onActions('click', {
  'open-culture-modal': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    openCultureModal(id);
  },
  'open-culture-detail': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    openCultureDetailModal(id);
  },
  'culture-transfer': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    openCultureModal(null, { parentId: id });
  },
  'culture-start-batch': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    openBatchCreateModal(null, { cultureId: id });
  },
  'delete-culture': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const c = getCulture(id);
    if (!c) return;
    showConfirm({
      title: 'Delete culture',
      message: 'Delete ' + c.code + '? Batches started from it keep their data but lose the link.',
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        await StoreDB.delete('cultures', id);
        const kids = state.cultures
          .filter((x) => x.parent_culture_id === id)
          .map((x) =>
            Object.assign({}, x, {
              parent_culture_id: c.parent_culture_id || null,
            }),
          );
        if (kids.length) await StoreDB.bulkPut('cultures', kids);
        closeModal();
        await loadState();
        renderView();
        showToast('Culture deleted.');
      },
    });
  },
  'open-recipe-modal': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    openRecipeModal(id);
  },
  'duplicate-recipe': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    openRecipeModal(id, true);
  },
  'delete-recipe': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const r = getRecipe(id);
    if (!r) return;
    showConfirm({
      title: 'Delete recipe',
      message: 'Delete "' + r.name + '"? Batches made with it keep their cost but drop out of the recipe comparison.',
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        await StoreDB.delete('recipes', id);
        await loadState();
        renderView();
        showToast('Recipe deleted.');
      },
    });
  },
  'recipe-add-row': async (el, ev, action) => {
    appendHtml(byId('rec-rows'), ingredientRowHtml({}));
  },
  'recipe-remove-row': async (el, ev, action) => {
    el.closest('.rec-row')?.remove();
    refreshRecipeCost();
  },
  'filter-recipe-kind': async (el, ev, action) => {
    view.recipeFilter = el.getAttribute('data-kind') || 'all';
    renderView();
  },
});
onActions('change', {
  'filter-cul-strain': async (el, ev, action) => {
    view.cultureFilter.strainId = el.value;
    renderView();
  },
  'filter-cul-type': async (el, ev, action) => {
    view.cultureFilter.type = el.value;
    renderView();
  },
  'filter-cul-active': async (el, ev, action) => {
    view.cultureFilter.status = el.checked ? 'active' : 'all';
    renderView();
  },
});
onForms({
  culture: async (form, ev, formType) => {
    ev.preventDefault();
    const id = form.getAttribute('data-id');
    const ex = id ? getCulture(id) : null;
    const parentId = form.getAttribute('data-parent') || (ex ? ex.parent_culture_id : null) || null;
    const parent = parentId ? getCulture(parentId) : null;
    const code = byId('cul-code').value.trim();
    if (state.cultures.some((c) => c.code === code && c.id !== id)) {
      stopAt(byId('cul-code'), code + ' is already used. Enter a different code.');
      return;
    }
    const shelf = parseInt(byId('cul-shelf').value, 10);
    const rec = Object.assign({}, ex || {}, {
      id: id || uid('cul'),
      code: code,
      strain_id: parent ? parent.strain_id : byId('cul-strain').value,
      type: byId('cul-type').value,
      source_type: byId('cul-src').value,
      source_detail: byId('cul-src-detail').value.trim(),
      parent_culture_id: parentId,
      transfer_count: Math.max(0, parseInt(byId('cul-p').value, 10) || 0),
      location: byId('cul-loc').value.trim(),
      created_at: byId('cul-date').value || todayISO(),
      shelf_days: shelf > 0 ? shelf : null,
      amount: byId('cul-amount').value.trim(),
      status: byId('cul-status').value,
      notes: byId('cul-notes').value.trim(),
      custom: readCustomInputs(form, 'cultures', ex ? ex.custom : undefined),
      typed: typedFrom(ex ? ex.typed : undefined, customTypedBoxes(form)),
    });
    await StoreDB.put('cultures', rec);
    closeModal();
    await loadState();
    renderView();
    showToast(ex ? 'Culture saved.' : parent ? 'Transfer ' + code + ' created.' : 'Culture ' + code + ' added.');
  },
  recipe: async (form, ev, formType) => {
    ev.preventDefault();
    const id = form.getAttribute('data-id');
    const ex = id ? getRecipe(id) : null;
    const rec = Object.assign({}, ex || {}, {
      id: id || uid('rec'),
      name: byId('rec-name').value.trim(),
      kind: byId('rec-kind').value,
      ingredients: readRecipeRows(),
      water_ml: readUnitBox('rec-water') ?? 0,
      typed: typedFrom(ex ? ex.typed : undefined, { water_ml: 'rec-water' }),
      units_per_run: Math.max(1, parseInt(byId('rec-units').value, 10) || 1),
      unit_label: byId('rec-unit-label').value.trim() || 'units',
      sterilization: {
        method: byId('rec-ster').value,
        minutes: Math.max(0, parseInt(byId('rec-min').value, 10) || 0),
        detail: byId('rec-ster-detail').value.trim(),
      },
      notes: byId('rec-notes').value.trim(),
      created_at: ex ? ex.created_at : todayISO(),
    });
    await StoreDB.put('recipes', rec);
    closeModal();
    await loadState();
    renderView();
    showToast('Recipe saved.');
  },
});

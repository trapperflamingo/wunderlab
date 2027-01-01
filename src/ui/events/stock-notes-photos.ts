// Clicks for stock, notes and photos.
import { stockDeleteImpact } from '../../lab/delete-impact';
import { onActions } from '../actions';
import { loadState } from '../../data/load';
import { getInventory, getNote } from '../../data/lookups';
import { stockRound } from '../../data/stock';
import { StoreDB } from '../../data/store';
import { closeModal, showConfirm, showToast } from '../feedback';
import { renderView } from '../render';
import { openCompareModal, openLightboxModal, openPhotoUploadModal } from '../screens/gallery';
import { openInventoryModal } from '../screens/inventory';
import { openNoteModal } from '../screens/notes';
import { view } from '../view';

onActions('click', {
  'open-inv-modal': async (el, ev, action) => {
    openInventoryModal(el.getAttribute('data-id') || '');
  },
  'filter-inv-cat': async (el, ev, action) => {
    view.inventoryFilter.category = el.getAttribute('data-cat') || 'all';
    renderView();
  },
  'adj-stock': async (el, ev, action) => {
    const item = getInventory(el.getAttribute('data-id'));
    if (!item) return;
    // ± buttons count in the item's own unit.
    const delta = Number(el.getAttribute('data-delta')) || 0;
    item.stock_qty = Math.max(0, stockRound(Number(item.stock_qty) + delta));
    await StoreDB.put('inventory_items', item);
    await loadState();
    renderView();
  },
  'delete-inv': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const item = getInventory(id);
    const impact = stockDeleteImpact(id);
    showConfirm({
      title: 'Delete ' + (item ? item.name : 'stock item'),
      message: impact.length
        ? 'This item is in use:'
        : 'Remove this item from your stock? You can restore it from Recently deleted.',
      details: impact.length ? [...impact, 'You can restore it from Recently deleted.'] : undefined,
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        await StoreDB.delete('inventory_items', id);
        await loadState();
        renderView();
        showToast('Stock item deleted.');
      },
    });
  },
  'open-note-modal': async (el, ev, action) => {
    openNoteModal(el.getAttribute('data-id') || '', {
      batch_id: el.getAttribute('data-batch') || '',
      strain_id: el.getAttribute('data-strain') || '',
    });
  },
  'filter-note-tag': async (el, ev, action) => {
    view.notesFilter.tag = el.getAttribute('data-tag') || 'all';
    renderView();
  },
  'toggle-pin-note': async (el, ev, action) => {
    const n = getNote(el.getAttribute('data-id'));
    if (n) {
      n.pinned = !n.pinned;
      n.updated_at = new Date().toISOString();
      await StoreDB.put('notes', n);
      await loadState();
      renderView();
    }
  },
  'delete-note': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    showConfirm({
      title: 'Delete lab note',
      message: 'Permanently delete this note?',
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        await StoreDB.delete('notes', id);
        await loadState();
        renderView();
        showToast('Note deleted.');
      },
    });
  },
  'open-photo-upload': async (el, ev, action) => {
    openPhotoUploadModal({
      batch_id: el.getAttribute('data-batch') || '',
      strain_id: el.getAttribute('data-strain') || '',
    });
  },
  'open-lightbox': async (el, ev, action) => {
    openLightboxModal(el.getAttribute('data-id'));
  },
  'delete-photo': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    showConfirm({
      title: 'Delete photo',
      message: 'Permanently delete this photo from the gallery?',
      confirmText: 'Delete',
      danger: true,
      onConfirm: async () => {
        view.compareIds = view.compareIds.filter((x: string | null) => x !== id);
        await StoreDB.delete('photos', id);
        closeModal();
        await loadState();
        renderView();
        showToast('Photo deleted.');
      },
    });
  },
  'toggle-compare-mode': async (el, ev, action) => {
    view.compareMode = !view.compareMode;
    if (!view.compareMode) view.compareIds = [];
    renderView();
  },
  'select-compare-photo': async (el, ev, action) => {
    const id = el.getAttribute('data-id') || '';
    const idx = view.compareIds.indexOf(id);
    if (idx >= 0) view.compareIds.splice(idx, 1);
    else {
      if (view.compareIds.length >= 2) view.compareIds.shift();
      view.compareIds.push(id);
    }
    renderView();
  },
  'open-compare-modal': async (el, ev, action) => {
    openCompareModal();
  },
  'clear-compare': async (el, ev, action) => {
    view.compareIds = [];
    renderView();
  },
});

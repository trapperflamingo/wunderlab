import { withWait, type Wait } from '../waiting';
import { fruitingStageAfter, isFruiting } from '../../lab/stages';
import { readUnitBox, typedFrom } from '../unit-box';
import { customTypedBoxes, readCustomInputs } from '../custom-fields-ui';
import { onActions, onForms } from '../actions';
import { noteBatchUsed } from '../../lab/recent';
import { byId } from '../dom';
import { convertAmount } from '../../core/cell-values';
import { todayISO } from '../../core/format';
import { uid } from '../../core/ids';
import { onBatchMilestone } from '../../lab/tasks';
import { ensureTimeline } from '../../lab/timeline';
import { loadState } from '../../data/load';
import { getBatch, getInventory, getNote, getPhoto } from '../../data/lookups';
import { StoreDB } from '../../data/store';
import { Undo } from '../../data/undo';
import { closeConfirm, closeModal, showProblem, showToast, runUndo } from '../feedback';
import { compressImageFile } from '../images';
import { moveToStage } from '../../lab/batch-bulk';
import { byMe } from '../../data/lab-access';
import { renderView } from '../render';
import { createBatches } from '../../lab/new-batches';
import { readBatchSource } from '../screens/batch-source';
import { state } from '../../data/state';
import { view } from '../view';
import { atRiskNote } from '../risk-ui';

onActions('change', {
  // A new unit converts what is in the form: 500 g becomes 0.5 kg, and the price per unit follows.
  'inv-unit': async (el) => {
    const was = el.getAttribute('data-was') || '';
    const one = convertAmount(1, was, el.value);
    el.setAttribute('data-was', el.value);
    if (Number.isNaN(one)) return;
    for (const [box, times] of [
      ['inv-qty', one],
      ['inv-reorder', one],
      ['inv-cost', 1 / one],
    ] as const) {
      const n = Number(byId(box).value);
      if (byId(box).value !== '' && Number.isFinite(n)) byId(box).value = String(Number((n * times).toPrecision(9)));
    }
  },
  'filter-harvest-strain': async (el, ev, action) => {
    view.harvestStrainFilter = el.value;
    renderView();
  },
  'filter-contam-strain': async (el, ev, action) => {
    view.contamStrainFilter = el.value;
    renderView();
  },
  'filter-gen-strain': async (el, ev, action) => {
    view.genealogyFilter.strainId = el.value;
    renderView();
  },
  'filter-gal-strain': async (el, ev, action) => {
    view.galleryFilter.strainId = el.value;
    renderView();
  },
  'filter-gal-stage': async (el, ev, action) => {
    view.galleryFilter.stage = el.value;
    renderView();
  },
  'filter-gal-cat': async (el, ev, action) => {
    view.galleryFilter.category = el.value;
    renderView();
  },
  'toggle-note-cb': async (el, ev, action) => {
    const noteId = el.getAttribute('data-id');
    const targetIdx = parseInt(el.getAttribute('data-idx') || '', 10);
    const note = getNote(noteId);
    if (!note) return;
    let cur = 0;
    note.content = (note.content || '')
      .split('\n')
      .map((line) => {
        const m = line.match(/^(\s*-\s+\[)([ xX])(\]\s+.*)$/);
        if (!m) return line;
        if (cur++ === targetIdx) return m[1] + (el.checked ? 'x' : ' ') + m[3];
        return line;
      })
      .join('\n');
    note.updated_at = new Date().toISOString();
    await StoreDB.put('notes', note);
    await loadState();
    renderView();
  },
});
onActions('input', {
  'filter-inv-search': async (el) => {
    view.inventoryFilter.search = el.value;
    renderView();
  },
  'filter-note-search': async (el) => {
    view.notesFilter.search = el.value;
    renderView();
  },
});
onForms({
  harvest: async (form, ev, formType) => {
    const editId = form.getAttribute('data-id');
    if (editId) {
      const h = state.harvests.find((x) => x.id === editId);
      if (!h) {
        closeModal();
        showToast('That harvest was deleted meanwhile.', 'error');
        return;
      }
      // The batch stays; status and reminders were set when it was logged.
      await StoreDB.put('harvests', {
        ...h,
        flush_number: Math.max(1, parseInt(byId('har-flush').value, 10) || 1),
        harvested_at: byId('har-date').value || h.harvested_at,
        wet_weight_g: readUnitBox('har-wet') ?? 0,
        dry_weight_g: readUnitBox('har-dry') ?? 0,
        custom: readCustomInputs(form, 'harvests', h.custom),
        typed: typedFrom(h.typed, { wet_weight_g: 'har-wet', dry_weight_g: 'har-dry', ...customTypedBoxes(form) }),
      });
      Undo.close('Harvest edit');
      closeModal();
      await loadState();
      renderView();
      showToast('Harvest updated.');
      return;
    }
    const batchId = byId('har-batch-id').value;
    noteBatchUsed(batchId);
    const flush = Math.max(1, parseInt(byId('har-flush').value, 10) || 1);
    const date = byId('har-date').value || todayISO();
    const wetG = readUnitBox('har-wet') ?? 0;
    const dryG = readUnitBox('har-dry') ?? 0;

    await StoreDB.put('harvests', {
      id: uid('har'),
      batch_id: batchId,
      flush_number: flush,
      wet_weight_g: wetG,
      dry_weight_g: dryG,
      harvested_at: date,
      custom: readCustomInputs(form, 'harvests'),
      typed: typedFrom(undefined, { wet_weight_g: 'har-wet', dry_weight_g: 'har-dry', ...customTypedBoxes(form) }),
    });
    const b = getBatch(batchId);
    if (b && (b.status === 'active' || b.status === 'colonized')) {
      ensureTimeline(b);
      b.status = 'harvested';
      b.stage = fruitingStageAfter(b.stage);
      await StoreDB.put('batches', b);
    }
    if (b) await onBatchMilestone(b, 'harvested', date, { flush: flush });
    closeModal();
    await loadState();
    renderView();
    showToast('Harvest logged.');
  },
  strain: async (form, ev, formType) => {
    const id = form.getAttribute('data-id') || uid('str');
    await StoreDB.put('strains', {
      id: id,
      species: byId('str-species').value.trim(),
      strain_code: byId('str-code').value.trim(),
      source: byId('str-source').value.trim(),
      colonization_days_est: Math.max(1, parseInt(byId('str-days').value, 10) || 14),
      fruiting_days_est: Math.max(1, parseInt(byId('str-fruit-days').value, 10) || 10),
    });
    closeModal();
    await loadState();
    renderView();
    showToast('Strain saved.');
  },
  'batch-create': async (form, ev, formType) => {
    const parentId = form.getAttribute('data-parent') || null;
    const number = (id: string, least: number) => Math.max(least, parseInt(byId(id)?.value, 10) || least);
    const typedCode = byId('bat-code')?.value.trim() || '';
    const made = await createBatches({
      codes: parentId
        ? {
            prefix: byId('bat-prefix').value.trim(),
            suffix: byId('bat-suffix')?.value || '',
            width: Number(byId('bat-width')?.value) || 2,
            start: number('bat-start', 1),
            count: Math.min(50, number('bat-qty', 1)),
          }
        : typedCode,
      batch: {
        parent_batch_id: parentId,
        strain_id: byId('bat-strain').value,
        stage: byId('bat-stage').value,
        generation: number('bat-gen', 1),
        dry_weight_g: readUnitBox('bat-dry') ?? 0,
        material_cost: Math.max(0, Number(byId('bat-cost').value) || 0),
        custom: readCustomInputs(form, 'batches'),
        typed: typedFrom(undefined, { dry_weight_g: 'bat-dry', ...customTypedBoxes(form) }),
      },
      created: byId('bat-date').value,
      reminders: byId('bat-auto-tasks')?.checked ?? true,
      source: readBatchSource(),
    });
    closeModal();
    await loadState();
    renderView();
    const n = made.batches.length;
    const moved = made.renamed;
    showToast(
      (parentId ? `Created ${n} child batch${n === 1 ? '' : 'es'}.` : `Created batch ${made.batches[0].batch_code}.`) +
        (!parentId && moved ? ` ${typedCode} was already used.` : '') +
        (made.materialsTaken ? ' Materials taken from inventory.' : '') +
        (parentId && moved
          ? ` ${moved} code${moved === 1 ? ' was' : 's were'} already used, so new numbers were given.`
          : ''),
    );
  },
  'batch-edit': async (form, ev, formType) => {
    const b = getBatch(form.getAttribute('data-id'));
    if (!b) return;
    const prevStatus = b.status;
    const newStage = byId('eb-stage').value;
    const newStatus = byId('eb-status').value;
    // A contaminated batch isn't moving on, so there a new stage is only a correction.
    if (newStage !== b.stage && prevStatus !== 'contaminated' && newStatus !== 'contaminated')
      await moveToStage(b, newStage);
    else b.stage = newStage;
    // Left as it was, the status is whatever the move made it.
    if (newStatus !== prevStatus) b.status = newStatus;
    b.contamination_type = byId('eb-contam').value.trim() || null;
    b.custom = readCustomInputs(form, 'batches', b.custom);
    b.typed = typedFrom(b.typed, { dry_weight_g: 'eb-dry', ...customTypedBoxes(form) });
    if (newStatus !== prevStatus) {
      ensureTimeline(b);
      const evType = ({ colonized: 'colonized', contaminated: 'contaminated' } as Record<string, string>)[b.status];
      if (evType)
        (b.timeline ??= []).push(
          Object.assign(
            {
              id: uid('ev'),
              type: evType,
              at: todayISO(),
              label: evType === 'contaminated' ? b.contamination_type : null,
            },
            byMe(),
          ),
        );
      if (b.status === 'harvested' && !isFruiting(b.stage))
        (b.timeline ??= []).push(
          Object.assign(
            {
              id: uid('ev'),
              type: 'custom',
              at: todayISO(),
              label: 'Marked finished',
            },
            byMe(),
          ),
        );
      await StoreDB.put('batches', b);
      await onBatchMilestone(b, evType || (b.status === 'harvested' ? 'finished' : 'reactivated'), todayISO(), {});
    }
    b.dry_weight_g = readUnitBox('eb-dry') ?? 0;
    b.material_cost = Math.max(0, Number(byId('eb-cost').value) || 0);
    await StoreDB.put('batches', b);
    closeModal();
    await loadState();
    renderView();
    showToast('Batch updated.' + (b.status === 'contaminated' && prevStatus !== 'contaminated' ? atRiskNote(b) : ''));
  },
  inventory: async (form, ev, formType) => {
    const id = form.getAttribute('data-id') || uid('inv');
    const ex = getInventory(id);
    // A box left alone keeps the exact amount behind its rounded number.
    const amount = (box: string, kept: number | undefined) => {
      const el = byId(box);
      const same = ex && el.value === el.defaultValue && byId('inv-unit').value === ex.unit;
      return same ? Number(kept) || 0 : Math.max(0, Number(el.value) || 0);
    };
    await StoreDB.put('inventory_items', {
      ...ex,
      id: id,
      name: byId('inv-name').value.trim(),
      category: byId('inv-cat').value,
      stock_qty: amount('inv-qty', ex?.stock_qty),
      unit: byId('inv-unit').value,
      cost_per_unit: amount('inv-cost', ex?.cost_per_unit),
      reorder_threshold: amount('inv-reorder', ex?.reorder_threshold),
    });
    closeModal();
    await loadState();
    renderView();
    showToast('Inventory item saved.');
  },
  note: async (form, ev, formType) => {
    const id = form.getAttribute('data-id');
    const ex = id ? getNote(id) : null;
    const batchId = byId('n-batch').value || null;
    let strainId = byId('n-strain').value || null;
    if (batchId && !strainId) {
      const b = getBatch(batchId);
      if (b) strainId = b.strain_id;
    }
    const tags = byId('n-tags')
      .value.split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const now = new Date().toISOString();
    await StoreDB.put('notes', {
      id: ex ? ex.id : uid('not'),
      title: byId('n-title').value.trim(),
      content: byId('n-content').value,
      tags: tags,
      pinned: byId('n-pinned').checked,
      strain_id: strainId,
      batch_id: batchId,
      harvest_id: byId('n-harvest').value || null,
      inventory_item_id: byId('n-inv').value || null,
      created_at: ex ? ex.created_at : now,
      updated_at: now,
    });
    closeModal();
    await loadState();
    renderView();
    showToast('Lab note saved.');
  },
  'photo-upload': async (form, ev, formType) => {
    if (!view.pendingUploadFiles.length) return;
    const captionIn = byId('pu-caption').value.trim();
    const category = byId('pu-cat').value || 'lab';
    const batchId = byId('pu-batch').value || null;
    noteBatchUsed(batchId);
    let strainId = byId('pu-strain').value || null;
    if (batchId && !strainId) {
      const b = getBatch(batchId);
      if (b) strainId = b.strain_id;
    }
    const noteId = byId('pu-note').value || null;
    const takenAt = byId('pu-date').value || todayISO();

    let savedCount = 0;
    if (byId('pu-submit').getAttribute('aria-busy') === 'true') return;
    const files = [...view.pendingUploadFiles];
    const upload = async (wait: Wait) => {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        wait.step(i, files.length);
        try {
          const comp = await compressImageFile(file);
          await StoreDB.put('photos', {
            id: uid('pho'),
            data_url: comp.data_url,
            thumbnail_url: comp.thumbnail_url,
            caption: captionIn || file.name.replace(/\.[^.]+$/, ''),
            category: category,
            strain_id: strainId,
            batch_id: batchId,
            harvest_id: null,
            note_id: noteId,
            taken_at: takenAt,
            created_at: new Date().toISOString(),
          });
          savedCount++;
        } catch (err) {
          showProblem('file', 'Adding a photo failed', err, 'Could not process ' + file.name);
        }
      }
    };
    await withWait(files.length === 1 ? 'Uploading the photo' : 'Uploading photos', upload, {
      button: byId('pu-submit'),
    });
    if (form.isConnected) closeModal();
    await loadState();
    renderView();
    if (savedCount > 0) showToast('Uploaded ' + savedCount + ' photo' + (savedCount === 1 ? '' : 's') + '.');
  },
  'photo-edit': async (form, ev, formType) => {
    const p = getPhoto(form.getAttribute('data-id'));
    if (!p) return;
    p.caption = byId('pe-caption').value.trim();
    p.category = byId('pe-cat').value || 'lab';
    p.batch_id = byId('pe-batch').value || null;
    let strainId = byId('pe-strain').value || null;
    if (p.batch_id && !strainId) {
      const b = getBatch(p.batch_id);
      if (b) strainId = b.strain_id;
    }
    p.strain_id = strainId;
    await StoreDB.put('photos', p);
    closeModal();
    await loadState();
    renderView();
    showToast('Photo metadata saved.');
  },
});
document.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && (ev.key === 'z' || ev.key === 'Z')) {
    const t = ev.target as HTMLElement;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const modalOpen =
      !byId('modal-root').classList.contains('hidden') || !byId('confirm-root').classList.contains('hidden');
    if (!typing && !modalOpen) {
      ev.preventDefault();
      runUndo();
    }
    return;
  }
  if (ev.key === 'Escape') {
    // Close only the top window: a confirmation first, the form under it next time.
    if (!byId('confirm-root').classList.contains('hidden')) closeConfirm();
    else closeModal();
  }
});

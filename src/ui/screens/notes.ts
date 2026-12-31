import { modalHead } from '../components/form-parts';
import { filterChip } from '../components/filter-chip';
import { photoLabel } from '../components/photo-label';
import { firstPage, moreButton } from '../pager';
import { formatDate } from '../../core/format';
import { flag, html } from '../html';
import { drawScreen } from '../draw';
import { getBatch, getHarvest, getInventory, getNote, getStrain } from '../../data/lookups';
import { openModal } from '../feedback';
import { svg } from '../icons';
import { renderMarkdown } from '../markdown';
import { state } from '../../data/state';
import { view } from '../view';

/* =======================================================================
11. VIEW 4: LAB NOTEBOOK (NOTES)
======================================================================= */
export function renderNotes(el: HTMLInputElement) {
  const allTags = Array.from(new Set(state.notes.reduce<string[]>((acc, n) => acc.concat(n.tags || []), []))).sort();
  const q = view.notesFilter.search.toLowerCase();
  const filtered = state.notes
    .filter((n) => {
      const matchQ =
        !q ||
        n.title.toLowerCase().indexOf(q) >= 0 ||
        (n.content || '').toLowerCase().indexOf(q) >= 0 ||
        (n.tags || []).some((t) => t.toLowerCase().indexOf(q) >= 0);
      const matchTag = view.notesFilter.tag === 'all' || (n.tags || []).indexOf(view.notesFilter.tag) >= 0;
      return matchQ && matchTag;
    })
    .sort((a, b) =>
      a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : (b.updated_at || '').localeCompare(a.updated_at || ''),
    );

  const card = (n: (typeof filtered)[number]) => {
    const s = n.strain_id ? getStrain(n.strain_id) : null;
    const b = n.batch_id ? getBatch(n.batch_id) : null;
    const h = n.harvest_id ? getHarvest(n.harvest_id) : null;
    const inv = n.inventory_item_id ? getInventory(n.inventory_item_id) : null;
    const nPhotos = state.photos.filter((p) => p.note_id === n.id);
    return html`<div
      data-key="${n.id}"
      class="card card-pad"
      style="display:flex;flex-direction:column;justify-content:space-between;${n.pinned ? 'border-color:var(--cyan-border)' : ''}"
    >
      <div>
        <div class="row-between u-top">
          <h3 class="u-m-0 u-heading u-strong">${n.title}</h3>
          <div class="row">
            <button
              class="icon-btn"
              style="${n.pinned ? 'color:var(--cyan-hi);background:var(--cyan-bg)' : ''}"
              data-action="toggle-pin-note"
              data-id="${n.id}"
              title="Pin"
            >
              ${svg('pin', 'sm')}</button
            ><button class="icon-btn" data-action="open-note-modal" data-id="${n.id}">${svg('edit', 'sm')}</button
            ><button class="icon-btn danger" data-action="delete-note" data-id="${n.id}">${svg('trash', 'sm')}</button>
          </div>
        </div>
        <div class="row u-mt-8">
          ${s && html`<span class="pill pill-emerald">Strain: ${s.strain_code}</span>`}${b && html`<button class="pill pill-sky u-click" data-action="open-batch-detail" data-id="${b.id}">Batch: ${b.batch_code}</button>`}${h && html`<span class="pill pill-amber">Harvest flush #${h.flush_number}</span>`}${inv && html`<span class="pill pill-purple">Stock: ${inv.name}</span>`}
        </div>
        <div class="md u-mt-10 u-body u-text">${renderMarkdown(n.content, n.id)}</div>
        ${nPhotos.length > 0 && html`<div class="row u-mt-10 u-pt-10 u-line-top">${nPhotos.map((p) => html`<button type="button" class="thumb-btn" data-action="open-lightbox" data-id="${p.id}" aria-label="${photoLabel(p)}"><img class="note-thumb" loading="lazy" decoding="async" src="${p.thumbnail_url || p.data_url}" alt="" /></button>`)}</div>`}
      </div>
      <div class="row-between u-mt-12 u-pt-10 u-line-top">
        <div class="row">${(n.tags || []).map((t) => html`<span class="pill pill-slate">#${t}</span>`)}</div>
        <span class="u-label u-dim">${formatDate(n.updated_at)}</span>
      </div>
    </div>`;
  };

  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Lab notebook</h2>
          <p class="page-sub">Markdown lab notes, interactive checklists, and dataset links.</p>
        </div>
        <button class="btn btn-primary btn-sm" data-action="open-note-modal">${svg('plus', 'sm')} New note</button>
      </div>
      <div class="row-between">
        <input
          class="input input-sm u-max-320"
          placeholder="Search notes or tags"
          value="${view.notesFilter.search}"
          data-action="filter-note-search"
          aria-label="Search notes or tags"
        />
        <div class="chip-row" role="group" aria-label="Tag">
          ${['all', ...allTags].map((t) =>
            filterChip(
              t === 'all' ? 'All' : '#' + t,
              view.notesFilter.tag === t,
              html`data-action="filter-note-tag" data-tag="${t}"`,
            ),
          )}
        </div>
      </div>
      ${
        filtered.length === 0
          ? html`<div class="card empty-state">No notes found.</div>`
          : html`<div class="grid-2">${firstPage('notes', filtered, 40).map(card)}</div>
              ${moreButton('notes', filtered.length, 40)}`
      }
    </div>`,
  );
}
export function openNoteModal(
  noteId: string | null | undefined,
  defaults?: { batch_id?: string; strain_id?: string; harvest_id?: string; inventory_item_id?: string },
) {
  const ex = noteId ? getNote(noteId) : null;
  const d: NonNullable<typeof defaults> = defaults || {};
  const dStrain = ex ? ex.strain_id : d.strain_id || '';
  const dBatch = ex ? ex.batch_id : d.batch_id || '';
  const dHarv = ex ? ex.harvest_id : d.harvest_id || '';
  const dInv = ex ? ex.inventory_item_id : d.inventory_item_id || '';

  const opt = (value: string, label: string, on: boolean) =>
    html`<option value="${value}" ${flag(on, 'selected')}>${label}</option>`;
  openModal(
    html`${modalHead(ex ? 'Edit note' : 'New lab note')}
      <form class="modal-body" data-form="note" data-id="${ex ? ex.id : ''}">
        <div>
          <label class="field-label" for="n-title">Title</label
          ><input id="n-title" class="input" required value="${ex ? ex.title : ''}" />
        </div>
        <div>
          <label class="field-label" for="n-content"
            >Content (Markdown: # Heading, **bold**, *italic*, \`code\`, - [ ] task)</label
          ><textarea id="n-content" rows="6" class="textarea">${ex ? ex.content : ''}</textarea>
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="n-tags">Tags (comma-separated)</label
            ><input
              id="n-tags"
              class="input"
              value="${ex ? (ex.tags || []).join(', ') : ''}"
              placeholder="agar, fruiting"
            />
          </div>
          <div class="note-pin-row">
            <label class="row u-click u-body"
              ><input class="u-tick-cyan" id="n-pinned" type="checkbox" ${flag(ex && ex.pinned, 'checked')} /> Pin to
              top</label
            >
          </div>
        </div>
        <div class="grid-2 u-pt-8 u-line-top">
          <div>
            <label class="field-label" for="n-strain">Link strain</label
            ><select id="n-strain" class="select select-sm">
              <option value="">— None —</option>
              ${state.strains.map((s) => opt(s.id, s.strain_code, s.id === dStrain))}
            </select>
          </div>
          <div>
            <label class="field-label" for="n-batch">Link batch</label
            ><select id="n-batch" class="select select-sm">
              <option value="">— None —</option>
              ${state.batches.map((b) => opt(b.id, b.batch_code, b.id === dBatch))}
            </select>
          </div>
          <div>
            <label class="field-label" for="n-harvest">Link harvest</label
            ><select id="n-harvest" class="select select-sm">
              <option value="">— None —</option>
              ${state.harvests.map((h) => {
                const b = getBatch(h.batch_id);
                return opt(h.id, (b ? b.batch_code : '?') + ' Flush #' + h.flush_number, h.id === dHarv);
              })}
            </select>
          </div>
          <div>
            <label class="field-label" for="n-inv">Link inventory</label
            ><select id="n-inv" class="select select-sm">
              <option value="">— None —</option>
              ${state.inventory_items.map((i) => opt(i.id, i.name, i.id === dInv))}
            </select>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save note</button>
        </div>
      </form>`,
    'lg',
  );
}

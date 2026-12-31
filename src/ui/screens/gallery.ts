import { modalHead, modalTop } from '../components/form-parts';
import { photoLabel } from '../components/photo-label';
import { shownStageKeys, stageLabel } from '../../lab/stages';
import { listOptionsHtml } from '../list-options';
import { firstPage, moreButton } from '../pager';
import { lastBatchId } from '../../lab/recent';
import { byId } from '../dom';

import { formatDate, todayISO } from '../../core/format';
import { flag, html, type SafeHtml } from '../html';
import { drawScreen } from '../draw';
import { getBatch, getPhoto, getStrain } from '../../data/lookups';
import { catPill } from '../components/badges';
import { openModal } from '../feedback';
import { svg } from '../icons';
import { state } from '../../data/state';
import { view } from '../view';
import { Photo } from '../../core/types';

/* =======================================================================
12. VIEW 5: PHOTO GALLERY (+ LIGHTBOX & COMPARE MODE)
======================================================================= */
const daysApart = (n: number) => html`<span class="pill pill-amber mono">${n} day${n === 1 ? '' : 's'} apart</span>`;
const linkPills = (p: Photo, strainCls = 'pill-emerald') => {
  const b = p.batch_id ? getBatch(p.batch_id) : null;
  const s = p.strain_id ? getStrain(p.strain_id) : null;
  return html`${s && html`<span class="pill ${strainCls}">${s.strain_code}</span>`}${b && html`<span class="pill pill-sky mono">${b.batch_code}</span>`}`;
};
const option = (value: string, label: string, on: boolean) =>
  html`<option value="${value}" ${flag(on, 'selected')}>${label}</option>`;

function buildDockedCompareHtml(): SafeHtml {
  const p1 = view.compareIds[0] ? getPhoto(view.compareIds[0]) : null;
  const p2 = view.compareIds[1] ? getPhoto(view.compareIds[1]) : null;
  let diffLabel = html``;
  if (p1 && p2) {
    const d1 = new Date((p1.taken_at || p1.created_at || todayISO()).slice(0, 10) + 'T12:00:00');
    const d2 = new Date((p2.taken_at || p2.created_at || todayISO()).slice(0, 10) + 'T12:00:00');
    if (!isNaN(d1.getTime()) && !isNaN(d2.getTime()))
      diffLabel = daysApart(Math.round(Math.abs(d2.getTime() - d1.getTime()) / 86400000));
  }
  const slot = (p: Photo | null, title: string) => {
    if (!p)
      return html`<div class="card card-pad compare-empty">
        <div class="mono u-label u-mb-4">${title}</div>
        Click a photo on the left
      </div>`;
    return html`<div class="card compare-card">
      <div class="compare-photo">
        <img class="fill-contain" loading="lazy" decoding="async" src="${p.data_url}" alt="${p.caption}" />
      </div>
      <div class="card-pad u-pad-10-12">
        <div class="row-between u-mb-4">
          <span class="mono u-label u-muted">${title}</span
          ><span class="mono u-label u-dim">${formatDate(p.taken_at || p.created_at)}</span>
        </div>
        <div class="row u-mb-4">${linkPills(p)}</div>
        <div class="u-label u-semibold u-strong">${p.caption || 'Untitled'}</div>
      </div>
    </div>`;
  };
  return html`<aside class="docked-inspector">
    <div class="card card-pad">
      <div class="row-between u-mb-12">
        <div class="row">
          <h3 class="card-title">Side-by-side comparison</h3>
          ${diffLabel}
        </div>
        <div class="row">
          ${view.compareIds.length > 0 && html`<button class="btn btn-ghost btn-xs" data-action="clear-compare">Clear</button>`}${p1 && p2 && html`<button class="btn btn-emerald-soft btn-xs" data-action="open-compare-modal">Fullscreen</button>`}
        </div>
      </div>
      <div class="grid-2">${slot(p1, 'PHOTO 1 // BASELINE')}${slot(p2, 'PHOTO 2 // COMPARISON')}</div>
    </div>
  </aside>`;
}
export function renderGallery(el: HTMLInputElement) {
  const gf = view.galleryFilter;
  const filtered = state.photos
    .filter((p) => {
      const b = p.batch_id ? getBatch(p.batch_id) : null;
      if (gf.strainId !== 'all' && p.strain_id !== gf.strainId) return false;
      if (gf.stage !== 'all' && (!b || b.stage !== gf.stage)) return false;
      if (gf.category !== 'all' && p.category !== gf.category) return false;
      return true;
    })
    .sort((a, b) => (b.taken_at || b.created_at || '').localeCompare(a.taken_at || a.created_at || ''));

  const gridHtml =
    filtered.length === 0
      ? html`<div class="card empty-state">No photos match your filter. Click "+ Upload photos" to add images.</div>`
      : html`<div class="photo-grid">
            ${firstPage('gallery', filtered, 40).map((p) => {
              const selIdx = view.compareIds.indexOf(p.id);
              const isSel = selIdx >= 0;
              return html`<div data-key="${p.id}" class="photo-card has-cover ${isSel ? 'selected' : ''}">
                ${
                  view.compareMode
                    ? html`<button
                        type="button"
                        class="cover-btn"
                        data-action="select-compare-photo"
                        data-id="${p.id}"
                        aria-label="${'Compare: ' + (p.caption || 'untitled photo')}"
                        aria-pressed="${isSel ? 'true' : 'false'}"
                      ></button>`
                    : html`<button
                        type="button"
                        class="cover-btn"
                        data-action="open-lightbox"
                        data-id="${p.id}"
                        aria-label="${photoLabel(p)}"
                      ></button>`
                }
                <div class="photo-thumb-wrap">
                  <img loading="lazy" decoding="async" src="${p.thumbnail_url || p.data_url}" alt="" />
                  <div class="photo-cat-badge">${catPill(p.category || 'lab')}</div>
                  ${view.compareMode && isSel && html`<div class="photo-sel-badge">${selIdx + 1}</div>`}
                </div>
                <div class="photo-body">
                  <div class="photo-caption">${p.caption || 'Untitled photo'}</div>
                  <div class="row">${linkPills(p)}</div>
                  <div class="photo-card-foot">${formatDate(p.taken_at || p.created_at)}</div>
                </div>
              </div>`;
            })}
          </div>
          ${moreButton('gallery', filtered.length, 40)}`;

  drawScreen(
    el,
    html`<div class="stack">
      <div class="page-head">
        <div>
          <h2 class="page-title">Photo gallery</h2>
          <p class="page-sub">Compressed lab photos linked to strains, batches, harvests, and notes.</p>
        </div>
        <div class="row">
          ${view.compareMode && view.compareIds.length === 2 && html`<button class="btn btn-emerald-soft btn-sm" data-action="open-compare-modal">${svg('columns', 'sm')} Fullscreen compare</button>`}<button
            class="btn btn-sm ${view.compareMode ? 'btn-emerald-soft' : 'btn-secondary'}"
            data-action="toggle-compare-mode"
            aria-pressed="${view.compareMode ? 'true' : 'false'}"
          >
            ${svg('columns', 'sm')}${view.compareMode ? ' Compare mode (' + view.compareIds.length + '/2)' : ' Compare mode'}</button
          ><button class="btn btn-primary btn-sm" data-action="open-photo-upload">
            ${svg('upload', 'sm')} Upload photos
          </button>
        </div>
      </div>
      <div class="row-between">
        <div class="row">
          <select class="select select-sm u-w-auto" data-action="filter-gal-strain" aria-label="Strain">
            <option value="all">All strains</option>
            ${state.strains.map((s) => option(s.id, s.strain_code, gf.strainId === s.id))}</select
          ><select class="select select-sm u-w-auto" data-action="filter-gal-stage" aria-label="Batch stage">
            <option value="all">All batch stages</option>
            ${shownStageKeys().map((st) => option(st, stageLabel(st), gf.stage === st))}</select
          ><select class="select select-sm u-w-auto" data-action="filter-gal-cat" aria-label="Category">
            <option value="all">All categories</option>
            ${listOptionsHtml('photo_categories', gf.category === 'all' ? '' : gf.category)}
          </select>
        </div>
        <span class="u-label u-muted">${filtered.length} photo${filtered.length === 1 ? '' : 's'}</span>
      </div>
      ${
        view.compareMode
          ? html`<div class="gallery-compare-grid">
              <div class="u-min-0">${gridHtml}</div>
              ${buildDockedCompareHtml()}
            </div>`
          : gridHtml
      }
    </div>`,
  );
}
export function openPhotoUploadModal(defaults?: { batch_id?: string; strain_id?: string }) {
  const d: { batch_id?: string; strain_id?: string } = Object.assign({}, defaults || {});
  if (!d.batch_id) d.batch_id = lastBatchId() || '';
  view.pendingUploadFiles = [];
  openModal(
    html`${modalHead('Upload lab photos')}
      <form class="modal-body" data-form="photo-upload">
        <label class="btn btn-primary photo-camera-btn" for="photo-camera-input"
          >${svg('images', 'sm')} Take photo</label
        ><input id="photo-camera-input" type="file" accept="image/*" capture="environment" class="file-pick" />
        <label class="dropzone" id="photo-dropzone"
          ><input id="photo-file-input" type="file" accept="image/*" multiple class="file-pick" />
          <div class="u-cyan u-mb-6">${svg('upload', 'lg')}</div>
          <div class="u-semibold u-strong">Drop images here or click to browse</div>
          <div class="u-label u-muted u-mt-3">Automatically compressed client-side (1400px + 360px thumb)</div>
          <div id="photo-file-count" class="field-hint u-cyan u-semibold"></div
        ></label>
        <div class="grid-2">
          <div>
            <label class="field-label" for="pu-caption">Caption (optional)</label
            ><input id="pu-caption" class="input" placeholder="Defaults to filename" />
          </div>
          <div>
            <label class="field-label" for="pu-cat">Category</label
            ><select id="pu-cat" class="select">
              ${listOptionsHtml('photo_categories', 'lab')}
            </select>
          </div>
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="pu-batch">Link batch (auto-links strain)</label
            ><select id="pu-batch" class="select select-sm">
              <option value="">— None —</option>
              ${state.batches.map((b) => option(b.id, b.batch_code, b.id === d.batch_id))}
            </select>
          </div>
          <div>
            <label class="field-label" for="pu-strain">Link strain</label
            ><select id="pu-strain" class="select select-sm">
              <option value="">— Auto / none —</option>
              ${state.strains.map((s) => option(s.id, s.strain_code, s.id === d.strain_id))}
            </select>
          </div>
          <div>
            <label class="field-label" for="pu-note">Link note</label
            ><select id="pu-note" class="select select-sm">
              <option value="">— None —</option>
              ${state.notes.map((n) => html`<option value="${n.id}">${n.title}</option>`)}
            </select>
          </div>
          <div>
            <label class="field-label" for="pu-date">Date taken</label
            ><input id="pu-date" type="date" class="input input-sm" value="${todayISO()}" />
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button type="submit" id="pu-submit" class="btn btn-primary btn-sm" disabled>Upload photos</button>
        </div>
      </form>`,
    'lg',
  );

  const dz = byId('photo-dropzone');
  const input = byId('photo-file-input');
  const countEl = byId('photo-file-count');
  const submitBtn = byId('pu-submit');

  const setFiles = (fileList: FileList | null) => {
    view.pendingUploadFiles = Array.from<File>(fileList || []).filter((f) => f.type && f.type.indexOf('image/') === 0);
    countEl.textContent = view.pendingUploadFiles.length
      ? view.pendingUploadFiles.length + ' image(s) ready to upload'
      : '';
    submitBtn.disabled = view.pendingUploadFiles.length === 0;
  };

  input.addEventListener('change', (ev) => setFiles((ev.target as HTMLInputElement).files));
  byId('photo-camera-input').addEventListener('change', (ev) => setFiles((ev.target as HTMLInputElement).files));
  dz.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    dz.classList.add('dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (ev) => {
    ev.preventDefault();
    dz.classList.remove('dragover');
    if (ev.dataTransfer) setFiles(ev.dataTransfer.files);
  });
}
export function openLightboxModal(photoId: string | null | undefined) {
  const p = getPhoto(photoId);
  if (!p) return;
  openModal(
    html`${modalTop(
        html`<div class="row">
          ${catPill(p.category || 'lab')}
          <h3 class="modal-title">${p.caption || 'Photo details'}</h3>
        </div>`,
      )}
      <form class="modal-body" data-form="photo-edit" data-id="${p.id}">
        <div class="lightbox-frame">
          <img class="lightbox-photo" loading="lazy" decoding="async" src="${p.data_url}" alt="${p.caption}" />
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="pe-caption">Caption</label
            ><input id="pe-caption" class="input input-sm" value="${p.caption || ''}" />
          </div>
          <div>
            <label class="field-label" for="pe-cat">Category</label
            ><select id="pe-cat" class="select select-sm">
              ${listOptionsHtml('photo_categories', p.category || 'lab')}
            </select>
          </div>
          <div>
            <label class="field-label" for="pe-batch">Linked batch</label
            ><select id="pe-batch" class="select select-sm">
              <option value="">— None —</option>
              ${state.batches.map((b) => option(b.id, b.batch_code, p.batch_id === b.id))}
            </select>
          </div>
          <div>
            <label class="field-label" for="pe-strain">Linked strain</label
            ><select id="pe-strain" class="select select-sm">
              <option value="">— None —</option>
              ${state.strains.map((s) => option(s.id, s.strain_code, p.strain_id === s.id))}
            </select>
          </div>
        </div>
        <div class="row-between u-pt-6">
          <button type="button" class="btn btn-rose-soft btn-sm" data-action="delete-photo" data-id="${p.id}">
            ${svg('trash', 'sm')} Delete photo
          </button>
          <div class="row">
            <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Close</button
            ><button type="submit" class="btn btn-primary btn-sm">Save metadata</button>
          </div>
        </div>
      </form>`,
    'lg',
  );
}
export function openCompareModal() {
  if (view.compareIds.length !== 2) return;
  const p1 = getPhoto(view.compareIds[0]);
  const p2 = getPhoto(view.compareIds[1]);
  if (!p1 || !p2) return;
  const d1 = new Date((p1.taken_at || p1.created_at || todayISO()).slice(0, 10) + 'T12:00:00');
  const d2 = new Date((p2.taken_at || p2.created_at || todayISO()).slice(0, 10) + 'T12:00:00');
  const diffDays =
    isNaN(d1.getTime()) || isNaN(d2.getTime()) ? null : Math.round(Math.abs(d2.getTime() - d1.getTime()) / 86400000);

  const renderSlot = (p: Photo, label: string) =>
    html`<div class="card">
      <div class="u-photo-back u-center">
        <img class="upload-preview" loading="lazy" decoding="async" src="${p.data_url}" alt="${p.caption}" />
      </div>
      <div class="card-pad">
        <div class="row-between u-mb-6">
          <span class="pill pill-emerald">${label}</span
          ><span class="u-label u-muted">${formatDate(p.taken_at || p.created_at)}</span>
        </div>
        <div class="u-semibold u-body u-strong">${p.caption || 'Untitled'}</div>
        <div class="row u-mt-6">${catPill(p.category || 'lab')}${linkPills(p, 'pill-slate')}</div>
      </div>
    </div>`;

  openModal(
    html`${modalTop(
        html`<div class="row">
          <h3 class="modal-title">Side-by-side comparison</h3>
          ${diffDays !== null && daysApart(diffDays)}
        </div>`,
      )}
      <div class="modal-body">
        <div class="grid-2 swipe-pair">${renderSlot(p1, 'Photo 1')}${renderSlot(p2, 'Photo 2')}</div>
      </div>`,
    'xl',
  );
}

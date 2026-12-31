// Analytics: the newest photos, as a large card on phones and a rail on computers.
import { formatDate } from '../../core/format';
import { type Photo } from '../../core/types';
import { getBatch, getBatchHarvests } from '../../data/lookups';
import { state } from '../../data/state';
import { stageLabel } from '../../lab/stages';
import { amountText } from '../../lab/units';
import { catPill } from '../components/badges';
import { photoLabel } from '../components/photo-label';
import { html, type SafeHtml } from '../html';
import { svg } from '../icons';

/** The four newest photos. */
export function recentPhotos(): Photo[] {
  return state.photos
    .slice()
    .sort((a, b) => (b.taken_at || b.created_at || '').localeCompare(a.taken_at || a.created_at || ''))
    .slice(0, 4);
}

export function photoHeroHtml(photos: Photo[]): SafeHtml | null {
  const heroPhoto = photos[0] || null;
  const heroBatch = heroPhoto && heroPhoto.batch_id ? getBatch(heroPhoto.batch_id) : null;
  const heroFlushes = heroBatch ? getBatchHarvests(heroBatch.id).length : 0;

  return (
    heroPhoto &&
    html`<div class="card mobile-capture-hero">
      <div class="has-cover hero-photo">
        <button
          type="button"
          class="cover-btn"
          data-action="open-lightbox"
          data-id="${heroPhoto.id}"
          aria-label="${photoLabel(heroPhoto)}"
        ></button>
        <img class="fill-cover" loading="lazy" decoding="async" src="${heroPhoto.data_url}" alt="" />
        <div class="corner-left">${catPill(heroPhoto.category || 'lab')}</div>
        ${heroBatch && html`<div class="corner-right"><span class="pill pill-emerald mono">${heroBatch.batch_code}</span></div>`}
      </div>
      <div class="card-pad hero-text">
        <div class="row-between">
          <div class="mono u-label u-muted">
            ${
              heroBatch
                ? 'G' +
                  heroBatch.generation +
                  ' · ' +
                  stageLabel(heroBatch.stage) +
                  (heroFlushes ? ' · ' + heroFlushes + ' Flush' + (heroFlushes === 1 ? '' : 'es') : '') +
                  (heroBatch.dry_weight_g
                    ? ' · ' +
                      amountText(heroBatch.dry_weight_g, 'weight', heroBatch.typed?.dry_weight_g, { preferLb: true }) +
                      ' dry'
                    : '')
                : heroPhoto.caption || 'Latest specimen'
            }
          </div>
          <button class="btn btn-emerald-soft btn-xs" data-action="open-photo-upload">
            ${svg('upload', 'sm')} Photo
          </button>
        </div>
        ${photos.length > 1 && html`<div class="row u-mt-10 u-gap-8">${photos.slice(0, 4).map((p) => html`<button type="button" class="thumb-btn round" data-action="open-lightbox" data-id="${p.id}" aria-label="${photoLabel(p)}"><img class="rail-thumb" loading="lazy" decoding="async" src="${p.thumbnail_url || p.data_url}" alt="" /></button>`)}</div>`}
      </div>
    </div>`
  );
}

export function photoRailHtml(photos: Photo[]): SafeHtml {
  return html`<aside class="specimen-rail desktop-only-rail">
    <div class="card card-pad">
      <div class="row-between u-mb-12">
        <h3 class="card-title">Specimen photo rail</h3>
        <button class="btn btn-ghost btn-xs" data-action="nav" data-view="gallery">All →</button>
      </div>
      ${
        photos.length
          ? html`<div class="stack u-gap-10">
              ${photos.map((p) => {
                const b = p.batch_id ? getBatch(p.batch_id) : null;
                return html`<div class="specimen-rail-item has-cover" data-key="${p.id}">
                  <button
                    type="button"
                    class="cover-btn"
                    data-action="open-lightbox"
                    data-id="${p.id}"
                    aria-label="${photoLabel(p)}"
                  ></button>
                  <img loading="lazy" decoding="async" src="${p.thumbnail_url || p.data_url}" alt="" />
                  <div class="specimen-rail-meta">
                    <div class="row-between u-mb-4">
                      <strong class="mono u-label u-strong">${b ? b.batch_code : 'Specimen'}</strong
                      >${catPill(p.category || 'lab')}
                    </div>
                    <div class="u-label u-muted">${p.caption || 'Untitled'}</div>
                    <div class="u-label u-dim u-mt-4">${formatDate(p.taken_at || p.created_at)}</div>
                  </div>
                </div>`;
              })}
            </div>`
          : html`<div class="empty-state u-pad-18">No specimen photos yet.</div>`
      }
      <button class="btn btn-secondary btn-sm u-w-full u-mt-12" data-action="open-photo-upload">
        ${svg('upload', 'sm')} Upload specimen photo
      </button>
    </div>
  </aside>`;
}

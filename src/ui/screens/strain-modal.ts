import { modalHead } from '../components/form-parts';
import { getStrain } from '../../data/lookups';
import { openModal } from '../feedback';
import { html } from '../html';

export function openStrainModal(strainId?: string | null | undefined) {
  const ex = strainId ? getStrain(strainId) : null;
  openModal(
    html`${modalHead(ex ? 'Edit strain' : 'Add strain')}
      <form class="modal-body" data-form="strain" data-id="${ex ? ex.id : ''}">
        <div class="grid-2">
          <div>
            <label class="field-label" for="str-species">Species name</label
            ><input
              id="str-species"
              class="input"
              required
              value="${ex ? ex.species : ''}"
              placeholder="e.g. Pleurotus ostreatus"
            />
          </div>
          <div>
            <label class="field-label" for="str-code">Strain code</label
            ><input
              id="str-code"
              class="input"
              required
              value="${ex ? ex.strain_code : ''}"
              placeholder="e.g. PO-BLU"
            />
          </div>
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="str-source">Source / origin</label
            ><input id="str-source" class="input" value="${ex ? ex.source : ''}" placeholder="Master slant or vendor" />
          </div>
          <div>
            <label class="field-label" for="str-days">Est. colonization days</label
            ><input
              id="str-days"
              type="number"
              inputmode="decimal"
              min="1"
              class="input"
              value="${ex ? ex.colonization_days_est : 14}"
            />
          </div>
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="str-fruit-days">Est. days to first harvest (fruiting)</label
            ><input
              id="str-fruit-days"
              type="number"
              inputmode="decimal"
              min="1"
              class="input"
              value="${ex && ex.fruiting_days_est ? ex.fruiting_days_est : 10}"
            />
            <div class="field-hint">From the start of fruiting conditions. Used for reminders and timelines.</div>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save strain</button>
        </div>
      </form>`,
  );
}

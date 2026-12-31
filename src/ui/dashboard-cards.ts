import { html, type SafeHtml } from './html';
// Analytics cards in the order this device chose, without the hidden ones.
import { prefs, type CardId } from '../data/prefs';

export const CARD_LABELS: Record<CardId, string> = {
  photos: 'Latest photos',
  tasks: 'Tasks due',
  totals: 'Harvest and contamination totals',
  contamination: 'Contamination by stage',
  strains: 'Strain performance',
  fields: 'Results by your fields',
  harvests: 'Harvest ledger',
};

export function showCard(id: CardId): boolean {
  return !prefs().cards.some((c) => c.id === id && c.hidden);
}

/** The cards in the main column, ordered; 'photos' is placed by the screen itself. */
export function dashboardCardsHtml(cards: Record<Exclude<CardId, 'photos'>, SafeHtml>): SafeHtml {
  return html`${prefs()
    .cards.filter((c) => !c.hidden && c.id !== 'photos')
    .map((c) => cards[c.id as Exclude<CardId, 'photos'>])}`;
}

import type { Photo } from '../../core/types';

/** What a button that opens a photo says to a screen reader. */
export const photoLabel = (p: Photo): string => 'Open photo: ' + (p.caption || 'untitled');

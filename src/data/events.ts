// How the data layer tells the screens that something happened. The screens
// fill these in at start-up (ui/wire-data-events.ts); until then they do nothing.
export const dataEvents = {
  /** Records were (re)loaded into memory. */
  loaded(): void {},
  /** What Undo would undo has changed. */
  undoChanged(): void {},
  /** An undo finished; null when there was nothing to undo. */
  undone(_label: string | null): void {},
  /** A change was refused because this lab is view-only. */
  writeRefused(): void {},
};

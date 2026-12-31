// Connects the data layer's notices to the screens.
import { dataEvents } from '../data/events';
import { updateChrome, updateUndoButton } from './chrome';
import { closeConfirm, closeModal, showToast } from './feedback';
import { clearMessages } from './messages';
import { renderView } from './render';

export function wireDataEvents(): void {
  dataEvents.loaded = updateChrome;
  dataEvents.undoChanged = updateUndoButton;
  dataEvents.undone = (label) => {
    clearMessages();
    if (label === null) {
      showToast('Nothing to undo.', 'info');
      return;
    }
    closeConfirm();
    closeModal();
    renderView();
    showToast('Undone: ' + label + '.', 'info');
  };
  dataEvents.writeRefused = () =>
    showToast('You can view this shared lab but not change it. That was not saved.', 'error');
}

// Checking for new versions: the question, the setting, and "Check now".
import { errorText } from '../../core/format';
import { setPrefs } from '../../data/prefs';
import { onActions } from '../actions';
import { closeModal, showToast } from '../feedback';
import { renderView } from '../render';
import { checkForUpdate } from '../updates';

async function checkNow(): Promise<void> {
  try {
    const newer = await checkForUpdate();
    showToast(newer ? 'WunderLab ' + newer + ' is out.' : 'You have the newest version.', 'info');
  } catch (err) {
    showToast('Could not ask GitHub: ' + errorText(err) + '.', 'error');
  }
  renderView();
}

const allow = (yes: boolean) =>
  setPrefs((p) => {
    p.updates = yes ? 'on' : 'off';
  });

onActions('click', {
  'updates-allow': async () => {
    allow(true);
    closeModal();
    await checkNow();
  },
  'updates-set': async (el) => {
    allow(el.getAttribute('data-val') === 'on');
    renderView();
  },
  'updates-check': checkNow,
});

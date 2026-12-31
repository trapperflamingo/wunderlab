// The phone's two sheets: Quick capture (the + button) and More.
import { modalHead } from '../components/form-parts';
import { unsavedSettingTitles } from '../../lab/setting-drafts';
import { openModal } from '../feedback';
import { html, type SafeHtml } from '../html';
import { svg } from '../icons';
import { view } from '../view';

export function openQuickCaptureSheet(): void {
  const item = (cls: string, action: string, icon: string, label: string) =>
    html`<button class="btn ${cls} sheet-btn" data-action="${action}">${svg(icon)} ${label}</button>`;
  openModal(
    html`${modalHead('Quick capture & log')}
      <div class="modal-body">
        ${item('btn-primary', 'log-open', 'check', 'Log a batch')}
        ${item('btn-secondary', 'open-harvest-modal', 'scale', 'Log harvest flush')}
        ${item('btn-secondary', 'open-photo-upload', 'images', 'Upload specimen photo')}
        ${item('btn-secondary', 'open-batch-create', 'git-branch', 'New root batch')}
        ${item('btn-secondary', 'open-task-modal', 'bell', 'Add lab reminder')}
      </div>`,
  );
}

export function openMoreSheet(): void {
  const row = (attrs: SafeHtml, icon: string, label: string, cls = '') =>
    html`<button type="button" class="menu-row${cls}" ${attrs}>${svg(icon)}<span>${label}</span></button>`;
  const go = (to: string, icon: string, label: string, cls = '', action = 'nav-close') => {
    const here = view.currentView === to;
    return row(
      html`data-action="${action}" data-view="${to}" ${here && html`aria-current="page"`}`,
      icon,
      label,
      (here ? ' here' : '') + cls,
    );
  };
  const act = (action: string, icon: string, label: string, cls = '') =>
    row(html`data-action="${action}"`, icon, label, cls);
  const group = (id: string, title: string, rows: SafeHtml[]) =>
    html`<div class="menu-group" role="group" aria-labelledby="${'more-' + id}">
      <h4 class="menu-title" id="${'more-' + id}">${title}</h4>
      ${rows}
    </div>`;
  openModal(
    html`${modalHead('More')}
      <div class="modal-body menu-body">
        ${group('lab', 'Lab', [
          go('tasks', 'bell', 'Tasks'),
          go('log', 'check', 'Batch log', '', 'log-open'),
          go('cultures', 'flask', 'Cultures'),
          go('recipes', 'clipboard', 'Recipes'),
          go('inventory', 'package', 'Inventory'),
          go('gallery', 'images', 'Photo gallery'),
          go('notes', 'book', 'Lab notebook'),
        ])}
        ${group('data', 'Data', [
          act('undo', 'undo', 'Undo last change'),
          act('open-trash', 'clock', 'Recently deleted'),
          act('open-import', 'upload', 'Import a spreadsheet'),
          act('open-export', 'columns', 'Export to a spreadsheet'),
          act('open-backups', 'shield', 'Backups'),
          act('export-backup', 'download', 'Export a backup file'),
          act('open-restore', 'upload', 'Restore a backup'),
          act('open-phone-sync', 'repeat', 'Phone sync', ' sync-only'),
        ])}
        ${group('app', 'App', [
          go('settings', 'sliders', 'Settings', unsavedSettingTitles().length ? ' has-unsaved' : ''),
          act('open-labs', 'git-branch', 'Labs & sharing', ' shared-only'),
          act('open-privacy', 'shield', 'About your data'),
          act('report-problem', 'alert', 'Report a problem'),
          act('open-about', 'sprout', 'About WunderLab'),
        ])}
        <div class="menu-group">${act('clear-all', 'trash', 'Delete lab data', ' danger')}</div>
      </div>`,
  );
}

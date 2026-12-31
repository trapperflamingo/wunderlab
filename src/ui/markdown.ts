import { raw, type SafeHtml } from './html';
import { esc } from '../core/format';

/* Safe Markdown Renderer */
/** A note as markup. Everything is escaped first; only the few marks below become tags. */
export function renderMarkdown(text: unknown, noteId: string): SafeHtml {
  if (!text) return raw('<p class="u-dim u-italic">No content.</p>');
  const lines = esc(text).split('\n');
  let html = '';
  let inList = false;
  let cbIdx = 0;

  const inline = (s: string) =>
    s
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '');
    const taskM = line.match(/^\s*-\s+\[([ xX])\]\s+(.*)$/);
    const bulletM = line.match(/^\s*[-*]\s+(.*)$/);

    if (taskM) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      const checked = taskM[1].toLowerCase() === 'x';
      const idx = cbIdx++;
      html +=
        '<li class="task"><label class="tick-area"><input type="checkbox" data-action="toggle-note-cb" data-id="' +
        esc(noteId || '') +
        '" data-idx="' +
        idx +
        '"' +
        (checked ? ' checked' : '') +
        ' /></label><span class="' +
        (checked ? 'done' : '') +
        '">' +
        inline(taskM[2]) +
        '</span></li>';
    } else if (bulletM) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += '<li>' + inline(bulletM[1]) + '</li>';
    } else {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      if (line.indexOf('### ') === 0) html += '<h3>' + inline(line.slice(4)) + '</h3>';
      else if (line.indexOf('## ') === 0) html += '<h2>' + inline(line.slice(3)) + '</h2>';
      else if (line.indexOf('# ') === 0) html += '<h1>' + inline(line.slice(2)) + '</h1>';
      else if (line.trim() !== '') html += '<p>' + inline(line) + '</p>';
    }
  }
  if (inList) html += '</ul>';
  return raw(html);
}

import { describe, expect, it } from 'vitest';
import { html, raw } from '../../src/ui/html';

describe('html template', () => {
  it('escapes values', () => {
    expect(html`<b title="${'"x"'}">${'<img onerror=1>'}</b>`.value).toBe(
      '<b title="&quot;x&quot;">&lt;img onerror=1&gt;</b>',
    );
  });
  it('keeps nested templates and raw markup', () => {
    const inner = html`<i>${'a&b'}</i>`;
    expect(html`<p>${inner}${raw('<svg></svg>')}</p>`.value).toBe('<p><i>a&amp;b</i><svg></svg></p>');
  });
  it('joins arrays and prints nothing for null, undefined and false', () => {
    expect(html`${[html`<i>1</i>`, '<2>']}${null}${undefined}${false}`.value).toBe('<i>1</i>&lt;2&gt;');
  });
  it('prints numbers, including 0', () => {
    expect(html`${0} ${12}`.value).toBe('0 12');
  });
});

// Labels each cell of a 'stack' table with its column name, so on phones the
// table can be shown as cards (see styles/phone-tables.css).
export const headings = (table: Element): string[] =>
  Array.from(table.querySelectorAll('thead th')).map((th) => (th.textContent || '').trim());

export function labelRow(row: Element, heads: readonly string[]): void {
  Array.from(row.children).forEach((td, i) => {
    if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i] ?? '');
  });
}

export function labelTables(root: ParentNode): void {
  root.querySelectorAll('table.stack').forEach((table) => {
    const heads = headings(table);
    table.querySelectorAll('tbody tr').forEach((tr) => labelRow(tr, heads));
  });
}

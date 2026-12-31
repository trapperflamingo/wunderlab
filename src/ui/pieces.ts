// Lets a redraw skip what hasn't changed. A piece is a row or card: a template
// that is one element with a data-key. The page remembers the markup each piece
// was drawn from; when the new markup is the same, the piece is left alone
// without being read in or compared, and when it differs only that piece is.
//
// Pieces nest: a changed card is opened, and the unchanged rows in it are still
// skipped. Until then a piece is an empty stand-in, <tr data-key="…" data-piece="3">.
import { fragment, type SafeHtml } from './html';
import { type Pieces, resetFields } from './morph';
import { headings, labelRow, labelTables } from './tables';

const MARK = 'data-piece';

interface Drawn {
  markup: string;
  /** Column names a table row is labelled with on phones. */
  heads: string;
}

/** The column names of the phone table a row is in, if it is in one. */
function headsOf(row: Element): string[] | null {
  const table = row.nodeName === 'TR' ? row.closest('table.stack') : null;
  return table && row.parentElement?.nodeName === 'TBODY' ? headings(table) : null;
}

/** What each piece on one page was drawn from. */
export class PageMemory implements Pieces {
  private readonly drawnFrom = new WeakMap<Element, Drawn>();
  /** The pieces of the redraw at hand; a stand-in's mark is its place here. */
  private met: SafeHtml[] = [];
  /** Column names for the rows still to be read in. */
  private readonly rowHeads = new WeakMap<Element, string[]>();
  private readonly watch: MutationObserver;

  constructor(private readonly root: Element) {
    this.watch = new MutationObserver((changes) => this.forget(changes));
    this.watch.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  }

  /** Draws from nothing, noting what each piece was drawn from. */
  fresh(content: SafeHtml): DocumentFragment {
    this.met = [];
    const all = fragment(this.write(content, true));
    labelTables(all);
    this.noteAll(all);
    return all;
  }

  /** The new markup with a stand-in for each piece. */
  redraw(content: SafeHtml): DocumentFragment {
    this.forget(this.watch.takeRecords());
    this.met = [];
    const next = fragment(this.write(content, false));
    this.prepare(next);
    return next;
  }

  /** Call when the page is done: from here on, any change made to it is noticed. */
  done(): void {
    this.watch.takeRecords();
  }

  // What ui/morph.ts asks while it compares.

  is(el: Element): boolean {
    return el.hasAttribute(MARK);
  }
  same(old: Element, standIn: Element): boolean {
    const was = this.drawnFrom.get(old);
    const now = this.source(standIn);
    if (!was || was.markup !== now.markup || was.heads !== now.heads) return false;
    resetFields(old);
    return true;
  }
  open(standIn: Element): Element {
    return this.read(standIn, false);
  }
  drawn(old: Element, standIn: Element): void {
    this.drawnFrom.set(old, this.source(standIn));
  }
  fill(el: Element): Element {
    if (this.is(el)) return this.whole(el);
    el.querySelectorAll(`[${MARK}]`).forEach((s) => s.replaceWith(this.whole(s)));
    return el;
  }

  /** Something else changed the page: what is there no longer matches the markup. */
  private forget(changes: MutationRecord[]): void {
    for (const c of changes)
      for (let n: Node | null = c.target; n && n !== this.root; n = n.parentNode) this.drawnFrom.delete(n as Element);
  }

  private piece(el: Element): SafeHtml {
    return this.met[Number(el.getAttribute(MARK))];
  }
  private source(standIn: Element): Drawn {
    return { markup: this.piece(standIn).value, heads: (this.rowHeads.get(standIn) || []).join('|') };
  }

  /** Markup with every piece inside as a stand-in, or in full but marked. */
  private write(content: SafeHtml, full: boolean): string {
    return content.parts
      .map((p) => {
        if (typeof p === 'string') return p;
        if (!p.keyed) return this.write(p, full);
        const mark = ` ${MARK}="${this.met.push(p) - 1}"`;
        const { tag, key } = p.keyed;
        if (full) return '<' + tag + mark + this.write(p, true).slice(tag.length + 1);
        return `<${tag} data-key="${key}"${mark}></${tag}>`;
      })
      .join('');
  }

  /** Labels the tables, and keeps the column names for the rows still to be read in. */
  private prepare(all: DocumentFragment): void {
    labelTables(all);
    all.querySelectorAll(`tr[${MARK}]`).forEach((row) => {
      const heads = headsOf(row);
      if (heads) this.rowHeads.set(row, heads);
    });
  }

  /** One piece read in; `full` when it is new to the page, otherwise its own pieces stay stand-ins. */
  private read(standIn: Element, full: boolean): Element {
    const all = fragment(this.write(this.piece(standIn), full));
    const el = all.firstElementChild!;
    const heads = this.rowHeads.get(standIn);
    if (heads) labelRow(el, heads);
    this.prepare(all);
    if (full) this.noteAll(all);
    return el;
  }
  private whole(standIn: Element): Element {
    const el = this.read(standIn, true);
    this.drawn(el, standIn);
    return el;
  }

  /** Notes what the marked pieces were drawn from, and takes the marks off. */
  private noteAll(all: ParentNode): void {
    all.querySelectorAll(`[${MARK}]`).forEach((el) => {
      this.drawnFrom.set(el, { markup: this.piece(el).value, heads: (headsOf(el) || []).join('|') });
      el.removeAttribute(MARK);
    });
  }
}

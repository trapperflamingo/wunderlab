// A stand-in for Claude's hosted-page features (database, file storage,
// signed-in user), so the prototype can be tested with several simulated
// people and devices. All data lives in this Node process.
import type { Browser, Page } from '@playwright/test';

const IN_PAGE = `(() => {
  const subs = [];
  const emit = async (s) => {
    const all = await window.__read(s.path);
    if (s.doc) s.next({ exists: !!all[s.path], data: () => all[s.path], metadata: { fromCache: false } });
    else s.next({ docs: Object.keys(all).sort().map((k) => ({ id: k.split('/').pop(), data: () => all[k] })), metadata: { fromCache: false } });
  };
  window.__notify = (p) => subs.forEach((s) => { if (s.path === p || (!s.doc && s.path === p.slice(0, p.lastIndexOf('/')))) emit(s); });
  const sub = (path, doc) => (next) => {
    const s = { path, doc, next };
    subs.push(s);
    emit(s);
    return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); };
  };
  const call = async (kind, path, body) => {
    const r = await window.__op(kind, path, body);
    if (r.err) { const e = new Error(r.err); e.code = r.err; throw e; }
  };
  const db = {
    collection: (p) => ({ onSnapshot: sub(p, false) }),
    doc: (p) => ({ onSnapshot: sub(p, true), set: (b) => call('set', p, b), delete: () => call('del', p) }),
  };
  const assets = { upload: async (blob) => {
    const data = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
    return { id: await window.__upload(data) };
  } };
  const user = {
    id: async () => (await window.__who()).id,
    isOwner: async () => (await window.__who()).owner,
    can: async () => (await window.__who()).write,
    profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: 'Person ' + i }])),
  };
  const downloads = { save: async (o) => { window.__saved = o.data; } };
  window.claude = { use: async (n) => ({ db, assets, user, downloads })[n] || null };
})();`;

export interface Person {
  id: string;
  owner?: boolean;
  write?: boolean;
}

export class FakeHost {
  docs = new Map<string, any>();
  blobs = new Map<string, string>();
  /** Reads or writes that tried to reach someone else's private data. */
  leaks: string[] = [];
  failWrites = false;
  private pages: Page[] = [];

  load(fixture: { docs: Record<string, any>; blobs: Record<string, string> }) {
    Object.entries(fixture.docs).forEach(([k, v]) => this.docs.set(k, v));
    Object.entries(fixture.blobs).forEach(([k, v]) => this.blobs.set(k, v));
  }

  under(prefix: string) {
    return [...this.docs.keys()].filter((k) => k.startsWith(prefix));
  }

  async open(
    browser: Browser,
    baseURL: string,
    person: Person,
    opts: { mobile?: boolean; touch?: boolean; locale?: string } = {},
  ) {
    const who = { id: person.id, owner: person.owner ?? person.id === 'u_owner', write: person.write ?? true };
    const ctx = await browser.newContext({
      viewport: opts.mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      // touch: a real phone's touch screen (pointer: coarse), not just its width
      ...(opts.touch ? { hasTouch: true, isMobile: true } : {}),
      ...(opts.locale ? { locale: opts.locale } : {}),
    });
    const allowed = (path: string) => {
      if (path.startsWith('data/users/') && path.split('/')[2] !== who.id) {
        this.leaks.push(who.id + ' -> ' + path);
        return false;
      }
      return true;
    };
    await ctx.exposeFunction('__who', () => who);
    await ctx.exposeFunction('__read', (path: string) => {
      if (!allowed(path)) return {};
      const out: Record<string, any> = {};
      for (const [k, v] of this.docs) if (k === path || k.slice(0, k.lastIndexOf('/')) === path) out[k] = v;
      return out;
    });
    await ctx.exposeFunction('__op', async (kind: string, path: string, body: any) => {
      if (!allowed(path) || (!path.startsWith('data/users/') && !who.write)) return { err: 'invalid_argument' };
      if (this.failWrites) return { err: 'unavailable' };
      if (kind === 'set') {
        if (JSON.stringify(body).length > 256 * 1024) return { err: 'invalid_argument' };
        this.docs.set(path, body);
      } else this.docs.delete(path);
      for (const p of this.pages)
        if (!p.isClosed()) await p.evaluate((x) => (window as any).__notify?.(x), path).catch(() => {});
      return {};
    });
    await ctx.exposeFunction('__upload', (data: string) => {
      const id = 'a' + String(this.blobs.size).padStart(31, '0');
      this.blobs.set(id, data);
      return id;
    });
    await ctx.route('**/_blob/*', (route) => {
      const data = this.blobs.get(route.request().url().split('/_blob/')[1]);
      if (!data) return route.fulfill({ status: 404 });
      const [head, b64] = data.split(',');
      return route.fulfill({ body: Buffer.from(b64, 'base64'), contentType: head.slice(5).split(';')[0] });
    });
    await ctx.addInitScript(IN_PAGE);
    const page = await ctx.newPage();
    this.pages.push(page);
    await page.goto(baseURL);
    await page.locator('#load-veil').waitFor({ state: 'detached' });
    return page;
  }
}

/** Click through the app's own handlers, even when an element is off-screen. */
export async function tap(page: Page, selector: string) {
  await page
    .locator(selector)
    .first()
    .evaluate((e: HTMLElement) => e.click());
  await page.waitForTimeout(400);
}

# Times screen redraws on a large made-up lab (2,000 batches, 1,500 harvests, 500 photos)
# on a phone-sized page with the processor slowed 4x, and counts what each redraw
# throws away. Compare two builds:
#   python3 tools/measure-redraws.py <dist folder>
# Needs Python Playwright; set CHROMIUM_PATH to a Chromium binary.
import asyncio, os, pathlib, sys
from playwright.async_api import async_playwright
DIST = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'dist').resolve()
async def route(r):
    f = DIST / (r.request.url.split('http://app.test/')[1].split('?')[0] or 'index.html')
    if not f.exists(): return await r.fulfill(status=404, body='')
    await r.fulfill(body=f.read_bytes(), content_type={'.html':'text/html','.css':'text/css'}.get(f.suffix,'text/javascript'))
SEED = """() => {
  const s = WunderLabDebug.state, day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const many = (list, n, change) => Array.from({ length: n }, (_, i) => ({ ...list[i % list.length], id: 'x' + i, ...change(i) }));
  const c = document.createElement('canvas'); c.width = 360; c.height = 270; const g = c.getContext('2d');
  const pics = Array.from({ length: 20 }, (_, i) => { for (let k = 0; k < 300; k++) { g.fillStyle = `hsl(${(k * 37 + i * 18) % 360} 60% 50%)`; g.fillRect((k * 53) % 360, (k * 91) % 270, 30, 30); } return c.toDataURL('image/jpeg'); });
  s.batches = many(s.batches, 2000, (i) => ({ batch_code: 'BIG-' + i, created_at: day(i % 60), parent_batch_id: i % 4 ? 'x' + (i - (i % 4)) : null }));
  s.harvests = many(s.harvests, 1500, (i) => ({ batch_id: 'x' + i, harvested_at: day(i % 90) }));
  s.photos = many(s.photos, 500, (i) => ({ batch_id: 'x' + i, data_url: pics[i % 20], thumbnail_url: pics[i % 20] }));
  s.tasks = many(s.tasks, 300, (i) => ({ batch_id: 'x' + i, due: day((i % 20) - 10), done_at: null }));
  s.inventory_items = many(s.inventory_items, 100, (i) => ({ name: 'Item ' + i }));
}"""
RUN = """async () => {
  const root = document.querySelector('#app-view');
  const els = [...root.querySelectorAll('*')], t = [];
  for (let i = 0; i < 8; i++) {
    WunderLabDebug.state.batches = WunderLabDebug.state.batches.slice(); WunderLabDebug.state.inventory_items = WunderLabDebug.state.inventory_items.slice();
    const a = performance.now(); WunderLabDebug.renderView(); root.offsetHeight; t.push(performance.now() - a);
    await new Promise((r) => setTimeout(r, 30));
  }
  t.sort((a, b) => a - b);
  return [els.length, els.filter((e) => !e.isConnected).length, t[4]];
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        await ctx.route('http://app.test/**', route)
        pg = await ctx.new_page()
        await pg.goto('http://app.test/index.html'); await pg.wait_for_timeout(800)
        click = lambda s: pg.evaluate('(s)=>document.querySelector(s)?.click()', s)
        async def nav(v, tab=None):
            await pg.evaluate("(v)=>{const b=document.createElement('button');b.dataset.action='nav';b.dataset.view=v;document.body.append(b);b.click();b.remove()}", v)
            await pg.wait_for_timeout(300)
            if tab: await click(f'[data-tab={tab}]'); await pg.wait_for_timeout(300)
        await nav('dashboard'); await click('[data-action=load-demo]'); await pg.wait_for_timeout(300)
        await click('[data-action=confirm-ok]'); await pg.wait_for_timeout(2500)
        await pg.evaluate(SEED)
        cdp = await ctx.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
        print(f"{'screen':22}{'pieces':>8}{'rebuilt':>9}{'ms (middle of 8)':>18}")
        for v, tab in [('today', None), ('dashboard', None), ('genealogy', 'table'), ('genealogy', 'timeline'), ('gallery', None), ('tasks', None), ('inventory', None), ('log', None)]:
            await nav(v, tab); n, gone, ms = await pg.evaluate(RUN)
            print(f"{v + (' ' + tab if tab else ''):22}{n:8}{gone:9}{ms:18.1f}")
        await b.close()
asyncio.run(main())

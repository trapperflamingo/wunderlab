# Takes pictures of the main screens and a few windows of a built app (dist/),
# with the demo lab and a fixed clock, to compare looks before and after a change:
#   python3 tools/screen-pictures.py <out folder> [dist folder] [phone|desk|both]
# Needs Python Playwright; set CHROMIUM_PATH to a Chromium binary.
import asyncio, os, pathlib, sys
from playwright.async_api import async_playwright

OUT = pathlib.Path(sys.argv[1])
DIST = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'dist').resolve()
WHICH = sys.argv[3] if len(sys.argv) > 3 else 'both'
VIEWS = ['today', 'dashboard', 'genealogy', 'cultures', 'inventory', 'notes', 'tasks', 'log', 'settings']
WINDOWS = [('today', 'open-harvest-modal'), ('genealogy', 'open-batch-detail'), ('inventory', 'open-inv-modal'), ('notes', 'open-note-modal')]


async def route(r):
    u = r.request.url.split('http://app.test/')[1] or 'index.html'
    f = DIST / u.split('?')[0]
    if not f.exists():
        return await r.fulfill(status=404, body='')
    await r.fulfill(body=f.read_bytes(), content_type={'.html': 'text/html', '.css': 'text/css'}.get(f.suffix, 'text/javascript'))


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
        # A tall phone screen instead of full-page pictures: Playwright's full-page
        # picture switches off the touch-screen emulation for the rest of the session.
        devs = [('phone', {'width': 390, 'height': 1700}), ('desk', {'width': 1366, 'height': 860})]
        for dev, vp in devs:
            if WHICH not in ('both', dev):
                continue
            ctx = await b.new_context(viewport=vp, has_touch=dev == 'phone', is_mobile=dev == 'phone', timezone_id='America/New_York', locale='en-US')
            await ctx.route('http://app.test/**', route)
            pg = await ctx.new_page()
            await pg.clock.set_fixed_time('2026-12-26T15:00:00')
            await pg.goto('http://app.test/index.html')
            await pg.wait_for_timeout(800)

            async def click(sel):
                await pg.evaluate("(s)=>document.querySelector(s)?.click()", sel)
                await pg.wait_for_timeout(150)

            async def visit(v):
                for _ in range(2):
                    await click('#confirm-root [data-action=confirm-cancel]')
                    await click('#modal-root [data-action=close-modal]')
                await pg.evaluate("(v)=>{const b=document.createElement('button');b.setAttribute('data-action','nav');b.setAttribute('data-view',v);b.hidden=true;document.body.appendChild(b);b.click();b.remove();}", v)
                await pg.wait_for_timeout(250)

            await visit('dashboard')
            await click('[data-action=load-demo]')
            await click('[data-action=confirm-ok]')
            await pg.wait_for_timeout(2500)
            for v in VIEWS:
                await visit(v)
                await pg.screenshot(path=str(OUT / f'{dev}-{v}.png'))
            for v, a in WINDOWS:
                await visit(v)
                await click(f'#app-view [data-action={a}]')
                await pg.wait_for_timeout(300)
                await pg.screenshot(path=str(OUT / f'{dev}-{v}-{a}.png'))
            if dev == 'phone':
                await visit('today')
                await click('[data-action=open-more-sheet]')
                await pg.wait_for_timeout(300)
                await pg.screenshot(path=str(OUT / 'phone-more.png'))
        await b.close()


asyncio.run(main())
